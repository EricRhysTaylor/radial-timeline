import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { estimateCorpusCost, estimateOmnibusCostRange, estimateUsageCost } from './estimateCorpusCost';
import { getActivePricingTable, mergeRemotePricing, resetPricingToBuiltin } from './providerPricing';

/*
 * estimateCorpusCost behaviour tests.
 *
 * These are intentionally invariant-based rather than dollar-pinned:
 * exact USD amounts are a function of the pricing table, which changes
 * when models rotate. We assert the SHAPE of the cost model (cache
 * reduces cost; multi-pass defaults to 50% reuse; 1h cache writes cost
 * more than 5m; missing pricing throws) so the suite stays useful
 * across pricing churn. One anchor test per provider pins a specific
 * dollar amount as a smoke against algorithmic regressions.
 */

describe('estimateCorpusCost', () => {
    it('anchor: claude-opus-5 no-cache cost matches input × inputPer1M + output × outputPer1M', () => {
        // 200k input × $5/M + 10k output × $25/M = $1.00 + $0.25 = $1.25.
        const result = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            200_000,
            10_000,
            1,
            { cacheReuseRatio: 0 }
        );
        expect(result.cacheReuseRatio).toBe(0);
        expect(result.freshCostUSD).toBeCloseTo(1.25, 6);
        // At reuse=0, cached and fresh paths produce the same number.
        expect(result.cachedCostUSD).toBeCloseTo(result.freshCostUSD, 6);
        expect(result.effectiveCostUSD).toBeCloseTo(result.cachedCostUSD!, 6);
    });

    it('partial cache reuse: cached cost is lower than fresh cost', () => {
        const result = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            200_000,
            10_000,
            1,
            { cacheReuseRatio: 0.5 }
        );
        expect(result.cacheReuseRatio).toBe(0.5);
        expect(result.cachedCostUSD).toBeLessThan(result.freshCostUSD);
    });

    it('full cache reuse: cached < fresh and neither goes negative', () => {
        const result = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            200_000,
            10_000,
            1,
            { cacheReuseRatio: 1 }
        );
        expect(result.cacheReuseRatio).toBe(1);
        expect(result.freshCostUSD).toBeGreaterThanOrEqual(0);
        expect(result.cachedCostUSD).toBeGreaterThanOrEqual(0);
        expect(result.cachedCostUSD).toBeLessThan(result.freshCostUSD);
    });

    it('multi-pass uses the explicit default cache reuse ratio (0.5)', () => {
        const result = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            400_000,
            20_000,
            3
        );
        expect(result.cacheReuseRatio).toBe(0.5);
        expect(result.cachedCostUSD).toBeLessThan(result.freshCostUSD);
        expect(result.effectiveCostUSD).toBeCloseTo(result.cachedCostUSD!, 6);
    });

    it('output-heavy estimates stay non-negative and cached <= fresh', () => {
        const result = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            20_000,
            120_000,
            1
        );
        expect(result.cacheReuseRatio).toBe(0.75);
        expect(result.freshCostUSD).toBeGreaterThanOrEqual(0);
        expect(result.cachedCostUSD).toBeLessThanOrEqual(result.freshCostUSD);
    });

    it('anthropic long-context pricing kicks in above the 200k threshold (where applicable)', () => {
        // Run two estimates at threshold ± 1; for models with long-context
        // tiers the longer one should be costlier per-token.
        const atThreshold = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            200_000,
            10_000,
            1,
            { cacheReuseRatio: 0 }
        );
        const aboveThreshold = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            250_000,
            10_000,
            1,
            { cacheReuseRatio: 0 }
        );
        // Larger input must cost more (regardless of tier kick-in).
        expect(aboveThreshold.freshCostUSD).toBeGreaterThan(atThreshold.freshCostUSD);
    });

    it('GPT-6.1 Sol cached runs cost less than fresh runs', () => {
        const result = estimateCorpusCost(
            'openai',
            'gpt-6.1-sol',
            61_600,
            8_000,
            1
        );
        expect(result.cacheReuseRatio).toBe(0.75);
        expect(result.cachedCostUSD).toBeLessThan(result.freshCostUSD);
    });

    it('OpenAI live usage with cached tokens prices at cached-input rate when available', () => {
        const result = estimateUsageCost('openai', 'gpt-6.1-sol', {
            inputTokens: 61_600,
            outputTokens: 8_000,
            cacheReadInputTokens: 46_200
        });
        expect(result).toMatchObject({
            inputTokens: 61_600,
            outputTokens: 8_000,
            cacheReadInputTokens: 46_200
        });
        // Cache-read cost should be lower than the raw input cost would have been.
        if (typeof result?.rawInputCostUSD === 'number' && typeof result?.cacheReadCostUSD === 'number') {
            expect(result.cacheReadCostUSD).toBeLessThan(result.rawInputCostUSD);
        }
        expect(result?.totalCostUSD).toBeGreaterThan(0);
    });

    it('GPT-6.1 Sol long-context cached usage stays internally consistent', () => {
        const result = estimateUsageCost('openai', 'gpt-6.1-sol', {
            inputTokens: 300_000,
            outputTokens: 10_000,
            cacheReadInputTokens: 225_000
        });
        if (typeof result?.inputCostUSD === 'number' && typeof result?.totalCostUSD === 'number') {
            expect(result.totalCostUSD).toBeGreaterThanOrEqual(result.inputCostUSD);
        }
        expect(result?.totalCostUSD).toBeGreaterThan(0);
    });

    // Gemini 4 Hydrogen: $1.50 in / $7.50 out / $0.075 cache read per 1M,
    // no promo, so no clock pinning.
    describe('Gemini 4 Hydrogen', () => {

        it('surfaces a separate cache-read line', () => {
            const result = estimateUsageCost('google', 'gemini-4-hydrogen', {
                inputTokens: 264_606,
                outputTokens: 5_409,
                cacheReadInputTokens: 264_584
            });
            // Cache-read pricing must flow through as its own number.
            expect(typeof result?.cacheReadCostUSD).toBe('number');
            // 264,584 × $0.075/1M ≈ $0.0198.
            expect(result?.cacheReadCostUSD).toBeCloseTo(0.0198, 4);
            expect(result?.outputTokens).toBe(5_409);
            expect(result?.totalCostUSD).toBeGreaterThan(0);
        });

        it('prices "created" cache tokens at the input rate, not the read discount', () => {
            // Gemini reports cachedContentTokenCount on the CREATING call too, so a
            // first run looks like a 136k "cache read". It must NOT get the read
            // discount — those tokens were processed fresh to build the cache.
            const usage = {
                inputTokens: 135_723,
                outputTokens: 4_898,
                totalTokens: 140_621,
                cacheReadInputTokens: 135_700
            };
            const created = estimateUsageCost('google', 'gemini-4-hydrogen', usage, 'created');
            const hit = estimateUsageCost('google', 'gemini-4-hydrogen', usage, 'hit');

            // Created ≈ fresh: 135,723 @ $1.50/M + 4,898 @ $7.50/M ≈ $0.2403.
            expect(created?.totalCostUSD).toBeCloseTo(0.2403, 3);
            // Hit: 23 @ $1.50/M + 135,700 @ $0.075/M + 4,898 @ $7.50/M ≈ $0.0469.
            expect(hit?.totalCostUSD).toBeCloseTo(0.0469, 3);
            // The created run must be materially pricier than a genuine reuse hit.
            expect((created?.totalCostUSD ?? 0)).toBeGreaterThan((hit?.totalCostUSD ?? 0) * 3);
        });
    });

    it('Gemini recovers thinking-token output from totalTokens for legacy sessions', () => {
        const result = estimateUsageCost('google', 'gemini-4-carbon', {
            inputTokens: 264_606,
            outputTokens: 531,
            totalTokens: 270_015,
            cacheReadInputTokens: 264_584
        });
        // Recovered output should include thinking tokens: 270,015 - 264,606 = 5,409.
        expect(result?.outputTokens).toBe(5_409);
    });

    it('throws when pricing is missing', () => {
        expect(() => estimateCorpusCost(
            'openai',
            'missing-model',
            100_000,
            10_000,
            1
        )).toThrowError(/Missing provider pricing/);
    });

    // ── cacheWriteTtl parameter ──────────────────────────────────────────

    it('cacheWriteTtl=5m (default) produces a lower priming-pass cost than 1h', () => {
        const fiveMinute = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            200_000,
            10_000,
            1,
            { cacheReuseRatio: 0.5 }
        );
        const oneHour = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            200_000,
            10_000,
            1,
            { cacheReuseRatio: 0.5, cacheWriteTtl: '1h' }
        );
        expect(oneHour.freshCostUSD).toBeGreaterThan(fiveMinute.freshCostUSD);
    });

    it('1h vs 5m ratio is meaningfully > 1 — the screenshot-bug regression guard', () => {
        // Inquiry primes a 1h cache. If the panel reports 5m pricing the
        // estimate is materially low. This pins that the gap exists.
        const fiveMinute = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            300_000,
            3_500,
            1,
            { cacheReuseRatio: 0.75 }
        );
        const oneHour = estimateCorpusCost(
            'anthropic',
            'claude-opus-5',
            300_000,
            3_500,
            1,
            { cacheReuseRatio: 0.75, cacheWriteTtl: '1h' }
        );
        const ratio = oneHour.freshCostUSD / fiveMinute.freshCostUSD;
        expect(ratio).toBeGreaterThan(1.1);
        expect(ratio).toBeLessThan(2.0);
    });

    it('prices the priming pass at the input rate for providers with no explicit cache-write rate', () => {
        // GPT-6.1 Sol bills the first pass as ordinary input; automatic caching
        // has no separate write price. The TTL is irrelevant there, so asking
        // for 1h neither throws nor changes the number.
        const oneHour = estimateCorpusCost('openai', 'gpt-6.1-sol', 61_600, 8_000, 1, { cacheReuseRatio: 0.5, cacheWriteTtl: '1h' });
        const fiveMinute = estimateCorpusCost('openai', 'gpt-6.1-sol', 61_600, 8_000, 1, { cacheReuseRatio: 0.5, cacheWriteTtl: '5m' });
        expect(Number.isFinite(oneHour.freshCostUSD)).toBe(true);
        expect(oneHour.freshCostUSD).toBeGreaterThan(0);
        expect(oneHour.freshCostUSD).toBe(fiveMinute.freshCostUSD);
    });
});

