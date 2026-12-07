import type {
    AIProviderId,
    AiSettingsV1,
    AIRoleTemplate,
    DeclarableLocalCapability,
    LocalLlmSettings,
    ModelPolicy
} from '../types';
import {
    ANTHROPIC_INQUIRY_CACHE_TTL,
    GEMINI_CACHE_TTL_DEFAULT_SECONDS
} from './cacheWindows';

export const AI_SETTINGS_SCHEMA_VERSION = 1;
// Local-first: fresh installs default to the Local LLM runtime. Auto mode
// detects a healthy local server and self-configures; authors opt into cloud
// providers by choice, not by default.
export const DEFAULT_CANONICAL_PROVIDER: Exclude<AIProviderId, 'none'> = 'ollama';
export const DEFAULT_CREDENTIAL_SECRET_IDS = {
    openaiSecretId: 'rt.openai.api-key',
    anthropicSecretId: 'rt.anthropic.api-key',
    googleSecretId: 'rt.google.api-key',
    ollamaSecretId: 'rt.ollama.api-key'
} as const;
export type CredentialSecretField = keyof typeof DEFAULT_CREDENTIAL_SECRET_IDS;
export type CredentialSecretProvider = 'openai' | 'anthropic' | 'google' | 'ollama';

export const DEFAULT_MODEL_POLICY: ModelPolicy = { type: 'latestStable' };
export const ANTHROPIC_REQUESTED_CACHE_TTL = ANTHROPIC_INQUIRY_CACHE_TTL;
export const DEFAULT_CACHE_WINDOWS = {
    anthropicTtl: ANTHROPIC_REQUESTED_CACHE_TTL,
    googleTtlSeconds: GEMINI_CACHE_TTL_DEFAULT_SECONDS
} as const;
/**
 * The capabilities an operator may declare for their local model, in the order
 * the settings UI renders them. This is the single source of truth for both the
 * settings toggles and the persisted-value validator — `jsonStrict` is excluded
 * because it is the unconditional local baseline, never an operator choice.
 */
export const DECLARABLE_LOCAL_CAPABILITIES: DeclarableLocalCapability[] = [
    'reasoningStrong',
    'longContext',
    'highOutputCap'
];
/** Bounds for an operator-declared local context window, in tokens. */
export const LOCAL_CONTEXT_WINDOW_MIN = 2048;
export const LOCAL_CONTEXT_WINDOW_MAX = 2_000_000;

export function isValidLocalContextWindow(value: unknown): value is number {
    return typeof value === 'number'
        && Number.isInteger(value)
        && value >= LOCAL_CONTEXT_WINDOW_MIN
        && value <= LOCAL_CONTEXT_WINDOW_MAX;
}

/**
 * Bounds for an operator-declared local answer limit (output tokens). The
 * minimum is the floor every Local request uses (resolveLocalOutputTokens),
 * so a limit Settings accepts is the limit the request carries.
 */
export const LOCAL_ANSWER_LIMIT_MIN = 512;
export const LOCAL_ANSWER_LIMIT_MAX = LOCAL_CONTEXT_WINDOW_MAX;

export function isValidLocalAnswerLimit(value: unknown): value is number {
    return typeof value === 'number'
        && Number.isInteger(value)
        && value >= LOCAL_ANSWER_LIMIT_MIN
        && value <= LOCAL_ANSWER_LIMIT_MAX;
}

/**
 * How long a Local answer may take, in minutes. Large local reasoning models
 * produce 60 to 120 tokens a minute, so one answer can take several minutes.
 */
export const LOCAL_WAIT_MINUTES_MIN = 1;
export const LOCAL_WAIT_MINUTES_MAX = 60;
export const LOCAL_WAIT_DEFAULT_MS = 10 * 60_000;
/**
 * Raises a Local wait saved before the author could set it (45 seconds by
 * default, never more than 2 minutes) to the new default, once per vault.
 * New vaults start with this id recorded, so a wait the author sets is kept.
 */
export const LOCAL_WAIT_MIGRATION = 'local-llm-wait-10-minutes-2026-12-06';

