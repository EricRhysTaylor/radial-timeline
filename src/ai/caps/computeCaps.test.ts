import { describe, expect, it } from 'vitest';
import { computeCaps } from './computeCaps';
import { isValidLocalAnswerLimit, LOCAL_ANSWER_LIMIT_MIN } from '../settings/aiSettings';
import { BUILTIN_MODELS } from '../registry/builtinModels';

describe('computeCaps', () => {
    it('increases output cap for higher access tiers', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'claude-opus-5');
        expect(model).toBeDefined();
        const tier1 = computeCaps({
            provider: 'anthropic',
            model: model!,
            accessTier: 1,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'high' }
        });
        const tier3 = computeCaps({
            provider: 'anthropic',
            model: model!,
            accessTier: 3,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'high' }
        });
        const tier4 = computeCaps({
            provider: 'anthropic',
            model: model!,
            accessTier: 4,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'high' }
        });
        expect(tier3.maxOutputTokens).toBeGreaterThan(tier1.maxOutputTokens);
        expect(tier4.requestPerMinute).toBeGreaterThan(tier3.requestPerMinute);
        expect(tier4.safeChunkThreshold).toBeGreaterThanOrEqual(tier3.safeChunkThreshold);
        expect(tier1.maxInputTokens).toBe(700000);
        expect(tier4.maxInputTokens).toBe(900000);
    });

    it('forceMaxOutputCeiling lifts a tier-clamped output cap to the model ceiling', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'claude-opus-5');
        expect(model).toBeDefined();
        // Tier 1 clamps Opus output to the tier cap (16000) — below the
        // 128k model/provider ceiling reachable via forceMaxOutputCeiling.
        const clamped = computeCaps({
            provider: 'anthropic',
            model: model!,
            accessTier: 1,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max' }
        });
        // The ceiling override (truncation retry) ignores the tier clamp.
        const ceiling = computeCaps({
            provider: 'anthropic',
            model: model!,
            accessTier: 1,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max', forceMaxOutputCeiling: true }
        });
        expect(clamped.maxOutputTokens).toBe(16000);
        expect(ceiling.maxOutputTokens).toBe(128000);
        expect(ceiling.maxOutputTokens).toBeGreaterThan(clamped.maxOutputTokens);
    });

    it('uses deeper reasoning defaults for inquiry when requested', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'gpt-6.2-sol');
        expect(model).toBeDefined();
        const standard = computeCaps({
            provider: 'openai',
            model: model!,
            accessTier: 2,
            feature: 'InquiryMode',
            overrides: { reasoningDepth: 'standard' }
        });
        const deep = computeCaps({
            provider: 'openai',
            model: model!,
            accessTier: 2,
            feature: 'InquiryMode',
            overrides: { reasoningDepth: 'deep' }
        });
        expect(deep.temperature).toBeLessThanOrEqual(standard.temperature);
    });

    it('uses expanded OpenAI GPT-5.4 output ceilings', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'gpt-6.2-sol');
        expect(model).toBeDefined();
        const tier1 = computeCaps({
            provider: 'openai',
            model: model!,
            accessTier: 1,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max' }
        });
        const tier3 = computeCaps({
            provider: 'openai',
            model: model!,
            accessTier: 3,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max' }
        });
        expect(tier3.maxOutputTokens).toBeGreaterThan(tier1.maxOutputTokens);
        expect(tier3.maxOutputTokens).toBe(128000);
    });

    // Seth, issue #78: llama.cpp counts a reasoning model's thinking as
    // output, so a clamped cap stops it mid-thought before the answer.
    describe('Local models', () => {
        const local = BUILTIN_MODELS.find(entry => entry.provider === 'ollama' && entry.id === 'local-model')!;

        it('sends the declared answer limit, whatever the feature or mode', () => {
            const model = { ...local, contextWindow: 131072, maxOutput: 32000 };
            for (const feature of ['InquiryMode', 'SceneAnalysis', 'RuntimeEstimate', 'Gossamer']) {
                for (const maxOutputMode of ['auto', 'high', 'max'] as const) {
                    const caps = computeCaps({ provider: 'ollama', model, accessTier: 1, feature, overrides: { maxOutputMode } });
                    expect(caps.maxOutputTokens).toBe(32000);
                }
            }
        });

        it('gives an undeclared Local model its registry limit, not a cloud tier share', () => {
            const caps = computeCaps({ provider: 'ollama', model: local, accessTier: 1, feature: 'SceneAnalysis' });
            expect(caps.maxOutputTokens).toBe(4000);
        });

        it('keeps at most half the context window for the answer', () => {
            const model = { ...local, contextWindow: 32000, maxOutput: 64000 };
            const caps = computeCaps({ provider: 'ollama', model, accessTier: 1, feature: 'InquiryMode' });
            expect(caps.maxOutputTokens).toBe(16000);
        });

        it('sends any Answer limit Settings accepts as it is', () => {
            // Settings refuses a limit below the floor every request uses,
            // so the number the author saved is the number the request carries.
            expect(isValidLocalAnswerLimit(300)).toBe(false);
            const lowest = { ...local, contextWindow: 32000, maxOutput: LOCAL_ANSWER_LIMIT_MIN };
            const caps = computeCaps({ provider: 'ollama', model: lowest, accessTier: 1, feature: 'SceneAnalysis' });
            expect(caps.maxOutputTokens).toBe(LOCAL_ANSWER_LIMIT_MIN);
            expect(isValidLocalAnswerLimit(LOCAL_ANSWER_LIMIT_MIN)).toBe(true);
        });
    });
});

