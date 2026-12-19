import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/geminiApi', () => ({
    callGeminiApi: vi.fn()
}));

vi.mock('../../api/geminiCacheManager', () => ({
    getOrCreateGeminiCache: vi.fn()
}));

vi.mock('../credentials/credentials', () => ({
    getCredential: vi.fn().mockResolvedValue('test-key')
}));

vi.mock('../settings/aiSettings', () => ({
    buildDefaultAiSettings: vi.fn(() => ({
        cacheWindows: {
            googleTtlSeconds: 900
        }
    }))
}));

vi.mock('../settings/validateAiSettings', () => ({
    validateAiSettings: vi.fn(() => ({
        value: {
            cacheWindows: {
                googleTtlSeconds: 900
            }
        }
    }))
}));

import { callGeminiApi } from '../../api/geminiApi';
import { getOrCreateGeminiCache } from '../../api/geminiCacheManager';
import { CACHE_BREAK_DELIMITER } from '../prompts/composeEnvelope';
import { mergeRemotePricing, resetPricingToBuiltin } from '../cost/providerPricing';
import { ProviderTransportError } from '../../api/providerTransport';
import { costOfCall } from '../activity/aiSpend';
import { GoogleProvider } from './googleProvider';

// Google bills a Gemini 4 implicit cache write from 2027-01-12. The adapter
// switches the cache off from midnight UTC that day (pricing.json).
const LAST_FREE_SECOND = new Date('2027-01-11T23:59:59Z');
const FIRST_PAID_INSTANT = new Date('2027-01-12T00:00:00Z');

