import { describe, expect, it } from 'vitest';
import { modelTooSmallError, PinnedModelCannotRunError, selectModel } from './selectModel';
import { computeCaps, effectiveInputCeiling } from '../caps/computeCaps';
import { FEATURE_REQUIRED_CAPABILITIES } from '../runtime/featureCapabilities';
import { BUILTIN_MODELS } from '../registry/builtinModels';
import type { Capability, ModelInfo } from '../types';

describe('selectModel', () => {
    it('returns pinned alias when eligible', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-opus-5-5' },
            requiredCapabilities: ['longContext', 'jsonStrict']
        });
        expect(result.model.alias).toBe('claude-opus-5-5');
        expect(result.warnings.length).toBe(0);
    });

    it('falls back with warning when pinned alias is missing', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'openai',
            policy: { type: 'pinned', pinnedAlias: 'missing-alias' },
            requiredCapabilities: ['jsonStrict']
        });
        expect(result.model.provider).toBe('openai');
        expect(result.warnings.some(w => w.includes('missing-alias'))).toBe(true);
    });

    it('moves a retired pin to its same-lane successor, not to the latest-stable default', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-haiku-4-5' },
            requiredCapabilities: ['jsonStrict']
        });
        expect(result.model.alias).toBe('claude-haiku-5-5');
        expect(result.warnings.some(w => w.includes('retired'))).toBe(true);
    });

    it('refuses, by name, when the retired pin\'s successor cannot meet the floor', () => {
        // Haiku is FAST: no reasoningStrong. The router must not quietly run
        // the costlier Opus instead; it says which model can.
        const run = () => selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-haiku-4-5' },
            requiredCapabilities: ['longContext', 'jsonStrict', 'reasoningStrong']
        });
        expect(run).toThrow(PinnedModelCannotRunError);
        try {
            run();
        } catch (error) {
            const refusal = error as PinnedModelCannotRunError;
            expect(refusal.pinned.alias).toBe('claude-haiku-5-5');
            expect(refusal.capableModel?.alias).toBe('claude-sonnet-5-6');
            expect(refusal.missingCapabilities).toContain('reasoningStrong');
        }
    });

    it('never swaps a pinned Haiku 5.5 for Opus on a Gossamer request (the $0.89 run)', () => {
        const run = () => selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' },
            requiredCapabilities: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap']
        });
        expect(run).toThrow(PinnedModelCannotRunError);
        expect(run).toThrow('Claude Haiku 5.5 cannot run this request; Claude Sonnet 5.6 can.');
    });

    it('keeps a pinned Haiku 5.5 when the request only needs what Haiku has', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' },
            requiredCapabilities: ['jsonStrict']
        });
        expect(result.model.alias).toBe('claude-haiku-5-5');
    });

    it('holds Carbon only for Google Auto Inquiry and fails closed without Hydrogen', () => {
        const auto = (feature: string) => ({ provider: 'google' as const, feature,
            policy: { type: 'latestStable' as const }, requiredCapabilities: [] });
        for (const feature of ['Inquiry', 'InquiryMode']) {
            expect(selectModel(BUILTIN_MODELS, auto(feature)).model.id).toBe('gemini-4-hydrogen');
            expect(() => selectModel(BUILTIN_MODELS.filter(m => m.id !== 'gemini-4-hydrogen'), auto(feature))).toThrow();
            expect(selectModel(BUILTIN_MODELS, { ...auto(feature), policy: { type: 'pinned', pinnedAlias: 'gemini-4-carbon' } }).model.id)
                .toBe('gemini-4-carbon');
        }
        for (const feature of ['PulseAnalysis', 'Gossamer']) {
            expect(selectModel(BUILTIN_MODELS, auto(feature)).model.id).toBe('gemini-4-carbon');
        }
    });

    it('runs a pinned Haiku 5.5 on Gossamer and Inquiry, which its certification passed', () => {
        for (const feature of ['Gossamer', 'InquiryMode']) {
            const result = selectModel(BUILTIN_MODELS, {
                provider: 'anthropic',
                policy: { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' },
                requiredCapabilities: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
                feature
            });
            expect(result.model.alias).toBe('claude-haiku-5-5');
            expect(result.warnings).toEqual([]);
        }
    });

    it('stops a pinned Haiku on an untested feature and suggests the cheapest capable model', () => {
        let refusal: PinnedModelCannotRunError | null = null;
        try {
            selectModel(BUILTIN_MODELS, {
                provider: 'anthropic',
                policy: { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' },
                requiredCapabilities: ['jsonStrict', 'reasoningStrong'],
                feature: 'UncertifiedFeature'
            });
        } catch (error) {
            refusal = error as PinnedModelCannotRunError;
        }
        expect(refusal).toBeInstanceOf(PinnedModelCannotRunError);
        expect(refusal?.pinned.alias).toBe('claude-haiku-5-5');
        // Sonnet 5.6 ($2/$10) meets Summary's needs; Opus 5.6 and Fable 5.2 cost more.
        expect(refusal?.capableModel?.alias).toBe('claude-sonnet-5-6');
    });

    it('suggests a model from another provider only when the chosen provider has none that can run it', () => {
        const anthropicOnlyHaiku = BUILTIN_MODELS.filter(model => model.provider !== 'anthropic' || model.alias === 'claude-haiku-5-5');
        let refusal: PinnedModelCannotRunError | null = null;
        try {
            selectModel(anthropicOnlyHaiku, {
                provider: 'anthropic',
                policy: { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' },
                requiredCapabilities: ['jsonStrict', 'reasoningStrong'],
                feature: 'UncertifiedFeature'
            });
        } catch (error) {
            refusal = error as PinnedModelCannotRunError;
        }
        expect(refusal).toBeInstanceOf(PinnedModelCannotRunError);
        expect(refusal?.capableModel?.provider).not.toBe('anthropic');
    });

    it('certification never lets a model take a request bigger than its context window', () => {
        expect(() => selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' },
            requiredCapabilities: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
            feature: 'Gossamer',
            contextTokensNeeded: 2_000_000
        })).toThrow(PinnedModelCannotRunError);
    });

    // The message without a named model says no other cloud model can hold the
    // text. That is true only while every model that could is also cleared.
    it('names no model only when no cloud model could hold the text, for every feature', () => {
        const cloud = BUILTIN_MODELS.filter(model => model.provider !== 'ollama' && model.provider !== 'none');
        for (const [feature, required] of Object.entries(FEATURE_REQUIRED_CAPABILITIES)) {
            const ceiling = (model: ModelInfo) => effectiveInputCeiling(model, computeCaps({ provider: model.provider, model, feature }));
            for (const chosen of cloud) {
                for (const contextTokensNeeded of cloud.flatMap(model => [ceiling(model), ceiling(model) + 1])) {
                    if (contextTokensNeeded <= ceiling(chosen)) continue;
                    const refusal = modelTooSmallError(BUILTIN_MODELS, chosen, {
                        provider: chosen.provider,
                        policy: { type: 'pinned', pinnedAlias: chosen.alias },
                        requiredCapabilities: [...required],
                        feature,
                        contextTokensNeeded
                    });
                    expect(Boolean(refusal.capableModel), `${feature}, ${chosen.alias}, ${contextTokensNeeded}`)
                        .toBe(cloud.some(model => ceiling(model) >= contextTokensNeeded));
                }
            }
        }
    });

    it.each(['TimelineAuditAI', 'SummaryRefresh', 'RuntimeAI'])('uses Haiku for %s on Auto and respects a different pin and the context limit', feature => {
        const request = {
            provider: 'anthropic' as const, feature,
            requiredCapabilities: ['jsonStrict', 'reasoningStrong'] as Capability[],
            policy: { type: 'pinned' as const, pinnedAlias: 'claude-haiku-5-5' }
        };
        expect(selectModel(BUILTIN_MODELS, request).model.id).toBe('claude-haiku-5-5');
        expect(() => selectModel(BUILTIN_MODELS, { ...request, contextTokensNeeded: 2_000_000 })).toThrow(PinnedModelCannotRunError);
        const automatic = { ...request, policy: { type: 'latestStable' as const } };
        expect(selectModel(BUILTIN_MODELS, automatic).model.id).toBe('claude-haiku-5-5');
        expect(() => selectModel(BUILTIN_MODELS, { ...automatic, contextTokensNeeded: 2_000_000 })).toThrow(PinnedModelCannotRunError);
        expect(() => selectModel(BUILTIN_MODELS.filter(m => m.alias !== 'claude-haiku-5-5'), automatic)).toThrow(/unavailable/);
        expect(selectModel(BUILTIN_MODELS, { ...request, policy: { type: 'pinned', pinnedAlias: 'claude-sonnet-5-6' } }).model.id).toBe('claude-sonnet-5-6');
    });

    it('certification does not change automatic selection', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'latestStable' },
            requiredCapabilities: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
            feature: 'Gossamer'
        });
        expect(result.model.alias).toBe('claude-opus-5-6');
    });

    // Every built-in model, every AI feature. A model whose capabilities meet
    // a feature runs it as in 8.11.0, with or without a certification file.
    // Any other chosen model runs (its certification passed) or stops; it is
    // never swapped for another model.
    it('every chosen model that meets a feature runs it; none is ever swapped', () => {
        const FEATURES: Record<string, Capability[]> = {
            Gossamer: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
            PulseAnalysis: ['jsonStrict', 'reasoningStrong'],
            SummaryRefresh: ['jsonStrict', 'reasoningStrong'],
            RuntimeAI: ['jsonStrict', 'reasoningStrong'],
            TimelineAuditAI: ['jsonStrict', 'reasoningStrong'],
            InquiryMode: ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap']
        };
        const problems: string[] = [];
        let checked = 0;
        for (const model of BUILTIN_MODELS) {
            if (model.provider === 'ollama' || model.provider === 'none' || model.status === 'deprecated') continue;
            for (const [feature, caps] of Object.entries(FEATURES)) {
                checked += 1;
                const meets = caps.every(cap => model.capabilities.includes(cap));
                let ran: string | null = null;
                try {
                    ran = selectModel(BUILTIN_MODELS, {
                        provider: model.provider,
                        policy: { type: 'pinned', pinnedAlias: model.alias },
                        requiredCapabilities: caps,
                        feature
                    }).model.alias;
                } catch (error) {
                    if (!(error instanceof PinnedModelCannotRunError)) throw error;
                }
                if (meets && ran !== model.alias) problems.push(`${model.alias} ${feature}: 8.11.0 ran it, now ${ran ?? 'blocked'}`);
                if (ran !== null && ran !== model.alias) problems.push(`${model.alias} ${feature}: swapped to ${ran}`);
            }
        }
        expect(checked).toBeGreaterThanOrEqual(60);
        expect(problems).toEqual([]);
    });

    it('auto policy chooses the latest stable Anthropic model', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'latestStable' },
            requiredCapabilities: ['longContext', 'jsonStrict', 'reasoningStrong']
        });
        expect(result.model.alias).toBe('claude-opus-5-6');
    });

    it('does NOT auto-default to Claude Fable 5.2 (2× Opus cost — explicit choice only)', () => {
        // Fable 5.2 sits on the 'pro' rollout channel, so latest-stable
        // resolution (which reads channel === 'stable') must keep resolving
        // to Opus 5.6 for every capability-based feature
        // (Pulse/Gossamer/Inquiry). This is the cost guard: Fable costs 2× Opus.
        const fable = BUILTIN_MODELS.find(m => m.id === 'claude-fable-5-2');
        expect(fable, 'Claude Fable 5.2 must be in the registry').toBeTruthy();
        expect(fable?.rollout?.channel).not.toBe('stable');

        const deepCaps = ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap'] as const;
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'latestStable' },
            requiredCapabilities: [...deepCaps]
        });
        expect(result.model.alias).toBe('claude-opus-5-6');
        expect(result.model.id).not.toBe('claude-fable-5-2');
    });

    it('selects Claude Fable 5 only when explicitly pinned', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'anthropic',
            policy: { type: 'pinned', pinnedAlias: 'claude-fable-5-2' },
            requiredCapabilities: ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap']
        });
        expect(result.model.id).toBe('claude-fable-5-2');
        expect(result.warnings.length).toBe(0);
    });

    it('resolves an OpenAI model for high-output Inquiry requirements', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'openai',
            policy: { type: 'latestStable' },
            requiredCapabilities: ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap'],
            contextTokensNeeded: 24000,
            outputTokensNeeded: 2000
        });
        expect(result.model.provider).toBe('openai');
        expect(result.model.alias).toBe('gpt-6.2-sol');
        expect(result.model.capabilities.includes('highOutputCap')).toBe(true);
    });

    it('routes OpenAI latestPro JSON workflows to the stable lane (schema-required guard)', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'openai',
            policy: { type: 'latestPro' },
            requiredCapabilities: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap']
        });
        expect(result.model.alias).toBe('gpt-6.2-sol');
        expect(result.warnings).toContain('OpenAI pro auto-selection is disabled for schema-required workflows; fallback to latest stable.');
    });

    it('resolves OpenAI latestPro to GPT-6.2 Astra for non-schema workflows', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'openai',
            policy: { type: 'latestPro' },
            requiredCapabilities: ['longContext', 'reasoningStrong', 'highOutputCap']
        });
        expect(result.model.alias).toBe('gpt-6.2-astra');
    });

    it('keeps pinned GPT-6.2 Sol selection when explicitly requested', () => {
        const result = selectModel(BUILTIN_MODELS, {
            provider: 'openai',
            policy: { type: 'pinned', pinnedAlias: 'gpt-6.2-sol' },
            requiredCapabilities: ['jsonStrict']
        });
        expect(result.model.alias).toBe('gpt-6.2-sol');
    });
});
