import type RadialTimelinePlugin from '../../main';
import type { RadialTimelineSettings } from '../../types';
import { computeCaps, effectiveInputCeiling as inputCeilingFor, type ComputedCaps } from '../caps/computeCaps';
import { mapErrorToUserMessage, mapProviderFailureToError, MalformedJsonError } from '../errors';
import { compilePrompt } from '../prompts/compilePrompt';
import { composeEnvelope, CACHE_BREAK_DELIMITER, splitAtCacheBreak } from '../prompts/composeEnvelope';
import { buildOutputRulesText } from '../prompts/outputRules';
import { providerSupportsCorpusReuse, sanitizeDispatchParams, type AiProvider, type ProviderDispatchParams } from '../../api/providerCapabilities';
import { ModelRegistry } from '../registry/modelRegistry';
import { BUILTIN_MODELS } from '../registry/builtinModels';
import { modelCacheSwitchedOff, modelSupportsExplicitCache } from '../registry/modelRequestProfiles';
import { findSnapshotModel, loadProviderSnapshot, type ProviderSnapshotLoadResult } from '../registry/providerSnapshot';
import { loadRemotePricing, type RemotePricingLoadResult } from '../cost/remotePricing';
import { mergeRemotePricing } from '../cost/providerPricing';
import { loadRemoteDataFile, type RemoteDataFileResult } from '../registry/remoteDataFile';
import { LOCAL_MODEL_LIST_SCHEMA, parseLocalModelFile, useRemoteLocalModelList, type LocalModelList } from '../localLlm/localModelList';
import { cacheResolvedModel } from '../../utils/modelResolver';
import { ModelUnavailableError, modelTooSmallError, PinnedModelCannotRunError, selectModel } from '../router/selectModel';
import { describeModelCannotRun } from './featureCapabilities';
import { resolveActiveRoleTemplate, buildNeutralRoleTemplate } from '../roleTemplate';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { validateAiSettings } from '../settings/validateAiSettings';
import { beginGenerationReport } from '../localLlm/tokenReport';
import { localServerKey, resolveLocalLlmSelection } from '../localLlm/settings';
import type {
    AIProvider,
    AIRequestControl,
    AIProviderId,
    AIRunEstimateResult,
    AIRunPreparedEstimate,
    AIRunRequest,
    AIRunResult,
    AIRunValidation,
    AIRunAdvancedContext,
    AiSettingsV1,
    Capability,
    ModelPolicy,
    ModelInfo,
    ModelSelectionResult,
    ProviderExecutionResult,
    RegistryRefreshResult
} from '../types';
import { buildProviders } from '../providers/provider';
import { AICache } from './cache';
import { buildTelemetryEvent, emitTelemetry } from './aiTelemetry';
import { AIRateLimiter } from './rateLimit';
import { validateJsonResponse, type JsonValidationResult } from './jsonValidator';
import { estimateHeuristicInputTokens, estimateInputTokens, estimateUncertaintyTokens } from '../tokens/inputTokenEstimate';
import { extractTokenUsage } from '../usage/providerUsage';
import { costOfCall, costOfFailedCall, type AiCallCost, type AiCallRequests, type AiRunTotals } from '../activity/aiSpend';
import { estimateTokensFromChars } from '../estimates';
import { nodeCrypto } from '../../platform/nodeModules';
import { cleanEvidenceBody } from '../../inquiry/utils/evidenceCleaning';
import { getCredential } from '../credentials/credentials';
import { t } from '../../i18n';

const DEFAULT_REMOTE_PROVIDER_SNAPSHOT_URL = 'https://raw.githubusercontent.com/ericrhystaylor/radial-timeline/HEAD/scripts/models/latest-models.json';
const DEFAULT_REMOTE_PRICING_URL = 'https://raw.githubusercontent.com/ericrhystaylor/radial-timeline/main/scripts/models/pricing.json';
const DEFAULT_REMOTE_LOCAL_MODELS_URL = 'https://raw.githubusercontent.com/ericrhystaylor/radial-timeline/main/scripts/models/local-models.json';

interface PluginWithAiDebug extends RadialTimelinePlugin {
    _aiLastRunAdvancedByFeature?: Record<string, AIRunAdvancedContext>;
}

function getAiSettings(settings: RadialTimelineSettings): AiSettingsV1 {
    const validated = validateAiSettings(settings.aiSettings ?? buildDefaultAiSettings());
    return validated.value;
}

// Third copy of chars/4 removed — see ai/estimates/tokenEstimate.ts.
const estimateTokens = (text: string): number => estimateTokensFromChars(text?.length ?? 0);
/**
 * A reply that isn't the JSON asked for is asked again once, automatically,
 * only when the request is about one long scene or smaller (~15,000 words).
 * Above that, a cloud request is resent only when the author runs it again.
 */
export const MAX_INPUT_TOKENS_FOR_AUTOMATIC_JSON_RETRY = 20_000;

function ensureJsonCapability(request: AIRunRequest): Capability[] {
    if (request.returnType !== 'json') return [...request.requiredCapabilities];
    if (request.requiredCapabilities.includes('jsonStrict')) return [...request.requiredCapabilities];
    return [...request.requiredCapabilities, 'jsonStrict'];
}

function mergePolicy(base: ModelPolicy, request: AIRunRequest): ModelPolicy {
    return request.policyOverride ?? base;
}

function hash(input: string): string {
    return nodeCrypto().createHash('sha256').update(input).digest('hex');
}

function mergeOverrides(base: AiSettingsV1['overrides'], request: AIRunRequest, featureOverrides?: AiSettingsV1['overrides']): AiSettingsV1['overrides'] {
    return {
        ...base,
        ...featureOverrides,
        ...(request.overrides || {})
    };
}

function buildCacheKey(params: {
    provider: string;
    modelId: string;
    modelAlias: string;
    returnType: string;
    feature: string;
    task: string;
    prompt: string;
    responseSchema?: Record<string, unknown>;
    citationsEnabled?: boolean;
    useDocumentBlocks?: boolean;
    evidenceDocuments?: Array<{ title: string; content: string }>;
    overrides: AiSettingsV1['overrides'];
    maxOutputTokens: number;
    credentialId?: string;
}): string {
    return hash(JSON.stringify({
        provider: params.provider,
        modelId: params.modelId,
        modelAlias: params.modelAlias,
        returnType: params.returnType,
        feature: params.feature,
        task: params.task,
        prompt: params.prompt,
        responseSchema: params.responseSchema ?? null,
        citationsEnabled: params.citationsEnabled ?? false,
        useDocumentBlocks: params.useDocumentBlocks ?? false,
        overrides: params.overrides,
        maxOutputTokens: params.maxOutputTokens,
        credentialId: params.credentialId,
        evidenceDocuments: params.evidenceDocuments ?? []
    }));
}

function withRunTiming(result: AIRunResult, submittedAt: Date | null, returnedAt: Date | null): AIRunResult {
    if (!submittedAt || !returnedAt) return result;
    return {
        ...result,
        submittedAt: submittedAt.toISOString(),
        returnedAt: returnedAt.toISOString(),
        durationMs: Math.max(0, returnedAt.getTime() - submittedAt.getTime())
    };
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object'
        ? value as Record<string, unknown>
        : null;
}

/**
 * A run stopped after a provider call was paid for: the author stopped it
 * while the AI was answering, AI was turned off, or the repeat of a cut-off
 * Gossamer answer failed. This carries the paid call's usage so the run's log
 * can record it. The message is the original error's.
 */
export class AiRunStoppedAfterPaidCallError extends Error {
    readonly original: unknown;
    readonly paidCall: {
        provider: AIProviderId;
        modelRequested: string;
        modelResolved?: string;
        requestPayload?: unknown;
        /** The paid call's response, when it came back (its usage prices the log). */
        responseData?: unknown;
        advancedContext: AIRunAdvancedContext;
    };

    constructor(original: unknown, paidCall: AiRunStoppedAfterPaidCallError['paidCall']) {
        super(original instanceof Error ? original.message : String(original));
        this.name = 'AiRunStoppedAfterPaidCallError';
        this.original = original;
        this.paidCall = paidCall;
    }
}

// The provider's own signal that the answer ran out of room. The generic
// 'truncated' error also covers oversized inputs, and OpenAI's cut-off
// message is not classified at all, so the label is set from this.
function hitOutputLimit(provider: AIProviderId, execution: ProviderExecutionResult): boolean {
    if (execution.aiStatus !== 'rejected') return false;
    const data = asRecord(execution.responseData);
    if (provider === 'anthropic') return data?.stop_reason === 'max_tokens';
    if (provider === 'openai') return data?.status === 'incomplete'
        && asRecord(data.incomplete_details)?.reason === 'max_output_tokens';
    return provider === 'google' && Array.isArray(data?.candidates)
        && !asRecord(data.promptFeedback)?.blockReason
        && asRecord(data.candidates[0])?.finishReason === 'MAX_TOKENS';
}

