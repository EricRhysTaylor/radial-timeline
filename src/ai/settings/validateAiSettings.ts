import type { AiSettingsV1, AIProviderId, AnthropicCacheTtl, DeclarableLocalCapability, LocalLlmBackendId, LocalLlmConfigurationMode, LocalLlmJsonMode } from '../types';
import { ANTHROPIC_REQUESTED_CACHE_TTL, buildDefaultAiSettings, cloneBuiltInRoleTemplates, DECLARABLE_LOCAL_CAPABILITIES, isValidLocalAnswerLimit, isValidLocalContextWindow, LOCAL_ANSWER_LIMIT_MIN, LOCAL_WAIT_MINUTES_MAX, LOCAL_WAIT_MINUTES_MIN } from './aiSettings';
import { BUILTIN_MODELS } from '../registry/builtinModels';
import { resolveRetiredAlias } from '../registry/retiredModels';
import { buildLocalLlmModelIdentity } from '../localLlm/identity';
import { isLocalMemoryTier, UNKNOWN_COUNTRY } from '../localLlm/localModelList';
import {
    GEMINI_CACHE_TTL_DEFAULT_SECONDS,
    normalizeGeminiCacheTtlSeconds
} from './cacheWindows';
import { looksLikeRawApiKey } from '../credentials/rawKeyShape';

export interface AiSettingsValidationResult {
    value: AiSettingsV1;
    warnings: string[];
    /** Set when a pin on a retired model moved to its same-lane successor. */
    retiredPinSwap?: { from: string; to: string; toLabel: string };
}

const VALID_PROVIDERS: AIProviderId[] = ['openai', 'anthropic', 'google', 'ollama', 'none'];
const VALID_LOCAL_LLM_BACKENDS: LocalLlmBackendId[] = ['ollama', 'lmStudio', 'openaiCompatible'];
const VALID_LOCAL_LLM_CONFIGURATION_MODES: LocalLlmConfigurationMode[] = ['auto', 'custom'];
const VALID_LOCAL_LLM_JSON_MODES: LocalLlmJsonMode[] = ['response_format', 'prompt_only'];

function hasAlias(alias?: string): boolean {
    if (!alias) return false;
    return BUILTIN_MODELS.some(model => model.alias === alias);
}

