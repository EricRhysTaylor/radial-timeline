import type RadialTimelinePlugin from '../../main';
import { callGeminiApi } from '../../api/geminiApi';
import { getOrCreateGeminiCache } from '../../api/geminiCacheManager';
import { classifyProviderError } from '../../api/providerErrors';
import { extractTokenUsage, withGeminiBilledCacheWrite } from '../usage/providerUsage';
import { getActivePricingTable, resolveProviderModelPricing } from '../cost/providerPricing';
import { getCredential } from '../credentials/credentials';
import { splitAtCacheBreak } from '../prompts/composeEnvelope';
import { modelSupportsCacheWriteOptOut, modelSupportsExplicitCache } from '../registry/modelRequestProfiles';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { normalizeGeminiCacheTtlSeconds } from '../settings/cacheWindows';
import { validateAiSettings } from '../settings/validateAiSettings';
import type { AIProvider, Capability, GenerateJsonRequest, GenerateTextRequest, ProviderExecutionResult } from '../types';

const CAPS: Capability[] = ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap', 'streaming'];

/**
 * The shortest prompt Gemini 4 caches implicitly (Google's caching guide,
 * read 2026-12-10). A shorter prompt is never written to the cache, so it is
 * never billed as a write.
 */
export const GEMINI_IMPLICIT_CACHE_MIN_TOKENS = 4096;

export class GoogleProvider implements AIProvider {
    id = 'google' as const;

    constructor(private plugin: RadialTimelinePlugin) {}

    supports(capability: Capability): boolean {
        return CAPS.includes(capability);
    }

    /**
     * Derive the Gemini cache provenance for this call.
     *
     * Key distinction (the doctrine): Gemini's `cachedContentTokenCount`
     * is a BILLING fact, not a provenance fact. Whenever `cachedContent: …`
     * is supplied, Gemini reports `cachedContentTokenCount > 0` — even
     * when the resource was created in THIS very call. So response usage
     * alone cannot distinguish:
     *   - "this call reused a prior cache" (true hit), vs
     *   - "this call created the cache and was billed at the cached
     *     rate for the prefix" (creation + armed for next call).
     *
     * The cache manager is the only source that knows which happened —
     * it tells us via `clientCacheStatus`:
     *   - `'hit'`   → an existing in-memory entry was still valid; reuse.
     *   - `'created'` → no valid entry; we just primed a new resource.
     *
     * Trust `clientCacheStatus` first. Only fall back to response-only
     * derivation in the unreachable case where a `cachedContentName` was
     * supplied without a status (defensive — current call sites always
     * set both together).
     */
    private deriveCacheResult(
        responseData: unknown,
        cachedContentName: string | undefined,
        clientCacheStatus: ProviderExecutionResult['cacheStatus'],
        implicitCache: boolean
    ): Pick<ProviderExecutionResult, 'cacheUsed' | 'cacheStatus'> {
        if (implicitCache) {
            // Implicit-only models (Gemini 4 Carbon): RT created nothing, so
            // a reported cachedContentTokenCount IS provider proof of reuse
            // of an earlier request's prefix.
            const read = extractTokenUsage('google', responseData)?.cacheReadInputTokens ?? 0; // SAFE: an absent counter means no cached read
            return read > 0 ? { cacheUsed: true, cacheStatus: 'hit' } : { cacheUsed: false };
        }
        if (!cachedContentName) return {};
        if (clientCacheStatus === 'hit') {
            // True reuse: a prior valid resource was found and reused.
            // `cacheUsed: true` marks the run as warm downstream.
            return { cacheUsed: true, cacheStatus: 'hit' };
        }
        if (clientCacheStatus === 'created') {
            // Cache was primed for this call. The prefix was billed at
            // the cached rate, but no prior resource was reused — this
            // is NOT a hit. `cacheUsed: false` keeps reuseState at
            // 'eligible' (cache armed for next run) rather than 'warm'
            // (which would imply reuse already happened).
            return { cacheUsed: false, cacheStatus: 'created' };
        }
        // Unreachable defensive: cachedContentName was set but no
        // status. Treat as creation (the safer claim — does not
        // fabricate reuse).
        const usage = extractTokenUsage('google', responseData);
        void (usage?.cacheReadInputTokens); // intentionally unused — we no longer infer hit from usage
        return { cacheUsed: false, cacheStatus: 'created' };
    }

