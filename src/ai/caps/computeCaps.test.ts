import { describe, expect, it } from 'vitest';
import { computeCaps, effectiveInputCeiling } from './computeCaps';
import { isValidLocalAnswerLimit, LOCAL_ANSWER_LIMIT_MIN } from '../settings/aiSettings';
import { BUILTIN_MODELS } from '../registry/builtinModels';

describe('computeCaps', () => {
    it('gives cloud requests generous output room for thinking-on models while keeping conservative rate limits', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'claude-opus-5-6');
        expect(model).toBeDefined();
        const caps = computeCaps({
            provider: 'anthropic',
            model: model!,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'high' }
        });
        expect(caps.maxOutputTokens).toBe(57600);
        expect(caps.maxInputTokens).toBe(700000);
        expect(caps.safeChunkThreshold).toBe(0.7);
        expect(caps.requestPerMinute).toBe(20);
        expect(caps.retryPolicy.maxAttempts).toBe(2);
    });

    it('keeps Gossamer above Gemini 4 Carbon thinking headroom (32,768+) and gives Anthropic whole-book scoring room on attempt 1', () => {
        const geminiCarbon = BUILTIN_MODELS.find(entry => entry.alias === 'gemini-4-carbon')!;
        const claudeOpus = BUILTIN_MODELS.find(entry => entry.alias === 'claude-opus-5-6')!;
        const googleGossamer = computeCaps({
            provider: 'google',
            model: geminiCarbon,
            feature: 'gossamer',
            overrides: { maxOutputMode: 'high' }
        });
        const anthropicGossamer = computeCaps({
            provider: 'anthropic',
            model: claudeOpus,
            feature: 'gossamer',
            overrides: { maxOutputMode: 'high' }
        });
        expect(googleGossamer.maxOutputTokens).toBe(37601);
        expect(googleGossamer.maxOutputTokens).toBeGreaterThanOrEqual(32768);
        expect(anthropicGossamer.maxOutputTokens).toBe(48960);

        const googleCeiling = computeCaps({
            provider: 'google',
            model: geminiCarbon,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max', forceMaxOutputCeiling: true }
        });
        expect(googleCeiling.maxOutputTokens).toBe(65536);
    });

    it('forceMaxOutputCeiling lifts a capped output limit to the model ceiling', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'claude-opus-5-5');
        expect(model).toBeDefined();
        // The request cap holds Opus output to 64000 — below the
        // 128k model/provider ceiling reachable via forceMaxOutputCeiling.
        const clamped = computeCaps({
            provider: 'anthropic',
            model: model!,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max' }
        });
        // The ceiling override (truncation retry) ignores the request cap.
        const ceiling = computeCaps({
            provider: 'anthropic',
            model: model!,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max', forceMaxOutputCeiling: true }
        });
        expect(clamped.maxOutputTokens).toBe(64000);
        expect(ceiling.maxOutputTokens).toBe(128000);
        expect(ceiling.maxOutputTokens).toBeGreaterThan(clamped.maxOutputTokens);
    });

    it('uses deeper reasoning defaults for inquiry when requested', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'gpt-6.2-sol');
        expect(model).toBeDefined();
        const standard = computeCaps({
            provider: 'openai',
            model: model!,
            feature: 'InquiryMode',
            overrides: { reasoningDepth: 'standard' }
        });
        const deep = computeCaps({
            provider: 'openai',
            model: model!,
            feature: 'InquiryMode',
            overrides: { reasoningDepth: 'deep' }
        });
        expect(deep.temperature).toBeLessThanOrEqual(standard.temperature);
    });

    it('caps OpenAI output per request and lifts it to the 128k ceiling on a truncation retry', () => {
        const model = BUILTIN_MODELS.find(entry => entry.alias === 'gpt-6.2-sol');
        expect(model).toBeDefined();
        const capped = computeCaps({
            provider: 'openai',
            model: model!,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max' }
        });
        const ceiling = computeCaps({
            provider: 'openai',
            model: model!,
            feature: 'InquiryMode',
            overrides: { maxOutputMode: 'max', forceMaxOutputCeiling: true }
        });
        expect(capped.maxOutputTokens).toBe(64000);
        expect(ceiling.maxOutputTokens).toBe(128000);
    });

    // Seth, issue #78: llama.cpp counts a reasoning model's thinking as
    // output, so a clamped cap stops it mid-thought before the answer.
    describe('Local models', () => {
        const local = BUILTIN_MODELS.find(entry => entry.provider === 'ollama' && entry.id === 'local-model')!;

        it('sends the declared answer limit, whatever the feature or mode', () => {
            const model = { ...local, contextWindow: 131072, maxOutput: 32000 };
            for (const feature of ['InquiryMode', 'SceneAnalysis', 'RuntimeEstimate', 'Gossamer']) {
                for (const maxOutputMode of ['auto', 'high', 'max'] as const) {
                    const caps = computeCaps({ provider: 'ollama', model, feature, overrides: { maxOutputMode } });
                    expect(caps.maxOutputTokens).toBe(32000);
                }
            }
        });

        it('gives an undeclared Local model its registry limit, not a cloud request share', () => {
            const caps = computeCaps({ provider: 'ollama', model: local, feature: 'SceneAnalysis' });
            expect(caps.maxOutputTokens).toBe(4000);
        });

        it('keeps at most half the context window for the answer', () => {
            const model = { ...local, contextWindow: 32000, maxOutput: 64000 };
            const caps = computeCaps({ provider: 'ollama', model, feature: 'InquiryMode' });
            expect(caps.maxOutputTokens).toBe(16000);
        });

        it('sends any Answer limit Settings accepts as it is', () => {
            // Settings refuses a limit below the floor every request uses,
            // so the number the author saved is the number the request carries.
            expect(isValidLocalAnswerLimit(300)).toBe(false);
            const lowest = { ...local, contextWindow: 32000, maxOutput: LOCAL_ANSWER_LIMIT_MIN };
            const caps = computeCaps({ provider: 'ollama', model: lowest, feature: 'SceneAnalysis' });
            expect(caps.maxOutputTokens).toBe(LOCAL_ANSWER_LIMIT_MIN);
            expect(isValidLocalAnswerLimit(LOCAL_ANSWER_LIMIT_MIN)).toBe(true);
        });

        // Seth, issue #78: the server counts tokens its own way, and adds its
        // chat template. Input and answer share one window, so a large answer
        // limit used to leave no room for either.
        describe('room for the server\'s own token count', () => {
            const ceiling = (contextWindow: number, maxOutput: number) => {
                const model = { ...local, contextWindow, maxOutput };
                return effectiveInputCeiling(model, computeCaps({ provider: 'ollama', model, feature: 'InquiryMode' }));
            };

            it('keeps room spare when the answer limit takes half the window', () => {
                expect(ceiling(32768, 16384)).toBe(14024);
            });

            it.each([
                [8192, 4096], [16384, 8192], [32768, 16384], [131072, 65536], [262144, 131072]
            ])('a request at the limit still fits a %i window with a %i answer limit when the server counts 15 percent more', (contextWindow, maxOutput) => {
                const limit = ceiling(contextWindow, maxOutput);
                const serverCount = (tokens: number) => Math.ceil(tokens * 1.15) + 256;
                expect(serverCount(limit) + maxOutput).toBeLessThanOrEqual(contextWindow);
                expect(serverCount(limit + 1) + maxOutput).toBeGreaterThan(contextWindow);
            });

            it.each([[32000, 4000, 17280], [131072, 32000, 70778]])('leaves a %i window with a %i answer limit as it was', (contextWindow, maxOutput, today) => {
                expect(ceiling(contextWindow, maxOutput)).toBe(today);
            });
        });
    });

    it('leaves every cloud model\'s input limit as it was', () => {
        for (const model of BUILTIN_MODELS.filter(entry => entry.provider !== 'ollama' && entry.provider !== 'none')) {
            const caps = computeCaps({ provider: model.provider, model, feature: 'InquiryMode' });
            expect(effectiveInputCeiling(model, caps), model.alias)
                .toBe(Math.max(0, Math.min(Math.floor(caps.maxInputTokens * 0.9), model.contextWindow - caps.maxOutputTokens)));
        }
    });
});

