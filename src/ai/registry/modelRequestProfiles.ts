import type { AIProviderId, ModelInfo } from '../types';
import { BUILTIN_MODELS } from './builtinModels';
import { getActivePricingTable, resolveProviderModelPricing } from '../cost/providerPricing';

export interface ModelRequestProfile {
    supportsTemperature: boolean;
    supportsTopP: boolean;
    supportsJsonSchema: boolean;
    supportsPromptCache: boolean;
    supportsCitations: boolean;
    supportsEvidenceDocuments: boolean;
    supportsThinkingBudget: boolean;
    supportsReasoningEffort?: boolean;
    preferredOpenAiEndpoint?: 'responses' | 'chat_completions';
    /** Adaptive thinking (type:'adaptive' + effort) vs legacy manual budget. */
    supportsAdaptiveThinking?: boolean;
    /**
     * Always-on, non-configurable thinking (Claude Fable 5). The `thinking`
     * field is omitted entirely; depth is set via output_config.effort and
     * structured output uses output_config.format instead of a forced tool.
     */
    thinkingAlwaysOn?: boolean;
    /** Served only to organizations with 30-day data retention (Anthropic Covered Models). */
    requires30DayRetention?: boolean;
    /**
     * Thinking defaults ON when the `thinking` field is omitted (Claude
     * Haiku 5.5) but remains configurable — the adapter emits an explicit
     * thinking:{type:'disabled'} on non-thinking paths to preserve the
     * Opus 4.8 request contract (thinking off for structured output and
     * budget-less prose).
     */
    thinkingDefaultsOn?: boolean;
    /** Explicit cached-content resources (Gemini cachedContents); false means implicit caching only. */
    supportsExplicitCache?: boolean;
    /** The request may carry `cacheControl: { mode: 'OFF' }`, which switches the provider's implicit cache off for it. */
    supportsCacheWriteOptOut?: boolean;
}

const PROVIDER_DEFAULTS: Record<Exclude<AIProviderId, 'none'>, ModelRequestProfile> = {
    openai: {
        supportsTemperature: true,
        supportsTopP: true,
        supportsJsonSchema: true,
        supportsPromptCache: true,
        supportsCitations: false,
        supportsEvidenceDocuments: false,
        supportsThinkingBudget: false,
        supportsReasoningEffort: false,
        preferredOpenAiEndpoint: 'responses'
    },
    anthropic: {
        supportsTemperature: true,
        supportsTopP: true,
        supportsJsonSchema: true,
        supportsPromptCache: true,
        supportsCitations: true,
        supportsEvidenceDocuments: true,
        supportsThinkingBudget: true,
        supportsReasoningEffort: false
    },
    google: {
        supportsTemperature: true,
        supportsTopP: true,
        supportsJsonSchema: true,
        supportsPromptCache: true,
        supportsCitations: true,
        supportsEvidenceDocuments: false,
        supportsThinkingBudget: false,
        supportsReasoningEffort: false
    },
    ollama: {
        supportsTemperature: true,
        supportsTopP: true,
        supportsJsonSchema: true,
        supportsPromptCache: false,
        supportsCitations: false,
        supportsEvidenceDocuments: false,
        supportsThinkingBudget: false,
        supportsReasoningEffort: false
    }
};

// Request-shape facts live on each model record's `constraints`
// (ModelInfo.constraints) — the single source of truth, carried by both
// builtin and remote-fetched model records. We project the profile-relevant
// fields here so there is no parallel hand-maintained override table to
// drift against the catalog (e.g. GPT-5.5 previously declared the same
// sampling facts in both places).
function constraintsToProfileOverride(constraints: ModelInfo['constraints']): Partial<ModelRequestProfile> {
    if (!constraints) return {};
    const override: Partial<ModelRequestProfile> = {};
    if (constraints.supportsTemperature !== undefined) override.supportsTemperature = constraints.supportsTemperature;
    if (constraints.supportsTopP !== undefined) override.supportsTopP = constraints.supportsTopP;
    if (constraints.supportsReasoningEffort !== undefined) override.supportsReasoningEffort = constraints.supportsReasoningEffort;
    if (constraints.preferredOpenAiEndpoint !== undefined) override.preferredOpenAiEndpoint = constraints.preferredOpenAiEndpoint;
    if (constraints.supportsAdaptiveThinking !== undefined) override.supportsAdaptiveThinking = constraints.supportsAdaptiveThinking;
    if (constraints.thinkingAlwaysOn !== undefined) override.thinkingAlwaysOn = constraints.thinkingAlwaysOn;
    if (constraints.requires30DayRetention !== undefined) override.requires30DayRetention = constraints.requires30DayRetention;
    if (constraints.thinkingDefaultsOn !== undefined) override.thinkingDefaultsOn = constraints.thinkingDefaultsOn;
    if (constraints.supportsExplicitCache !== undefined) override.supportsExplicitCache = constraints.supportsExplicitCache;
    if (constraints.supportsCacheWriteOptOut !== undefined) override.supportsCacheWriteOptOut = constraints.supportsCacheWriteOptOut;
    return override;
}