    private buildCacheSetupFailure(
        req: GenerateTextRequest,
        ttlSeconds: number,
        stableText: string,
        error: unknown
    ): ProviderExecutionResult {
        const message = error instanceof Error ? error.message : String(error);
        return {
            success: false,
            content: null,
            responseData: {
                error: {
                    message,
                    type: 'cache_setup_error'
                }
            },
            diagnostics: {
                cacheSetupFailed: true,
                cacheSetupMode: 'cached_content',
                stableTextChars: stableText.length,
                ttlSeconds
            },
            aiStatus: 'rejected',
            aiReason: 'cache_setup_failed',
            aiProvider: 'google',
            aiModelRequested: req.modelId,
            aiModelResolved: req.modelId,
            error: `Gemini cached content setup failed before dispatch: ${message}`
        };
    }

    /**
     * True while the model's price row has a cache-write rate in force
     * (Gemini 4: from 2027-01-12, see pricing.json `scheduled`). The one test
     * for both sending the opt-out and counting a billed write, so requests
     * and cost lines change at the same moment and not before.
     */
    private cacheWritesAreBilled(modelId: string, inputTokens: number): boolean {
        // Price rows are keyed by the bare id, as callGeminiApi sends it.
        const pricedModelId = modelId.startsWith('models/') ? modelId.slice(7) : modelId;
        // A model with no price row has no rate to read.
        if (!getActivePricingTable().google?.[pricedModelId]) return false;
        return typeof resolveProviderModelPricing('google', pricedModelId, inputTokens).cacheWritePer1M === 'number';
    }

    /**
     * What this call was billed for writing to Gemini's implicit cache, added
     * to the response so every cost line counts it. Gemini reports no write
     * count, so the adapter works it out, and only when all of these hold:
     *   - the request left cache writes on (no cacheControl OFF, no
     *     cachedContents resource);
     *   - the prompt is long enough to be cached at all;
     *   - the model's price row has a cache-write rate in force right now
     *     (Gemini 4: from 2027-01-12, see pricing.json `scheduled`).
     * Google bills every token it writes, and a cached read is not written
     * again, so the write is the prompt less what was read from the cache.
     * A prompt under the cache minimum, or one read whole from the cache,
     * wrote nothing, and that zero is recorded too: Gemini leaves
     * `cachedContentTokenCount` out of a reply that read nothing (live check,
     * 2026-12-10), so without it such a pass carries no cache counter at all,
     * and a multi-pass Inquiry run then drops the write count of its other
     * passes (InquiryRunnerService.finalizeUsageAccumulator).
     * Decided when the call is made: a run from before the date keeps its
     * plain input price however late its cost is shown.
     */
    private recordBilledCacheWrite(modelId: string, responseData: unknown, cacheWritesOn: boolean): unknown {
        if (!cacheWritesOn) return responseData;
        const usage = extractTokenUsage('google', responseData);
        const inputTokens = usage?.inputTokens;
        if (typeof inputTokens !== 'number') return responseData;
        if (!this.cacheWritesAreBilled(modelId, inputTokens)) return responseData;
        const readTokens = usage?.cacheReadInputTokens ?? 0; // SAFE: an absent counter means no cached read
        const writtenTokens = inputTokens < GEMINI_IMPLICIT_CACHE_MIN_TOKENS
            ? 0
            : Math.max(0, inputTokens - readTokens);
        return withGeminiBilledCacheWrite(responseData, writtenTokens);
    }

    /**
     * Split the composed prompt at the cache break and, when caching applies,
     * get or create the Gemini cached-content resource for the stable prefix.
     * The delimiter never reaches the model: an uncached call (citations on,
     * prefix below the model's cache minimum) sends stable + volatile joined.
     *
     * `disableCacheWrite` is set for a prompt nothing will repeat (no cache
     * break, or the caller bypassed reuse) on a model that accepts the
     * opt-out, once the write is billed (Gemini 4: 1.25× input from
     * 2027-01-12): it would be paid for and never read back. While writes
     * are free the request goes out as it always has.
     */
    private async prepareCachedPrompt(
        req: GenerateTextRequest,
        apiKey: string,
        ttlSetting: number | undefined
    ): Promise<
        | { userPrompt: string; cachedContentName?: string; cacheStatus?: ProviderExecutionResult['cacheStatus']; cacheExpiresAt?: number; implicitCache?: boolean; disableCacheWrite?: boolean }
        | { failure: ProviderExecutionResult }
    > {
        const oneOff = modelSupportsCacheWriteOptOut('google', req.modelId) && this.cacheWritesAreBilled(req.modelId, 0)
            ? { disableCacheWrite: true }
            : {};
        const split = splitAtCacheBreak(req.userPrompt);
        if (!split) return { userPrompt: req.userPrompt, ...oneOff };
        const uncachedPrompt = split.volatile ? `${split.stable}\n\n${split.volatile}` : split.stable;
        if (req.citationsEnabled || req.bypassProviderReuse || !split.stable) {
            return { userPrompt: uncachedPrompt, ...oneOff };
        }
        // No cachedContents on this model: the stable prefix leads the
        // prompt, so the provider's implicit cache can match it across runs.
        if (!modelSupportsExplicitCache('google', req.modelId)) {
            return { userPrompt: uncachedPrompt, implicitCache: true };
        }
        const ttlSeconds = normalizeGeminiCacheTtlSeconds(ttlSetting);
        try {
            const cache = await getOrCreateGeminiCache(
                apiKey,
                req.modelId,
                split.stable,
                req.systemPrompt ?? undefined,
                ttlSeconds,
                req.requestControl
            );
            if (!cache) return { userPrompt: uncachedPrompt };
            return {
                userPrompt: split.volatile,
                cachedContentName: cache.cacheName,
                cacheStatus: cache.status,
                cacheExpiresAt: cache.expiresAt
            };
        } catch (error) {
            return { failure: this.buildCacheSetupFailure(req, ttlSeconds, split.stable, error) };
        }
    }

