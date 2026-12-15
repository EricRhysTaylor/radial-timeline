import { describe, expect, it } from 'vitest';
import { validateAiSettings } from './validateAiSettings';
import type { AiSettingsV1 } from '../types';
import { ANTHROPIC_REQUESTED_CACHE_TTL, buildDefaultAiSettings } from './aiSettings';

describe('validateAiSettings', () => {
    it('falls back invalid provider and bad pinned alias', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'bad-provider' as any,
            modelPolicy: { type: 'pinned', pinnedAlias: 'missing' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as any);

        expect(result.value.provider).toBe('ollama');
        expect(result.value.modelPolicy.type).toBe('latestStable');
        expect(result.warnings.length).toBeGreaterThan(0);
    });

    it('raises a saved Answer limit below 512 to 512, and drops one that is not a number', () => {
        const defaults = buildDefaultAiSettings();
        const result = validateAiSettings({
            ...defaults,
            localLlm: {
                ...defaults.localLlm,
                maxOutputByModel: { 'beta-small': 300, 'kept': 16000, 'broken': 'lots' as unknown as number }
            }
        });

        expect(result.value.localLlm.maxOutputByModel).toEqual({ 'beta-small': 512, 'kept': 16000 });
    });

    it('starts with every developer country shown and the memory size read from the computer', () => {
        const result = validateAiSettings(buildDefaultAiSettings());
        expect(result.value.localLlm.hiddenDeveloperCountries).toEqual([]);
        expect(result.value.localLlm.memoryTierGB).toBeNull();
    });

    it('keeps country codes and Not recorded in the filter, sorted, and drops anything else', () => {
        const defaults = buildDefaultAiSettings();
        const result = validateAiSettings({
            ...defaults,
            localLlm: {
                ...defaults.localLlm,
                hiddenDeveloperCountries: ['US', 'unknown', 'CN', 'china', 7 as unknown as string, 'CN'],
                memoryTierGB: 48
            }
        });
        expect(result.value.localLlm.hiddenDeveloperCountries).toEqual(['CN', 'US', 'unknown']);
        expect(result.value.localLlm.memoryTierGB).toBeNull();
    });

    it('keeps a memory size from the list of sizes', () => {
        const defaults = buildDefaultAiSettings();
        const result = validateAiSettings({ ...defaults, localLlm: { ...defaults.localLlm, memoryTierGB: 128 } });
        expect(result.value.localLlm.memoryTierGB).toBe(128);
    });

    it('fills both in for settings saved before they existed', () => {
        const defaults = buildDefaultAiSettings();
        const { hiddenDeveloperCountries: _h, memoryTierGB: _m, ...older } = defaults.localLlm;
        const result = validateAiSettings({ ...defaults, localLlm: older as typeof defaults.localLlm });
        expect(result.value.localLlm.hiddenDeveloperCountries).toEqual([]);
        expect(result.value.localLlm.memoryTierGB).toBeNull();
    });

    it('moves a pin on a retired model to its same-lane successor and reports it', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'anthropic',
            modelPolicy: { type: 'pinned', pinnedAlias: 'claude-haiku-4-5' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as unknown as AiSettingsV1);

        expect(result.value.modelPolicy).toEqual({ type: 'pinned', pinnedAlias: 'claude-haiku-5-5' });
        expect(result.retiredPinSwap).toEqual({
            from: 'claude-haiku-4-5',
            to: 'claude-haiku-5-5',
            toLabel: 'Claude Haiku 5.5'
        });
        // Idempotent: the rewritten settings report no further swap.
        expect(validateAiSettings(result.value).retiredPinSwap).toBeUndefined();
    });

    /*
     * Local backends publish no capability manifest, so anything above the
     * `jsonStrict` baseline is an operator assertion persisted here. It must
     * default to empty (RT never assumes a local model can do more than it
     * proved) and must reject junk rather than smuggling it to the capability
     * floor in aiClient.
     */
    it('defaults declared Local LLM capabilities to none', () => {
        const result = validateAiSettings(null);
        expect(result.value.localLlm.declaredCapabilities).toEqual([]);
    });

    it('keeps known declared Local LLM capabilities and drops unknown ones', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'ollama',
            modelPolicy: { type: 'latestStable' },
            localLlm: { declaredCapabilities: ['highOutputCap', 'reasoningStrong', 'vision', 'reasoningStrong'] },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as any);

        expect(result.value.localLlm.declaredCapabilities).toEqual(['reasoningStrong', 'highOutputCap']);
        expect(result.warnings.some(warning => warning.includes('vision'))).toBe(true);
    });

    it('normalizes override bounds', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'openai',
            modelPolicy: { type: 'latestStable' },
            overrides: { temperature: 99, topP: 99, maxOutputMode: 'bad' as any }, // SAFE: deliberately invalid mode to exercise normalization
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as any); // SAFE: partial legacy settings shape under test

        expect(result.value.overrides.temperature).toBe(2);
        expect(result.value.overrides.topP).toBe(1);
        expect(result.value.overrides.maxOutputMode).toBe('auto');
    });

    it('drops the retired Access tier from older saved settings', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'openai',
            modelPolicy: { type: 'latestStable' },
            overrides: {},
            aiAccessProfile: { anthropicTier: 2, openaiTier: 4, googleTier: 3 },
            lastThroughputCheck: {
                checkedAt: '2026-06-01T00:00:00.000Z',
                provider: 'openai',
                endpoint: 'https://api.openai.com/v1/models',
                statusCode: 200,
                observedHeaders: {},
                noLimitInfoAvailable: false,
                heuristicTierSuggestion: 4,
                heuristicSummary: 'Looks like tier 4.'
            },
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as unknown as AiSettingsV1);

        expect('aiAccessProfile' in result.value).toBe(false);
        expect(result.value.lastThroughputCheck).toBeDefined();
        expect('heuristicTierSuggestion' in (result.value.lastThroughputCheck ?? {})).toBe(false);
        expect(result.value.lastThroughputCheck?.heuristicSummary).toBe('Looks like tier 4.');
    });

    it('strips legacy raw credential fields and keeps secret-id credentials only', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'openai',
            modelPolicy: { type: 'latestStable' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false },
            credentials: {
                openaiApiKey: 'raw-key-should-not-persist',
                openaiSecretId: 'rt.openai.api-key'
            } as any
        } as any);

        expect((result.value.credentials as any).openaiApiKey).toBeUndefined();
        expect(result.value.credentials?.openaiSecretId).toBe('rt.openai.api-key');
    });

    it('falls back invalid model policy type to latestStable', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'openai',
            modelPolicy: { type: 'manual' as unknown as AiSettingsV1['modelPolicy']['type'] },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as unknown as AiSettingsV1);

        expect(result.value.modelPolicy.type).toBe('latestStable');
        expect(result.warnings.some(warning => warning.includes('Unknown model policy'))).toBe(true);
    });

    it('accepts latestPro model policy', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'openai',
            modelPolicy: { type: 'latestPro' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as unknown as AiSettingsV1);

        expect(result.value.modelPolicy.type).toBe('latestPro');
    });

    it('normalizes canonical localLlm settings', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'ollama',
            modelPolicy: { type: 'latestStable' },
            localLlm: {
                enabled: true,
                configurationMode: 'invalid-mode' as any,
                backend: 'unknown-backend' as any,
                baseUrl: '   ',
                defaultModelId: '',
                timeoutMs: 99_999_999,
                maxRetries: -2,
                jsonMode: 'bad-mode' as any
            },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false }
        } as unknown as AiSettingsV1);

        expect(result.value.localLlm.backend).toBe('ollama');
        expect(result.value.localLlm.configurationMode).toBe('auto');
        expect(result.value.localLlm.baseUrl).toBe('http://localhost:11434/v1');
        expect(result.value.localLlm.defaultModelId).toBeTruthy();
        // Time limit per answer: 1 to 60 minutes (issue #78: large local
        // reasoning models take several minutes per answer).
        expect(result.value.localLlm.timeoutMs).toBe(60 * 60_000);
        expect(result.value.localLlm.maxRetries).toBe(0);
        expect(result.value.localLlm.jsonMode).toBe('response_format');
    });

    it('ignores persisted Anthropic cache ttl overrides and forces the canonical 1h request ttl', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'anthropic',
            modelPolicy: { type: 'latestStable' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false },
            cacheWindows: {
                anthropicTtl: '5m',
                googleTtlSeconds: 900,
                openaiRetention: '24h',
                openaiInMemoryWindowMinutes: 60
            }
        } as unknown as AiSettingsV1);

        expect(result.value.cacheWindows?.anthropicTtl).toBe(ANTHROPIC_REQUESTED_CACHE_TTL);
        expect(result.warnings.some(warning => warning.includes('Anthropic cache TTL is fixed at'))).toBe(true);
    });

    it('drops the pre-GPT-5.6 OpenAI retention settings', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'openai',
            modelPolicy: { type: 'latestStable' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false },
            cacheWindows: {
                anthropicTtl: '1h',
                googleTtlSeconds: 900,
                openaiRetention: 'in_memory',
                openaiInMemoryWindowMinutes: 10
            }
        } as unknown as AiSettingsV1);

        expect(result.value.cacheWindows).not.toHaveProperty('openaiRetention');
        expect(result.value.cacheWindows).not.toHaveProperty('openaiInMemoryWindowMinutes');
        expect(result.value.cacheWindows?.googleTtlSeconds).toBe(900);
    });

    it('caps persisted Gemini explicit cache windows to the short session default', () => {
        const result = validateAiSettings({
            schemaVersion: 1,
            provider: 'google',
            modelPolicy: { type: 'latestStable' },
            overrides: {},
            privacy: { allowTelemetry: false, allowProviderSnapshot: false },
            cacheWindows: {
                anthropicTtl: '1h',
                googleTtlSeconds: 86_400,
                openaiRetention: '24h',
                openaiInMemoryWindowMinutes: 60
            }
        } as unknown as AiSettingsV1);

        expect(result.value.cacheWindows?.googleTtlSeconds).toBe(900);
    });
});