describe('GoogleProvider', () => {
    beforeEach(() => {
        vi.mocked(callGeminiApi).mockReset();
        vi.mocked(getOrCreateGeminiCache).mockReset();
        // Only the clock is faked: the adapter awaits real promises.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(LAST_FREE_SECOND);
    });
    afterEach(() => {
        vi.useRealTimers();
        resetPricingToBuiltin();
    });

    it('fails before dispatch when cached-content setup fails', async () => {
        vi.mocked(getOrCreateGeminiCache).mockRejectedValue(new Error('cache service unavailable'));

        const provider = new GoogleProvider({ settings: {} } as never);
        const result = await provider.generateText({
            modelId: 'gemini-3.8-flash',
            systemPrompt: 'You are precise.',
            userPrompt: `Stable prefix ${'x'.repeat(140000)}${CACHE_BREAK_DELIMITER}Volatile question`,
            citationsEnabled: false
        });

        expect(result.success).toBe(false);
        expect(result.aiStatus).toBe('rejected');
        expect(result.aiReason).toBe('cache_setup_failed');
        expect(result.error).toContain('Gemini cached content setup failed before dispatch');
        expect(result.diagnostics).toEqual(expect.objectContaining({
            cacheSetupFailed: true,
            cacheSetupMode: 'cached_content'
        }));
        expect(callGeminiApi).not.toHaveBeenCalled();
    });

    it('keeps the provider\'s refusal of a cache request, so the AI activity panel counts the call as free', async () => {
        const request = { modelId: 'gemini-3.8-flash', systemPrompt: 'You are precise.', userPrompt: `Stable prefix ${'x'.repeat(140000)}${CACHE_BREAK_DELIMITER}Volatile question` };
        const reached = { ended: 1, connected: 1 };
        const provider = new GoogleProvider({ settings: {} } as never);

        // Rate limited: the provider turned the cache request away.
        vi.mocked(getOrCreateGeminiCache).mockRejectedValue(new ProviderTransportError('Resource has been exhausted', 429));
        const refused = await provider.generateText(request);
        expect(refused.aiReason).toBe('cache_setup_failed');
        expect(costOfCall('google', refused, reached)).toEqual({ kind: 'refused' });

        // Cut off with no answer: the cache may have been made and charged.
        vi.mocked(getOrCreateGeminiCache).mockRejectedValue(new ProviderTransportError('Provider response connection ended before completion.'));
        expect(costOfCall('google', await provider.generateText(request), reached)).toEqual({ kind: 'unknown' });
        expect(callGeminiApi).not.toHaveBeenCalled();
    });

    // ── Cache provenance: trust clientCacheStatus, not response heuristic ──
    //
    // The original bug: deriveCacheResult returned `cacheStatus: 'hit'`
    // whenever response.usageMetadata.cachedContentTokenCount > 0. But
    // Gemini reports cachedContentTokenCount on EVERY call that supplies
    // `cachedContent: …`, including the first call when the resource was
    // created in that same call. The cache manager is the only source
    // that knows create-vs-hit. These tests pin that.

    const buildPrompt = () => `Stable prefix ${'x'.repeat(140_000)}${CACHE_BREAK_DELIMITER}Volatile question`;

    const cachedResponse = (cachedContentTokenCount: number) => ({
        success: true,
        content: '{}',
        responseData: {
            usageMetadata: {
                promptTokenCount: 140_000,
                cachedContentTokenCount,
                candidatesTokenCount: 200,
                totalTokenCount: 140_200
            }
        }
    });

    it('REGRESSION: Gemini first call (cache created) reports cacheStatus="created", NOT "hit", even though cachedContentTokenCount > 0', async () => {
        vi.mocked(getOrCreateGeminiCache).mockResolvedValue({
            cacheName: 'cachedContents/abc123',
            status: 'created',
            expiresAt: Date.now() + 900_000
        });
        // Gemini reports cachedContentTokenCount > 0 on a creation call
        // (the freshly-created resource is billed at the cached rate).
        // The legacy bug treated this as a reuse.
        vi.mocked(callGeminiApi).mockResolvedValue(cachedResponse(135_825) as never);

        const provider = new GoogleProvider({ settings: {} } as never);
        const result = await provider.generateText({
            modelId: 'gemini-3.5-flash',
            systemPrompt: 'You are precise.',
            userPrompt: buildPrompt(),
            citationsEnabled: false
        });

        expect(result.cacheStatus).toBe('created');
        // cacheUsed=false keeps reuseState='eligible' downstream rather
        // than incorrectly promoting to 'warm'.
        expect(result.cacheUsed).toBe(false);
    });

    it('Gemini later call (cache hit) reports cacheStatus="hit" + cacheUsed=true', async () => {
        vi.mocked(getOrCreateGeminiCache).mockResolvedValue({
            cacheName: 'cachedContents/abc123',
            status: 'hit',
            expiresAt: Date.now() + 600_000
        });
        vi.mocked(callGeminiApi).mockResolvedValue(cachedResponse(135_825) as never);

        const provider = new GoogleProvider({ settings: {} } as never);
        const result = await provider.generateText({
            modelId: 'gemini-3.5-flash',
            systemPrompt: 'You are precise.',
            userPrompt: buildPrompt(),
            citationsEnabled: false
        });

        expect(result.cacheStatus).toBe('hit');
        expect(result.cacheUsed).toBe(true);
    });

    it('Gemini call without cached prefix (no cachedContentName) reports no cache status', async () => {
        // Short prompt — falls below the chars threshold so the cache
        // manager returns null (no cache attempted).
        vi.mocked(getOrCreateGeminiCache).mockResolvedValue(null);
        vi.mocked(callGeminiApi).mockResolvedValue({
            success: true,
            content: '{}',
            responseData: {
                usageMetadata: {
                    promptTokenCount: 500,
                    candidatesTokenCount: 200,
                    totalTokenCount: 700
                }
            }
        } as never);

        const provider = new GoogleProvider({ settings: {} } as never);
        const result = await provider.generateText({
            modelId: 'gemini-3.5-flash',
            systemPrompt: 'You are precise.',
            userPrompt: `Short prompt${CACHE_BREAK_DELIMITER}Volatile question`,
            citationsEnabled: false
        });

        expect(result.cacheStatus).toBeUndefined();
        expect(result.cacheUsed).toBeUndefined();
    });

    it('REGRESSION: even a 100% cached-token response on first call does not promote to "hit"', async () => {
        // Extreme case: 100% of the prompt is cached (large stable prefix,
        // tiny volatile question). The legacy bug would still report this
        // as "hit". The fix must rely on clientCacheStatus.
        vi.mocked(getOrCreateGeminiCache).mockResolvedValue({
            cacheName: 'cachedContents/xyz',
            status: 'created',
            expiresAt: Date.now() + 900_000
        });
        vi.mocked(callGeminiApi).mockResolvedValue(cachedResponse(139_999) as never);

        const provider = new GoogleProvider({ settings: {} } as never);
        const result = await provider.generateText({
            modelId: 'gemini-3.5-flash',
            systemPrompt: 'You are precise.',
            userPrompt: buildPrompt(),
            citationsEnabled: false
        });

        expect(result.cacheStatus).toBe('created');
        expect(result.cacheUsed).toBe(false);
    });

    // ── Implicit-only caching (Gemini 4 Carbon) ──
    //
    // Carbon does not accept cachedContents. RT must skip the cache manager,
    // send the full prompt with the stable prefix first (so the provider's
    // implicit cache can match it), and treat cachedContentTokenCount > 0 as
    // provider proof of a reused prefix. The clock is before 2027-01-12
    // (beforeEach), while the implicit cache is still on.

    it('Gemini 4 Carbon skips cachedContents, sends stable-first prompt, and reports an implicit hit', async () => {
        vi.mocked(callGeminiApi).mockResolvedValue(cachedResponse(135_825) as never);

        const stable = `Stable prefix ${'x'.repeat(140_000)}`;
        const provider = new GoogleProvider({ settings: {} } as never);
        const result = await provider.generateText({
            modelId: 'gemini-4-carbon',
            systemPrompt: 'You are precise.',
            userPrompt: `${stable}${CACHE_BREAK_DELIMITER}Volatile question`,
            citationsEnabled: false
        });

        expect(getOrCreateGeminiCache).not.toHaveBeenCalled();
        expect(callGeminiApi).toHaveBeenCalledTimes(1);
        const args = vi.mocked(callGeminiApi).mock.calls[0];
        expect(args[1]).toBe('gemini-4-carbon');
        expect(args[3]).toBe(`${stable}\n\nVolatile question`);
        expect(args[3].startsWith(stable)).toBe(true);
        // No cachedContent resource is referenced.
        expect(args[7]).toBeUndefined();
        expect(result.cacheUsed).toBe(true);
        expect(result.cacheStatus).toBe('hit');
    });

    it('Gemini 4 Carbon reports no cache use when the response carries no cached tokens', async () => {
        const provider = new GoogleProvider({ settings: {} } as never);
        for (const usageMetadata of [
            { promptTokenCount: 140_000, cachedContentTokenCount: 0, candidatesTokenCount: 200, totalTokenCount: 140_200 },
            { promptTokenCount: 140_000, candidatesTokenCount: 200, totalTokenCount: 140_200 }
        ]) {
            vi.mocked(callGeminiApi).mockReset();
            vi.mocked(callGeminiApi).mockResolvedValue({
                success: true,
                content: '{}',
                responseData: { usageMetadata }
            } as never);

            const result = await provider.generateText({
                modelId: 'gemini-4-carbon',
                systemPrompt: 'You are precise.',
                userPrompt: buildPrompt(),
                citationsEnabled: false
            });

            expect(getOrCreateGeminiCache).not.toHaveBeenCalled();
            expect(vi.mocked(callGeminiApi).mock.calls[0][7]).toBeUndefined();
            expect(result.cacheUsed).toBe(false);
            expect(result.cacheStatus).toBeUndefined();
        }
    });

    // ── Gemini 4 cache off (from 2027-01-12) ──
    //
    // From that date Google bills a write to the implicit cache at 1.25×
    // input. A request may carry cacheControl: { mode: 'OFF' } so nothing is
    // written. The adapter sends it on EVERY Gemini 4 request from the date
    // (Eric, 2026-12-10), whether or not the prompt has a cache break: Pulse,
    // summaries, Runtime, timeline audit, import, Omnibus, Gossamer and
    // Inquiry questions alike. Index 12 is callGeminiApi's disableCacheWrite.

    describe('Gemini 4 cache switched off from 2027-01-12', () => {
        const GEMINI_4 = ['gemini-4-carbon', 'gemini-4-hydrogen'];
        const oneScene = `One scene ${'x'.repeat(40_000)}`;
        const plain = {
            success: true,
            content: '{}',
            responseData: { usageMetadata: { promptTokenCount: 140_000, candidatesTokenCount: 200, totalTokenCount: 140_200 } }
        };

        // Every shape of request the plugin sends: with and without a cache
        // break, text and JSON, reuse bypassed (the combined Omnibus call).
        const sendEveryShape = async (modelId: string) => {
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateText({ modelId, systemPrompt: 'You are precise.', userPrompt: oneScene });
            await provider.generateJson({ modelId, systemPrompt: 'You are precise.', userPrompt: oneScene, jsonSchema: { type: 'object' } });
            await provider.generateText({ modelId, systemPrompt: 'You are precise.', userPrompt: buildPrompt() });
            await provider.generateJson({ modelId, systemPrompt: 'You are precise.', userPrompt: buildPrompt(), jsonSchema: { type: 'object' } });
            await provider.generateJson({ modelId, systemPrompt: 'You are precise.', userPrompt: buildPrompt(), jsonSchema: { type: 'object' }, bypassProviderReuse: true });
            const calls = vi.mocked(callGeminiApi).mock.calls;
            expect(calls).toHaveLength(5);
            return calls;
        };

        it.each(GEMINI_4)('%s: sends every request unchanged until the date, while writes are free', async modelId => {
            vi.setSystemTime(LAST_FREE_SECOND);
            for (const call of await sendEveryShape(modelId)) {
                expect(call[12]).toBeUndefined();
            }
        });

        it.each(GEMINI_4)('%s: sends the cache off on every request from the date', async modelId => {
            vi.setSystemTime(FIRST_PAID_INSTANT);
            for (const call of await sendEveryShape(modelId)) {
                expect(call[12]).toBe(true);
                // No cachedContent resource, and the delimiter never reaches the model.
                expect(call[7]).toBeUndefined();
                expect(call[3]).not.toContain(CACHE_BREAK_DELIMITER);
            }
            expect(getOrCreateGeminiCache).not.toHaveBeenCalled();
        });

        it('sends the same prompt text with the cache off as with it on', async () => {
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const stable = `Stable prefix ${'x'.repeat(140_000)}`;
            const provider = new GoogleProvider({ settings: {} } as never);
            const request = { modelId: 'gemini-4-carbon', systemPrompt: 'You are precise.', userPrompt: `${stable}${CACHE_BREAK_DELIMITER}Volatile question` };
            vi.setSystemTime(LAST_FREE_SECOND);
            await provider.generateText(request);
            vi.setSystemTime(FIRST_PAID_INSTANT);
            const result = await provider.generateText(request);
            const [before, after] = vi.mocked(callGeminiApi).mock.calls;
            expect(after[3]).toBe(`${stable}\n\nVolatile question`);
            expect(after[3]).toBe(before[3]);
            // A run that read nothing reports what it reports today.
            expect(result.cacheUsed).toBe(false);
            expect(result.cacheStatus).toBeUndefined();
            // The response reaches the cost lines as the provider sent it.
            expect(result.responseData).toBe(plain.responseData);
        });

        it('accepts the models/ form of the id', async () => {
            vi.setSystemTime(FIRST_PAID_INSTANT);
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateText({ modelId: 'models/gemini-4-carbon', systemPrompt: null, userPrompt: buildPrompt() });
            expect(vi.mocked(callGeminiApi).mock.calls[0][12]).toBe(true);
        });

        it('never sends the setting to a model that does not declare it', async () => {
            // The API answers an unknown field with HTTP 400.
            vi.setSystemTime(FIRST_PAID_INSTANT);
            vi.mocked(getOrCreateGeminiCache).mockResolvedValue(null);
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateText({ modelId: 'gemini-3.5-flash', systemPrompt: null, userPrompt: 'No cache break here' });
            await provider.generateText({ modelId: 'gemini-3.5-flash', systemPrompt: null, userPrompt: buildPrompt(), bypassProviderReuse: true });
            await provider.generateText({ modelId: 'gemini-3.5-flash', systemPrompt: null, userPrompt: buildPrompt() });
            const calls = vi.mocked(callGeminiApi).mock.calls;
            expect(calls).toHaveLength(3);
            for (const call of calls) {
                expect(call[12]).toBeUndefined();
            }
        });

        it('goes back to today\'s request when the live price table calls the change off', async () => {
            vi.setSystemTime(FIRST_PAID_INSTANT);
            mergeRemotePricing({ google: { 'gemini-4-carbon': { inputPer1M: 4, outputPer1M: 20, cacheReadPer1M: 0.2, scheduled: [] } } }, 'remote');
            for (const call of await sendEveryShape('gemini-4-carbon')) {
                expect(call[12]).toBeUndefined();
            }
            // Hydrogen's row was not touched, so its cache stays off.
            vi.mocked(callGeminiApi).mockReset();
            for (const call of await sendEveryShape('gemini-4-hydrogen')) {
                expect(call[12]).toBe(true);
            }
        });
    });
});
