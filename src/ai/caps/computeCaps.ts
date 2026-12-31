import { featurePurpose } from '../router/featureModels';
import { PROVIDER_CAPS } from './providerCaps';
import { LOCAL_ANSWER_LIMIT_MIN } from '../settings/aiSettings';
import type { AIProviderId, AIOverrides, ModelInfo } from '../types';

/**
 * Safety factor applied on top of the per-provider `maxInputTokens` before
 * reaching the provider.  Accounts for token-estimation imprecision
 * (char-based estimates can under-count vs real BPE tokenisation).
 *
 * 0.9 leaves ~10% headroom for BPE under-count, which is sufficient for
 * English prose (the primary Inquiry corpus type).  The per-provider
 * `safeUtilization` already provides an additional margin (0.7 for cloud providers, 0.6 for Local),
 * so the combined effective ceiling is contextWindow × safeUtil × 0.9.
 *
 * Used by both the aiClient pre-flight guard and the Inquiry execution
 * precheck so the two layers agree on the effective ceiling.
 */
export const INPUT_TOKEN_GUARD_FACTOR = 0.9;

/**
 * Room a Local request keeps for the server's own count. A local model's
 * tokenizer can count more than the estimate, and the server wraps the prompt
 * in its chat template. Input and answer share one context window there, so
 * without this room an answer limit of half the window left nothing spare and
 * the server refused the request or cut it off (issue #78).
 */
const LOCAL_TOKEN_COUNT_FACTOR = 1.15;
const LOCAL_CHAT_TEMPLATE_TOKENS = 256;

export interface RetryPolicy {
    maxAttempts: number;
    baseDelayMs: number;
    retryMalformedJson: boolean;
}

export interface ComputedCaps {
    maxInputTokens: number;
    maxOutputTokens: number;
    safeChunkThreshold: number;
    temperature: number;
    retryPolicy: RetryPolicy;
    requestPerMinute: number;
    thinkingBudgetTokens?: number;
    reasoningEffort?: 'high';
    citationsEnabled?: boolean;
}

export interface ComputeCapsInput {
    provider: AIProviderId;
    model: ModelInfo;
    feature: string;
    overrides?: Partial<AIOverrides>;
    /** User-level toggle from AI settings. When false, citations are disabled regardless of provider/feature support. */
    userCitationsEnabled?: boolean;
}

function resolveModeMultiplier(mode?: 'auto' | 'high' | 'max'): number {
    if (mode === 'max') return 1;
    if (mode === 'high') return 0.9;
    return 0.75;
}

function resolveFeatureMultiplier(feature: string): number {
    const normalized = feature.toLowerCase();
    if (normalized.includes('inquiry')) return 1;
    if (normalized.includes('gossamer')) return 0.85;
    if (normalized.includes('apr')) return 0.5;
    if (normalized.includes('runtime')) return 0.4;
    return 0.7;
}

/** Citations resolver.
 *
 *  TEMPORARILY DISABLED ACROSS ALL PROVIDERS.
 *
 *  Citations are structurally incompatible with strict-JSON output on every
 *  provider we use:
 *    - Anthropic: citations attach only to text content blocks; tool_use returns
 *      tool_use.input with no text blocks, so citations have nowhere to anchor.
 *    - OpenAI: no document-citation API for Inquiry (file_citation/url_citation
 *      annotations require the Responses API's File Search / Web Search tools,
 *      which we do not invoke here).
 *    - Gemini: no per-document citation metadata exposed for our path.
 *
 *  Dropping forced tool_use to make Anthropic citations work introduced its
 *  own cascade of failures (extended thinking activated, parse-retry path
 *  stripped evidence and silently hallucinated). The complexity wasn't worth
 *  the result.
 *
 *  Sources still surface verbatim quotes via the per-finding `evidence_quote`
 *  schema field — the model self-attributes a quote per finding under strict
 *  JSON enforcement. That gives the same end-user experience without the
 *  provider-side gymnastics.
 *
 *  All downstream code (sanitizers, document-block emission, citation
 *  extraction, Sources rendering) is intact. To re-enable, restore the
 *  earlier provider/feature gate below — no other code path needs to change.
 */
export function resolveCitationsEnabled(
    _provider: AIProviderId,
    _feature: string,
    _userCitationsEnabled?: boolean
): boolean {
    return false;
}

function resolveDefaultTemperature(feature: string, reasoningDepth?: 'standard' | 'deep'): number {
    const normalized = feature.toLowerCase();
    if (normalized.includes('inquiry')) {
        return reasoningDepth === 'deep' ? 0.15 : 0.2;
    }
    if (normalized.includes('gossamer')) {
        return 0.45;
    }
    return 0.25;
}

/**
 * A Local model gets its whole answer limit on every request.
 *
 * The cloud clamps (request cap, mode and feature multipliers) model a
 * provider's rate limits and bill. A local server has neither, so a lower
 * limit saves nothing; it only cuts answers off. That matters most for
 * reasoning models on llama.cpp, which count their thinking as output: with
 * the cloud clamps a Local request got as few as 512 tokens, and the model
 * ran out mid-thought before writing the answer.
 *
 * The limit is the operator's declared answer limit for the model (Settings →
 * AI → Local LLM), or the registry default. Prompt and answer share the
 * context window, so the answer keeps at most half of it.
 */