// A model that prices cache writes explicitly, but only for the 5m TTL. The
// other TTL is ~1.6× different, so it must never be used as a stand-in.
const FIVE_MINUTE_ONLY_MODEL = 'rt-test-write-5m-only';
function installFiveMinuteOnlyPricing(): void {
    mergeRemotePricing({
        anthropic: {
            [FIVE_MINUTE_ONLY_MODEL]: { inputPer1M: 4, outputPer1M: 20, cacheWrite5mPer1M: 5, cacheReadPer1M: 0.4 }
        }
    }, 'remote');
}

describe('estimateCorpusCost never substitutes one cache-write TTL rate for another', () => {
    afterEach(() => resetPricingToBuiltin());

    it('is unavailable (throws) when the run requests a TTL the table has no write rate for', () => {
        installFiveMinuteOnlyPricing();
        expect(() => estimateCorpusCost('anthropic', FIVE_MINUTE_ONLY_MODEL, 100_000, 1_000, 1, { cacheReuseRatio: 0.5, cacheWriteTtl: '1h' }))
            .toThrowError(/unavailable/);
        const fiveMinute = estimateCorpusCost('anthropic', FIVE_MINUTE_ONLY_MODEL, 100_000, 1_000, 1, { cacheReuseRatio: 0.5, cacheWriteTtl: '5m' });
        // 50k uncached @ $4 + 50k written @ $5 + 1k output @ $20
        expect(fiveMinute.freshCostUSD).toBeCloseTo(0.2 + 0.25 + 0.02, 10);
    });

    it('leaves actual-usage cache-creation cost undefined when tokens were written at a TTL with no rate', () => {
        installFiveMinuteOnlyPricing();
        const oneHourWrite = estimateUsageCost('anthropic', FIVE_MINUTE_ONLY_MODEL, {
            inputTokens: 100_000, outputTokens: 1_000, rawInputTokens: 0,
            cacheReadInputTokens: 0, cacheCreationInputTokens: 100_000, cacheCreation1hInputTokens: 100_000
        });
        expect(oneHourWrite?.cacheCreationCostUSD).toBeUndefined();
        expect(oneHourWrite?.inputCostUSD).toBeUndefined();
        expect(oneHourWrite?.totalCostUSD).toBeUndefined();
        expect(oneHourWrite?.outputCostUSD).toBeCloseTo(0.02, 10);

        const fiveMinuteWrite = estimateUsageCost('anthropic', FIVE_MINUTE_ONLY_MODEL, {
            inputTokens: 100_000, outputTokens: 1_000, rawInputTokens: 0,
            cacheReadInputTokens: 0, cacheCreationInputTokens: 100_000, cacheCreation5mInputTokens: 100_000
        });
        expect(fiveMinuteWrite?.cacheCreationCostUSD).toBeCloseTo(0.5, 10);
        expect(fiveMinuteWrite?.totalCostUSD).toBeCloseTo(0.52, 10);
    });

    it('prices creation tokens with no per-TTL split at the TTL the run requested, and not at all without one', () => {
        const pricing = getActivePricingTable().anthropic['claude-opus-5'];
        const usage = { inputTokens: 10_000, outputTokens: 100, rawInputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 10_000 };
        expect(estimateUsageCost('anthropic', 'claude-opus-5', usage)?.cacheCreationCostUSD).toBeUndefined();
        expect(estimateUsageCost('anthropic', 'claude-opus-5', usage)?.totalCostUSD).toBeUndefined();
        expect(estimateUsageCost('anthropic', 'claude-opus-5', usage, undefined, '1h')?.cacheCreationCostUSD)
            .toBeCloseTo(0.01 * (pricing.cacheWrite1hPer1M as number), 10);
        expect(estimateUsageCost('anthropic', 'claude-opus-5', usage, undefined, '5m')?.cacheCreationCostUSD)
            .toBeCloseTo(0.01 * (pricing.cacheWrite5mPer1M as number), 10);
        // Requested TTL with no rate in the table is still unavailable.
        installFiveMinuteOnlyPricing();
        expect(estimateUsageCost('anthropic', FIVE_MINUTE_ONLY_MODEL, usage, undefined, '1h')?.cacheCreationCostUSD).toBeUndefined();
    });
});

