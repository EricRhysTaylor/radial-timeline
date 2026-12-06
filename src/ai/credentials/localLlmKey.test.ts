import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { getCredential, setCredentialSecretId } from './credentials';
import { ensureLocalLlmKeyId, hasLocalLlmKey, removeLocalLlmKey, saveLocalLlmKey } from './localLlmKey';

function setup(withStorage = true) {
    const store = new Map<string, string>();
    const app = {
        secretStorage: withStorage
            ? {
                getSecret: async (key: string) => store.get(key) ?? null,
                setSecret: async (key: string, value: string) => { store.set(key, value); },
                deleteSecret: async (key: string) => { store.delete(key); },
                listSecrets: async () => [...store.keys()]
            }
            : undefined
    } as unknown as App;
    const aiSettings = buildDefaultAiSettings();
    const plugin = { app, settings: { aiSettings } };
    return { app, aiSettings, plugin, store };
}

describe('Local LLM API key (issue #78)', () => {
    it('saves a key that every Local request then reads', async () => {
        const { app, aiSettings, plugin } = setup();
        expect(await getCredential(plugin as never, 'ollama')).toBe('');

        const result = await saveLocalLlmKey(app, aiSettings, '  localai-secret-key  ');

        expect(result.saved).toBe(true);
        expect(await hasLocalLlmKey(app, aiSettings)).toBe(true);
        expect(await getCredential(plugin as never, 'ollama')).toBe('localai-secret-key');
    });

    it('fills in the default key name when settings have none', async () => {
        const { app, aiSettings, plugin } = setup();
        setCredentialSecretId(aiSettings, 'ollama', '');

        const result = await saveLocalLlmKey(app, aiSettings, 'k-123456');

        expect(result).toEqual({ saved: true, settingsChanged: true });
        expect(ensureLocalLlmKeyId(aiSettings)).toEqual({ secretId: 'rt.ollama.api-key', changed: false });
        expect(await getCredential(plugin as never, 'ollama')).toBe('k-123456');
    });

    it('removes the key so requests go out without one', async () => {
        const { app, aiSettings, plugin } = setup();
        await saveLocalLlmKey(app, aiSettings, 'k-123456');

        expect(await removeLocalLlmKey(app, aiSettings)).toBe(true);
        expect(await hasLocalLlmKey(app, aiSettings)).toBe(false);
        expect(await getCredential(plugin as never, 'ollama')).toBe('');
    });

    it('saves nothing for an empty key', async () => {
        const { app, aiSettings, store } = setup();
        expect(await saveLocalLlmKey(app, aiSettings, '   ')).toEqual({ saved: false, settingsChanged: false });
        expect(store.size).toBe(0);
    });

    it('reports a failed save when Obsidian has no secret storage', async () => {
        const { app, aiSettings } = setup(false);
        expect((await saveLocalLlmKey(app, aiSettings, 'k-123456')).saved).toBe(false);
        expect(await hasLocalLlmKey(app, aiSettings)).toBe(false);
    });
});
