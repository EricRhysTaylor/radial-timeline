import { describe, expect, it } from 'vitest';
import { BUILTIN_MODELS } from '../../ai/registry/builtinModels';
import { buildDefaultAiSettings } from '../../ai/settings/aiSettings';
import { buildLocalLlmModelIdentity } from '../../ai/localLlm/identity';
import type { DeclarableLocalCapability } from '../../ai/types';
import { resolveInquiryEngine } from './inquiryModelResolver';

describe('resolveInquiryEngine', () => {
    it('resolves Anthropic latestStable to the current Opus', () => {
        const plugin = {
            settings: {
                aiSettings: {
                    ...buildDefaultAiSettings(),
                    provider: 'anthropic',
                    modelPolicy: { type: 'latestStable' },
                    credentials: {
                        ...buildDefaultAiSettings().credentials,
                        anthropicSecretId: 'rt.anthropic.test'
                    }
                }
            },
            credentialPresence: { anthropic: true }
        } as any;

        const resolved = resolveInquiryEngine(plugin, BUILTIN_MODELS);

        expect(resolved.provider).toBe('anthropic');
        expect(resolved.blocked).toBeUndefined();
        expect(resolved.modelId).toBe('claude-opus-5-5');
        expect(resolved.modelAlias).toBe('claude-opus-5-5');
    });

    it('resolves pinned Anthropic Opus 5 (continuity) when explicitly selected', () => {
        const plugin = {
            settings: {
                aiSettings: {
                    ...buildDefaultAiSettings(),
                    provider: 'anthropic',
                    modelPolicy: { type: 'pinned', pinnedAlias: 'claude-opus-5' },
                    credentials: {
                        ...buildDefaultAiSettings().credentials,
                        anthropicSecretId: 'rt.anthropic.test'
                    }
                }
            },
            credentialPresence: { anthropic: true }
        } as any;

        const resolved = resolveInquiryEngine(plugin, BUILTIN_MODELS);

        expect(resolved.provider).toBe('anthropic');
        expect(resolved.blocked).toBeUndefined();
        expect(resolved.modelId).toBe('claude-opus-5');
        expect(resolved.modelAlias).toBe('claude-opus-5');
    });

    it('does not fall back to legacy provider fields when canonical AI settings disable AI', () => {
        const plugin = {
            settings: {
                aiSettings: {
                    ...buildDefaultAiSettings(),
                    provider: 'none'
                },
                defaultAiProvider: 'openai',
                openaiModelId: 'gpt-5.5'
            }
        } as any;

        const resolved = resolveInquiryEngine(plugin, BUILTIN_MODELS);

        expect(resolved.provider).toBe('none');
        expect(resolved.blocked).toBe(true);
        expect(resolved.policySource).toBe('disabled');
        expect(resolved.modelId).toBe('');
    });

    it('fails closed when the canonical provider is not configured', () => {
        const plugin = {
            settings: {
                aiSettings: {
                    ...buildDefaultAiSettings(),
                    provider: 'ollama',
                    localLlm: {
                        ...buildDefaultAiSettings().localLlm,
                        enabled: false
                    }
                }
            }
        } as any;

        const resolved = resolveInquiryEngine(plugin, BUILTIN_MODELS);

        expect(resolved.provider).toBe('ollama');
        expect(resolved.hasCredential).toBe(false);
        expect(resolved.blocked).toBe(true);
        expect(resolved.blockReason).toContain('Local LLM');
    });

    it('fails closed when canonical AI settings contain an invalid provider id', () => {
        const plugin = {
            settings: {
                aiSettings: {
                    ...buildDefaultAiSettings(),
                    provider: 'legacy-openai'
                }
            }
        } as any;

        const resolved = resolveInquiryEngine(plugin, BUILTIN_MODELS);

        expect(resolved.provider).toBe('none');
        expect(resolved.hasCredential).toBe(false);
        expect(resolved.blocked).toBe(true);
        expect(resolved.blockReason).toContain('invalid provider');
    });

    // Seth, issue #78: Inquiry showed a Local model as blocked whatever he
    // declared in Settings. Inquiry must read the declared model.
    describe('Local LLM', () => {
        const localPlugin = (declared: DeclarableLocalCapability[], extra: Record<string, unknown> = {}) => {
            const defaults = buildDefaultAiSettings();
            const localLlm = {
                ...defaults.localLlm,
                backend: 'openaiCompatible' as const,
                baseUrl: 'http://localhost:8080/v1',
                defaultModelId: 'qwen3-235b-a22b-thinking',
                ...extra
            };
            const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
            return {
                settings: {
                    aiSettings: {
                        ...defaults,
                        provider: 'ollama',
                        localLlm: {
                            ...localLlm,
                            capabilitiesByModel: { [identity]: declared },
                            contextWindowByModel: { [identity]: 131072 },
                            maxOutputByModel: { [identity]: 32000 }
                        }
                    }
                }
            } as any;
        };

        it('runs a Local model with every Inquiry capability declared', () => {
            const resolved = resolveInquiryEngine(
                localPlugin(['reasoningStrong', 'longContext', 'highOutputCap']),
                BUILTIN_MODELS
            );

            expect(resolved.blocked).toBeUndefined();
            expect(resolved.provider).toBe('ollama');
            expect(resolved.providerLabel).toBe('OpenAI-Compatible');
            expect(resolved.modelId).toBe('qwen3-235b-a22b-thinking');
            expect(resolved.contextWindow).toBe(131072);
            expect(resolved.maxOutput).toBe(32000);
        });

        it('blocks a Local model missing a capability and names it', () => {
            const resolved = resolveInquiryEngine(
                localPlugin(['reasoningStrong', 'longContext']),
                BUILTIN_MODELS
            );

            expect(resolved.blocked).toBe(true);
            expect(resolved.modelLabel).toBe('qwen3-235b-a22b-thinking');
            expect(resolved.blockReason).toContain('High output ceiling');
            expect(resolved.blockReason).not.toContain('Extended reasoning');
            expect(resolved.blockReason).toContain('Model capabilities');
        });

        it('does not carry one model\'s declarations to another model on the same server', () => {
            const plugin = localPlugin(['reasoningStrong', 'longContext', 'highOutputCap']);
            plugin.settings.aiSettings.localLlm.defaultModelId = 'llama3.2:3b';

            const resolved = resolveInquiryEngine(plugin, BUILTIN_MODELS);

            expect(resolved.blocked).toBe(true);
        });
    });
});
