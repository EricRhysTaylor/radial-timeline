import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { deleteSecret, getSecret, hasSecret, isSecretStorageAvailable, setSecret } from './secretStorage';

describe('secretStorage compatibility', () => {
    it('supports modern Obsidian secret APIs and normalizes dotted key names', async () => {
        const store = new Map<string, string>();
        const app = {
            secretStorage: {
                getSecret: (id: string) => store.get(id) ?? null,
                setSecret: (id: string, value: string) => {
                    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
                        throw new Error(`Invalid secret id: ${id}`);
                    }
                    store.set(id, value);
                },
                listSecrets: () => Array.from(store.keys())
            }
        };

        expect(isSecretStorageAvailable(app as any)).toBe(true);
        expect(await setSecret(app as any, 'rt.anthropic.api-key', 'anthropic-secret')).toBe(true);
        expect(store.get('rt-anthropic-api-key')).toBe('anthropic-secret');
        expect(await getSecret(app as any, 'rt.anthropic.api-key')).toBe('anthropic-secret');
        expect(await hasSecret(app as any, 'rt.anthropic.api-key')).toBe(true);
    });

    it('supports legacy get/set/has methods', async () => {
        const store = new Map<string, string>();
        const app = {
            secretStorage: {
                get: async (id: string) => store.get(id) ?? null,
                has: async (id: string) => store.has(id),
                set: async (id: string, value: string) => {
                    store.set(id, value);
                }
            }
        };

        expect(isSecretStorageAvailable(app as any)).toBe(true);
        expect(await setSecret(app as any, 'rt.openai.api-key', 'openai-secret')).toBe(true);
        expect(store.get('rt.openai.api-key')).toBe('openai-secret');
        expect(await getSecret(app as any, 'rt.openai.api-key')).toBe('openai-secret');
        expect(await hasSecret(app as any, 'rt.openai.api-key')).toBe(true);
    });
});

describe('deleteSecret', () => {
    /**
     * Obsidian's own secret storage, as in 1.15.1: getSecret, setSecret,
     * listSecrets and deleteSecret, with no delete or remove. Ids are
     * kebab-case; a dotted id is refused.
     */
    function obsidianSecretStorage() {
        const store = new Map<string, string>();
        const valid = (id: string) => {
            if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(`Invalid secret id: ${id}`);
            return id;
        };
        return {
            store,
            getSecret: (id: string) => store.get(valid(id)) ?? null,
            setSecret: (id: string, value: string) => { store.set(valid(id), value); },
            listSecrets: () => Array.from(store.keys()),
            deleteSecret: (id: string) => { store.delete(valid(id)); },
        };
    }
    const appWith = (secretStorage: object) => ({ secretStorage }) as unknown as App; // SAFE: these helpers read only app.secretStorage

    it('deletes a key from a storage that has only deleteSecret', async () => {
        const storage = obsidianSecretStorage();
        const app = appWith(storage);
        expect(await setSecret(app, 'rt.community-share.connection-secret', 'rtcs_test')).toBe(true);
        expect(await getSecret(app, 'rt.community-share.connection-secret')).toBe('rtcs_test');

        expect(await deleteSecret(app, 'rt.community-share.connection-secret')).toBe(true);

        expect(await getSecret(app, 'rt.community-share.connection-secret')).toBeNull();
        expect(await hasSecret(app, 'rt.community-share.connection-secret')).toBe(false);
        expect(storage.store.size).toBe(0);
    });

    it('still uses delete on a storage that names it so', async () => {
        const store = new Map<string, string>([['rt.openai.api-key', 'openai-secret']]);
        const app = appWith({
            get: (id: string) => store.get(id) ?? null,
            set: (id: string, value: string) => { store.set(id, value); },
            delete: (id: string) => { store.delete(id); },
        });

        expect(await deleteSecret(app, 'rt.openai.api-key')).toBe(true);
        expect(await getSecret(app, 'rt.openai.api-key')).toBeNull();
    });

    it('removes the secret under every spelling, not only the first', async () => {
        // An older storage that kept the dotted id as well as the kebab-case one.
        const store = new Map<string, string>([
            ['rt-community-share-connection-secret', 'rtcs_new'],
            ['rt.community-share.connection-secret', 'rtcs_old'],
        ]);
        const app = appWith({
            getSecret: (id: string) => store.get(id) ?? null,
            setSecret: (id: string, value: string) => { store.set(id, value); },
            deleteSecret: (id: string) => { store.delete(id); },
        });
        expect(await deleteSecret(app, 'rt.community-share.connection-secret')).toBe(true);
        expect(store.size).toBe(0);
        expect(await getSecret(app, 'rt.community-share.connection-secret')).toBeNull();
    });

    it('empties the secret on an Obsidian without deleteSecret', async () => {
        const store = new Map<string, string>([['rt-community-share-connection-secret', 'rtcs_removed-computer']]);
        const app = appWith({
            getSecret: (id: string) => store.get(id) ?? null,
            setSecret: (id: string, value: string) => { store.set(id, value); },
        });
        expect(await deleteSecret(app, 'rt.community-share.connection-secret')).toBe(true);
        expect(await getSecret(app, 'rt.community-share.connection-secret')).toBeNull();
    });

    it('answers false when the secret is still there afterwards', async () => {
        const app = appWith({ getSecret: () => 'value', setSecret: () => undefined, deleteSecret: () => undefined });
        expect(await deleteSecret(app, 'rt.openai.api-key')).toBe(false);
    });

    it('answers false when the storage has no way to delete', async () => {
        const app = appWith({ getSecret: () => 'value', setSecret: () => undefined });
        expect(await deleteSecret(app, 'rt.openai.api-key')).toBe(false);
    });
});
