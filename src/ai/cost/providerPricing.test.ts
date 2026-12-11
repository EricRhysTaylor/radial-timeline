import { describe, expect, it, afterEach, vi } from 'vitest';
import {
    getProviderPricing,
    resolveProviderModelPricing,
    isPromoActive,
    mergeRemotePricing,
    resetPricingToBuiltin,
    getActivePricingMeta,
    getPricingFreshnessLabel,
    parsePricingFile,
} from './providerPricing';
import pricingFile from '../../../scripts/models/pricing.json';

describe('providerPricing', () => {
    afterEach(() => {
        resetPricingToBuiltin();
    });

    it('stores an explicit Claude Opus 5 pricing row', () => {
        const pricing = getProviderPricing('anthropic', 'claude-opus-5');

        expect(pricing.inputPer1M).toBe(5);
        expect(pricing.outputPer1M).toBe(25);
        expect(pricing.cacheWrite5mPer1M).toBe(6.25);
        expect(pricing.cacheWrite1hPer1M).toBe(10);
        expect(pricing.cacheReadPer1M).toBe(0.5);
    });

    it('stores Claude Opus 5.5 pricing with its 0.05× cache-read rate', () => {
        const pricing = getProviderPricing('anthropic', 'claude-opus-5-5');

        expect(pricing.inputPer1M).toBe(4);
        expect(pricing.outputPer1M).toBe(20);
        expect(pricing.cacheWrite5mPer1M).toBe(5);
        expect(pricing.cacheWrite1hPer1M).toBe(8);
        expect(pricing.cacheReadPer1M).toBe(0.2);
    });

    it('stores GPT-6.1 Sol standard pricing with cached input support', () => {
        const standard = getProviderPricing('openai', 'gpt-6.1-sol');

        expect(standard.inputPer1M).toBe(2);
        expect(standard.outputPer1M).toBe(10);
        expect(standard.cacheReadPer1M).toBe(0.1);
        expect(standard.longContext?.thresholdInputTokens).toBe(272_000);
        expect(standard.longContext?.inputPer1M).toBe(4);
        expect(standard.longContext?.outputPer1M).toBe(15);
        expect(standard.longContext?.cacheReadPer1M).toBe(0.2);
    });

    it('does not include GPT-5.5 Pro in built-in pricing', () => {
        expect(() => getProviderPricing('openai', 'gpt-5.5-pro')).toThrowError(/Missing provider pricing/);
    });

    it('applies GPT-6.1 Sol long-context pricing above 272k input tokens', () => {
        const standard = resolveProviderModelPricing('openai', 'gpt-6.1-sol', 272_000);
        const longContext = resolveProviderModelPricing('openai', 'gpt-6.1-sol', 272_001);

        expect(standard.pricingPhase).toBe('standard');
        expect(standard.inputPer1M).toBe(2);
        expect(standard.outputPer1M).toBe(10);
        expect(standard.cacheReadPer1M).toBe(0.1);
        expect(longContext.pricingPhase).toBe('longContext');
        expect(longContext.inputPer1M).toBe(4);
        expect(longContext.outputPer1M).toBe(15);
        expect(longContext.cacheReadPer1M).toBe(0.2);
    });

    it('prices Gemini 4 Carbon at its standard flat rate now that the launch promo has ended', () => {
        // Long-context tier coverage lives in the GPT-6.1 Sol tests above;
        // no Google model has a long-context price tier. The launch price
        // ended 2026-11-30; promo handling is covered by the synthetic rows below.
        const small = resolveProviderModelPricing('google', 'gemini-4-carbon', 200_000);
        const large = resolveProviderModelPricing('google', 'gemini-4-carbon', 900_000);
        for (const rates of [small, large]) {
            expect(rates.pricingPhase).toBe('standard');
            expect(rates.promo).toBeUndefined();
            expect(rates.inputPer1M).toBe(4);
            expect(rates.outputPer1M).toBe(20);
            expect(rates.cacheReadPer1M).toBe(0.2);
            expect(rates.cacheStoragePer1MPerHour).toBeUndefined();
        }
        expect(getProviderPricing('google', 'gemini-4-carbon').promo).toBeUndefined();
        expect(getProviderPricing('google', 'gemini-4-carbon').longContext).toBeUndefined();
    });

    it('prices Gemini 4 Hydrogen at one flat rate with no promo, storage or long-context tier', () => {
        const small = resolveProviderModelPricing('google', 'gemini-4-hydrogen', 10_000);
        const large = resolveProviderModelPricing('google', 'gemini-4-hydrogen', 900_000);
        for (const rates of [small, large]) {
            expect(rates.pricingPhase).toBe('standard');
            expect(rates.inputPer1M).toBe(1.5);
            expect(rates.outputPer1M).toBe(7.5);
            expect(rates.cacheReadPer1M).toBe(0.075);
            // Implicit caching only: no cachedContents, so nothing is stored.
            expect(rates.cacheStoragePer1MPerHour).toBeUndefined();
            expect(rates.promo).toBeUndefined();
        }
    });

    it('isPromoActive returns true for promo without expiresAt', () => {
        expect(isPromoActive({ label: 'Free preview' })).toBe(true);
    });

    it('isPromoActive returns false for expired promo', () => {
        expect(isPromoActive({ label: 'Expired', expiresAt: '2020-01-01T00:00:00Z' })).toBe(false);
    });

    it('isPromoActive returns true for future-dated promo', () => {
        const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        expect(isPromoActive({ label: 'Active', expiresAt: future })).toBe(true);
    });

    it('isPromoActive returns false for undefined', () => {
        expect(isPromoActive(undefined)).toBe(false);
    });

    it('mergeRemotePricing adds new models to active pricing', () => {
        mergeRemotePricing({
            google: {
                'gemini-4-flash-preview': {
                    inputPer1M: 0,
                    outputPer1M: 0,
                    promo: { label: 'Free preview' }
                }
            }
        }, 'remote');

        const pricing = getProviderPricing('google', 'gemini-4-flash-preview');
        expect(pricing.inputPer1M).toBe(0);
        expect(pricing.promo?.label).toBe('Free preview');
    });

    it('mergeRemotePricing overrides existing model pricing', () => {
        mergeRemotePricing({
            openai: {
                'gpt-6.1-sol': {
                    inputPer1M: 3.0,
                    outputPer1M: 8.0
                }
            }
        }, 'remote');

        const pricing = getProviderPricing('openai', 'gpt-6.1-sol');
        expect(pricing.inputPer1M).toBe(3.0);
        expect(pricing.outputPer1M).toBe(8.0);
        // Cache metadata is preserved from the builtin row.
        expect(pricing.cacheReadPer1M).toBe(0.1);
    });

    it('mergeRemotePricing preserves builtin cache metadata when remote rows are partial', () => {
        mergeRemotePricing({
            openai: {
                'gpt-6.1-sol': {
                    inputPer1M: 3.0,
                    outputPer1M: 8.0
                }
            }
        }, 'remote');

        const pricing = getProviderPricing('openai', 'gpt-6.1-sol');
        expect(pricing.cacheReadPer1M).toBe(0.1);
        expect(pricing.longContext?.thresholdInputTokens).toBe(272_000);
        expect(pricing.longContext?.cacheReadPer1M).toBe(0.2);
    });

    it('mergeRemotePricing preserves builtin models not in remote', () => {
        mergeRemotePricing({
            openai: {
                'gpt-6.1-sol': { inputPer1M: 3.0, outputPer1M: 8.0 }
            }
        }, 'remote');

        const pricing = getProviderPricing('anthropic', 'claude-opus-5');
        expect(pricing.inputPer1M).toBe(5);
    });

    it('resetPricingToBuiltin restores original pricing', () => {
        mergeRemotePricing({
            openai: {
                'gpt-6.1-sol': { inputPer1M: 0, outputPer1M: 0 }
            }
        }, 'remote');
        resetPricingToBuiltin();

        const pricing = getProviderPricing('openai', 'gpt-6.1-sol');
        expect(pricing.inputPer1M).toBe(2);
    });

    it('resolveProviderModelPricing surfaces active promo', () => {
        mergeRemotePricing({
            google: {
                'gemini-4-carbon': {
                    inputPer1M: 0,
                    outputPer1M: 0,
                    promo: { label: 'Launch promo', expiresAt: new Date(Date.now() + 86400000).toISOString() }
                }
            }
        }, 'remote');

        const resolved = resolveProviderModelPricing('google', 'gemini-4-carbon', 50_000);
        expect(resolved.inputPer1M).toBe(0);
        expect(resolved.promo?.label).toBe('Launch promo');
    });

    it('resolveProviderModelPricing omits expired promo', () => {
        mergeRemotePricing({
            google: {
                'gemini-4-carbon': {
                    inputPer1M: 0,
                    outputPer1M: 0,
                    promo: { label: 'Expired promo', expiresAt: '2020-01-01T00:00:00Z' }
                }
            }
        }, 'remote');

        const resolved = resolveProviderModelPricing('google', 'gemini-4-carbon', 50_000);
        expect(resolved.promo).toBeUndefined();
    });

    it('expired promo falls back to standard prices', () => {
        mergeRemotePricing({
            google: {
                'gemini-4-carbon': {
                    inputPer1M: 0,
                    outputPer1M: 0,
                    promo: {
                        label: 'Expired promo',
                        expiresAt: '2020-01-01T00:00:00Z',
                        standardInputPer1M: 5.0,
                        standardOutputPer1M: 20.0
                    }
                }
            }
        }, 'remote');

        const resolved = resolveProviderModelPricing('google', 'gemini-4-carbon', 50_000);
        expect(resolved.promo).toBeUndefined();
        expect(resolved.inputPer1M).toBe(5.0);
        expect(resolved.outputPer1M).toBe(20.0);
    });

    it('expired promo without standard prices keeps base prices', () => {
        mergeRemotePricing({
            google: {
                'gemini-4-carbon': {
                    inputPer1M: 2.5,
                    outputPer1M: 15.0,
                    promo: {
                        label: 'Expired promo',
                        expiresAt: '2020-01-01T00:00:00Z'
                    }
                }
            }
        }, 'remote');

        const resolved = resolveProviderModelPricing('google', 'gemini-4-carbon', 50_000);
        expect(resolved.inputPer1M).toBe(2.5);
        expect(resolved.outputPer1M).toBe(15.0);
    });

    it('active promo uses promo prices (not standard)', () => {
        const future = new Date(Date.now() + 86400000).toISOString();
        mergeRemotePricing({
            google: {
                'gemini-4-carbon': {
                    inputPer1M: 0,
                    outputPer1M: 0,
                    promo: {
                        label: 'Free preview',
                        expiresAt: future,
                        standardInputPer1M: 5.0,
                        standardOutputPer1M: 20.0
                    }
                }
            }
        }, 'remote');

        const resolved = resolveProviderModelPricing('google', 'gemini-4-carbon', 50_000);
        expect(resolved.promo?.label).toBe('Free preview');
        expect(resolved.inputPer1M).toBe(0);
        expect(resolved.outputPer1M).toBe(0);
    });

    it('mergeRemotePricing sets source metadata to remote', () => {
        const fetchedAt = new Date().toISOString();
        mergeRemotePricing({
            openai: { 'gpt-6.1-sol': { inputPer1M: 3, outputPer1M: 10 } }
        }, 'remote', fetchedAt);

        const meta = getActivePricingMeta();
        expect(meta.source).toBe('remote');
        expect(meta.fetchedAt).toBe(fetchedAt);
    });

    it('mergeRemotePricing sets source metadata to cache', () => {
        mergeRemotePricing({
            openai: { 'gpt-6.1-sol': { inputPer1M: 3, outputPer1M: 10 } }
        }, 'cache', '2026-01-01T00:00:00Z');

        const meta = getActivePricingMeta();
        expect(meta.source).toBe('cache');
    });

    it('resetPricingToBuiltin resets meta to builtin', () => {
        mergeRemotePricing({}, 'remote', new Date().toISOString());
        resetPricingToBuiltin();

        const meta = getActivePricingMeta();
        expect(meta.source).toBe('builtin');
        expect(meta.fetchedAt).toBeUndefined();
    });

    it('resolveProviderModelPricing propagates meta', () => {
        const fetchedAt = new Date().toISOString();
        mergeRemotePricing({
            openai: { 'gpt-6.1-sol': { inputPer1M: 3, outputPer1M: 10 } }
        }, 'remote', fetchedAt);

        const resolved = resolveProviderModelPricing('openai', 'gpt-6.1-sol', 50_000);
        expect(resolved.meta.source).toBe('remote');
        expect(resolved.meta.fetchedAt).toBe(fetchedAt);
    });

    it('getPricingFreshnessLabel returns correct labels', () => {
        expect(getPricingFreshnessLabel({ source: 'builtin' })).toBe('Using fallback pricing');

        const now = new Date().toISOString();
        expect(getPricingFreshnessLabel({ source: 'remote', fetchedAt: now })).toMatch(/^Pricing checked /);

        const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
        expect(getPricingFreshnessLabel({ source: 'cache', fetchedAt: twoDaysAgo })).toMatch(/^Pricing checked /);

        const fourDaysAgo = new Date(Date.now() - 96 * 60 * 60 * 1000).toISOString();
        expect(getPricingFreshnessLabel({ source: 'cache', fetchedAt: fourDaysAgo })).toMatch(/^Using cached pricing from /);

        expect(getPricingFreshnessLabel({ source: 'cache' })).toBe('Using cached pricing');
    });

    // pricing.json is the only price table: the plugin bundles it and fetches
    // its live copy, and both go through parsePricingFile.
    it('parses every entry in the bundled pricing.json', () => {
        const { table, rejected } = parsePricingFile(pricingFile);
        expect(rejected).toBe(0);
        const parsedCount = Object.values(table).reduce((sum, models) => sum + Object.keys(models ?? {}).length, 0);
        expect(parsedCount).toBe(pricingFile.models.length);
    });

    it('reads cache storage rates at the top level and under long context', () => {
        const { table } = parsePricingFile({
            models: [{
                provider: 'google',
                modelId: 'test-model',
                inputPer1M: 1,
                outputPer1M: 2,
                cacheStoragePer1MPerHour: 0.5,
                note: 'ignored by the parser',
                longContext: { thresholdInputTokens: 1000, inputPer1M: 2, outputPer1M: 4, cacheStoragePer1MPerHour: 1 }
            }]
        });
        expect(table.google?.['test-model']?.cacheStoragePer1MPerHour).toBe(0.5);
        expect(table.google?.['test-model']?.longContext?.cacheStoragePer1MPerHour).toBe(1);
        expect(table.google?.['test-model']).not.toHaveProperty('note');
    });

    it('counts invalid entries as rejected', () => {
        const { table, rejected } = parsePricingFile({
            models: [
                { provider: 'anthropic', modelId: 'ok', inputPer1M: 1, outputPer1M: 2 },
                { provider: 'nobody', modelId: 'bad-provider', inputPer1M: 1, outputPer1M: 2 },
                { provider: 'openai', modelId: 'bad-rate', inputPer1M: -1, outputPer1M: 2 }
            ]
        });
        expect(rejected).toBe(2);
        expect(Object.keys(table.anthropic ?? {})).toEqual(['ok']);
    });
});

