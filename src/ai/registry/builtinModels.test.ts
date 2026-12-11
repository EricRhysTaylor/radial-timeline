import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_MODELS } from './builtinModels';
import { modelCacheSwitchedOff, modelSupportsCacheWriteOptOut } from './modelRequestProfiles';
import { mergeRemotePricing, resetPricingToBuiltin } from '../cost/providerPricing';
import { getPickerModelsForProvider } from './releaseChannels';

function byAlias(alias: string) {
    const model = BUILTIN_MODELS.find(entry => entry.alias === alias);
    expect(model).toBeDefined();
    return model!;
}

/*
 * Catalog-shape tests for the minimum-viable model catalog (2026-05-22).
 *
 * Each surviving model is pinned by:
 *  - identity (alias / id present in BUILTIN_MODELS)
 *  - context window + maxOutput (the values the runtime depends on)
 *  - declared status (stable / preview / legacy)
 *  - any provider-specific constraints (request profile, lane)
 *
 * Add a similar block for every new model promoted under the deliberate
 * quarterly process in docs/engineering/standards/model-promotion.md.
 */

describe('BUILTIN_MODELS — OpenAI GPT-6.2 Sol', () => {
    it('exposes a 1.05M context / 128k output window', () => {
        const model = byAlias('gpt-6.2-sol');
        expect(model.id).toBe('gpt-6.2-sol');
        expect(model.contextWindow).toBe(1050000);
        expect(model.maxOutput).toBe(128000);
        expect(model.status).toBe('stable');
    });

    it('captures GPT-6.2 Sol request-shape constraints in the model contract', () => {
        const model = byAlias('gpt-6.2-sol');
        expect(model.constraints).toMatchObject({
            supportsTemperature: false,
            supportsTopP: false,
            supportsReasoningEffort: true,
            preferredOpenAiEndpoint: 'responses'
        });
    });

    it('declares the structured-output capability', () => {
        expect(byAlias('gpt-6.2-sol').capabilities).toContain('jsonStrict');
    });
});

describe('BUILTIN_MODELS — Anthropic Claude Opus 5.5', () => {
    it('exposes a 1M context / 128k output window on the stable channel', () => {
        const model = byAlias('claude-opus-5-5');
        expect(model.id).toBe('claude-opus-5-5');
        expect(model.line).toBe('claude-opus');
        expect(model.contextWindow).toBe(1000000);
        expect(model.maxOutput).toBe(128000);
        expect(model.status).toBe('stable');
        expect(model.tier).toBe('DEEP');
        expect(model.rollout?.channel).toBe('stable');
    });

    it('declares always-on thinking (the Fable contract, not the Opus 5 one)', () => {
        const model = byAlias('claude-opus-5-5');
        expect(model.constraints).toMatchObject({
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingAlwaysOn: true
        });
        // Opus 5.5 rejects thinking:{type:'disabled'}, which is exactly what
        // the thinkingDefaultsOn path sends — the two must never combine.
        expect(model.constraints?.thinkingDefaultsOn).toBeUndefined();
    });
});

describe('BUILTIN_MODELS — Anthropic Claude Opus 5 (continuity)', () => {
    it('exposes a 1M context / 128k output window on the stable channel', () => {
        const model = byAlias('claude-opus-5');
        expect(model.id).toBe('claude-opus-5');
        expect(model.line).toBe('claude-opus');
        expect(model.contextWindow).toBe(1000000);
        expect(model.maxOutput).toBe(128000);
        expect(model.status).toBe('stable');
        expect(model.tier).toBe('DEEP');
        expect(model.rollout?.channel).toBe('stable');
    });

    it('captures the Opus 5 request-shape constraints (managed sampling, adaptive-only, thinking on by default)', () => {
        const model = byAlias('claude-opus-5');
        expect(model.constraints).toMatchObject({
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingDefaultsOn: true
        });
        // Opus 5 is configurable-thinking, NOT always-on: the forced-tool
        // structured path stays valid (with an explicit disabled shape).
        expect(model.constraints?.thinkingAlwaysOn).toBeUndefined();
    });
});

describe('BUILTIN_MODELS — Anthropic Claude Fable 5.2', () => {
    it('exposes a 1M context / 128k output window on its own line', () => {
        const model = byAlias('claude-fable-5-2');
        expect(model.id).toBe('claude-fable-5-2');
        expect(model.line).toBe('claude-fable');
        expect(model.contextWindow).toBe(1000000);
        expect(model.maxOutput).toBe(128000);
        expect(model.status).toBe('stable');
        expect(model.tier).toBe('DEEP');
    });

    it('declares always-on thinking and sits off the stable channel (explicit-choice only)', () => {
        const model = byAlias('claude-fable-5-2');
        expect(model.constraints).toMatchObject({
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingAlwaysOn: true
        });
        // Keeps latest-stable auto-selection resolving to Opus 5.5.
        expect(model.rollout?.channel).toBe('pro');
    });
});