/**
 * Checks a JSON answer. Claude Opus 5.6 and Sonnet 5.6 can end with
 * stop_reason "schema_enforcement_failed": the provider itself says the answer
 * never matched the schema. That answer is refused even when a matching object
 * could be cut out of its text.
 */
function validateExecutionJson(
    provider: AIProviderId,
    execution: ProviderExecutionResult,
    content: string,
    schema: AIRunRequest['responseSchema']
): JsonValidationResult {
    if (provider === 'anthropic' && asRecord(execution.responseData)?.stop_reason === 'schema_enforcement_failed') {
        return {
            ok: false,
            error: new MalformedJsonError('The provider reported that the answer never matched the response schema.', { provider })
        };
    }
    return validateJsonResponse(content, schema, provider);
}

function extractAdapterNotes(diagnostics: unknown): string[] {
    const record = asRecord(diagnostics);
    const notes = record?.adapterNotes;
    return Array.isArray(notes)
        ? notes.filter((note): note is string => typeof note === 'string' && note.trim().length > 0)
        : [];
}

function inferProviderReuseRequested(provider: AIProviderId, requestPayload: unknown): boolean {
    const payload = asRecord(requestPayload);
    if (!payload) return false;
    if (provider === 'openai') {
        // Explicit-mode requests cache only at a block carrying a breakpoint.
        const input = Array.isArray(payload.input) ? payload.input : [];
        return input.some(message => {
            const content = asRecord(message)?.content;
            return Array.isArray(content) && content.some(block => asRecord(block)?.prompt_cache_breakpoint);
        });
    }
    if (provider === 'google') {
        return typeof payload.cachedContent === 'string' && payload.cachedContent.trim().length > 0;
    }
    if (provider === 'anthropic') {
        const dispatchDiagnostics = asRecord(payload.dispatchDiagnostics);
        if (typeof dispatchDiagnostics?.requestedCacheTtl === 'string' && dispatchDiagnostics.requestedCacheTtl !== 'none') {
            return true;
        }
        const messages = Array.isArray(payload.messages) ? payload.messages : [];
        return messages.some(message => {
            const messageRecord = asRecord(message);
            const content = Array.isArray(messageRecord?.content) ? messageRecord.content : [];
            return content.some(block => asRecord(block)?.cache_control);
        });
    }
    return false;
}

function inferEvidenceTransport(
    provider: AIProviderId,
    requestPayload: unknown,
    useDocumentBlocks: boolean
): AIRunValidation['evidenceTransport'] {
    const payload = asRecord(requestPayload);
    if (provider === 'anthropic' && useDocumentBlocks) return 'document_blocks';
    if (provider === 'google' && typeof payload?.cachedContent === 'string' && payload.cachedContent.trim().length > 0) {
        return 'cached_content';
    }
    if (payload) return 'inline_prompt';
    return 'none';
}

function inferSchemaMode(
    provider: AIProviderId,
    requestPayload: unknown,
    request: AIRunRequest
): AIRunValidation['schemaMode'] {
    const payload = asRecord(requestPayload);
    if (provider === 'openai' && asRecord(payload?.text)?.format) return 'json_schema';
    if (provider === 'google' && asRecord(asRecord(payload?.generationConfig)?.responseSchema)) return 'json_schema';
    if (provider === 'anthropic' && Array.isArray(payload?.tools) && payload.tools.length > 0) return 'json_schema';
    if (provider === 'ollama' && payload?.response_format) return 'json_schema';
    return request.returnType === 'json' && request.responseSchema ? 'json_schema' : 'none';
}

function inferCitationsRequested(
    provider: AIProviderId,
    requestPayload: unknown,
    fallback: boolean
): boolean {
    const payload = asRecord(requestPayload);
    if (!payload) return fallback;
    if (provider === 'google') {
        const tools = Array.isArray(payload.tools) ? payload.tools : [];
        return tools.some(tool => Object.prototype.hasOwnProperty.call(asRecord(tool) ?? {}, 'google_search'));
    }
    if (provider === 'anthropic') {
        const messages = Array.isArray(payload.messages) ? payload.messages : [];
        const hasDocumentCitations = messages.some(message => {
            const messageRecord = asRecord(message);
            const content = Array.isArray(messageRecord?.content) ? messageRecord.content : [];
            return content.some(block => asRecord(asRecord(block)?.citations)?.enabled === true);
        });
        return hasDocumentCitations || fallback;
    }
    return fallback;
}

function withRunValidation(
    request: AIRunRequest,
    estimate: AIRunPreparedEstimate,
    result: AIRunResult,
    options: {
        bypassInMemoryCache: boolean;
        bypassProviderReuse: boolean;
    }
): AIRunResult {
    const provider = result.provider;
    const adapterNotes = extractAdapterNotes(result.diagnostics);
    const providerReuseCapable = provider === 'none' ? false : providerSupportsCorpusReuse(provider);
    const actualUsageCaptured = provider !== 'none' && !!extractTokenUsage(provider, result.responseData);
    const validation: AIRunValidation = {
        schemaVersion: 1,
        feature: request.feature,
        task: request.task,
        provider,
        modelRequested: result.modelRequested,
        modelResolved: result.modelResolved,
        returnType: request.returnType,
        status: result.aiStatus,
        reason: result.aiReason,
        servedFromCache: result.servedFromCache === true,
        bypassedInMemoryCache: options.bypassInMemoryCache,
        bypassedProviderReuse: options.bypassProviderReuse,
        providerReuseCapable,
        providerReuseRequested: !options.bypassProviderReuse && inferProviderReuseRequested(provider, result.requestPayload),
        reuseState: result.advancedContext?.reuseState,
        providerCacheStatus: result.advancedContext?.cacheStatus,
        evidenceTransport: inferEvidenceTransport(provider, result.requestPayload, estimate.useDocumentBlocks),
        schemaMode: inferSchemaMode(provider, result.requestPayload, request),
        citationsRequested: inferCitationsRequested(provider, result.requestPayload, !!estimate.citationsEnabled),
        citationsReturned: result.citations?.length ?? 0,
        requestPayloadCaptured: !!result.requestPayload,
        actualUsageCaptured,
        transportLane: result.aiTransportLane ?? result.advancedContext?.openAiTransportLane,
        sanitizationNotes: [...(result.sanitizationNotes ?? [])],
        adapterNotes,
        submittedAt: result.submittedAt,
        returnedAt: result.returnedAt,
        durationMs: result.durationMs
    };
    return {
        ...result,
        validation
    };
}

function getProjectContext(plugin: RadialTimelinePlugin, request: AIRunRequest): string {
    if (request.projectContext && request.projectContext.trim().length > 0) {
        return request.projectContext;
    }
    const activeBook = typeof plugin.getActiveBookTitle === 'function'
        ? plugin.getActiveBookTitle()
        : 'Unknown Book';
    return `Project: Radial Timeline\nBook: ${activeBook}\nFeature: ${request.feature}\nTask: ${request.task}`;
}

function getOutputRules(request: AIRunRequest): string {
    return buildOutputRulesText({
        outputRules: request.outputRules,
        returnType: request.returnType,
        responseSchema: request.responseSchema
    });
}

/**
 * The one place a request envelope is assembled.
 *
 * Execution and measurement both call this, so a change to what the envelope
 * carries reaches the forecast automatically. An earlier version had the
 * measurement repeat the assembly and claimed "the two cannot drift" — they
 * used the same lower-level helpers but were two orchestrations, and only
 * agreed by coincidence of the current shape.
 */
export function buildRequestEnvelope(
    plugin: RadialTimelinePlugin,
    aiSettings: AiSettingsV1,
    request: AIRunRequest,
    parts: {
        featureModeInstructions: string;
        userInput: string;
        userQuestion?: string;
        placeUserQuestionLast: boolean;
        cacheBreakDelimiter?: string;
    }
): ReturnType<typeof composeEnvelope> {
    const roleTemplate = request.bypassRoleTemplate
        ? buildNeutralRoleTemplate(request.feature)
        : resolveActiveRoleTemplate(plugin, aiSettings);
    const isInquiry = request.feature.toLowerCase().includes('inquiry');
    return composeEnvelope({
        roleTemplateName: roleTemplate.name,
        roleTemplateText: roleTemplate.prompt,
        projectContext: isInquiry ? '' : getProjectContext(plugin, request),
        featureModeInstructions: parts.featureModeInstructions,
        userInput: cleanEvidenceBody(parts.userInput),
        userQuestion: parts.userQuestion,
        outputRules: getOutputRules(request),
        placeUserQuestionLast: parts.placeUserQuestionLast,
        cacheBreakDelimiter: parts.cacheBreakDelimiter
    });
}