// A price the provider has announced for a date rides in the row as
// `scheduled`, and the plugin switches on that date by its own clock: no new
// release and no new table on the day. Google bills Gemini 4 cache writes at
// 1.25× input from 2027-01-12 (Google AI Studio notice, 2026-12-10).
describe('providerPricing: dated price changes', () => {
    // Google gave a date and no hour. The change is dated midnight UTC, the
    // earlier of the two clocks Google bills by (UTC and Pacific).
    const LAST_FREE_INSTANT = new Date('2027-01-11T23:59:59Z');
    const FIRST_PAID_INSTANT = new Date('2027-01-12T00:00:00Z');

    afterEach(() => {
        vi.useRealTimers();
        resetPricingToBuiltin();
    });

    it('carries the Gemini 4 cache-write rate as a change dated 2027-01-12, at 1.25× input', () => {
        for (const [modelId, writeRate] of [['gemini-4-carbon', 5], ['gemini-4-hydrogen', 1.875]] as const) {
            const row = getProviderPricing('google', modelId);
            // The row itself has no write rate: before the date a write is free.
            expect(row.cacheWritePer1M).toBeUndefined();
            expect(row.scheduled).toEqual([{ effectiveFrom: '2027-01-12T00:00:00Z', cacheWritePer1M: writeRate }]);
            expect(writeRate).toBe(row.inputPer1M * 1.25);
        }
    });

    it('charges Gemini 4 nothing for a cache write before 2027-01-12 and the write rate from it', () => {
        vi.useFakeTimers();
        vi.setSystemTime(LAST_FREE_INSTANT);
        expect(resolveProviderModelPricing('google', 'gemini-4-carbon', 170_000).cacheWritePer1M).toBeUndefined();
        expect(resolveProviderModelPricing('google', 'gemini-4-hydrogen', 170_000).cacheWritePer1M).toBeUndefined();

        vi.setSystemTime(FIRST_PAID_INSTANT);
        const carbon = resolveProviderModelPricing('google', 'gemini-4-carbon', 170_000);
        const hydrogen = resolveProviderModelPricing('google', 'gemini-4-hydrogen', 170_000);
        expect(carbon.cacheWritePer1M).toBe(5);
        expect(hydrogen.cacheWritePer1M).toBe(1.875);
        // Nothing else moves on the date.
        expect(carbon.inputPer1M).toBe(4);
        expect(carbon.outputPer1M).toBe(20);
        expect(carbon.cacheReadPer1M).toBe(0.2);
        expect(hydrogen.inputPer1M).toBe(1.5);
        expect(hydrogen.outputPer1M).toBe(7.5);
        expect(hydrogen.cacheReadPer1M).toBe(0.075);
    });

    it('leaves Anthropic and OpenAI rates alone on that date', () => {
        vi.useFakeTimers();
        vi.setSystemTime(LAST_FREE_INSTANT);
        const before = [
            resolveProviderModelPricing('anthropic', 'claude-opus-5', 100_000),
            resolveProviderModelPricing('openai', 'gpt-6.1-sol', 100_000)
        ];
        vi.setSystemTime(FIRST_PAID_INSTANT);
        expect([
            resolveProviderModelPricing('anthropic', 'claude-opus-5', 100_000),
            resolveProviderModelPricing('openai', 'gpt-6.1-sol', 100_000)
        ]).toEqual(before);
    });

    it('applies every change that has started, the later one winning, and none that has not', () => {
        const { table, rejected } = parsePricingFile({
            models: [{
                provider: 'google',
                modelId: 'rt-test-dated',
                inputPer1M: 2,
                outputPer1M: 10,
                cacheReadPer1M: 0.1,
                // Out of date order on purpose.
                scheduled: [
                    { effectiveFrom: '2027-03-01T00:00:00Z', inputPer1M: 3, cacheWritePer1M: 3.75 },
                    { effectiveFrom: '2027-02-01T00:00:00Z', cacheWritePer1M: 2.5 },
                    { effectiveFrom: '2027-04-01T00:00:00Z', outputPer1M: 12 }
                ]
            }]
        });
        expect(rejected).toBe(0);
        mergeRemotePricing(table, 'remote');
        vi.useFakeTimers();

        vi.setSystemTime(new Date('2027-01-31T23:59:59Z'));
        expect(resolveProviderModelPricing('google', 'rt-test-dated', 1_000)).toMatchObject({ inputPer1M: 2, outputPer1M: 10 });
        expect(resolveProviderModelPricing('google', 'rt-test-dated', 1_000).cacheWritePer1M).toBeUndefined();

        vi.setSystemTime(new Date('2027-02-01T00:00:00Z'));
        expect(resolveProviderModelPricing('google', 'rt-test-dated', 1_000)).toMatchObject({ inputPer1M: 2, cacheWritePer1M: 2.5, outputPer1M: 10 });

        vi.setSystemTime(new Date('2027-03-15T00:00:00Z'));
        expect(resolveProviderModelPricing('google', 'rt-test-dated', 1_000)).toMatchObject({ inputPer1M: 3, cacheWritePer1M: 3.75, outputPer1M: 10 });

        vi.setSystemTime(new Date('2027-04-01T00:00:00Z'));
        expect(resolveProviderModelPricing('google', 'rt-test-dated', 1_000)).toMatchObject({ inputPer1M: 3, cacheWritePer1M: 3.75, outputPer1M: 12 });
    });

    it('keeps the bundled dated change under a live row that does not name it, and lets the live row cancel or correct it', () => {
        const live = (extra: Record<string, unknown>) => parsePricingFile({
            models: [{ provider: 'google', modelId: 'gemini-4-carbon', inputPer1M: 4, outputPer1M: 20, cacheReadPer1M: 0.2, ...extra }]
        }).table;
        vi.useFakeTimers();
        vi.setSystemTime(FIRST_PAID_INSTANT);

        // A saved copy of the live table from before the change was written
        // must not switch the charge off.
        mergeRemotePricing(live({}), 'cache');
        expect(resolveProviderModelPricing('google', 'gemini-4-carbon', 1_000).cacheWritePer1M).toBe(5);

        // Google calls the change off: the live row says so with an empty list.
        mergeRemotePricing(live({ scheduled: [] }), 'remote');
        expect(resolveProviderModelPricing('google', 'gemini-4-carbon', 1_000).cacheWritePer1M).toBeUndefined();

        // A corrected rate goes in the dated entry, which replaces the bundled one.
        mergeRemotePricing(live({ scheduled: [{ effectiveFrom: '2027-01-12T00:00:00Z', cacheWritePer1M: 3.75 }] }), 'remote');
        expect(resolveProviderModelPricing('google', 'gemini-4-carbon', 1_000).cacheWritePer1M).toBe(3.75);
    });

    it('keeps only known rates from a dated change', () => {
        const { table } = parsePricingFile({
            models: [{
                provider: 'google',
                modelId: 'rt-test-dated',
                inputPer1M: 2,
                outputPer1M: 10,
                scheduled: [{ effectiveFrom: '2027-02-01T00:00:00Z', cacheWritePer1M: 2.5, note: 'ignored by the parser' }]
            }]
        });
        expect(table.google?.['rt-test-dated']?.scheduled).toEqual([{ effectiveFrom: '2027-02-01T00:00:00Z', cacheWritePer1M: 2.5 }]);
    });

    it('rejects a row whose dated change could never start or sets no price', () => {
        const row = { provider: 'google', modelId: 'rt-test-dated', inputPer1M: 2, outputPer1M: 10 };
        const malformed: unknown[] = [
            'not-a-list',
            [{ cacheWritePer1M: 2.5 }],
            [{ effectiveFrom: 'next winter', cacheWritePer1M: 2.5 }],
            // No time zone: each author's plugin would switch at its own
            // local midnight, hours apart.
            [{ effectiveFrom: '2027-02-01T00:00:00', cacheWritePer1M: 2.5 }],
            [{ effectiveFrom: '2027-02-01', cacheWritePer1M: 2.5 }],
            [{ effectiveFrom: '2027-02-01T00:00:00Z' }],
            [{ effectiveFrom: '2027-02-01T00:00:00Z', cacheWritePer1M: -1 }],
            [{ effectiveFrom: '2027-02-01T00:00:00Z', cacheWritePer1M: '2.5' }]
        ];
        for (const scheduled of malformed) {
            const { table, rejected } = parsePricingFile({ models: [{ ...row, scheduled }] });
            expect(rejected).toBe(1);
            expect(table.google).toBeUndefined();
        }
    });

    it('rejects a dated change on a row with a long-context tier, whose rates it would not reach', () => {
        const { rejected } = parsePricingFile({
            models: [{
                provider: 'google',
                modelId: 'rt-test-dated',
                inputPer1M: 2,
                outputPer1M: 10,
                longContext: { thresholdInputTokens: 1000, inputPer1M: 4, outputPer1M: 20 },
                scheduled: [{ effectiveFrom: '2027-02-01T00:00:00Z', cacheWritePer1M: 2.5 }]
            }]
        });
        expect(rejected).toBe(1);
    });

    it('rejects a dated change on a row with a promo, whose standard rates would undo it once the promo ends', () => {
        const { rejected } = parsePricingFile({
            models: [{
                provider: 'google',
                modelId: 'rt-test-dated',
                inputPer1M: 2,
                outputPer1M: 10,
                promo: { label: 'Launch price', expiresAt: '2027-01-01T00:00:00Z', standardInputPer1M: 4 },
                scheduled: [{ effectiveFrom: '2027-02-01T00:00:00Z', inputPer1M: 5 }]
            }]
        });
        expect(rejected).toBe(1);
    });
});