    async generateText(req: GenerateTextRequest): Promise<ProviderExecutionResult> {
        req.requestControl?.assertActive();
        const apiKey = await getCredential(this.plugin, 'google', req.requestControl?.credential);
        const aiSettings = validateAiSettings(this.plugin.settings.aiSettings ?? buildDefaultAiSettings()).value;
        const prepared = await this.prepareCachedPrompt(req, apiKey, aiSettings.cacheWindows?.googleTtlSeconds);
        if ('failure' in prepared) return prepared.failure;
        const { userPrompt, cachedContentName, cacheStatus, cacheExpiresAt, implicitCache, disableCacheWrite } = prepared;
        const result = await callGeminiApi(
            apiKey,
            req.modelId,
            req.systemPrompt ?? null,
            userPrompt,
            req.maxOutputTokens ?? 4000,
            req.temperature,
            undefined,
            cachedContentName,
            req.topP,
            req.citationsEnabled,
            true,
            req.requestControl,
            disableCacheWrite
        );
        const classification = classifyProviderError(result);
        const cacheResult = this.deriveCacheResult(result.responseData, cachedContentName, cacheStatus, implicitCache === true);
        const responseData = this.recordBilledCacheWrite(req.modelId, result.responseData, !disableCacheWrite && !cachedContentName);
        return {
            success: result.success,
            content: result.content,
            responseData,
            retryCount: result.retryCount,
            requestPayload: result.requestPayload,
            diagnostics: { httpStatus: result.status, requestId: result.requestId },
            aiStatus: result.success ? 'success' : classification.aiStatus,
            aiReason: result.success ? undefined : classification.aiReason,
            aiProvider: 'google',
            aiModelRequested: req.modelId,
            aiModelResolved: req.modelId,
            error: result.error,
            citations: result.citations,
            ...cacheResult,
            ...(cacheExpiresAt !== undefined ? { cacheExpiresAt } : {})
        };
    }

    async generateJson(req: GenerateJsonRequest): Promise<ProviderExecutionResult> {
        req.requestControl?.assertActive();
        const apiKey = await getCredential(this.plugin, 'google', req.requestControl?.credential);
        const aiSettings = validateAiSettings(this.plugin.settings.aiSettings ?? buildDefaultAiSettings()).value;
        const prepared = await this.prepareCachedPrompt(req, apiKey, aiSettings.cacheWindows?.googleTtlSeconds);
        if ('failure' in prepared) return prepared.failure;
        const { userPrompt, cachedContentName, cacheStatus, cacheExpiresAt, implicitCache, disableCacheWrite } = prepared;
        const result = await callGeminiApi(
            apiKey,
            req.modelId,
            req.systemPrompt ?? null,
            userPrompt,
            req.maxOutputTokens ?? 4000,
            req.temperature,
            req.jsonSchema,
            cachedContentName,
            req.topP,
            req.citationsEnabled,
            true,
            req.requestControl,
            disableCacheWrite
        );
        const classification = classifyProviderError(result);
        const cacheResult = this.deriveCacheResult(result.responseData, cachedContentName, cacheStatus, implicitCache === true);
        const responseData = this.recordBilledCacheWrite(req.modelId, result.responseData, !disableCacheWrite && !cachedContentName);
        return {
            success: result.success,
            content: result.content,
            responseData,
            retryCount: result.retryCount,
            requestPayload: result.requestPayload,
            diagnostics: { httpStatus: result.status, requestId: result.requestId },
            aiStatus: result.success ? 'success' : classification.aiStatus,
            aiReason: result.success ? undefined : classification.aiReason,
            aiProvider: 'google',
            aiModelRequested: req.modelId,
            aiModelResolved: req.modelId,
            error: result.error,
            citations: result.citations,
            ...cacheResult,
            ...(cacheExpiresAt !== undefined ? { cacheExpiresAt } : {})
        };
    }
}