describe('BUILTIN_MODELS — Google Gemini', () => {
    it('declares Gemini 4 Carbon as the depth lane', () => {
        const model = byAlias('gemini-4-carbon');
        expect(model.status).toBe('stable');
        expect(model.tier).toBe('DEEP');
        expect(model.line).toBe('gemini-pro');
        expect(model.contextWindow).toBe(1048576);
        expect(model.maxOutput).toBe(65536);
        expect(model.constraints?.cacheVsCitationsExclusive).toBe(true);
        // Sampling is provider-managed; caching is implicit only (no cachedContents).
        expect(model.constraints?.supportsTemperature).toBe(false);
        expect(model.constraints?.supportsTopP).toBe(false);
        expect(model.constraints?.supportsExplicitCache).toBe(false);
        // A request may turn the (paid from 2027-01-12) cache write off.
        expect(model.constraints?.supportsCacheWriteOptOut).toBe(true);
        expect(modelSupportsCacheWriteOptOut('google', 'gemini-4-carbon')).toBe(true);
        // No releasedAt, so Gemini 4 Hydrogen stays the Google latest-stable default.
        expect(model.releasedAt).toBeUndefined();
    });

    it('declares Gemini 4 Hydrogen as the stable/speed lane and the Google default', () => {
        const model = byAlias('gemini-4-hydrogen');
        expect(model.status).toBe('stable');
        expect(model.tier).toBe('FAST');
        expect(model.line).toBe('gemini-flash');
        expect(model.contextWindow).toBe(1048576);
        expect(model.maxOutput).toBe(65536);
        expect(model.constraints?.cacheVsCitationsExclusive).toBe(true);
        // Sampling is provider-managed, and the 2.5 / 3.x family rule in
        // modelRequestProfiles.ts does not match gemini-4-*, so the entry
        // must declare it. Caching is implicit only (no cachedContents).
        expect(model.constraints?.supportsTemperature).toBe(false);
        expect(model.constraints?.supportsTopP).toBe(false);
        expect(model.constraints?.supportsExplicitCache).toBe(false);
        expect(model.constraints?.supportsCacheWriteOptOut).toBe(true);
        expect(modelSupportsCacheWriteOptOut('google', 'models/gemini-4-hydrogen')).toBe(true);
        expect(model.releasedAt).toBe('2026-11-12');
        // Google sorts newest-first by releasedAt; Carbon is undated, so Hydrogen leads.
        expect(getPickerModelsForProvider(BUILTIN_MODELS, 'google')[0]?.alias).toBe('gemini-4-hydrogen');
    });
});

describe('BUILTIN_MODELS — cache-write opt-out', () => {
    it('is declared by the Gemini 4 models and no other: the API rejects the field elsewhere', () => {
        const declaring = BUILTIN_MODELS.filter(model => model.constraints?.supportsCacheWriteOptOut === true).map(model => model.id);
        expect(declaring.sort()).toEqual(['gemini-4-carbon', 'gemini-4-hydrogen']);
        expect(modelSupportsCacheWriteOptOut('google', 'gemini-3.8-flash')).toBe(false);
        expect(modelSupportsCacheWriteOptOut('anthropic', 'claude-opus-5-5')).toBe(false);
        expect(modelSupportsCacheWriteOptOut('openai', 'gpt-6.2-sol')).toBe(false);
    });
});

