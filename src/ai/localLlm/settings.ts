import { kebabSlug } from '../../utils/slug';
import type RadialTimelinePlugin from '../../main';
import type { AiSettingsV1, Capability, DeclarableLocalCapability, LocalLlmBackendId, LocalLlmJsonMode, LocalLlmSettings, ModelInfo, ModelSelectionResult } from '../types';
import { buildDefaultAiSettings, cloneDefaultLocalLlmSettings } from '../settings/aiSettings';
import { validateAiSettings } from '../settings/validateAiSettings';
import { BUILTIN_MODELS } from '../registry/builtinModels';
import { buildLocalLlmModelIdentity } from './identity';

export const LOCAL_LLM_BACKEND_LABELS: Record<LocalLlmBackendId, string> = {
    ollama: 'Ollama',
    lmStudio: 'LM Studio',
    openaiCompatible: 'OpenAI-Compatible'
};

// Keeps wire-mode literals out of the settings UI layer (AiSection guards
// against raw wire-protocol strings in its source).
export const LOCAL_LLM_JSON_MODE_LABEL_KEYS: Record<LocalLlmJsonMode, string> = {
    response_format: 'settings.ai.localLlmConfig.optionJsonModeResponseFormat',
    prompt_only: 'settings.ai.localLlmConfig.optionJsonModePromptOnly'
};

export { normalizeLocalLlmServerBaseUrl, buildLocalLlmServerKey, buildLocalLlmModelIdentity } from './identity';

/**
 * Resolve `declaredCapabilities` for whichever model is currently selected.
 *
 * This is the single seam every consumer reads through -- ConceptSearch's chunk
 * budget, engine grading, the model resolver, the settings panel -- so scoping it
 * here means none of them can act on a declaration made for a different model.
 * The stored `declaredCapabilities` array is only a cache of the active entry.
 */
function withScopedCapabilities(localLlm: LocalLlmSettings): LocalLlmSettings {
    const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
    const scoped = localLlm.capabilitiesByModel[identity] ?? [];
    return { ...localLlm, declaredCapabilities: [...scoped] };
}

export function getCanonicalLocalLlmSettings(plugin: RadialTimelinePlugin): LocalLlmSettings {
    const validated = validateAiSettings(plugin.settings.aiSettings ?? buildDefaultAiSettings());
    plugin.settings.aiSettings = validated.value;
    return withScopedCapabilities(validated.value.localLlm);
}

export function getLocalLlmSettings(aiSettings: AiSettingsV1): LocalLlmSettings {
    return withScopedCapabilities(validateAiSettings(aiSettings).value.localLlm);
}

/**
 * Record a declaration against the ACTIVE model identity. Callers must use this
 * rather than assigning `declaredCapabilities`, which reads resolve from the map
 * and would therefore discard.
 */
export function withDeclaredCapabilitiesForActiveModel(
    localLlm: LocalLlmSettings,
    declared: DeclarableLocalCapability[]
): LocalLlmSettings {
    const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
    return {
        ...localLlm,
        declaredCapabilities: [...declared],
        capabilitiesByModel: { ...localLlm.capabilitiesByModel, [identity]: [...declared] }
    };
}

function buildCustomLocalModelInfo(modelId: string): ModelInfo {
    const fallback = BUILTIN_MODELS.find(model => model.provider === 'ollama' && model.id === 'local-model')
        ?? BUILTIN_MODELS.find(model => model.provider === 'ollama')
        ?? {
            provider: 'ollama' as const,
            id: 'local-model',
            alias: 'ollama-local-model',
            label: 'Local Model',
            tier: 'LOCAL' as const,
            capabilities: ['jsonStrict'],
            personality: { reasoning: 5, writing: 5, determinism: 4 },
            contextWindow: 32000,
            maxOutput: 4000,
            status: 'legacy' as const
        };
    const normalizedId = modelId.trim() || cloneDefaultLocalLlmSettings().defaultModelId;
    return {
        ...fallback,
        id: normalizedId,
        alias: `ollama-${kebabSlug(normalizedId, 'local-model')}`,
        label: normalizedId
    };
}

/** The context window the operator declared for the ACTIVE model, if any. */
export function getDeclaredContextWindowForActiveModel(localLlm: LocalLlmSettings): number | null {
    const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
    return localLlm.contextWindowByModel[identity] ?? null;
}

/** Record (or clear, with null) the context window for the ACTIVE model identity. */
export function withContextWindowForActiveModel(localLlm: LocalLlmSettings, tokens: number | null): LocalLlmSettings {
    const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
    const contextWindowByModel = { ...localLlm.contextWindowByModel };
    if (tokens === null) delete contextWindowByModel[identity];
    else contextWindowByModel[identity] = tokens;
    return { ...localLlm, contextWindowByModel };
}

/** The answer limit (output tokens) the operator declared for the ACTIVE model, if any. */
export function getDeclaredAnswerLimitForActiveModel(localLlm: LocalLlmSettings): number | null {
    const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
    return localLlm.maxOutputByModel[identity] ?? null;
}

/** Record (or clear, with null) the answer limit for the ACTIVE model identity. */
export function withAnswerLimitForActiveModel(localLlm: LocalLlmSettings, tokens: number | null): LocalLlmSettings {
    const identity = buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, localLlm.defaultModelId);
    const maxOutputByModel = { ...localLlm.maxOutputByModel };
    if (tokens === null) delete maxOutputByModel[identity];
    else maxOutputByModel[identity] = tokens;
    return { ...localLlm, maxOutputByModel };
}

/**
 * The Local model as Radial Timeline runs it: the registry entry, plus what the
 * operator declared for the ACTIVE model (capabilities, context window, answer
 * limit). Every Local consumer (the run's token caps, Inquiry's engine) reads
 * the model through here.
 */
export function resolveLocalLlmModelInfo(aiSettings: AiSettingsV1): ModelInfo {
    return resolveLocalLlmModelInfoFor(getLocalLlmSettings(aiSettings));
}

/** The same model, from Local settings alone (Settings' checks pass unsaved overrides). */
export function resolveLocalLlmModelInfoFor(localLlm: LocalLlmSettings): ModelInfo {
    const target = localLlm.defaultModelId.trim() || cloneDefaultLocalLlmSettings().defaultModelId;
    const matched = BUILTIN_MODELS.find(model =>
        model.provider === 'ollama' && (model.id === target || model.alias === target)
    );
    // Capabilities declared in earlier versions stay stored but are not read:
    // every feature runs on a Local model (Eric, 2026-12-06).
    const model = matched ?? buildCustomLocalModelInfo(target);
    return {
        ...model,
        contextWindow: getDeclaredContextWindowForActiveModel(localLlm) ?? model.contextWindow,
        maxOutput: getDeclaredAnswerLimitForActiveModel(localLlm) ?? model.maxOutput
    };
}

export function resolveLocalLlmSelection(aiSettings: AiSettingsV1): ModelSelectionResult {
    const localLlm = getLocalLlmSettings(aiSettings);
    const model = resolveLocalLlmModelInfo(aiSettings);
    return {
        provider: 'ollama',
        model,
        warnings: model.id === localLlm.defaultModelId.trim()
            ? []
            : [`Using canonical Local LLM model "${localLlm.defaultModelId.trim()}".`],
        reason: `Local LLM backend ${LOCAL_LLM_BACKEND_LABELS[localLlm.backend]} resolved from canonical localLlm settings.`
    };
}