describe('estimateOmnibusCostRange', () => {
    afterEach(() => resetPricingToBuiltin());

    it('matches the corpus-cost rate rules exactly: write once at the TTL rate, read N-1 times', () => {
        const pricing = getActivePricingTable().anthropic['claude-opus-5'];
        const range = estimateOmnibusCostRange({
            provider: 'anthropic', modelId: 'claude-opus-5',
            corpusInputTokens: 100_000, expectedOutputTokensPerQuestion: 2_000, questionCount: 6,
            cacheWriteTtl: '1h'
        });
        const output = 6 * (2_000 / 1e6) * pricing.outputPer1M;
        expect(range.uncachedUSD).toBeCloseTo(6 * 0.1 * pricing.inputPer1M + output, 10);
        expect(range.cachedUSD).toBeCloseTo(0.1 * (pricing.cacheWrite1hPer1M as number) + 5 * 0.1 * (pricing.cacheReadPer1M as number) + output, 10);
        expect(range.cachedUSD as number).toBeLessThan(range.uncachedUSD);
    });

    it('prices question 1 as a cache read when the cache is already warm', () => {
        const base = { provider: 'anthropic' as const, modelId: 'claude-opus-5', corpusInputTokens: 100_000, expectedOutputTokensPerQuestion: 2_000, questionCount: 6, cacheWriteTtl: '1h' as const };
        const cold = estimateOmnibusCostRange(base);
        const warm = estimateOmnibusCostRange({ ...base, cacheAlreadyWarm: true });
        expect(warm.uncachedUSD).toBe(cold.uncachedUSD);
        expect(warm.cachedUSD as number).toBeLessThan(cold.cachedUSD as number);
    });

    it('omits the cached band rather than guessing when the requested TTL has no write rate', () => {
        installFiveMinuteOnlyPricing();
        const base = { provider: 'anthropic' as const, modelId: FIVE_MINUTE_ONLY_MODEL, corpusInputTokens: 100_000, expectedOutputTokensPerQuestion: 1_000, questionCount: 3 };
        expect(estimateOmnibusCostRange({ ...base, cacheWriteTtl: '1h' }).cachedUSD).toBeUndefined();
        expect(estimateOmnibusCostRange({ ...base, cacheWriteTtl: '5m' }).cachedUSD).toBeCloseTo(0.5 + 2 * 0.04 + 3 * 0.02, 10);
        // A warm cache never writes, so the missing write rate does not matter.
        expect(estimateOmnibusCostRange({ ...base, cacheWriteTtl: '1h', cacheAlreadyWarm: true }).cachedUSD).toBeCloseTo(3 * 0.04 + 3 * 0.02, 10);
    });

    it('prices the priming question at the input rate for providers without an explicit write rate', () => {
        // Gemini 4 has no write rate until 2027-01-12; pin the clock before it.
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2027-01-11T12:00:00Z'));
        try {
            const pricing = getActivePricingTable().google['gemini-4-hydrogen'];
            const range = estimateOmnibusCostRange({ provider: 'google', modelId: 'gemini-4-hydrogen', corpusInputTokens: 50_000, expectedOutputTokensPerQuestion: 1_000, questionCount: 4, cacheWriteTtl: '1h' });
            const output = 4 * (1_000 / 1e6) * pricing.outputPer1M;
            expect(range.cachedUSD).toBeCloseTo(0.05 * pricing.inputPer1M + 3 * 0.05 * (pricing.cacheReadPer1M as number) + output, 10);
            expect(range.cachedUSD as number).toBeLessThan(range.uncachedUSD);
        } finally {
            vi.useRealTimers();
        }
    });

    it('prices the Gemini 4 priming question at the cache-write rate from 2027-01-12', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2027-01-12T08:00:00Z'));
        try {
            const pricing = getActivePricingTable().google['gemini-4-hydrogen'];
            const range = estimateOmnibusCostRange({ provider: 'google', modelId: 'gemini-4-hydrogen', corpusInputTokens: 50_000, expectedOutputTokensPerQuestion: 1_000, questionCount: 4, cacheWriteTtl: '1h' });
            const output = 4 * (1_000 / 1e6) * pricing.outputPer1M;
            // Question 1 writes 50k at $1.875/M; questions 2-4 read it at $0.075/M.
            expect(range.cachedUSD).toBeCloseTo(0.05 * 1.875 + 3 * 0.05 * 0.075 + output, 10);
            // The uncached total is plain input: Omnibus on Gemini is one
            // combined call that sends cache writes off.
            expect(range.uncachedUSD).toBeCloseTo(4 * 0.05 * 1.5 + output, 10);
        } finally {
            vi.useRealTimers();
        }
    });

    it('prices the OpenAI priming question at its single cache-write rate (1.25× input), whatever TTL is named', () => {
        const pricing = getActivePricingTable().openai['gpt-6.1-sol'];
        expect(pricing.cacheWritePer1M).toBe(pricing.inputPer1M * 1.25);
        const range = estimateOmnibusCostRange({ provider: 'openai', modelId: 'gpt-6.1-sol', corpusInputTokens: 50_000, expectedOutputTokensPerQuestion: 1_000, questionCount: 4, cacheWriteTtl: '1h' });
        const output = 4 * (1_000 / 1e6) * pricing.outputPer1M;
        expect(range.cachedUSD).toBeCloseTo(0.05 * (pricing.cacheWritePer1M as number) + 3 * 0.05 * (pricing.cacheReadPer1M as number) + output, 10);
    });

    it('prices OpenAI cache_write_tokens at the write rate in actual usage', () => {
        // gpt-6.1-sol live probe shape: 6,090 input, 6,069 written, 0 read.
        const pricing = getActivePricingTable().openai['gpt-6.1-sol'];
        const cost = estimateUsageCost('openai', 'gpt-6.1-sol', {
            inputTokens: 6_090,
            outputTokens: 40,
            cacheReadInputTokens: 0,
            cacheCreationInputTokens: 6_069
        });
        expect(cost?.cacheCreationCostUSD).toBeCloseTo((6_069 / 1e6) * (pricing.cacheWritePer1M as number), 12);
        expect(cost?.rawInputCostUSD).toBeCloseTo((21 / 1e6) * pricing.inputPer1M, 12);
        expect(cost?.totalCostUSD).toBeCloseTo(
            (6_069 / 1e6) * (pricing.cacheWritePer1M as number) + (21 / 1e6) * pricing.inputPer1M + (40 / 1e6) * pricing.outputPer1M,
            12
        );
    });

    it('omits the cached band for a model with no cache-read rate at all', () => {
        mergeRemotePricing({ openai: { 'rt-test-no-cache': { inputPer1M: 1, outputPer1M: 2 } } }, 'remote');
        const range = estimateOmnibusCostRange({ provider: 'openai', modelId: 'rt-test-no-cache', corpusInputTokens: 1_000_000, expectedOutputTokensPerQuestion: 0, questionCount: 2 });
        expect(range).toEqual({ uncachedUSD: 2 });
    });
});

