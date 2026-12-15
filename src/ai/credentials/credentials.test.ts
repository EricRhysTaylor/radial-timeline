import { describe, expect, it } from 'vitest';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { validateAiSettings } from '../settings/validateAiSettings';
import { getCredential, migrateLegacyKeysToSecretStorage, setCredentialSecretId } from './credentials';
import { looksLikeRawApiKey } from './rawKeyShape';

type MockPlugin = {
    app: {
        secretStorage?: {
            get: (key: string) => Promise<string | null>;
            has: (key: string) => Promise<boolean>;
            set?: (key: string, value: string) => Promise<void>;
            delete?: (key: string) => Promise<void>;
        };
    };
    settings: Record<string, unknown>;
    saveSettings: () => Promise<void>;
};

function createPlugin(options?: {
    openaiKey?: string;
    anthropicKey?: string;
    geminiKey?: string;
    withSecretStorage?: boolean;
}) {
    const store = new Map<string, string>();
    const withSecretStorage = options?.withSecretStorage ?? true;
    const plugin: MockPlugin = {
        app: {
            secretStorage: withSecretStorage
                ? {
                    get: async (key: string) => store.get(key) ?? null,
                    has: async (key: string) => store.has(key),
                    set: async (key: string, value: string) => { store.set(key, value); },
                    delete: async (key: string) => { store.delete(key); }
                }
                : undefined
        },
        settings: {
            aiSettings: buildDefaultAiSettings(),
            openaiApiKey: options?.openaiKey ?? '',
            anthropicApiKey: options?.anthropicKey ?? '',
            geminiApiKey: options?.geminiKey ?? '',
            localApiKey: ''
        },
        saveSettings: async () => undefined
    };
    return { plugin, store };
}

describe('AI credentials', () => {
    it('migration moves legacy key values into Secret Storage and clears legacy fields', async () => {
        const { plugin, store } = createPlugin({
            openaiKey: 'legacy-openai',
            anthropicKey: 'legacy-anthropic',
            geminiKey: 'legacy-google'
        });

        const result = await migrateLegacyKeysToSecretStorage(plugin as any);
        expect(result.migratedProviders).toEqual(['openai', 'anthropic', 'google']);
        expect(plugin.settings.openaiApiKey).toBe('');
        expect(plugin.settings.anthropicApiKey).toBe('');
        expect(plugin.settings.geminiApiKey).toBe('');
        expect(store.get(plugin.settings.aiSettings.credentials.openaiSecretId)).toBe('legacy-openai');
        expect(store.get(plugin.settings.aiSettings.credentials.anthropicSecretId)).toBe('legacy-anthropic');
        expect(store.get(plugin.settings.aiSettings.credentials.googleSecretId)).toBe('legacy-google');
    });

    it('credential resolution prefers Secret Storage over legacy settings values', async () => {
        const { plugin, store } = createPlugin({
            openaiKey: 'legacy-openai'
        });
        const secretId = plugin.settings.aiSettings.credentials.openaiSecretId;
        store.set(secretId, 'secure-openai');

        const credential = await getCredential(plugin as any, 'openai');
        expect(credential).toBe('secure-openai');
    });

    it('credential resolution does not fall back to legacy plaintext settings after cleanup', async () => {
        const { plugin } = createPlugin({
            openaiKey: 'legacy-openai'
        });

        const credential = await getCredential(plugin as any, 'openai');
        expect(credential).toBe('');
    });

    it('settings serialization contains no raw key material after migration', async () => {
        const { plugin } = createPlugin({
            openaiKey: 'secret-one',
            anthropicKey: 'secret-two',
            geminiKey: 'secret-three'
        });
        await migrateLegacyKeysToSecretStorage(plugin as any);

        const serialized = JSON.stringify(plugin.settings);
        expect(serialized.includes('secret-one')).toBe(false);
        expect(serialized.includes('secret-two')).toBe(false);
        expect(serialized.includes('secret-three')).toBe(false);
        expect(serialized.includes('openaiSecretId')).toBe(true);
        expect(serialized.includes('anthropicSecretId')).toBe(true);
        expect(serialized.includes('googleSecretId')).toBe(true);
    });

    it('detects raw API keys across provider formats and heals pre-existing raw keys in secret-name settings', () => {
        const fakeAnthropic = ['sk', 'ant', 'fixture1234567890abcdef'].join('-');
        const fakeOpenAiProj = ['sk', 'proj', 'fixture1234567890abcdef'].join('-');
        const fakeGroq = ['gsk', 'fixture1234567890abcdef'].join('_');
        const fakeGoogle = ['AIza', 'SyFixture1234567890abcdef'].join('');
        const fakeHf = ['hf', 'fixture1234567890abcdef'].join('_');
        const fakeBearer = `Bearer ${['sk', 'fixture1234567890abcdef'].join('-')}`;

        expect(looksLikeRawApiKey(fakeAnthropic)).toBe(true);
        expect(looksLikeRawApiKey(fakeOpenAiProj)).toBe(true);
        expect(looksLikeRawApiKey(fakeGroq)).toBe(true);
        expect(looksLikeRawApiKey(fakeGoogle)).toBe(true);
        expect(looksLikeRawApiKey(fakeHf)).toBe(true);
        expect(looksLikeRawApiKey(fakeBearer)).toBe(true);
        // Real keys whose random part is broken up by - and _ (most Google keys).
        expect(looksLikeRawApiKey(['AIzaSyD', '9tSrke72PouQMnMX', 'a7eZSW0jkFMBWY'].join('-'))).toBe(true);
        expect(looksLikeRawApiKey(['sk', 'ant', 'api03', 'Ab_cD3fGh', 'IjK_lMn0pQr', 'StUv_WxYz12', 'AbCd_EfGh34', 'IjKl_MnOp56', 'QrSt_UvWx78', 'YzAb_CdEf90', 'GhIj', 'KlMnAA'].join('-'))).toBe(true);
        expect(looksLikeRawApiKey('rt.openai.api-key')).toBe(false);
        expect(looksLikeRawApiKey('openai-main')).toBe(false);
        // An author's own names that start like a key prefix stay names.
        expect(looksLikeRawApiKey('sk-anthropic-personal')).toBe(false);
        expect(looksLikeRawApiKey('sk-openai-work-account-2024')).toBe(false);
        expect(looksLikeRawApiKey('hf_token_for_reading')).toBe(false);
        expect(looksLikeRawApiKey('pk-main')).toBe(false);

        const ai = buildDefaultAiSettings();
        setCredentialSecretId(ai, 'openai', fakeOpenAiProj);
        expect(ai.credentials?.openaiSecretId).toBe('rt.openai.api-key');

        const dirty = buildDefaultAiSettings();
        dirty.credentials = { ...dirty.credentials, openaiSecretId: fakeGroq };
        const validated = validateAiSettings(dirty);
        expect(validated.value.credentials?.openaiSecretId).toBe('rt.openai.api-key');
        expect(validated.warnings.some(w => w.includes('Ignored raw API key'))).toBe(true);

        // Loading settings keeps an author's own name, even one that starts like a key.
        const named = buildDefaultAiSettings();
        named.credentials = { ...named.credentials, anthropicSecretId: 'sk-anthropic-personal' };
        expect(validateAiSettings(named).value.credentials?.anthropicSecretId).toBe('sk-anthropic-personal');
    });
});