/**
 * How a request's fields map onto the envelope's sections. Execution and
 * `compileRequestPrompt` both read it, so a prompt handed to an AI the author
 * runs themselves is laid out exactly as the provider call lays it out.
 */
function resolveEnvelopeParts(request: AIRunRequest): {
    featureModeInstructions: string;
    userInput: string;
    userQuestion?: string;
    placeUserQuestionLast: boolean;
} {
    const compiledPrompt = request.promptTemplate
        ? compilePrompt(request.promptTemplate, request.vars || {})
        : {
            systemPrompt: request.systemPrompt,
            userPrompt: request.promptText || ''
        };
    const featureModeInstructions = (
        request.featureModeInstructions
        || compiledPrompt.systemPrompt
        || request.systemPrompt
        || '' // SAFE: feature instructions override the template's system prompt, then the raw one; none = no system block
    ).trim();
    const isInquiry = request.feature.toLowerCase().includes('inquiry');
    const hasUserQuestion = typeof request.userQuestion === 'string' && request.userQuestion.trim().length > 0;
    // Volatile-last layout (question after the cache break) is the default for
    // Inquiry; any feature can opt in via request.placeUserQuestionLast to make
    // its stable corpus reusable across provider prompt-cache windows (Gossamer).
    const placeUserQuestionLast = (request.placeUserQuestionLast ?? isInquiry) && hasUserQuestion;
    return {
        featureModeInstructions,
        userInput: request.userInput ?? compiledPrompt.userPrompt ?? request.promptText ?? '',
        userQuestion: request.userQuestion,
        placeUserQuestionLast
    };
}

/**
 * The full prompt a request would send, compiled without a provider, model or
 * key — for handing the request to an AI the author runs themselves (Gossamer's
 * Copy AI prompt). Same assembly as execution; only the provider-internal
 * cache-break delimiter is left out.
 */
export function compileRequestPrompt(
    plugin: RadialTimelinePlugin,
    request: AIRunRequest
): ReturnType<typeof composeEnvelope> {
    return buildRequestEnvelope(plugin, getAiSettings(plugin.settings), request, resolveEnvelopeParts(request));
}

/**
 * Fixed per-call prompt overhead, in characters, for a request shape.
 *
 * A forecast counting only `featureModeInstructions` understates every call:
 * the envelope also carries the role template (name AND body), project
 * context, output rules / JSON schema and section headings. On onboarding's
 * four call shapes that is several hundred to a couple of thousand characters
 * each, charged on every one of ~95 calls.
 *
 * Measured by building the REAL envelope with an empty payload through
 * `buildRequestEnvelope` — the same function execution uses.
 *
 * Excluded, deliberately and by definition: per-call user-input structure
 * (field labels, metadata wrappers around the prose). That is payload, not
 * fixed overhead. Callers must account for it separately, so this is a LOWER
 * BOUND on prompt size.
 *
 * Note it passes no cache-break delimiter: `composeEnvelope` only emits one
 * when a user question is placed last, which no onboarding call does.
 */
export function measureRequestEnvelopeChars(
    plugin: RadialTimelinePlugin,
    request: AIRunRequest
): number {
    const aiSettings = validateAiSettings(plugin.settings.aiSettings ?? null).value;
    const envelope = buildRequestEnvelope(plugin, aiSettings, request, {
        featureModeInstructions: (request.featureModeInstructions ?? '').trim(),
        userInput: '',
        placeUserQuestionLast: false
    });
    return (envelope.finalPrompt || '').length;
}

function setLastRunAdvanced(plugin: RadialTimelinePlugin, feature: string, context: AIRunAdvancedContext): void {
    const target = plugin as PluginWithAiDebug;
    if (!target._aiLastRunAdvancedByFeature) {
        target._aiLastRunAdvancedByFeature = {};
    }
    target._aiLastRunAdvancedByFeature[feature] = context;
}

function toSnapshotProvider(provider: AIProviderId): 'openai' | 'anthropic' | 'google' | null {
    if (provider === 'openai' || provider === 'anthropic' || provider === 'google') return provider;
    return null;
}

export class AIClient {
    private disposed = false;
    private registry: ModelRegistry;
    private providers: Record<AIProviderId, AIProvider | null>;
    private cache = new AICache();
    private limiter = new AIRateLimiter();
    private registryReady = false;
    private providerSnapshot: ProviderSnapshotLoadResult = { source: 'none', snapshot: null };
    private providerSnapshotReady = false;

    constructor(private plugin: RadialTimelinePlugin) {
        this.providers = buildProviders(plugin);
        this.registry = this.buildRegistry();
    }

    dispose(): void {
        this.disposed = true;
        this.cache.clear();
    }

    /**
     * The privacy block in aiSettings is the user's authoritative consent for
     * outbound model-data calls, and the master switch sits above it: while
     * AI is off, no model data is fetched. Reading both on every loader
     * construction — rather than caching at constructor time — means a
     * settings toggle takes effect on the next operation without requiring a
     * plugin reload.
     */
    private isProviderSnapshotAllowed(): boolean {
        return this.plugin.settings.enableAiSceneAnalysis === true
            && !!getAiSettings(this.plugin.settings).privacy.allowProviderSnapshot;
    }

    private buildRegistry(): ModelRegistry {
        return new ModelRegistry();
    }

    async refreshRegistry(): Promise<RegistryRefreshResult> {
        const result = await this.registry.refresh();
        this.registryReady = true;
        return result;
    }

    async refreshProviderSnapshot(forceRemote?: boolean): Promise<ProviderSnapshotLoadResult> {
        this.providerSnapshot = await loadProviderSnapshot({
            enabled: this.isProviderSnapshotAllowed(),
            forceRemote,
            url: DEFAULT_REMOTE_PROVIDER_SNAPSHOT_URL,
            readCache: async () => this.plugin.settings.aiProviderSnapshotCacheJson ?? null,
            writeCache: async (content: string) => {
                this.plugin.settings.aiProviderSnapshotCacheJson = content;
                await this.plugin.saveSettings();
            }
        });
        this.providerSnapshotReady = true;
        return this.providerSnapshot;
    }

    /**
     * Pricing is model data like the provider snapshot: the same privacy
     * consent gates its fetch. With consent off, built-in (bundled) pricing is
     * used and nothing leaves the machine.
     */
    async refreshPricing(): Promise<RemotePricingLoadResult> {
        const result = await loadRemotePricing({
            enabled: this.isProviderSnapshotAllowed(),
            url: DEFAULT_REMOTE_PRICING_URL,
            readCache: async () => this.plugin.settings.aiPricingCacheJson ?? null,
            writeCache: async (content: string) => {
                this.plugin.settings.aiPricingCacheJson = content;
                await this.plugin.saveSettings();
            }
        });
        if (result.table) {
            mergeRemotePricing(result.table, result.source, result.fetchedAt);
        }
        return result;
    }

    /**
     * The local models Radial Timeline recommends, refreshed like pricing and
     * under the same consent. Without it, the list that shipped with the
     * plugin is used.
     */
    async refreshLocalModels(): Promise<RemoteDataFileResult<LocalModelList>> {
        const result = await loadRemoteDataFile({
            enabled: this.isProviderSnapshotAllowed(),
            url: DEFAULT_REMOTE_LOCAL_MODELS_URL,
            label: 'local model list',
            parse: payload => parseLocalModelFile(payload).list,
            readCache: async () => this.plugin.settings.aiLocalModelsCacheJson ?? null,
            writeCache: async (content: string) => {
                this.plugin.settings.aiLocalModelsCacheJson = content;
                await this.plugin.saveSettings();
            }
        });
        if (result.table) this.adoptLocalModelList(result.table);
        return result;
    }

    /** A cached copy written by an older plugin may not parse any more; then the bundled list stays. */
    private adoptLocalModelList(table: unknown): void {
        if (!table || typeof table !== 'object') return;
        const { list } = parseLocalModelFile({ ...table, schema: LOCAL_MODEL_LIST_SCHEMA });
        if (list) useRemoteLocalModelList(list);
    }

