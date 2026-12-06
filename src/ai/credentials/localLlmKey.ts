import type { App } from 'obsidian';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AiSettingsV1 } from '../types';
import { getCredentialSecretId, setCredentialSecretId } from './credentials';
import { deleteSecret, hasSecret, setSecret } from './secretStorage';

/**
 * The optional API key for a Local server that asks for one (radial-timeline
 * issue #78: LocalAI behind authentication). The request path already sends
 * `Authorization: Bearer <key>` whenever the `ollama` credential holds a key
 * (localLlm/transport.ts); this is the one place Settings saves or removes it.
 * The key lives only in Obsidian's secret storage, under the saved key name.
 */
const DEFAULT_LOCAL_KEY_ID = buildDefaultAiSettings().credentials?.ollamaSecretId ?? 'rt.ollama.api-key';

/** The key name to use, filling in the default when none is saved yet. */
export function ensureLocalLlmKeyId(aiSettings: AiSettingsV1): { secretId: string; changed: boolean } {
    const existing = getCredentialSecretId(aiSettings, 'ollama');
    if (existing) return { secretId: existing, changed: false };
    setCredentialSecretId(aiSettings, 'ollama', DEFAULT_LOCAL_KEY_ID);
    return { secretId: DEFAULT_LOCAL_KEY_ID, changed: true };
}

export async function hasLocalLlmKey(app: App, aiSettings: AiSettingsV1): Promise<boolean> {
    const secretId = getCredentialSecretId(aiSettings, 'ollama');
    return secretId ? hasSecret(app, secretId) : false;
}

/** Save the key; false when it is empty or secret storage refused it. */
export async function saveLocalLlmKey(app: App, aiSettings: AiSettingsV1, value: string): Promise<{ saved: boolean; settingsChanged: boolean }> {
    const key = value.trim();
    if (!key) return { saved: false, settingsChanged: false };
    const { secretId, changed } = ensureLocalLlmKeyId(aiSettings);
    const saved = await setSecret(app, secretId, key);
    return { saved, settingsChanged: changed };
}

/** Remove the key; true when no key remains. */
export async function removeLocalLlmKey(app: App, aiSettings: AiSettingsV1): Promise<boolean> {
    const secretId = getCredentialSecretId(aiSettings, 'ollama');
    if (!secretId) return true;
    return deleteSecret(app, secretId);
}
