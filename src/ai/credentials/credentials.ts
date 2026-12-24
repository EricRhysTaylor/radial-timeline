import type RadialTimelinePlugin from '../../main';
import {
    buildDefaultAiSettings,
    DEFAULT_CREDENTIAL_SECRET_IDS,
    type CredentialSecretField,
    type CredentialSecretProvider
} from '../settings/aiSettings';
import { hasLegacyAiKeys, localKeyOf, localServerOf } from '../settings/migrateAiSettings';
import { validateAiSettings } from '../settings/validateAiSettings';
import type { AIProviderId, AiSettingsV1 } from '../types';
import { looksLikeRawApiKey } from './rawKeyShape';
import { getSecret, isSecretStorageAvailable, lookUpSecret, setSecret } from './secretStorage';

export type CredentialProvider = AIProviderId;

const CREDENTIAL_PROVIDERS: CredentialSecretProvider[] = ['openai', 'anthropic', 'google', 'ollama'];

function toCanonicalProvider(provider: CredentialProvider): CredentialSecretProvider | null {
    return CREDENTIAL_PROVIDERS.find(candidate => candidate === provider) ?? null; // SAFE: disabled or unsupported providers have no credential
}

function toSecretField(provider: CredentialSecretProvider): CredentialSecretField {
    if (provider === 'openai') return 'openaiSecretId';
    if (provider === 'anthropic') return 'anthropicSecretId';
    if (provider === 'google') return 'googleSecretId';
    return 'ollamaSecretId';
}

function toLegacySettingField(provider: CredentialSecretProvider): 'openaiApiKey' | 'anthropicApiKey' | 'geminiApiKey' | 'localApiKey' {
    if (provider === 'openai') return 'openaiApiKey';
    if (provider === 'anthropic') return 'anthropicApiKey';
    if (provider === 'google') return 'geminiApiKey';
    return 'localApiKey';
}

function getAiSettings(plugin: KeyMigrationHost): AiSettingsV1 {
    const validated = validateAiSettings(plugin.settings.aiSettings ?? buildDefaultAiSettings());
    if (validated.warnings.length) {
        plugin.settings.aiSettings = validated.value;
    }
    return validated.value;
}

function getLegacyValue(plugin: KeyMigrationHost, provider: CredentialSecretProvider): string {
    const field = toLegacySettingField(provider);
    const value = (plugin.settings as unknown as Record<string, unknown>)[field];
    return typeof value === 'string' ? value.trim() : '';
}

export function getDefaultCredentialSecretId(provider: CredentialProvider): string {
    const canonical = toCanonicalProvider(provider);
    if (!canonical) return '';
    return DEFAULT_CREDENTIAL_SECRET_IDS[toSecretField(canonical)];
}

export function getCredentialSecretId(
    aiSettings: AiSettingsV1,
    provider: CredentialProvider
): string {
    const canonical = toCanonicalProvider(provider);
    if (!canonical) return '';
    const field = toSecretField(canonical);
    const value = aiSettings.credentials?.[field];
    return typeof value === 'string' ? value.trim() : '';
}

export function setCredentialSecretId(
    aiSettings: AiSettingsV1,
    provider: CredentialProvider,
    secretId: string
): void {
    const canonical = toCanonicalProvider(provider);
    if (!canonical) return;
    const trimmed = secretId.trim();
    if (looksLikeRawApiKey(trimmed)) return;
    const field = toSecretField(canonical);
    if (!aiSettings.credentials) aiSettings.credentials = {};
    aiSettings.credentials[field] = trimmed;
}

export async function getCredential(
    plugin: RadialTimelinePlugin,
    provider: CredentialProvider,
    resolvedCredential?: string
): Promise<string> {
    const canonical = toCanonicalProvider(provider);
    if (!canonical) return '';
    if (resolvedCredential !== undefined) return resolvedCredential;

    const aiSettings = getAiSettings(plugin);
    const secretId = getCredentialSecretId(aiSettings, canonical);
    if (secretId && isSecretStorageAvailable(plugin.app)) {
        const secret = await getSecret(plugin.app, secretId);
        if (secret) return secret;
    }
    return '';
}

export interface KeyMigrationResult {
    migratedProviders: CredentialSecretProvider[];
    skippedProviders: CredentialSecretProvider[];
    warnings: string[];
}

/** What moving the older fields needs of the plugin. Loading gives it settings that are not the plugin's yet. */
export type KeyMigrationHost = Pick<RadialTimelinePlugin, 'app' | 'settings' | 'saveSettings'>;

export async function migrateLegacyKeysToSecretStorage(
    plugin: KeyMigrationHost
): Promise<KeyMigrationResult> {
    const result: KeyMigrationResult = {
        migratedProviders: [],
        skippedProviders: [],
        warnings: []
    };

    if (!isSecretStorageAvailable(plugin.app)) {
        result.warnings.push('Secure key saving is unavailable in this Obsidian version.');
        return result;
    }

    const aiSettings = getAiSettings(plugin);
    const providers = CREDENTIAL_PROVIDERS;
    let changed = false;

    for (const provider of providers) {
        const legacy = getLegacyValue(plugin, provider);
        if (!legacy) {
            result.skippedProviders.push(provider);
            continue;
        }

        // The Local server was changed while its key waited: a key never goes to another server.
        if (provider === 'ollama' && localKeyOf(plugin.settings)?.[1] !== localServerOf(plugin.settings)) {
            (plugin.settings as unknown as Record<string, unknown>)[toLegacySettingField(provider)] = '';
            changed = true;
            result.skippedProviders.push(provider);
            continue;
        }

        const field = toSecretField(provider);
        const secretId = (aiSettings.credentials?.[field] || '').trim();
        if (!secretId) {
            result.warnings.push(`${provider} saved key name is missing; skipping migration for this provider.`);
            result.skippedProviders.push(provider);
            continue;
        }

        // A key already in secret storage is the one in use, so an older one never replaces it. A new one is read
        // back before the old field is emptied. While storage can't be read, neither is known, so nothing moves.
        const inUse = await lookUpSecret(plugin.app, secretId);
        const stored = inUse.entry !== null
            || (!inUse.failed && await setSecret(plugin.app, secretId, legacy) && await getSecret(plugin.app, secretId) === legacy);
        if (!stored) {
            result.warnings.push(`${provider} key could not be saved privately.`);
            result.skippedProviders.push(provider);
            continue;
        }

        (plugin.settings as unknown as Record<string, unknown>)[toLegacySettingField(provider)] = '';
        changed = true;
        result.migratedProviders.push(provider);
    }

    // Remove any stale raw-key payload from canonical credentials object.
    aiSettings.credentials = {
        openaiSecretId: aiSettings.credentials?.openaiSecretId,
        anthropicSecretId: aiSettings.credentials?.anthropicSecretId,
        googleSecretId: aiSettings.credentials?.googleSecretId,
        ollamaSecretId: aiSettings.credentials?.ollamaSecretId
    };
    plugin.settings.aiSettings = aiSettings;
    changed = changed || result.migratedProviders.length > 0;

    if (changed) {
        await plugin.saveSettings();
    }

    return result;
}

export function needsLegacyKeyMigration(plugin: Pick<KeyMigrationHost, 'settings'>): boolean {
    return hasLegacyAiKeys(plugin.settings);
}