export function resolveLocalOutputTokens(model: Pick<ModelInfo, 'contextWindow' | 'maxOutput'>): number {
    const halfContext = Math.floor((model.contextWindow || PROVIDER_CAPS.ollama.defaultInputTokens) / 2);
    return Math.max(LOCAL_ANSWER_LIMIT_MIN, Math.min(model.maxOutput || PROVIDER_CAPS.ollama.providerMaxOutputTokens, halfContext));
}

/**
 * The most input one request to this model may carry. A run is stopped above
 * it, and a model is suggested for a request only when the request is within it.
 */
export function effectiveInputCeiling(
    model: Pick<ModelInfo, 'provider' | 'contextWindow'>,
    caps: Pick<ComputedCaps, 'maxInputTokens' | 'maxOutputTokens'>
): number {
    const besideAnswer = model.contextWindow - caps.maxOutputTokens;
    return Math.max(0, Math.min(
        Math.floor(caps.maxInputTokens * INPUT_TOKEN_GUARD_FACTOR),
        model.provider === 'ollama'
            ? Math.floor((besideAnswer - LOCAL_CHAT_TEMPLATE_TOKENS) / LOCAL_TOKEN_COUNT_FACTOR)
            : besideAnswer
    ));
}

export function computeCaps(input: ComputeCapsInput): ComputedCaps {
    if (input.provider === 'none') {
        return {
            maxInputTokens: 0,
            maxOutputTokens: 0,
            safeChunkThreshold: 0,
            temperature: 0,
            retryPolicy: { maxAttempts: 0, baseDelayMs: 0, retryMalformedJson: false },
            requestPerMinute: 0
        };
    }

    const providerCaps = PROVIDER_CAPS[input.provider];
    const requestCaps = providerCaps.request;
    const modeMultiplier = resolveModeMultiplier(input.overrides?.maxOutputMode);
    const featureMultiplier = resolveFeatureMultiplier(input.feature);
    const modelMaxOutput = Math.max(1, input.model.maxOutput || providerCaps.providerMaxOutputTokens);

    const baseOutput = Math.min(
        providerCaps.providerMaxOutputTokens,
        requestCaps.maxOutputTokens,
        modelMaxOutput
    );

    const targetOutput = Math.max(
        512,
        Math.floor(baseOutput * modeMultiplier * featureMultiplier)
    );

    // Ceiling override (truncation retry): use the full model/provider output
    // ceiling, ignoring the per-request output cap and the mode/feature
    // multipliers. A provider account tier governs request RATE, not per-request max_tokens,
    // and a lower cap saves nothing on cost — it only truncates large
    // structured replies. Still bounded by the provider/model hard maximum.
    const ceilingOutput = Math.max(512, Math.min(providerCaps.providerMaxOutputTokens, modelMaxOutput));
    const maxOutputTokens = input.provider === 'ollama'
        ? resolveLocalOutputTokens(input.model)
        : input.overrides?.forceMaxOutputCeiling
            ? ceilingOutput
            : Math.min(baseOutput, targetOutput);
    const safeChunkThreshold = requestCaps.safeUtilization;
    const maxInputTokens = Math.max(1024, Math.floor((input.model.contextWindow || providerCaps.defaultInputTokens) * safeChunkThreshold));

    const retryPolicy: RetryPolicy = {
        maxAttempts: requestCaps.retryAttempts,
        baseDelayMs: input.provider === 'ollama' ? 600 : 400,
        retryMalformedJson: true
    };

    // The editor requests deep reasoning. Passage lookup also uses PulseAnalysis,
    // but requests standard depth. Leave forced-tool Claude requests alone.
    const editorial = featurePurpose(input.feature) === 'editorial' && input.overrides?.reasoningDepth === 'deep';
    const reasoningEffort = editorial && input.model.constraints?.supportsReasoningEffort ? 'high' : undefined;
    // Anthropic's adaptive adapter maps budgets above 4096 to high effort.
    const thinkingBudgetTokens = editorial && input.provider === 'anthropic' && input.model.constraints?.thinkingAlwaysOn
        ? 8192 : undefined;

    // When extended thinking is enabled, Anthropic requires temperature=1.
    const temperature = thinkingBudgetTokens
        ? 1
        : (typeof input.overrides?.temperature === 'number'
            ? input.overrides.temperature
            : resolveDefaultTemperature(input.feature, input.overrides?.reasoningDepth));

    const citationsEnabled = resolveCitationsEnabled(input.provider, input.feature, input.userCitationsEnabled) || undefined;

    return {
        maxInputTokens,
        maxOutputTokens,
        safeChunkThreshold,
        temperature,
        retryPolicy,
        requestPerMinute: requestCaps.requestPerMinute,
        thinkingBudgetTokens,
        reasoningEffort,
        citationsEnabled
    };
}