const PROFILE_OVERRIDES_BY_ID: Map<string, Partial<ModelRequestProfile>> = new Map(
    BUILTIN_MODELS.map(model => [model.id, constraintsToProfileOverride(model.constraints)])
);

function isGoogleManagedSamplingModel(modelId: string): boolean {
    return /\b2\.5\b|\b3\.\d/.test(modelId);
}

export function getModelRequestProfile(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): ModelRequestProfile {
    const normalized = (modelId || '').trim().replace(/^models\//, '');
    const base = PROVIDER_DEFAULTS[provider];
    const explicitOverride = normalized
        ? PROFILE_OVERRIDES_BY_ID.get(normalized)
        : undefined;
    const familyOverride: Partial<ModelRequestProfile> = provider === 'google' && isGoogleManagedSamplingModel(normalized)
        ? { supportsTemperature: false, supportsTopP: false }
        : {};
    return {
        ...base,
        ...familyOverride,
        ...(explicitOverride ?? {})
    };
}

export function modelSupportsRequestTemperature(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).supportsTemperature !== false;
}

export function modelSupportsRequestTopP(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).supportsTopP !== false;
}

export function modelSupportsThinkingBudget(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).supportsThinkingBudget === true;
}

/**
 * Whether the model uses Anthropic adaptive thinking (thinking:{type:'adaptive'}
 * + output_config.effort). Declared per-model via ModelInfo.constraints rather
 * than pattern-matched on the model id.
 */
export function modelSupportsAdaptiveThinking(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).supportsAdaptiveThinking === true;
}

/**
 * Whether the model's thinking is always-on and non-configurable (Claude
 * Fable 5): the `thinking` field must be omitted and structured output must
 * use output_config.format rather than a forced tool. Declared per-model via
 * ModelInfo.constraints.thinkingAlwaysOn — never pattern-matched on the id.
 */
export function modelUsesAlwaysOnThinking(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).thinkingAlwaysOn === true;
}

/**
 * Whether the provider refuses this model to organizations with zero data
 * retention. Declared per-model via ModelInfo.constraints.requires30DayRetention.
 */
export function modelRequires30DayRetention(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).requires30DayRetention === true;
}

/**
 * Whether thinking runs by default when the `thinking` field is omitted
 * (Claude Haiku 5.5). On such models the adapter must send an explicit
 * thinking:{type:'disabled'} wherever RT expects a non-thinking request.
 * Declared per-model via ModelInfo.constraints.thinkingDefaultsOn.
 */
export function modelThinkingDefaultsOn(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).thinkingDefaultsOn === true;
}

/**
 * Whether the provider accepts an explicit cached-content resource for this
 * model. Gemini 4 Carbon caches implicitly only, so RT must not create or
 * reference `cachedContents` for it. Declared per-model via
 * ModelInfo.constraints.supportsExplicitCache.
 */
export function modelSupportsExplicitCache(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).supportsExplicitCache !== false;
}

/**
 * Whether a request to this model may carry `cacheControl: { mode: 'OFF' }`.
 * True on the Gemini 4 models, which bill an implicit cache write at 1.25×
 * input from 2027-01-12. Declared per-model via
 * ModelInfo.constraints.supportsCacheWriteOptOut.
 */
export function modelSupportsCacheWriteOptOut(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    return getModelRequestProfile(provider, modelId).supportsCacheWriteOptOut === true;
}

/**
 * Whether Radial Timeline sends this model's requests with the provider
 * cache switched off right now: the model accepts the switch, and its price
 * row has a cache-write rate in force (Gemini 4: from 2027-01-12, see
 * pricing.json `scheduled`). Every request to such a model goes out with
 * `cacheControl: { mode: 'OFF' }`, so it pays the plain input price and
 * writes nothing to the cache (Eric, 2026-12-10: off everywhere; a live test
 * that day read none of 13 repeats from the cache).
 *
 * The one test for the request, the estimates, the Inquiry log's cache line
 * and the Settings cache pill, so they all change at the same moment and not
 * before. The live price table can call the change off with `"scheduled": []`
 * or a write rate of 0, and then this is false again.
 */
export function modelCacheSwitchedOff(
    provider: Exclude<AIProviderId, 'none'>,
    modelId?: string
): boolean {
    if (!modelSupportsCacheWriteOptOut(provider, modelId)) return false;
    // Price rows are keyed by the bare id.
    const pricedModelId = (modelId || '').trim().replace(/^models\//, ''); // SAFE: no id reads no price row — guarded on the next line
    // A model with no price row has no rate to read.
    if (!getActivePricingTable()[provider]?.[pricedModelId]) return false;
    const writeRate = resolveProviderModelPricing(provider, pricedModelId, 0).cacheWritePer1M;
    // A rate of 0 is a free write: there is no charge to switch off.
    return typeof writeRate === 'number' && writeRate > 0;
}