export const DEFAULT_LOCAL_LLM_SETTINGS: LocalLlmSettings = {
    enabled: true,
    configurationMode: 'auto',
    backend: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModelId: 'llama3',
    timeoutMs: LOCAL_WAIT_DEFAULT_MS,
    maxRetries: 1,
    jsonMode: 'response_format',
    declaredCapabilities: [],
    capabilitiesByModel: {},
    contextWindowByModel: {},
    maxOutputByModel: {},
    allowUnencryptedNetwork: false,
    hiddenDeveloperCountries: [],
    memoryTierGB: null
};
export const BUILTIN_ROLE_TEMPLATES: AIRoleTemplate[] = [
    {
        id: 'commercial_genre',
        name: 'Commercial Genre Fiction (Balanced Depth)',
        prompt: 'Act as a developmental editor for a commercial genre novel. Prioritize pacing, clarity, and emotional stakes. Ensure each scene moves the plot or deepens character conflict. Keep prose lean; prefer tension and subtext to exposition. Focus feedback on momentum, scene purpose, and reader engagement.',
        isBuiltIn: true
    },
    {
        id: 'literary',
        name: 'Literary / Character-Driven Fiction',
        prompt: 'Act as a developmental editor for a literary or character-driven novel. Emphasize emotional resonance, internal conflict, and subtext. Feedback should focus on authenticity of character motivation, narrative voice, and thematic depth. Avoid line-level polish; focus on the psychological realism of each beat.',
        isBuiltIn: true
    },
    {
        id: 'young_adult',
        name: 'Young Adult / Coming-of-Age',
        prompt: 'Act as a developmental editor for a young adult coming-of-age novel. Focus on pacing, clear emotional arcs, and voice consistency. Ensure stakes feel personal and immediate. Highlight areas where dialogue or internal monologue can better show growth or vulnerability. Keep feedback focused on concise and energetic prose.',
        isBuiltIn: true
    },
    {
        id: 'science_fiction',
        name: 'Epic or Hard Science Fiction / World-Building Focus',
        prompt: 'Act as a developmental editor for a science-fiction novel with complex world-building. Balance clarity and immersion; ensure exposition is dramatized through character action or dialogue. Focus feedback on world logic, pacing through discovery, and integrating big ideas without slowing emotional momentum. Prioritize cohesion between technology, society, and theme.',
        isBuiltIn: true
    },
    {
        id: 'thriller',
        name: 'Mystery / Thriller / Suspense',
        prompt: 'Act as a developmental editor for a mystery or thriller novel. Emphasize pacing, tension, and clarity of motive. Identify where reveals or reversals land too early or too late. Ensure reader curiosity and suspense are sustained through every scene. Keep feedback focused on plot mechanics and emotional rhythm.',
        isBuiltIn: true
    },
    {
        id: 'romance',
        name: 'Romance / Emotional-Arc Focused Fiction',
        prompt: 'Act as a developmental editor for a romance or emotionally driven narrative. Focus feedback on relationship dynamics, emotional authenticity, and pacing of attraction/conflict/resolution. Ensure internal and external conflicts are intertwined. Highlight where subtext or tension could replace exposition.',
        isBuiltIn: true
    }
];

export function cloneBuiltInRoleTemplates(): AIRoleTemplate[] {
    return BUILTIN_ROLE_TEMPLATES.map(template => ({ ...template }));
}

export function cloneDefaultLocalLlmSettings(): LocalLlmSettings {
    return {
        ...DEFAULT_LOCAL_LLM_SETTINGS,
        declaredCapabilities: [...DEFAULT_LOCAL_LLM_SETTINGS.declaredCapabilities],
        capabilitiesByModel: { ...DEFAULT_LOCAL_LLM_SETTINGS.capabilitiesByModel },
        contextWindowByModel: { ...DEFAULT_LOCAL_LLM_SETTINGS.contextWindowByModel },
        maxOutputByModel: { ...DEFAULT_LOCAL_LLM_SETTINGS.maxOutputByModel },
        hiddenDeveloperCountries: [...DEFAULT_LOCAL_LLM_SETTINGS.hiddenDeveloperCountries]
    };
}

export function buildDefaultAiSettings(): AiSettingsV1 {
    return {
        schemaVersion: AI_SETTINGS_SCHEMA_VERSION,
        provider: DEFAULT_CANONICAL_PROVIDER,
        modelPolicy: { ...DEFAULT_MODEL_POLICY },
        localLlm: cloneDefaultLocalLlmSettings(),
        roleTemplateId: 'commercial_genre',
        roleTemplates: cloneBuiltInRoleTemplates(),
        overrides: {
            maxOutputMode: 'auto',
            reasoningDepth: 'standard',
            jsonStrict: true
        },
        aiAccessProfile: {
            anthropicTier: 1,
            openaiTier: 1,
            googleTier: 1
        },
        privacy: {
            allowTelemetry: false,
            allowProviderSnapshot: false
        },
        cacheWindows: { ...DEFAULT_CACHE_WINDOWS },
        featureProfiles: {},
        credentials: {
            ...DEFAULT_CREDENTIAL_SECRET_IDS
        },
        connections: {},
        citationsEnabled: false,
        migrationWarnings: [],
        appliedMigrations: [LOCAL_WAIT_MIGRATION],
        upgradedBannerPending: false
    };
}
