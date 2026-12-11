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
import { extractTokenUsage } from '../usage/providerUsage';
import { GoogleProvider } from './googleProvider';

describe('GoogleProvider', () => {
    beforeEach(() => {
        vi.mocked(callGeminiApi).mockReset();
        vi.mocked(getOrCreateGeminiCache).mockReset();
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
    // provider proof of a reused prefix.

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

    // ── Gemini 4 cache writes (paid from 2027-01-12, 1.25× input) ──
    //
    // A request may carry cacheControl: { mode: 'OFF' } so nothing is written.
    // The adapter sends it only on a prompt nothing will repeat: no cache
    // break (Pulse, summaries, runtime, timeline audit, import) or a caller
    // that bypassed reuse (combined Omnibus). A prompt with a reusable prefix
    // (Gossamer, an Inquiry question) keeps writes on, so a follow-up can read
    // it at the 95% discount. Index 12 is callGeminiApi's disableCacheWrite.

    describe('cache writes off on one-off requests', () => {
        const usageResponse = (usageMetadata: Record<string, number>) => ({
            success: true,
            content: '{}',
            responseData: { usageMetadata }
        });
        const plain = usageResponse({ promptTokenCount: 12_000, candidatesTokenCount: 200, totalTokenCount: 12_200 });

        // The setting goes out only once Google bills the write.
        beforeEach(() => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2027-01-12T08:00:00Z'));
        });
        afterEach(() => vi.useRealTimers());

        it.each(['gemini-4-carbon', 'gemini-4-hydrogen'])('%s: sends requests unchanged before 2027-01-12, while writes are free', async modelId => {
            vi.setSystemTime(new Date('2027-01-11T12:00:00Z'));
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateText({ modelId, systemPrompt: null, userPrompt: `One scene ${'x'.repeat(40_000)}` });
            await provider.generateText({ modelId, systemPrompt: null, userPrompt: buildPrompt(), bypassProviderReuse: true });
            const calls = vi.mocked(callGeminiApi).mock.calls;
            expect(calls).toHaveLength(2);
            expect(calls[0][12]).toBeUndefined();
            expect(calls[1][12]).toBeUndefined();
        });

        it.each(['gemini-4-carbon', 'gemini-4-hydrogen'])('%s: sends cache writes off when the prompt has no cache break', async modelId => {
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateJson({
                modelId,
                systemPrompt: 'You are precise.',
                userPrompt: `One scene ${'x'.repeat(40_000)}`,
                jsonSchema: { type: 'object' }
            });
            await provider.generateText({
                modelId,
                systemPrompt: 'You are precise.',
                userPrompt: `One scene ${'x'.repeat(40_000)}`
            });
            const calls = vi.mocked(callGeminiApi).mock.calls;
            expect(calls).toHaveLength(2);
            expect(calls[0][12]).toBe(true);
            expect(calls[1][12]).toBe(true);
        });

        it.each(['gemini-4-carbon', 'gemini-4-hydrogen'])('%s: sends cache writes off when the caller bypasses reuse (combined Omnibus)', async modelId => {
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateJson({
                modelId,
                systemPrompt: 'You are precise.',
                userPrompt: buildPrompt(),
                jsonSchema: { type: 'object' },
                bypassProviderReuse: true
            });
            const args = vi.mocked(callGeminiApi).mock.calls[0];
            expect(args[12]).toBe(true);
            // The delimiter never reaches the model.
            expect(args[3]).not.toContain(CACHE_BREAK_DELIMITER);
        });

        it.each(['gemini-4-carbon', 'gemini-4-hydrogen'])('%s: leaves cache writes on when the prompt has a reusable prefix', async modelId => {
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateJson({
                modelId,
                systemPrompt: 'You are precise.',
                userPrompt: buildPrompt(),
                jsonSchema: { type: 'object' }
            });
            await provider.generateText({
                modelId,
                systemPrompt: 'You are precise.',
                userPrompt: buildPrompt()
            });
            const calls = vi.mocked(callGeminiApi).mock.calls;
            expect(calls[0][12]).toBeUndefined();
            expect(calls[1][12]).toBeUndefined();
        });

        it('never sends the setting to a model that does not declare it', async () => {
            // The API answers an unknown field with HTTP 400.
            vi.mocked(getOrCreateGeminiCache).mockResolvedValue(null);
            vi.mocked(callGeminiApi).mockResolvedValue(plain as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            await provider.generateText({ modelId: 'gemini-3.5-flash', systemPrompt: null, userPrompt: 'No cache break here' });
            await provider.generateText({ modelId: 'gemini-3.5-flash', systemPrompt: null, userPrompt: buildPrompt(), bypassProviderReuse: true });
            await provider.generateText({ modelId: 'gemini-3.5-flash', systemPrompt: null, userPrompt: buildPrompt() });
            for (const call of vi.mocked(callGeminiApi).mock.calls) {
                expect(call[12]).toBeUndefined();
            }
        });
    });

    // Gemini's usageMetadata has no cache-write count, so the adapter records
    // what the call was billed for writing. Every cost line reads it through
    // extractTokenUsage (cacheCreationInputTokens).

    describe('billed cache writes', () => {
        const DAY_BEFORE = new Date('2027-01-11T12:00:00Z');
        const FIRST_PAID_INSTANT = new Date('2027-01-12T08:00:00Z');

        afterEach(() => vi.useRealTimers());

        const run = async (
            modelId: string,
            userPrompt: string,
            usageMetadata: Record<string, number>,
            extra: { bypassProviderReuse?: boolean } = {}
        ) => {
            vi.mocked(callGeminiApi).mockReset();
            vi.mocked(callGeminiApi).mockResolvedValue({ success: true, content: '{}', responseData: { usageMetadata } } as never);
            const provider = new GoogleProvider({ settings: {} } as never);
            const result = await provider.generateJson({
                modelId,
                systemPrompt: 'You are precise.',
                userPrompt,
                jsonSchema: { type: 'object' },
                ...extra
            });
            return extractTokenUsage('google', result.responseData);
        };
        const fresh = { promptTokenCount: 170_302, candidatesTokenCount: 14_751, totalTokenCount: 185_053 };

        it('counts the whole prompt as written when writes are on, from 2027-01-12', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(FIRST_PAID_INSTANT);
            for (const modelId of ['gemini-4-carbon', 'gemini-4-hydrogen', 'models/gemini-4-carbon']) {
                const usage = await run(modelId, buildPrompt(), fresh);
                expect(usage?.cacheCreationInputTokens).toBe(170_302);
                expect(usage?.inputTokens).toBe(170_302);
            }
        });

        it('counts nothing as written before 2027-01-12', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(DAY_BEFORE);
            for (const modelId of ['gemini-4-carbon', 'gemini-4-hydrogen']) {
                const usage = await run(modelId, buildPrompt(), fresh);
                expect(usage?.cacheCreationInputTokens).toBeUndefined();
            }
        });

        it('counts only the tokens not read from the cache on a hit', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(FIRST_PAID_INSTANT);
            const usage = await run('gemini-4-carbon', buildPrompt(), { ...fresh, cachedContentTokenCount: 166_000 });
            expect(usage?.cacheReadInputTokens).toBe(166_000);
            expect(usage?.cacheCreationInputTokens).toBe(4_302);
            // A prompt read whole from the cache writes nothing: a recorded zero.
            const whole = await run('gemini-4-carbon', buildPrompt(), { ...fresh, cachedContentTokenCount: 170_302 });
            expect(whole?.cacheCreationInputTokens).toBe(0);
        });

        it('counts nothing as written when the request sent cache writes off', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(FIRST_PAID_INSTANT);
            // No cache break.
            expect((await run('gemini-4-carbon', `One scene ${'x'.repeat(40_000)}`, fresh))?.cacheCreationInputTokens).toBeUndefined();
            // Reuse bypassed.
            expect((await run('gemini-4-carbon', buildPrompt(), fresh, { bypassProviderReuse: true }))?.cacheCreationInputTokens).toBeUndefined();
        });

        it('records a zero write for a prompt too short to be cached', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(FIRST_PAID_INSTANT);
            // Writes were on and nothing was written. The zero is recorded, so
            // a multi-pass Inquiry run keeps the write count of its other passes.
            const short = { promptTokenCount: 4_095, candidatesTokenCount: 200, totalTokenCount: 4_295 };
            expect((await run('gemini-4-carbon', buildPrompt(), short))?.cacheCreationInputTokens).toBe(0);
            const longEnough = { promptTokenCount: 4_096, candidatesTokenCount: 200, totalTokenCount: 4_296 };
            expect((await run('gemini-4-carbon', buildPrompt(), longEnough))?.cacheCreationInputTokens).toBe(4_096);
        });

        it('counts nothing as written on a model with no cache-write price', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(FIRST_PAID_INSTANT);
            vi.mocked(getOrCreateGeminiCache).mockResolvedValue(null);
            // Not in the price table at all: no cost line to correct, and no throw.
            expect((await run('gemini-3.5-flash', 'No cache break here', fresh))?.cacheCreationInputTokens).toBeUndefined();
        });
    });
});