    /**
     * On a load where model data is fresh, nothing is downloaded, so the list
     * cached by an earlier download is put to use here. With no cache yet
     * (the first load after an update), the list is downloaded now.
     */
    private applyCachedLocalModelList(): void {
        if (!this.isProviderSnapshotAllowed()) return;
        const raw = this.plugin.settings.aiLocalModelsCacheJson;
        if (!raw) {
            void this.refreshLocalModels().catch(() => undefined); // SAFE: a background download; offline keeps the bundled list, as on any failed refresh
            return;
        }
        try {
            this.adoptLocalModelList((JSON.parse(raw) as { table?: unknown }).table);
        } catch {
            // SAFE: an unreadable cache leaves the bundled list in use; the next daily refresh rewrites it
        }
    }

    private parseCacheFetchedAt(raw: string | null | undefined): string | null {
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw) as { fetchedAt?: unknown };
            if (typeof parsed.fetchedAt !== 'string' || !parsed.fetchedAt.trim()) return null;
            const timestamp = Date.parse(parsed.fetchedAt);
            if (!Number.isFinite(timestamp)) return null;
            return new Date(timestamp).toISOString();
        } catch {
            return null; // SAFE: this only reads a display timestamp from cache JSON; unparseable cache means getLastModelUpdateAt reports "never updated" instead of failing the caller
        }
    }

    getLastModelUpdateAt(): string | null {
        const snapshotFetchedAt = this.parseCacheFetchedAt(this.plugin.settings.aiProviderSnapshotCacheJson ?? null);
        const pricingFetchedAt = this.parseCacheFetchedAt(this.plugin.settings.aiPricingCacheJson ?? null);
        const candidates = [snapshotFetchedAt, pricingFetchedAt]
            .filter((value): value is string => !!value)
            .map(value => Date.parse(value))
            .filter(value => Number.isFinite(value));
        if (!candidates.length) return null;
        return new Date(Math.max(...candidates)).toISOString();
    }

    async updateModelData(forceRemote = true): Promise<{
        registry: RegistryRefreshResult;
        snapshot: ProviderSnapshotLoadResult;
        pricing: RemotePricingLoadResult;
        localModels: RemoteDataFileResult<LocalModelList>;
        lastUpdatedAt: string | null;
    }> {
        const [registry, snapshot, pricing, localModels] = await Promise.all([
            this.refreshRegistry(),
            this.refreshProviderSnapshot(forceRemote),
            this.refreshPricing(),
            this.refreshLocalModels()
        ]);
        return {
            registry,
            snapshot,
            pricing,
            localModels,
            lastUpdatedAt: this.getLastModelUpdateAt()
        };
    }

    async refreshModelDataIfStale(maxAgeMs = 24 * 60 * 60 * 1000): Promise<boolean> {
        const lastUpdatedAt = this.getLastModelUpdateAt();
        const lastUpdateTs = lastUpdatedAt ? Date.parse(lastUpdatedAt) : Number.NaN;
        const isStale = !Number.isFinite(lastUpdateTs) || (Date.now() - lastUpdateTs) > maxAgeMs;
        if (!isStale) {
            this.applyCachedLocalModelList();
            return false;
        }
        try {
            await this.updateModelData(true);
        } catch {
            // Silent background refresh: offline or remote errors should not block UI.
        }
        return true;
    }

    /**
     * The master switch just turned on. Model data loaded while AI was off
     * came from the cache at best (often nothing), so the snapshot reloads
     * on next use and stale data refreshes now, as it would have on load.
     */
    async refreshModelDataForAiOn(): Promise<boolean> {
        this.providerSnapshotReady = false;
        return this.refreshModelDataIfStale();
    }

    async getRegistryModels(): Promise<ModelInfo[]> {
        if (!this.registryReady) {
            await this.refreshRegistry();
        }
        return this.registry.getAll();
    }

    async getProviderSnapshot(forceRemote?: boolean): Promise<ProviderSnapshotLoadResult> {
        if (!this.providerSnapshotReady || forceRemote) {
            return this.refreshProviderSnapshot(forceRemote);
        }
        return this.providerSnapshot;
    }

    /**
     * The master switch (Settings → AI → Enable AI features). Every AI
     * execution passes through run(). Estimate preparation is always local
     * and does not require permission to transmit manuscript content.
     */
    private refusalWhileAiOff(): AIRunResult | null {
        if (this.plugin.settings.enableAiSceneAnalysis === true) return null;
        return {
            content: null,
            responseData: null,
            provider: 'none',
            modelRequested: 'none',
            modelResolved: 'none',
            aiStatus: 'unavailable',
            warnings: [t('notices.aiTurnedOff')],
            reason: 'AI features are turned off in settings.',
            error: t('notices.aiTurnedOff')
        };
    }

    async prepareRunEstimate(request: AIRunRequest): Promise<AIRunEstimateResult> {
        const aiSettings = getAiSettings(this.plugin.settings);
        if (!this.registryReady) {
            await this.refreshRegistry();
        }

        const featureProfile = aiSettings.featureProfiles?.[request.feature];
        const provider = request.providerOverride
            ?? featureProfile?.provider
            ?? aiSettings.provider;

        if (provider === 'none') {
            return {
                ok: false,
                result: {
                    content: null,
                    responseData: null,
                    provider,
                    modelRequested: 'none',
                    modelResolved: 'none',
                    aiStatus: 'unavailable',
                    warnings: ['AI provider is disabled.'],
                    reason: 'Provider is set to none.',
                    error: 'AI provider is disabled.'
                }
            };
        }

        const basePolicy = featureProfile?.modelPolicy ?? aiSettings.modelPolicy;
        const policy = mergePolicy(basePolicy, request);
        const requiredCapabilities = ensureJsonCapability(request);

        // Technical scoring features (Gossamer, etc.) opt out of the user's
        // active role template so a "commercial genre editor" or
        // "literary fiction reviewer" persona cannot bias the scoring pass.
        // The feature-named neutral template still gives the model a clean,
        // explicit task framing and surfaces in logs as e.g. "Gossamer
        // Neutral Scoring" — not "Default" — so the audit trail is honest.
        const roleTemplate = request.bypassRoleTemplate
            ? buildNeutralRoleTemplate(request.feature)
            : resolveActiveRoleTemplate(this.plugin, aiSettings);
        const useDocumentBlocks = provider === 'anthropic'
            && request.feature.toLowerCase().includes('inquiry')
            && (request.evidenceDocuments?.length ?? 0) > 0;

        const envelopeParts = resolveEnvelopeParts(request);
        const { featureModeInstructions } = envelopeParts;
        const envelope = buildRequestEnvelope(this.plugin, aiSettings, request, {
            ...envelopeParts,
            cacheBreakDelimiter: (provider === 'anthropic' || provider === 'google' || provider === 'openai')
                ? CACHE_BREAK_DELIMITER : undefined
        });
        const userPrompt = envelope.userPrompt || '';
        const systemPrompt = envelope.systemPrompt || '';
        const evidenceDocuments = useDocumentBlocks
            ? request.evidenceDocuments?.map(doc => ({ ...doc, content: cleanEvidenceBody(doc.content) }))
            : undefined;

        const heuristicEstimate = Number.isFinite(request.tokenEstimateInput)
            ? Math.max(0, Math.floor(request.tokenEstimateInput as number))
            : estimateHeuristicInputTokens({ systemPrompt, userPrompt, evidenceDocuments, jsonSchema: request.responseSchema });
        const overrides = mergeOverrides(aiSettings.overrides, request, featureProfile?.overrides);
        let initialSelection: ModelSelectionResult;
        try {
            initialSelection = provider === 'ollama'
                ? resolveLocalLlmSelection(aiSettings)
                : selectModel(this.registry.getAll(), {
                    provider,
                    policy,
                    requiredCapabilities,
                    feature: request.feature,
                    contextTokensNeeded: heuristicEstimate,
                    outputTokensNeeded: 0,
                    overrides
                });
        } catch (error) {
            // The author's model can't do this job. Nothing is sent, and no
            // other model is used in its place: the run stops and says why.
            if (!(error instanceof PinnedModelCannotRunError || error instanceof ModelUnavailableError)) throw error;
            const unavailable = error instanceof ModelUnavailableError;
            const message = unavailable ? t('modalSetup.aiModel') : describeModelCannotRun(error, request.feature);
            const id = unavailable ? error.alias : error.pinned.id;
            return {
                ok: false,
                result: {
                    content: null,
                    responseData: null,
                    provider,
                    modelRequested: id,
                    modelResolved: id,
                    modelAlias: unavailable ? error.alias : error.pinned.alias,
                    aiStatus: 'unavailable',
                    warnings: [message],
                    reason: 'The chosen model cannot run this feature.',
                    error: message
                }
            };
        }

        // A Local model may try every feature, whatever Model capabilities the
        // author turned on (Eric, 2026-12-06). If it can't do the job, the run
        // fails and says why: an answer that isn't the JSON asked for, or one
        // cut off at the Answer limit. Cloud providers still pick a model
        // through selectModel's capability filter.

        const caps = computeCaps({
            provider,
            model: initialSelection.model,
            feature: request.feature,
            overrides,
            userCitationsEnabled: aiSettings.citationsEnabled
        });
        const effectiveInputCeiling = inputCeilingFor(initialSelection.model, caps);

        // Estimation never reads credentials or contacts a provider. Count the
        // composed request locally, including evidence and output-schema overhead.
        // A Local request carries its schema only inside the prompt, already counted.
        const countedEstimate = estimateInputTokens({
            systemPrompt,
            userPrompt,
            evidenceDocuments,
            jsonSchema: provider === 'ollama' ? undefined : request.responseSchema,
            safeInputBudget: effectiveInputCeiling
        });
        const tokenEstimateInput = countedEstimate.inputTokens;
        const tokenEstimateMethod = countedEstimate.method;
        const tokenEstimateUncertainty = estimateUncertaintyTokens(tokenEstimateMethod, effectiveInputCeiling);
        const expectedPassCount = effectiveInputCeiling > 0
            ? Math.max(1, Math.ceil(tokenEstimateInput / effectiveInputCeiling))
            : 1;

        const cacheKey = buildCacheKey({
            provider,
            modelId: initialSelection.model.id,
            modelAlias: initialSelection.model.alias,
            returnType: request.returnType,
            feature: request.feature,
            task: request.task,
            prompt: envelope.finalPrompt,
            responseSchema: request.responseSchema,
            citationsEnabled: caps.citationsEnabled,
            useDocumentBlocks,
            evidenceDocuments,
            overrides,
            maxOutputTokens: caps.maxOutputTokens,
            credentialId: JSON.stringify(aiSettings.credentials)
        });

        return {
            ok: true,
            estimate: {
                provider,
                model: initialSelection.model,
                modelSelectionReason: initialSelection.reason,
                warnings: [...initialSelection.warnings],
                requiredCapabilities,
                roleTemplateName: roleTemplate.name,
                featureModeInstructions,
                systemPrompt,
                userPrompt,
                finalPrompt: envelope.finalPrompt,
                useDocumentBlocks,
                evidenceDocuments,
                tokenEstimateInput,
                tokenEstimateMethod,
                tokenEstimateUncertainty,
                expectedPassCount,
                maxInputTokens: caps.maxInputTokens,
                maxOutputTokens: caps.maxOutputTokens,
                effectiveInputCeiling,
                requestPerMinute: caps.requestPerMinute,
                temperature: caps.temperature,
                topP: overrides.topP,
                jsonStrict: overrides.jsonStrict ?? true,
                thinkingBudgetTokens: caps.thinkingBudgetTokens,
                reasoningEffort: caps.reasoningEffort,
                citationsEnabled: caps.citationsEnabled,
                retryPolicy: caps.retryPolicy,
                resolvedOverrides: overrides,
                allowTelemetry: aiSettings.privacy.allowTelemetry,
                cacheKey,
                providerReuseKey: request.providerReuseKey
            }
        };
    }

    async run(request: AIRunRequest): Promise<AIRunResult> {
        const refusal = this.refusalWhileAiOff();
        if (refusal) return refusal;
        // Capture author choices before the first await, not after preparation.
        const providerAtStart = this.plugin.settings.aiSettings?.provider;
        const policyAtStart = JSON.stringify(this.plugin.settings.aiSettings?.modelPolicy);
        const featureRoutingAtStart = JSON.stringify(this.plugin.settings.aiSettings?.featureProfiles?.[request.feature]);
        const bookAtStart = this.plugin.settings.activeBookId;
        const sourcePathAtStart = this.plugin.settings.sourcePath;
        const localServerAtStart = localServerKey(this.plugin);
        const prepared = request.preparedEstimate
            ? { ok: true as const, estimate: request.preparedEstimate }
            : await this.prepareRunEstimate(request);
        if (!prepared.ok) {
            return prepared.result;
        }

        const estimate = prepared.estimate;
        const provider = estimate.provider;
        const modelSelection = {
            model: estimate.model,
            warnings: [...estimate.warnings],
            reason: estimate.modelSelectionReason
        };
        const tokenEstimateInput = estimate.tokenEstimateInput;
        const effectiveInputCeiling = estimate.effectiveInputCeiling;
        const caps: ComputedCaps = {
            maxInputTokens: estimate.maxInputTokens,
            maxOutputTokens: estimate.maxOutputTokens,
            safeChunkThreshold: 1,
            temperature: estimate.temperature,
            retryPolicy: estimate.retryPolicy,
            requestPerMinute: estimate.requestPerMinute,
            thinkingBudgetTokens: estimate.thinkingBudgetTokens,
            reasoningEffort: estimate.reasoningEffort,
            citationsEnabled: estimate.citationsEnabled
        };
        const systemPrompt = estimate.systemPrompt;
        const userPrompt = estimate.userPrompt;
        const bypassProviderReuse = request.bypassProviderReuse === true;
        const bypassInMemoryCache = request.bypassInMemoryCache === true || bypassProviderReuse;
        const requestControl: AIRequestControl = {
            assertActive: () => {
                const routingChanged = this.plugin.settings.aiSettings?.provider !== providerAtStart
                    || JSON.stringify(this.plugin.settings.aiSettings?.modelPolicy) !== policyAtStart
                    || JSON.stringify(this.plugin.settings.aiSettings?.featureProfiles?.[request.feature]) !== featureRoutingAtStart
                    || (provider === 'ollama' && localServerKey(this.plugin) !== localServerAtStart);
                if (this.disposed || this.plugin.settings.enableAiSceneAnalysis !== true || request.shouldAbort?.()
                    || routingChanged || this.plugin.settings.activeBookId !== bookAtStart
                    || this.plugin.settings.sourcePath !== sourcePathAtStart) {
                    throw new Error('AI request cancelled: permission was withdrawn or the run was stopped.');
                }
            },
            timeoutMs: 600_000,
            retryPolicy: {
                maxAttempts: request.singleAttempt ? 1 : Math.max(1, caps.retryPolicy.maxAttempts),
                baseDelayMs: caps.retryPolicy.baseDelayMs
            }
        };
        requestControl.assertActive();

        const recordLocalTokens = beginGenerationReport(this.plugin, estimate);
        if (tokenEstimateInput > effectiveInputCeiling) {
            // Always expose the guard; Inquiry-specific chunking should happen in feature orchestration.
            const localAdvice = provider === 'ollama'
                ? ' Raise Context window or lower Answer limit in Settings → AI → Local LLM Configuration.'
                : '';
            const message = `Input token estimate ${tokenEstimateInput} exceeds safe threshold (${effectiveInputCeiling}).${localAdvice}`;
            // The author reads which model is too small and what to choose; the
            // numbers stay in the log's warnings. A Local model has its own advice.
            const authorMessage = provider === 'ollama'
                ? message
                : describeModelCannotRun(modelTooSmallError(this.registry.getAll(), modelSelection.model, {
                    provider,
                    policy: { type: 'pinned', pinnedAlias: modelSelection.model.alias },
                    requiredCapabilities: estimate.requiredCapabilities,
                    feature: request.feature,
                    contextTokensNeeded: tokenEstimateInput,
                    overrides: estimate.resolvedOverrides
                }), request.feature);
            return withRunValidation(request, estimate, {
                content: null,
                responseData: null,
                provider,
                modelRequested: modelSelection.model.id,
                modelResolved: modelSelection.model.id,
                modelAlias: modelSelection.model.alias,
                aiStatus: 'rejected',
                aiReason: 'truncated',
                warnings: [...modelSelection.warnings, message],
                reason: `${modelSelection.reason} Token guard rejected request before execution.`,
                error: authorMessage,
                advancedContext: {
                    roleTemplateName: estimate.roleTemplateName,
                    provider,
                    modelAlias: modelSelection.model.alias,
                    modelLabel: modelSelection.model.label,
                    modelSelectionReason: modelSelection.reason,
                    availabilityStatus: 'unknown',
                    maxInputTokens: estimate.maxInputTokens,
                    maxOutputTokens: estimate.maxOutputTokens,
                    executionPassCount: 1,
                    totalInputTokens: tokenEstimateInput,
                    reuseState: bypassProviderReuse ? 'idle' : undefined,
                    featureModeInstructions: estimate.featureModeInstructions,
                    finalPrompt: estimate.finalPrompt
                }
            }, {
                bypassInMemoryCache,
                bypassProviderReuse
            });
        }

        const providerClient = this.providers[provider];
        if (!providerClient) {
            return withRunValidation(request, estimate, {
                content: null,
                responseData: null,
                provider,
                modelRequested: modelSelection.model.id,
                modelResolved: modelSelection.model.id,
                modelAlias: modelSelection.model.alias,
                aiStatus: 'unavailable',
                warnings: [...modelSelection.warnings, `Provider client missing for ${provider}.`],
                reason: modelSelection.reason,
                error: `Provider client missing for ${provider}.`
            }, {
                bypassInMemoryCache,
                bypassProviderReuse
            });
        }

        // A key rotation must not reuse a response from another provider account.
        // Only the digest lives in the cache; estimate preparation never reads keys.
        const credential = await getCredential(this.plugin, provider);
        requestControl.assertActive();
        requestControl.credential = credential;
        const cacheKey = hash(JSON.stringify({ request: estimate.cacheKey, bookId: bookAtStart, credential }));
        const recordResolvedAlias = (requestedModelId?: string | null, resolvedModelId?: string | null): void => {
            if (!requestedModelId || !resolvedModelId) return;
            cacheResolvedModel(requestedModelId, resolvedModelId);
        };
        if (!bypassInMemoryCache) {
            const cached = this.cache.get<AIRunResult>(cacheKey);
            if (cached) {
                recordResolvedAlias(cached.modelRequested, cached.modelResolved);
                return withRunValidation(request, estimate, {
                    ...cached,
                    servedFromCache: true,
                    warnings: [...cached.warnings, 'Served from in-memory cache.']
                }, {
                    bypassInMemoryCache,
                    bypassProviderReuse
                });
            }
        }

        const snapshotState = await this.getProviderSnapshot(false);
        const snapshotProvider = toSnapshotProvider(provider);
        const availableModel = snapshotProvider
            ? findSnapshotModel(snapshotState.snapshot, snapshotProvider, modelSelection.model.id)
            : null;
        // A model RT itself curates and ships (in BUILTIN_MODELS) is never
        // marked not_visible by snapshot absence. The provider snapshot is a
        // global catalog fetched from the repo — it is NOT keyed to the user's
        // API key or access tier, and it lags provider releases (a newly
        // promoted model can be missing for days). Claiming such a model is
        // "not visible to your account at your access tier" would be a
        // fabricated reason (code-doctrine § Do Not Lie to the Author). When a
        // curated model is absent from the snapshot we report 'unknown' and let
        // the real provider call be the authority — if the account truly lacks
        // access, the provider returns the real error. Only non-curated models
        // (e.g. a hand-typed id) are gated as not_visible.
        const isCuratedBuiltinModel = BUILTIN_MODELS.some(model => model.id === modelSelection.model.id);
        const availabilityStatus: AIRunAdvancedContext['availabilityStatus'] = !snapshotProvider
            ? 'unknown'
            : !snapshotState.snapshot
            ? 'unknown'
            : availableModel
            ? 'visible'
            : isCuratedBuiltinModel
            ? 'unknown'
            : 'not_visible';

        // Truth-safe reuse state — warm only when provable
        const cacheDelimiterUsed = userPrompt.includes(CACHE_BREAK_DELIMITER);
        const cacheAttempted = provider === 'anthropic'
            ? (cacheDelimiterUsed || ((estimate.useDocumentBlocks ? estimate.evidenceDocuments : undefined)?.length ?? 0) > 0)
            : cacheDelimiterUsed;
        let reuseState: AIRunAdvancedContext['reuseState'] = 'idle';
        if (bypassProviderReuse) {
            reuseState = 'idle';
        } else if (provider === 'anthropic') {
            reuseState = cacheAttempted ? 'eligible' : 'idle';
        } else if (provider === 'google') {
            // A request sent with the cache off (Gemini 4 from 2027-01-12)
            // arms nothing for the next run.
            reuseState = cacheDelimiterUsed && !modelCacheSwitchedOff('google', modelSelection.model.id) ? 'eligible' : 'idle';
        } else if (provider === 'openai') {
            reuseState = cacheDelimiterUsed ? 'eligible' : 'idle';
        }

        // Compute cached stable ratio from delimiter split.
        // Single stableText variable — reused for ratio estimation and optimistic peek.
        // Uses tokenEstimateInput (same estimator as pressure bar fillRatio) for visual consistency.
        let cachedStableRatio: number | undefined;
        let cachedStableTokens: number | undefined;
        let stableText: string | undefined;
        if (cacheDelimiterUsed) {
            const split = splitAtCacheBreak(userPrompt);
            if (split) {
                // The same (trimmed) stable text the provider adapters cache, so
                // the Gemini peek below hashes the key the cache manager stored.
                stableText = split.stable;
                // Anthropic: only user stable block is cached
                // Gemini: system instruction goes inside cached content too
                const stableTokens = provider === 'google'
                    ? estimateTokens(stableText) + estimateTokens(systemPrompt)
                    : estimateTokens(stableText);
                cachedStableTokens = stableTokens;
                cachedStableRatio = tokenEstimateInput > 0
                    ? Math.min(stableTokens / tokenEstimateInput, 1) : 0;
            }
        }

        const advancedContext: AIRunAdvancedContext = {
            roleTemplateName: estimate.roleTemplateName,
            provider,
            modelAlias: modelSelection.model.alias,
            modelLabel: modelSelection.model.label,
            modelSelectionReason: modelSelection.reason,
            availabilityStatus,
            maxInputTokens: caps.maxInputTokens,
            maxOutputTokens: caps.maxOutputTokens,
            tokenEstimateMethod: estimate.tokenEstimateMethod,
            tokenEstimateUncertainty: estimate.tokenEstimateUncertainty,
            executionPassCount: 1,
            reuseState,
            // Only expose confirmed cached-prefix metrics when the provider
            // already proved a warm hit.
            cachedStableRatio: undefined,
            cachedStableTokens: undefined,
            totalInputTokens: tokenEstimateInput,
            featureModeInstructions: estimate.featureModeInstructions,
            finalPrompt: estimate.finalPrompt
        };
        setLastRunAdvanced(this.plugin, request.feature, advancedContext);

        // Pre-dispatch availability gate. Only fires for NON-curated models
        // (e.g. a hand-typed id) that are also absent from the provider
        // snapshot — dispatching those wastes the user's API budget on a
        // guaranteed 404/400. Curated BUILTIN_MODELS are exempt above
        // (snapshot lag must not block a model RT ships). The advancedContext
        // already carries the status into logs/UI before we throw.
        if (availabilityStatus === 'not_visible') {
            throw new Error(
                `Model "${modelSelection.model.label}" (${modelSelection.model.alias}) is not in the current ${provider} model snapshot — it may be retired, misspelled, or not yet published. ` +
                `Pick a model from the list in Settings → AI before running.`
            );
        }

        const providerCallStartedAt = new Date();
        const send = (maxOutputTokens: number, onSend: () => void, control: AIRequestControl) => this.execute(providerClient, {
            requestControl: control,
            modelId: modelSelection.model.id,
            systemPrompt,
            userPrompt,
            promptCacheKey: !bypassProviderReuse ? estimate.providerReuseKey : undefined,
            maxOutputTokens,
            temperature: caps.temperature,
            topP: estimate.topP,
            jsonSchema: request.responseSchema,
            jsonStrict: estimate.jsonStrict,
            thinkingBudgetTokens: caps.thinkingBudgetTokens,
            reasoningEffort: caps.reasoningEffort,
            citationsEnabled: caps.citationsEnabled,
            bypassProviderReuse,
            evidenceDocuments: estimate.useDocumentBlocks ? estimate.evidenceDocuments : undefined
        }, request.returnType, caps, modelSelection.model.constraints, onSend);
        // The AI activity panel counts every call that leaves for a provider,
        // and what it cost once it is back. A call that never leaves is neither.
        const dispatch = async (maxOutputTokens: number): Promise<ProviderExecutionResult> => {
            const activity = this.plugin.aiActivity;
            let counted: AiRunTotals[] | null = null;
            const onSend = (): void => { counted = activity?.noteCallSent(request.feature, request.activityJobId, modelSelection.model.id) ?? null; }; // SAFE: no activity record (a test stand-in) means nothing to count
            // The call is over and may be paid for. Nothing that goes wrong
            // while recording its cost may replace its answer or its error.
            const finished = (cost: () => AiCallCost): void => {
                if (!counted) return;
                try {
                    activity?.noteCallFinished(counted, cost(), !result?.success);
                } catch (error) {
                    console.error('[Radial Timeline] Could not record what an AI call cost.', error);
                }
            };
            // The transport says whether each request of this call connected.
            // A call whose requests never did sent nothing and costs nothing.
            const requests: AiCallRequests = { ended: 0, connected: 0 };
            const control: AIRequestControl = {
                ...requestControl,
                recordLocalTokens,
                onRequestEnded: connected => {
                    requests.ended++;
                    if (connected) requests.connected++;
                }
            };
            let result: ProviderExecutionResult;
            try {
                result = await send(maxOutputTokens, onSend, control);
            } catch (error) {
                finished(() => costOfFailedCall(provider, error, requests));
                throw error;
            }
            finished(() => costOfCall(provider, result, requests));
            return result;
        };
        // A call that came back after the author stopped the run (or AI was
        // turned off) was still paid for: the error carries its usage so the
        // feature's log records the cost, and its answer is not used.
        const stopIfInactive = (paid: ProviderExecutionResult): void => {
            try {
                requestControl.assertActive();
            } catch (error) {
                throw new AiRunStoppedAfterPaidCallError(error, {
                    provider,
                    modelRequested: paid.aiModelRequested,
                    modelResolved: paid.aiModelResolved,
                    requestPayload: paid.requestPayload,
                    responseData: paid.responseData,
                    advancedContext
                });
            }
        };
        const execution = await dispatch(caps.maxOutputTokens);
        stopIfInactive(execution);
        // Gossamer's one call already asked for the full answer length. A
        // cut-off answer is labelled so the author is told why it failed.
        if (request.feature === 'Gossamer' && request.returnType === 'json' && hitOutputLimit(provider, execution)) {
            execution.aiReason = 'truncated';
        }
        let providerCallReturnedAt = new Date();
        recordResolvedAlias(execution.aiModelRequested, execution.aiModelResolved);

        if (provider === 'openai' && execution.aiTransportLane) {
            advancedContext.openAiTransportLane = execution.aiTransportLane;
            setLastRunAdvanced(this.plugin, request.feature, advancedContext);
        }

        const actualUsage = extractTokenUsage(provider, execution.responseData);
        if (typeof actualUsage?.inputTokens === 'number' && actualUsage.inputTokens > 0) {
            advancedContext.totalInputTokens = actualUsage.inputTokens;
        }

        if (!bypassProviderReuse && (provider === 'anthropic' || provider === 'openai')) {
            // Both report cache reads and writes per call. Cache-CREATE runs report
            // cacheReadInputTokens=0 and cacheCreationInputTokens>0; cache-HIT runs
            // report the inverse. Take the max so both paths populate the
            // cached-prefix metric. (`??` short-circuits at 0 — read=0 would otherwise
            // suppress the creation tokens and leave the cached-overlay metric undefined.)
            const readTokens = typeof actualUsage?.cacheReadInputTokens === 'number'
                && Number.isFinite(actualUsage.cacheReadInputTokens) && actualUsage.cacheReadInputTokens > 0
                ? actualUsage.cacheReadInputTokens
                : 0;
            const creationTokens = typeof actualUsage?.cacheCreationInputTokens === 'number'
                && Number.isFinite(actualUsage.cacheCreationInputTokens) && actualUsage.cacheCreationInputTokens > 0
                ? actualUsage.cacheCreationInputTokens
                : ((actualUsage?.cacheCreation5mInputTokens ?? 0) + (actualUsage?.cacheCreation1hInputTokens ?? 0));
            const cachedTokens = Math.max(readTokens, creationTokens);
            const totalInputTokens = actualUsage?.inputTokens ?? tokenEstimateInput;
            if (cachedTokens > 0 && totalInputTokens > 0) {
                advancedContext.cachedStableTokens = cachedTokens;
                advancedContext.cachedStableRatio = Math.min(cachedTokens / totalInputTokens, 1);
            }
        }

        // Post-execute: confirm or downgrade provider cache state using runtime truth.
        if (!bypassProviderReuse && (
            (provider === 'anthropic' && cacheAttempted)
            || (provider === 'google' && cacheDelimiterUsed)
            || (provider === 'openai' && advancedContext.reuseState !== 'idle')
        )) {
            if (execution.cacheUsed) {
                // Confirmed hit — safe to mark warm and surface cache coverage.
                advancedContext.reuseState = 'warm';
                // An implicit-cache hit (Gemini 4 Carbon) can cover only part of
                // the stable prefix: report the provider's cached count, not
                // the estimate of the whole prefix.
                const implicitReadTokens = provider === 'google' && !modelSupportsExplicitCache('google', modelSelection.model.id)
                    ? (actualUsage?.cacheReadInputTokens ?? 0) // SAFE: an absent counter means no cached read
                    : 0;
                if (implicitReadTokens > 0) {
                    const totalInput = advancedContext.totalInputTokens ?? tokenEstimateInput;
                    advancedContext.cachedStableTokens = implicitReadTokens;
                    advancedContext.cachedStableRatio = totalInput > 0 ? Math.min(implicitReadTokens / totalInput, 1) : 0;
                } else {
                    if (provider === 'google' && typeof cachedStableRatio === 'number') {
                        advancedContext.cachedStableRatio = cachedStableRatio;
                    }
                    if (provider === 'google' && typeof cachedStableTokens === 'number') {
                        advancedContext.cachedStableTokens = cachedStableTokens;
                    }
                }
                advancedContext.cacheStatus = execution.cacheStatus;
                if (typeof execution.cacheExpiresAt === 'number') {
                    advancedContext.cacheExpiresAt = execution.cacheExpiresAt;
                }
                setLastRunAdvanced(this.plugin, request.feature, advancedContext);
            } else if (execution.cacheStatus === 'created' || advancedContext.reuseState !== 'idle') {
                // Cache was attempted or predicted but did not hit.
                advancedContext.reuseState = 'eligible';
                if (provider === 'google') {
                    advancedContext.cachedStableRatio = undefined;
                    advancedContext.cachedStableTokens = undefined;
                }
                advancedContext.cacheStatus = execution.cacheStatus;
                if (typeof execution.cacheExpiresAt === 'number') {
                    advancedContext.cacheExpiresAt = execution.cacheExpiresAt;
                }
                setLastRunAdvanced(this.plugin, request.feature, advancedContext);
            }
        }

        const warnings = [...modelSelection.warnings];
        if (execution.aiReason === 'truncated') {
            warnings.push('Provider indicated truncation risk.');
        }

        if (execution.aiStatus !== 'success' || !execution.content) {
            const mappedError = mapProviderFailureToError({
                provider,
                error: execution.error,
                aiStatus: execution.aiStatus,
                aiReason: execution.aiReason
            });
            return withRunValidation(request, estimate, withRunTiming({
                content: execution.content,
                responseData: execution.responseData,
                provider,
                modelRequested: execution.aiModelRequested,
                modelResolved: execution.aiModelResolved,
                modelAlias: modelSelection.model.alias,
                aiStatus: execution.aiStatus,
                aiReason: execution.aiReason,
                warnings,
                reason: modelSelection.reason,
                requestPayload: execution.requestPayload,
                aiTransportLane: execution.aiTransportLane,
                error: mapErrorToUserMessage(mappedError),
                retryCount: execution.retryCount,
                sanitizationNotes: execution.sanitizationNotes,
                diagnostics: execution.diagnostics,
                advancedContext,
                citations: execution.citations
            }, providerCallStartedAt, providerCallReturnedAt), {
                bypassInMemoryCache,
                bypassProviderReuse
            });
        }

        if (request.returnType === 'json') {
            const validation = validateExecutionJson(provider, execution, execution.content, request.responseSchema);
            const validationNotes = validation.normalizationWarnings ?? [];
            if (!validation.ok) {
                let jsonRetryAttempts = 0;
                let failedRetry: ProviderExecutionResult | undefined;
                // A cloud request this large usually carries a whole manuscript:
                // sending it again costs as much as the first call. The run
                // fails instead, and the author decides whether to spend again.
                const requestInputTokens = advancedContext.totalInputTokens ?? tokenEstimateInput;
                const retryWouldResendLargeRequest = provider !== 'ollama'
                    && requestInputTokens > MAX_INPUT_TOKENS_FOR_AUTOMATIC_JSON_RETRY;
                if (retryWouldResendLargeRequest) {
                    warnings.push('Not asked again automatically: the request was too large to resend without asking.');
                }
                if (!request.singleAttempt && !retryWouldResendLargeRequest && caps.retryPolicy.retryMalformedJson && caps.retryPolicy.maxAttempts > 0) {
                    jsonRetryAttempts = 1;
                    // Mirror the original dispatch so the retry sees the same corpus
                    // and capability flags. Stripping evidenceDocuments here once
                    // produced silent hallucinations: the retry succeeded against
                    // a 6.5k-token prompt with no manuscript context, while the
                    // first call had been built on the full ~300k-token corpus.
                    let retry: ProviderExecutionResult;
                    try {
                        retry = await dispatch(caps.maxOutputTokens);
                    } catch (error) {
                        // Stopped during the retry: the first call was paid; log its usage.
                        stopIfInactive(execution);
                        throw error;
                    }
                    // A retry cut off by Stop comes back without usage: log the first, paid call instead.
                    stopIfInactive(extractTokenUsage(provider, retry.responseData) ? retry : execution);
                    providerCallReturnedAt = new Date();

                    // A terminal provider error must reach the batch guard even after malformed JSON.
                    if (retry.aiStatus !== 'success') failedRetry = retry;
                    if (retry.aiStatus === 'success' && retry.content) {
                        recordResolvedAlias(retry.aiModelRequested, retry.aiModelResolved);
                        const retryValidation = validateExecutionJson(provider, retry, retry.content, request.responseSchema);
                        const retryValidationNotes = retryValidation.normalizationWarnings ?? [];
                        if (retryValidation.ok) {
                            const acceptedRetryContent = retryValidation.normalizedRaw ?? retry.content;
                            const result = withRunValidation(request, estimate, withRunTiming({
                                content: acceptedRetryContent,
                                responseData: retry.responseData,
                                provider,
                                modelRequested: retry.aiModelRequested,
                                modelResolved: retry.aiModelResolved,
                                modelAlias: modelSelection.model.alias,
                                aiStatus: retry.aiStatus,
                                aiReason: retry.aiReason,
                                warnings: [...warnings, 'Initial JSON parse failed; retry succeeded.', ...retryValidationNotes],
                                reason: modelSelection.reason,
                                requestPayload: retry.requestPayload,
                                aiTransportLane: retry.aiTransportLane,
                                retryCount: (retry.retryCount ?? 0) + 1,
                                sanitizationNotes: [
                                    ...(retry.sanitizationNotes ?? []),
                                    ...retryValidationNotes
                                ],
                                diagnostics: retry.diagnostics,
                                advancedContext,
                                citations: retry.citations
                            }, providerCallStartedAt, providerCallReturnedAt), {
                                bypassInMemoryCache,
                                bypassProviderReuse
                            });
                            this.cache.set(cacheKey, result);
                            emitTelemetry(estimate.allowTelemetry, buildTelemetryEvent(request, result));
                            return result;
                        }
                    }
                }

                const parseError = validation.error ?? new MalformedJsonError('Invalid JSON response.', { provider });
                return withRunValidation(request, estimate, withRunTiming({
                    content: execution.content,
                    responseData: execution.responseData,
                    provider,
                    modelRequested: execution.aiModelRequested,
                    modelResolved: execution.aiModelResolved,
                    modelAlias: modelSelection.model.alias,
                    aiStatus: failedRetry?.aiStatus ?? 'rejected',
                    aiReason: failedRetry?.aiReason ?? 'invalid_response',
                    warnings: [...warnings, 'JSON validation failed.'],
                    reason: modelSelection.reason,
                    requestPayload: execution.requestPayload,
                    aiTransportLane: execution.aiTransportLane,
                    error: failedRetry?.error ?? mapErrorToUserMessage(parseError),
                    retryCount: (execution.retryCount ?? 0) + jsonRetryAttempts,
                    sanitizationNotes: execution.sanitizationNotes,
                    diagnostics: execution.diagnostics,
                    advancedContext,
                    citations: execution.citations
                }, providerCallStartedAt, providerCallReturnedAt), {
                    bypassInMemoryCache,
                    bypassProviderReuse
                });
            }

            if (validation.normalizedRaw) {
                execution.content = validation.normalizedRaw;
            }
            if (validationNotes.length) {
                execution.sanitizationNotes = [
                    ...(execution.sanitizationNotes ?? []),
                    ...validationNotes
                ];
                warnings.push(...validationNotes);
            }
        }

        const result = withRunValidation(request, estimate, withRunTiming({
            content: execution.content,
            responseData: execution.responseData,
            provider,
            modelRequested: execution.aiModelRequested,
            modelResolved: execution.aiModelResolved,
            modelAlias: modelSelection.model.alias,
            aiStatus: execution.aiStatus,
            aiReason: execution.aiReason,
            warnings,
            reason: modelSelection.reason,
            requestPayload: execution.requestPayload,
            aiTransportLane: execution.aiTransportLane,
            retryCount: execution.retryCount,
            sanitizationNotes: execution.sanitizationNotes,
            diagnostics: execution.diagnostics,
            advancedContext,
            citations: execution.citations
        }, providerCallStartedAt, providerCallReturnedAt), {
            bypassInMemoryCache,
            bypassProviderReuse
        });

        this.cache.set(cacheKey, result);
        emitTelemetry(estimate.allowTelemetry, buildTelemetryEvent(request, result));
        return result;
    }

    private async execute(
        provider: AIProvider,
        params: ProviderDispatchParams,
        returnType: 'text' | 'json',
        caps: ComputedCaps,
        modelConstraints?: { cacheVsCitationsExclusive?: boolean },
        onSend?: () => void
    ): Promise<ProviderExecutionResult> {
        params.requestControl?.assertActive();
        await this.limiter.waitForSlot(provider.id, caps.requestPerMinute, params.requestControl?.assertActive);
        params.requestControl?.assertActive();
        // Cloud adapters reject a missing key locally. Local models need no key.
        if (provider.id === 'ollama' || params.requestControl?.credential) onSend?.();
        // Central sanitization — authoritative enforcement point.
        // Provider adapters receive only sanitized params.
        const providerId = provider.id as AiProvider;
        const { params: sanitized, notes } = sanitizeDispatchParams(
            providerId, params, modelConstraints
        );
        let result: ProviderExecutionResult;
        if (returnType === 'json') {
            result = await provider.generateJson({
                requestControl: sanitized.requestControl,
                modelId: sanitized.modelId,
                systemPrompt: sanitized.systemPrompt ?? null,
                userPrompt: sanitized.userPrompt,
                promptCacheKey: sanitized.promptCacheKey,
                maxOutputTokens: sanitized.maxOutputTokens,
                temperature: sanitized.temperature,
                topP: sanitized.topP,
                jsonSchema: sanitized.jsonSchema || { type: 'object' },
                jsonStrict: sanitized.jsonStrict,
                thinkingBudgetTokens: sanitized.thinkingBudgetTokens,
                reasoningEffort: sanitized.reasoningEffort,
                citationsEnabled: sanitized.citationsEnabled,
                bypassProviderReuse: sanitized.bypassProviderReuse,
                evidenceDocuments: sanitized.evidenceDocuments
            });
        } else {
            result = await provider.generateText({
                requestControl: sanitized.requestControl,
                modelId: sanitized.modelId,
                systemPrompt: sanitized.systemPrompt ?? null,
                userPrompt: sanitized.userPrompt,
                promptCacheKey: sanitized.promptCacheKey,
                maxOutputTokens: sanitized.maxOutputTokens,
                temperature: sanitized.temperature,
                topP: sanitized.topP,
                thinkingBudgetTokens: sanitized.thinkingBudgetTokens,
                reasoningEffort: sanitized.reasoningEffort,
                citationsEnabled: sanitized.citationsEnabled,
                bypassProviderReuse: sanitized.bypassProviderReuse,
                evidenceDocuments: sanitized.evidenceDocuments
            });
        }

        // The post-call check (stopped, AI turned off, routing changed) is
        // run() 's: by now the call was paid for, and run() carries its usage
        // to the log in AiRunStoppedAfterPaidCallError.
        if (notes.length) {
            result.sanitizationNotes = [
                ...(result.sanitizationNotes || []),
                ...notes
            ];
        }
        return result;
    }
}

export function getAIClient(plugin: RadialTimelinePlugin): AIClient {
    const anyPlugin = plugin as unknown as { _aiClient?: AIClient };
    if (!anyPlugin._aiClient) {
        anyPlugin._aiClient = new AIClient(plugin);
    }
    return anyPlugin._aiClient;
}

export function disposeAIClient(plugin: RadialTimelinePlugin): void {
    const target = plugin as unknown as { _aiClient?: AIClient };
    target._aiClient?.dispose();
}

export function getLastAiAdvancedContext(
    plugin: RadialTimelinePlugin,
    feature: string
): AIRunAdvancedContext | null {
    const target = plugin as PluginWithAiDebug;
    return target._aiLastRunAdvancedByFeature?.[feature] ?? null;
}