// The one rule the request and the estimates share: a Gemini 4 model's cache
// is off from the instant its cache write is billed (pricing.json
// `scheduled`, 2027-01-12 midnight UTC), and not a second before.
describe('modelCacheSwitchedOff', () => {
    const LAST_FREE_SECOND = new Date('2027-01-11T23:59:59Z');
    const FIRST_PAID_INSTANT = new Date('2027-01-12T00:00:00Z');

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        resetPricingToBuiltin();
    });

    it('is false for the Gemini 4 models until the write is billed, and true from that instant', () => {
        for (const modelId of ['gemini-4-carbon', 'gemini-4-hydrogen', 'models/gemini-4-carbon']) {
            vi.setSystemTime(LAST_FREE_SECOND);
            expect(modelCacheSwitchedOff('google', modelId)).toBe(false);
            vi.setSystemTime(FIRST_PAID_INSTANT);
            expect(modelCacheSwitchedOff('google', modelId)).toBe(true);
        }
    });

    it('is false for a model that cannot switch its cache off, billed write or not', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        // OpenAI and Anthropic bill cache writes today and have no switch.
        expect(modelCacheSwitchedOff('openai', 'gpt-6.2-sol')).toBe(false);
        expect(modelCacheSwitchedOff('anthropic', 'claude-opus-5')).toBe(false);
        expect(modelCacheSwitchedOff('google', 'gemini-3.8-flash')).toBe(false);
        // No id, and an id with no price row, read no rate and do not throw.
        expect(modelCacheSwitchedOff('google')).toBe(false);
        expect(modelCacheSwitchedOff('google', 'gemini-not-a-model')).toBe(false);
    });

    it('is false again when the live price table calls the change off', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        mergeRemotePricing({ google: { 'gemini-4-carbon': { inputPer1M: 4, outputPer1M: 20, cacheReadPer1M: 0.2, scheduled: [] } } }, 'remote');
        expect(modelCacheSwitchedOff('google', 'gemini-4-carbon')).toBe(false);
        expect(modelCacheSwitchedOff('google', 'gemini-4-hydrogen')).toBe(true);
    });

    it('is false when the live price table makes the write free again', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        mergeRemotePricing({ google: { 'gemini-4-carbon': { inputPer1M: 4, outputPer1M: 20, cacheReadPer1M: 0.2, scheduled: [{ effectiveFrom: '2027-01-12T00:00:00Z', cacheWritePer1M: 0 }] } } }, 'remote');
        expect(modelCacheSwitchedOff('google', 'gemini-4-carbon')).toBe(false);
    });

    it('follows a corrected date in the live price table', () => {
        vi.setSystemTime(FIRST_PAID_INSTANT);
        mergeRemotePricing({ google: { 'gemini-4-carbon': { inputPer1M: 4, outputPer1M: 20, cacheReadPer1M: 0.2, scheduled: [{ effectiveFrom: '2027-02-01T08:00:00Z', cacheWritePer1M: 5 }] } } }, 'remote');
        expect(modelCacheSwitchedOff('google', 'gemini-4-carbon')).toBe(false);
        vi.setSystemTime(new Date('2027-02-01T08:00:00Z'));
        expect(modelCacheSwitchedOff('google', 'gemini-4-carbon')).toBe(true);
    });
});

describe('BUILTIN_MODELS — catalog policy invariants', () => {
    it('keeps the catalog small enough to be deliberately curated (one top model per provider, plus deliberate splits)', () => {
        const cloud = BUILTIN_MODELS.filter(m => m.provider !== 'none' && m.provider !== 'ollama');
        // Anthropic 5 (Opus 5.5 + Opus 5 continuity + Fable 5.2 premium pro
        // lane + Sonnet 5.5 BALANCED + Haiku 5.5 FAST) + OpenAI 3 (GPT-6.2 Sol
        // + GPT-6.2 Astra pro lane + GPT-6 Luna economy) + Google 2 (Gemini 4
        // Carbon depth / Gemini 4 Hydrogen speed) = 10 cloud models.
        //
        // Fable 5 was promoted as an explicit-choice premium model (2× Opus
        // cost), NOT an auto-default. Sonnet 5 and Haiku 4.5 were added
        // 2026-08-21 under the amended task-fit clause in builtinModels.ts:
        // onboarding makes bounded per-scene asks a FAST model answers well,
        // while Inquiry needs DEEP — a depth-only Anthropic catalog had no
        // correct answer for the cheap-and-bounded case and priced a one-off
        // whole-book job like a research task.
        //
        // If this assertion fails because a model was added, confirm the
        // addition followed docs/engineering/standards/model-promotion.md and
        // answers a task-fit question the catalog cannot already answer,
        // before updating this expectation.
        // 10 as of 2026-09-05: GPT-6.2 Astra joined as the OpenAI pro-channel
        // premium entry, the OpenAI counterpart of Fable 5.2.
        expect(cloud.length).toBeLessThanOrEqual(10);
    });

    it('does not curate experimental "*-pro" OpenAI lanes here (they would come via remote drift if needed)', () => {
        expect(BUILTIN_MODELS.some(entry => entry.alias === 'gpt-5.5-pro')).toBe(false);
    });

    it('every cloud model carries a contextWindow and maxOutput', () => {
        for (const model of BUILTIN_MODELS) {
            if (model.provider === 'none') continue;
            expect(typeof model.contextWindow, model.id).toBe('number');
            expect(model.contextWindow, model.id).toBeGreaterThan(0);
            expect(typeof model.maxOutput, model.id).toBe('number');
            expect(model.maxOutput, model.id).toBeGreaterThan(0);
        }
    });
});
