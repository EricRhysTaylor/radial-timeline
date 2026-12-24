import { kebabSlug } from '../../utils/slug';
import type { App } from 'obsidian';

type MaybePromise<T> = T | Promise<T>;

type AnySecretStorage = {
    get?: (key: string) => MaybePromise<string | null | undefined>;
    has?: (key: string) => MaybePromise<boolean>;
    set?: (key: string, value: string) => MaybePromise<void>;
    store?: (key: string, value: string) => MaybePromise<void>;
    delete?: (key: string) => MaybePromise<void>;
    remove?: (key: string) => MaybePromise<void>;
    getSecret?: (key: string) => MaybePromise<string | null | undefined>;
    setSecret?: (key: string, value: string) => MaybePromise<void>;
    deleteSecret?: (key: string) => MaybePromise<void>;
    listSecrets?: () => MaybePromise<string[]>;
};

function getStorage(app: App): AnySecretStorage | null {
    const storage = (app as unknown as { secretStorage?: AnySecretStorage }).secretStorage;
    if (!storage || typeof storage !== 'object') return null;
    const hasReadMethod = typeof storage.get === 'function' || typeof storage.getSecret === 'function';
    if (!hasReadMethod) return null;
    return storage;
}

function normalizeSecretId(secretId: string): string {
    return kebabSlug(secretId, '');
}

function getSecretCandidates(storage: AnySecretStorage, secretId: string): string[] {
    const raw = secretId.trim();
    if (!raw.length) return [];
    const normalized = normalizeSecretId(raw);
    if (!normalized.length) return [];
    const usesModernSecretApi = typeof storage.getSecret === 'function' || typeof storage.setSecret === 'function';
    if (!usesModernSecretApi || raw === normalized) return [raw];
    return [normalized, raw];
}

/** Name a new write will try first. Existing secrets may use a legacy spelling. */
export function preferredSecretName(app: App, secretId: string): string {
    const storage = getStorage(app);
    return storage ? getSecretCandidates(storage, secretId)[0] ?? secretId : secretId;
}

export function isSecretStorageAvailable(app: App): boolean {
    const storage = getStorage(app);
    if (!storage) return false;
    return typeof storage.setSecret === 'function'
        || typeof storage.set === 'function'
        || typeof storage.store === 'function';
}

export async function getSecret(app: App, secretId: string): Promise<string | null> {
    return (await readSecretEntry(app, secretId))?.value ?? null;
}

export async function readSecretEntry(app: App, secretId: string): Promise<{ id: string; value: string } | null> {
    return (await lookUpSecret(app, secretId)).entry;
}

/** `failed` when the storage could not be read, so a missing entry doesn't mean that nothing is stored. */
export async function lookUpSecret(app: App, secretId: string): Promise<{ entry: { id: string; value: string } | null; failed: boolean }> {
    const storage = getStorage(app);
    if (!storage) return { entry: null, failed: true };
    const candidates = getSecretCandidates(storage, secretId || '');
    let failed = false;
    for (const id of candidates) {
        try {
            const value = typeof storage.getSecret === 'function'
                ? await storage.getSecret(id)
                : await storage.get?.(id);
            if (!value || typeof value !== 'string') continue;
            const trimmed = value.trim();
            if (trimmed.length) return { entry: { id, value: trimmed }, failed: false };
        } catch {
            // Obsidian refuses an older spelling it never stores (a dotted id), which says nothing about the storage.
            if (id === candidates[0]) failed = true;
            continue;
        }
    }
    return { entry: null, failed };
}

export async function hasSecret(app: App, secretId: string): Promise<boolean> {
    const storage = getStorage(app);
    if (!storage) return false;
    const candidates = getSecretCandidates(storage, secretId || '');
    if (!candidates.length) return false;
    try {
        if (typeof storage.listSecrets === 'function') {
            const listed = await storage.listSecrets();
            if (!Array.isArray(listed)) return false;
            const ids = new Set(listed.map(id => String(id).trim()).filter(Boolean));
            return candidates.some(id => ids.has(id));
        }
    } catch {
        // Fall back to per-id checks below.
    }
    if (typeof storage.has === 'function') {
        for (const id of candidates) {
            try {
                if (await storage.has(id)) return true;
            } catch {
                continue;
            }
        }
        return false;
    }
    return !!(await getSecret(app, secretId));
}

export async function setSecret(app: App, secretId: string, secretValue: string): Promise<boolean> {
    const storage = getStorage(app);
    if (!storage) return false;
    const ids = getSecretCandidates(storage, secretId || '');
    if (!ids.length) return false;
    const value = (secretValue || '').trim();
    if (!value.length) return false;
    for (const id of ids) {
        try {
            if (typeof storage.setSecret === 'function') {
                await storage.setSecret(id, value);
                return true;
            }
            if (typeof storage.set === 'function') {
                await storage.set(id, value);
                return true;
            }
            if (typeof storage.store === 'function') {
                await storage.store(id, value);
                return true;
            }
        } catch {
            continue;
        }
    }
    return false;
}

/**
 * Remove a secret under every spelling a read would find it by, then read
 * again: true only when none remains. An Obsidian without a delete method has
 * the secret emptied, which every read here treats as no secret.
 */
export async function deleteSecret(app: App, secretId: string): Promise<boolean> {
    const storage = getStorage(app);
    if (!storage) return false;
    const ids = getSecretCandidates(storage, secretId || '');
    if (!ids.length) return false;
    for (const id of ids) {
        try {
            await removeOne(storage, id);
        } catch { // SAFE: Obsidian refuses a spelling it never stores (a dotted id); the read below decides whether any remains
            continue;
        }
    }
    return (await getSecret(app, secretId)) === null;
}

async function removeOne(storage: AnySecretStorage, id: string): Promise<void> {
    // Obsidian's own secret storage (checked in 1.15.1) has deleteSecret, not delete or remove.
    if (typeof storage.deleteSecret === 'function') return storage.deleteSecret(id);
    if (typeof storage.delete === 'function') return storage.delete(id);
    if (typeof storage.remove === 'function') return storage.remove(id);
    if (typeof storage.setSecret === 'function') return storage.setSecret(id, '');
    if (typeof storage.set === 'function') return storage.set(id, '');
    if (typeof storage.store === 'function') return storage.store(id, '');
}