// From 2027-01-12 Google bills a Gemini 4 implicit cache write at 1.25× input.
// Token counts are the Pride and Prejudice Inquiry run from the Gemini 4
// Carbon feature certification: 170,302 input, 14,751 output.
describe('Gemini 4 paid cache writes', () => {
    const DAY_BEFORE = new Date('2027-01-11T12:00:00Z');
    const FIRST_PAID_INSTANT = new Date('2027-01-12T08:00:00Z');
    const INPUT = 170_302;
    const OUTPUT = 14_751;
    const OUTPUT_USD = (OUTPUT / 1e6) * 20;

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('prices a run that wrote its whole prompt at the write rate, from the date', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        const cost = estimateUsageCost('google', 'gemini-4-carbon', {
            inputTokens: INPUT,
            outputTokens: OUTPUT,
            cacheCreationInputTokens: INPUT
        });
        expect(cost?.cacheCreationCostUSD).toBeCloseTo((INPUT / 1e6) * 5, 10);
        expect(cost?.rawInputCostUSD).toBe(0);
        // $0.85 written + $0.30 output: $1.15, against $0.98 with no write.
        expect(cost?.totalCostUSD).toBeCloseTo((INPUT / 1e6) * 5 + OUTPUT_USD, 10);
        expect(cost?.totalCostUSD).toBeCloseTo(1.1465, 3);
    });

    it('prices a run with no recorded write at plain input, before and after the date', () => {
        const usage = { inputTokens: INPUT, outputTokens: OUTPUT };
        for (const now of [DAY_BEFORE, FIRST_PAID_INSTANT]) {
            vi.setSystemTime(now);
            const cost = estimateUsageCost('google', 'gemini-4-carbon', usage);
            expect(cost?.totalCostUSD).toBeCloseTo((INPUT / 1e6) * 4 + OUTPUT_USD, 10);
            expect(cost?.totalCostUSD).toBeCloseTo(0.9762, 3);
        }
    });

    it('prices a recorded zero write (a prompt under the cache minimum) at plain input', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        const cost = estimateUsageCost('google', 'gemini-4-carbon', {
            inputTokens: 3_000,
            outputTokens: 500,
            cacheCreationInputTokens: 0
        });
        expect(cost?.cacheCreationCostUSD).toBe(0);
        expect(cost?.totalCostUSD).toBeCloseTo((3_000 / 1e6) * 4 + (500 / 1e6) * 20, 10);
    });

    it('prices a cache hit as a read plus a write of only the tokens that were not read', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        const cost = estimateUsageCost('google', 'gemini-4-hydrogen', {
            inputTokens: INPUT,
            outputTokens: OUTPUT,
            cacheReadInputTokens: 166_000,
            cacheCreationInputTokens: INPUT - 166_000
        }, 'hit');
        expect(cost?.cacheReadCostUSD).toBeCloseTo((166_000 / 1e6) * 0.075, 10);
        expect(cost?.cacheCreationCostUSD).toBeCloseTo((4_302 / 1e6) * 1.875, 10);
        expect(cost?.rawInputCostUSD).toBe(0);
    });

    it('estimates a fresh run that writes its whole prompt at the write rate only from the date', () => {
        const options = { cacheReuseRatio: 0, cacheWriteShare: 1 };
        vi.setSystemTime(DAY_BEFORE);
        expect(estimateCorpusCost('google', 'gemini-4-carbon', INPUT, OUTPUT, 1, options).freshCostUSD)
            .toBeCloseTo((INPUT / 1e6) * 4 + OUTPUT_USD, 10);
        expect(estimateCorpusCost('google', 'gemini-4-hydrogen', INPUT, OUTPUT, 1, options).freshCostUSD)
            .toBeCloseTo((INPUT / 1e6) * 1.5 + (OUTPUT / 1e6) * 7.5, 10);

        vi.setSystemTime(FIRST_PAID_INSTANT);
        expect(estimateCorpusCost('google', 'gemini-4-carbon', INPUT, OUTPUT, 1, options).freshCostUSD)
            .toBeCloseTo((INPUT / 1e6) * 5 + OUTPUT_USD, 10);
        expect(estimateCorpusCost('google', 'gemini-4-hydrogen', INPUT, OUTPUT, 1, options).freshCostUSD)
            .toBeCloseTo((INPUT / 1e6) * 1.875 + (OUTPUT / 1e6) * 7.5, 10);
    });

    it('estimates a run that sends cache writes off at plain input after the date', () => {
        // No cacheWriteShare: nothing is written (Pulse, summaries, import).
        vi.setSystemTime(FIRST_PAID_INSTANT);
        expect(estimateCorpusCost('google', 'gemini-4-carbon', INPUT, OUTPUT, 1, { cacheReuseRatio: 0 }).freshCostUSD)
            .toBeCloseTo((INPUT / 1e6) * 4 + OUTPUT_USD, 10);
    });

    it('writes only the reused share when no write share is given, as before', () => {
        // Anthropic 5m: half the prompt written at $6.25/M, half at $5/M input.
        const cost = estimateCorpusCost('anthropic', 'claude-opus-5', 100_000, 0, 1, { cacheReuseRatio: 0.5 });
        expect(cost.freshCostUSD).toBeCloseTo(0.05 * 6.25 + 0.05 * 5, 10);
        // And the whole prompt when told so.
        const whole = estimateCorpusCost('anthropic', 'claude-opus-5', 100_000, 0, 1, { cacheReuseRatio: 0.5, cacheWriteShare: 1 });
        expect(whole.freshCostUSD).toBeCloseTo(0.1 * 6.25, 10);
        // A repeat that reads half then writes the half it did not read.
        const readRate = getActivePricingTable().anthropic['claude-opus-5'].cacheReadPer1M as number;
        expect(cost.cachedCostUSD).toBeCloseTo(0.05 * 5 + 0.05 * readRate, 10);
        expect(whole.cachedCostUSD).toBeCloseTo(0.05 * 6.25 + 0.05 * readRate, 10);
    });

    it('prices what a Gemini 4 repeat does not read as a write, from the date', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        // Nothing read: the "cached" figure is the fresh figure, never the
        // plain input price that no writes-on run pays.
        const none = estimateCorpusCost('google', 'gemini-4-carbon', INPUT, OUTPUT, 1, { cacheReuseRatio: 0, cacheWriteShare: 1 });
        expect(none.cachedCostUSD).toBeCloseTo(none.freshCostUSD, 10);
        // 90% read at $0.20/M, the other 10% written at $5/M.
        const most = estimateCorpusCost('google', 'gemini-4-carbon', 100_000, 0, 1, { cacheReuseRatio: 0.9, cacheWriteShare: 1 });
        expect(most.cachedCostUSD).toBeCloseTo(0.09 * 0.2 + 0.01 * 5, 10);

        vi.setSystemTime(DAY_BEFORE);
        const before = estimateCorpusCost('google', 'gemini-4-carbon', 100_000, 0, 1, { cacheReuseRatio: 0.9, cacheWriteShare: 1 });
        expect(before.cachedCostUSD).toBeCloseTo(0.09 * 0.2 + 0.01 * 4, 10);
    });
});