export function validateAiSettings(input?: AiSettingsV1 | null): AiSettingsValidationResult {
    const warnings: string[] = [];
    const defaults = buildDefaultAiSettings();
    const pickSecretId = (value: unknown): string | undefined => {
        if (typeof value !== 'string') return undefined;
        const trimmed = value.trim();
        if (!trimmed.length) return undefined;
        if (looksLikeRawApiKey(trimmed)) {
            warnings.push('Ignored raw API key found in credential secret-name field; falling back to default secret name.');
            return undefined;
        }
        return trimmed;
    };

    const inputCredentials = (input?.credentials && typeof input.credentials === 'object')
        ? input.credentials as Record<string, unknown>
        : {};

    const normalizeRoleTemplates = (): NonNullable<AiSettingsV1['roleTemplates']> => {
        const defaultsList = cloneBuiltInRoleTemplates();
        if (!Array.isArray(input?.roleTemplates) || input.roleTemplates.length === 0) {
            return defaultsList;
        }
        const normalized = input.roleTemplates
            .filter(entry => entry && typeof entry === 'object')
            .map(entry => {
                const template = entry as unknown as Record<string, unknown>;
                const id = typeof template.id === 'string' ? template.id.trim() : '';
                const name = typeof template.name === 'string' ? template.name.trim() : '';
                const prompt = typeof template.prompt === 'string' ? template.prompt.trim() : '';
                if (!id || !prompt) return null;
                return {
                    id,
                    name: name || id,
                    prompt,
                    isBuiltIn: !!template.isBuiltIn
                };
            })
            .filter((entry): entry is NonNullable<AiSettingsV1['roleTemplates']>[number] => !!entry);
        return normalized.length ? normalized : defaultsList;
    };

    const defaultCacheWindows = defaults.cacheWindows ?? {
        anthropicTtl: ANTHROPIC_REQUESTED_CACHE_TTL,
        googleTtlSeconds: GEMINI_CACHE_TTL_DEFAULT_SECONDS
    };

    const value: AiSettingsV1 = {
        ...defaults,
        ...(input || {}),
        overrides: {
            ...defaults.overrides,
            ...(input?.overrides || {})
        },
        aiAccessProfile: {
            ...defaults.aiAccessProfile,
            ...(input?.aiAccessProfile || {})
        },
        privacy: {
            ...defaults.privacy,
            ...(input?.privacy || {})
        },
        // MERGE, not "input or defaults". The previous form meant a vault that
        // had ever persisted `featureProfiles: {}` — i.e. every existing
        // install — could never receive a new default profile, so a shipped
        // default would silently apply to new users only. Author-set keys
        // still win; defaults only fill gaps.
        featureProfiles: {
            ...(defaults.featureProfiles || {}),
            ...(input?.featureProfiles || {})
        },
        appliedMigrations: Array.isArray(input?.appliedMigrations)
            ? input.appliedMigrations.filter((id): id is string => typeof id === 'string')
            : [],
        roleTemplates: normalizeRoleTemplates(),
        localLlm: {
            ...defaults.localLlm,
            ...(((input?.localLlm && typeof input.localLlm === 'object') ? input.localLlm : {}) || {})
        },
        credentials: {
            openaiSecretId: pickSecretId(inputCredentials.openaiSecretId) ?? defaults.credentials?.openaiSecretId,
            anthropicSecretId: pickSecretId(inputCredentials.anthropicSecretId) ?? defaults.credentials?.anthropicSecretId,
            googleSecretId: pickSecretId(inputCredentials.googleSecretId) ?? defaults.credentials?.googleSecretId,
            ollamaSecretId: pickSecretId(inputCredentials.ollamaSecretId) ?? defaults.credentials?.ollamaSecretId
        },
        connections: {
            ...defaults.connections,
            ...(input?.connections || {})
        },
        cacheWindows: {
            ...defaultCacheWindows,
            ...(((input?.cacheWindows && typeof input.cacheWindows === 'object') ? input.cacheWindows : {}) || {})
        }
    };

    if (!VALID_PROVIDERS.includes(value.provider)) {
        warnings.push(`Unknown provider "${String(value.provider)}"; using default provider.`);
        value.provider = defaults.provider;
    }

    if (!VALID_LOCAL_LLM_BACKENDS.includes(value.localLlm.backend)) {
        warnings.push(`Unknown Local LLM backend "${String(value.localLlm.backend)}"; using default backend.`);
        value.localLlm.backend = defaults.localLlm.backend;
    }

    if (!VALID_LOCAL_LLM_CONFIGURATION_MODES.includes(value.localLlm.configurationMode)) {
        value.localLlm.configurationMode = defaults.localLlm.configurationMode;
    }

    if (typeof value.localLlm.baseUrl !== 'string' || !value.localLlm.baseUrl.trim()) {
        value.localLlm.baseUrl = defaults.localLlm.baseUrl;
    } else {
        value.localLlm.baseUrl = value.localLlm.baseUrl.trim();
    }

    if (typeof value.localLlm.defaultModelId !== 'string' || !value.localLlm.defaultModelId.trim()) {
        const pinnedAlias = value.modelPolicy.type === 'pinned' ? value.modelPolicy.pinnedAlias?.trim() : '';
        const pinnedModel = pinnedAlias
            ? BUILTIN_MODELS.find(model => model.provider === 'ollama' && model.alias === pinnedAlias)
            : undefined;
        value.localLlm.defaultModelId = pinnedModel?.id ?? defaults.localLlm.defaultModelId;
    } else {
        value.localLlm.defaultModelId = value.localLlm.defaultModelId.trim();
    }

    value.localLlm.enabled = value.localLlm.enabled !== false;
    // Only an explicit true from the author's toggle opts in.
    value.localLlm.allowUnencryptedNetwork = value.localLlm.allowUnencryptedNetwork === true;

    if (typeof value.localLlm.timeoutMs !== 'number' || !Number.isFinite(value.localLlm.timeoutMs)) {
        value.localLlm.timeoutMs = defaults.localLlm.timeoutMs;
    } else {
        value.localLlm.timeoutMs = Math.max(
            LOCAL_WAIT_MINUTES_MIN * 60_000,
            Math.min(LOCAL_WAIT_MINUTES_MAX * 60_000, Math.floor(value.localLlm.timeoutMs))
        );
    }

    if (typeof value.localLlm.maxRetries !== 'number' || !Number.isFinite(value.localLlm.maxRetries)) {
        value.localLlm.maxRetries = defaults.localLlm.maxRetries;
    } else {
        value.localLlm.maxRetries = Math.max(0, Math.min(3, Math.floor(value.localLlm.maxRetries)));
    }

    if (!VALID_LOCAL_LLM_JSON_MODES.includes(value.localLlm.jsonMode)) {
        value.localLlm.jsonMode = defaults.localLlm.jsonMode;
    }

    if (!Array.isArray(value.localLlm.declaredCapabilities)) {
        value.localLlm.declaredCapabilities = [...defaults.localLlm.declaredCapabilities];
    } else {
        const seen = new Set<DeclarableLocalCapability>();
        const unknown: string[] = [];
        for (const entry of value.localLlm.declaredCapabilities) {
            if (DECLARABLE_LOCAL_CAPABILITIES.includes(entry)) {
                seen.add(entry);
            } else {
                unknown.push(String(entry));
            }
        }
        if (unknown.length > 0) {
            warnings.push(`Ignoring unknown declared Local LLM capabilit${unknown.length === 1 ? 'y' : 'ies'}: ${unknown.join(', ')}.`);
        }
        value.localLlm.declaredCapabilities = DECLARABLE_LOCAL_CAPABILITIES.filter(cap => seen.has(cap));
    }

    // Declarations are scoped per model identity. Normalise the map, then migrate:
    // a vault saved before scoping existed has declarations but no map, and those
    // were made for whatever model was selected at the time -- so they are adopted
    // for the CURRENT identity rather than discarded, and never leak to another.
    if (!value.localLlm.capabilitiesByModel || typeof value.localLlm.capabilitiesByModel !== 'object'
        || Array.isArray(value.localLlm.capabilitiesByModel)) {
        value.localLlm.capabilitiesByModel = {};
    }
    for (const [identity, declared] of Object.entries(value.localLlm.capabilitiesByModel)) {
        if (!Array.isArray(declared)) {
            delete value.localLlm.capabilitiesByModel[identity];
            continue;
        }
        const scoped = new Set(declared.filter((entry): entry is DeclarableLocalCapability =>
            (DECLARABLE_LOCAL_CAPABILITIES as string[]).includes(entry as string)));
        value.localLlm.capabilitiesByModel[identity] = DECLARABLE_LOCAL_CAPABILITIES.filter(cap => scoped.has(cap));
    }
    if (!Object.keys(value.localLlm.capabilitiesByModel).length && value.localLlm.declaredCapabilities.length) {
        const identity = buildLocalLlmModelIdentity(
            value.localLlm.backend,
            value.localLlm.baseUrl,
            value.localLlm.defaultModelId
        );
        value.localLlm.capabilitiesByModel[identity] = [...value.localLlm.declaredCapabilities];
    }

    if (!value.localLlm.contextWindowByModel || typeof value.localLlm.contextWindowByModel !== 'object'
        || Array.isArray(value.localLlm.contextWindowByModel)) {
        value.localLlm.contextWindowByModel = {};
    }
    for (const [identity, tokens] of Object.entries(value.localLlm.contextWindowByModel)) {
        if (!isValidLocalContextWindow(tokens)) {
            delete value.localLlm.contextWindowByModel[identity];
            warnings.push(`Ignoring invalid Local LLM context window for ${identity}.`);
        }
    }

    if (!value.localLlm.maxOutputByModel || typeof value.localLlm.maxOutputByModel !== 'object'
        || Array.isArray(value.localLlm.maxOutputByModel)) {
        value.localLlm.maxOutputByModel = {};
    }
    for (const [identity, tokens] of Object.entries(value.localLlm.maxOutputByModel)) {
        // A limit saved below the floor every Local request sends (beta builds
        // accepted 256) is raised to the floor, so the author keeps a small limit.
        if (typeof tokens === 'number' && Number.isInteger(tokens) && tokens > 0 && tokens < LOCAL_ANSWER_LIMIT_MIN) {
            value.localLlm.maxOutputByModel[identity] = LOCAL_ANSWER_LIMIT_MIN;
            continue;
        }
        if (!isValidLocalAnswerLimit(tokens)) {
            delete value.localLlm.maxOutputByModel[identity];
            warnings.push(`Ignoring invalid Local LLM answer limit for ${identity}.`);
        }
    }

    const hidden = Array.isArray(value.localLlm.hiddenDeveloperCountries) ? value.localLlm.hiddenDeveloperCountries : [];
    value.localLlm.hiddenDeveloperCountries = [...new Set(hidden.filter((code): code is string =>
        typeof code === 'string' && (/^[A-Z]{2}$/.test(code) || code === UNKNOWN_COUNTRY)))].sort();
    if (!isLocalMemoryTier(value.localLlm.memoryTierGB)) {
        value.localLlm.memoryTierGB = null;
    }

    if (typeof value.roleTemplateId !== 'string' || !value.roleTemplateId.trim()) {
        value.roleTemplateId = defaults.roleTemplateId;
    }
    if (!(value.roleTemplates || []).some(template => template.id === value.roleTemplateId)) {
        value.roleTemplateId = (value.roleTemplates || [])[0]?.id ?? defaults.roleTemplateId;
    }

    const sanitizeTier = (tier: unknown): 1 | 2 | 3 | 4 => {
        const supported = [1, 2, 3, 4].find(candidate => candidate === tier);
        if (supported !== undefined) return supported as 1 | 2 | 3 | 4; // SAFE: supported comes from the exact access-tier allowlist
        return 1;
    };
    value.aiAccessProfile.anthropicTier = sanitizeTier(value.aiAccessProfile.anthropicTier);
    value.aiAccessProfile.openaiTier = sanitizeTier(value.aiAccessProfile.openaiTier);
    value.aiAccessProfile.googleTier = sanitizeTier(value.aiAccessProfile.googleTier);

    let retiredPinSwap: AiSettingsValidationResult['retiredPinSwap'];
    if (value.modelPolicy.type === 'pinned') {
        const pinnedAlias = value.modelPolicy.pinnedAlias;
        const successor = hasAlias(pinnedAlias)
            ? undefined
            : BUILTIN_MODELS.find(model => model.alias === resolveRetiredAlias(pinnedAlias));
        if (pinnedAlias && successor) {
            warnings.push(`Pinned model "${pinnedAlias}" has retired; switched to its successor, ${successor.label}.`);
            value.modelPolicy = { ...value.modelPolicy, pinnedAlias: successor.alias };
            retiredPinSwap = { from: pinnedAlias, to: successor.alias, toLabel: successor.label };
        } else if (!hasAlias(pinnedAlias)) {
            warnings.push(`Pinned alias "${value.modelPolicy.pinnedAlias || 'unknown'}" was not found; switching to latestStable.`);
            value.modelPolicy = { type: 'latestStable' };
        }
    }

    const validPolicyTypes = new Set(['pinned', 'latestStable', 'latestPro']);
    if (!validPolicyTypes.has(value.modelPolicy.type)) {
        warnings.push(`Unknown model policy "${String(value.modelPolicy.type)}"; switching to latestStable.`);
        value.modelPolicy = { type: 'latestStable' };
    }

    const mode = value.overrides.maxOutputMode;
    if (mode !== 'auto' && mode !== 'high' && mode !== 'max') {
        value.overrides.maxOutputMode = 'auto';
    }

    const depth = value.overrides.reasoningDepth;
    if (depth !== 'standard' && depth !== 'deep') {
        value.overrides.reasoningDepth = 'standard';
    }

    value.privacy.allowTelemetry = !!value.privacy.allowTelemetry;
    value.privacy.allowProviderSnapshot = !!value.privacy.allowProviderSnapshot;

    if (
        value.provider === 'ollama'
        && value.modelPolicy.type === 'pinned'
        && 'pinnedAlias' in value.modelPolicy
        && value.modelPolicy.pinnedAlias
    ) {
        const pinnedAlias = value.modelPolicy.pinnedAlias;
        const pinnedModel = BUILTIN_MODELS.find(model =>
            model.provider === 'ollama' && model.alias === pinnedAlias
        );
        if (pinnedModel?.id) {
            value.localLlm.defaultModelId = pinnedModel.id;
        }
    }

    if (typeof value.overrides.temperature === 'number') {
        value.overrides.temperature = Math.max(0, Math.min(2, value.overrides.temperature));
    }

    if (typeof value.overrides.topP === 'number') {
        value.overrides.topP = Math.max(0, Math.min(1, value.overrides.topP));
    }

    if (value.lastThroughputCheck) {
        const check = value.lastThroughputCheck;
        const isValidProvider = check.provider === 'openai'
            || check.provider === 'anthropic'
            || check.provider === 'google'
            || check.provider === 'ollama';
        if (!isValidProvider || typeof check.checkedAt !== 'string' || !check.checkedAt.trim()) {
            value.lastThroughputCheck = undefined;
        } else {
            if (typeof check.endpoint !== 'string') check.endpoint = '';
            if (typeof check.statusCode !== 'number' || !Number.isFinite(check.statusCode)) check.statusCode = 0;
            check.observedHeaders = (check.observedHeaders && typeof check.observedHeaders === 'object')
                ? check.observedHeaders
                : {};
            check.observedFields = (check.observedFields && typeof check.observedFields === 'object')
                ? check.observedFields
                : {};
            check.noLimitInfoAvailable = !!check.noLimitInfoAvailable;
            if (check.heuristicTierSuggestion !== 1
                && check.heuristicTierSuggestion !== 2
                && check.heuristicTierSuggestion !== 3
                && check.heuristicTierSuggestion !== 4) {
                check.heuristicTierSuggestion = undefined;
            }
            if (typeof check.heuristicSummary !== 'string' || !check.heuristicSummary.trim()) {
                check.heuristicSummary = 'No limit info available.';
            }
        }
    }

    if (value.cacheWindows) {
        // anthropicTtl is a legacy persisted field (fixed 1h TTL now); read/normalize
        // it through a non-deprecated view so this boundary does not trip no-deprecated.
        const legacyCache: {
            anthropicTtl?: AnthropicCacheTtl;
            openaiRetention?: unknown;
            openaiInMemoryWindowMinutes?: unknown;
        } = value.cacheWindows;
        if (legacyCache.anthropicTtl !== ANTHROPIC_REQUESTED_CACHE_TTL) {
            warnings.push(`Anthropic cache TTL is fixed at ${ANTHROPIC_REQUESTED_CACHE_TTL}; ignoring persisted value.`);
            legacyCache.anthropicTtl = ANTHROPIC_REQUESTED_CACHE_TTL;
        }
        if (typeof value.cacheWindows.googleTtlSeconds !== 'number' || !Number.isFinite(value.cacheWindows.googleTtlSeconds)) {
            value.cacheWindows.googleTtlSeconds = defaults.cacheWindows?.googleTtlSeconds ?? GEMINI_CACHE_TTL_DEFAULT_SECONDS;
        } else {
            value.cacheWindows.googleTtlSeconds = normalizeGeminiCacheTtlSeconds(value.cacheWindows.googleTtlSeconds);
        }
        // OpenAI GPT-5.6+ has one fixed 30m cache lifetime; the pre-5.6
        // retention settings no longer describe anything. Drop them.
        delete legacyCache.openaiRetention;
        delete legacyCache.openaiInMemoryWindowMinutes;
    }

    if (value.citationsEnabled !== false) {
        warnings.push('Provider citations are temporarily disabled; forcing cache-compatible citation setting off.');
        value.citationsEnabled = false;
    }

    value.migrationWarnings = [...new Set([...(value.migrationWarnings || []), ...warnings])];

    return { value, warnings, ...(retiredPinSwap ? { retiredPinSwap } : {}) };
}
