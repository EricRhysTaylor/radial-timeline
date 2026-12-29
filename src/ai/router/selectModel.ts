import { computeCaps, effectiveInputCeiling } from '../caps/computeCaps';
import type { Capability, ModelInfo, ModelSelectionRequest, ModelSelectionResult } from '../types';
import { compareNewestModels, selectLatestModelByReleaseChannel } from '../registry/releaseChannels';
import { recommendedAlias } from './featureModels';
import { resolveRetiredAlias } from '../registry/retiredModels';
import { isModelCertifiedFor } from '../certification/certifiedFeatures';
import { resolveProviderModelPricing } from '../cost/providerPricing';

function hasCapabilities(model: ModelInfo, required: Capability[]): boolean {
    return required.every(cap => model.capabilities.includes(cap));
}

/**
 * The author chose a model that isn't cleared for this job: it lacks a
 * capability the feature needs and didn't pass that feature's certification,
 * or the request is too big for it. The router never swaps in another model
 * for it: the default it would reach for is usually the costliest one (a
 * Haiku pick ran Gossamer on Opus, 2026-12-15). Callers stop before the run
 * and say so, naming the chosen model and one that is cleared.
 */
export class PinnedModelCannotRunError extends Error {
    readonly pinned: ModelInfo;
    readonly missingCapabilities: Capability[];
    /** The model the router would use without the author's choice, if any. */
    readonly capableModel: ModelInfo | null;
    /** The model is cleared for the feature, and only the request's text is too long for it. */
    readonly tooSmall: boolean;

    constructor(pinned: ModelInfo, missingCapabilities: Capability[], capableModel: ModelInfo | null, tooSmall: boolean) {
        super(`${pinned.label} cannot run this request${capableModel ? `; ${capableModel.label} can` : ''}.`);
        this.name = 'PinnedModelCannotRunError';
        this.pinned = pinned;
        this.missingCapabilities = missingCapabilities;
        this.capableModel = capableModel;
        this.tooSmall = tooSmall;
    }
}

function fitsRequestSize(model: ModelInfo, request: ModelSelectionRequest): boolean {
    return (request.contextTokensNeeded === undefined || request.contextTokensNeeded <= model.contextWindow)
        && (request.outputTokensNeeded ?? 0) <= model.maxOutput;
}

/** One request to this model can carry the whole text: the same ceiling the run is held to. */
function holdsRequestText(model: ModelInfo, request: ModelSelectionRequest): boolean {
    if (request.contextTokensNeeded === undefined) return true;
    const caps = computeCaps({
        provider: model.provider,
        model,
        feature: request.feature ?? '', // SAFE: only a run names its feature; without one the general answer size applies
        overrides: request.overrides
    });
    return request.contextTokensNeeded <= effectiveInputCeiling(model, caps);
}

function filterEligible(models: ModelInfo[], request: ModelSelectionRequest): ModelInfo[] {
    return models
        .filter(model => model.provider === request.provider)
        .filter(model => model.status !== 'deprecated')
        .filter(model => hasCapabilities(model, request.requiredCapabilities))
        .filter(model => fitsRequestSize(model, request));
}

/** Input, then output, price per million tokens; unpriced models sort last. */
function priceKey(model: ModelInfo): [number, number] {
    try {
        const pricing = resolveProviderModelPricing(model.provider, model.id, 0);
        return [pricing.inputPer1M, pricing.outputPer1M];
    } catch {
        return [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    }
}

/**
 * The model to suggest instead of one the author chose that can't run this
 * feature: the cheapest model that can (its capabilities meet the feature,
 * or it passed the feature's certification), from the chosen model's
 * provider when one there can. The author picked a model for its cost, so
 * the suggestion should not jump to the dearest one. None is named when no
 * model can take the request's text.
 */
function suggestAlternative(models: ModelInfo[], chosen: ModelInfo, request: ModelSelectionRequest): ModelInfo | null {
    const canRun = models.filter(model => model !== chosen
        && model.provider !== 'ollama' && model.provider !== 'none'
        && model.status !== 'deprecated'
        && fitsRequestSize(model, request)
        && holdsRequestText(model, request)
        && (hasCapabilities(model, request.requiredCapabilities) || isModelCertifiedFor(model, request.feature)));
    const sameProvider = canRun.filter(model => model.provider === chosen.provider);
    const pool = sameProvider.length ? sameProvider : canRun;
    return [...pool].sort((a, b) => {
        const [aIn, aOut] = priceKey(a);
        const [bIn, bOut] = priceKey(b);
        return aIn - bIn || aOut - bOut || a.alias.localeCompare(b.alias);
    })[0] ?? null;
}

/** The refusal for a model that is cleared for the feature but can't hold this request's text. */
export function modelTooSmallError(models: ModelInfo[], chosen: ModelInfo, request: ModelSelectionRequest): PinnedModelCannotRunError {
    return new PinnedModelCannotRunError(chosen, [], suggestAlternative(models, chosen, request), true);
}

function inferLine(model: ModelInfo): string {
    if (model.line) return model.line;
    return `${model.provider}:${model.alias}`;
}

function selectLatestStable(eligible: ModelInfo[], request: ModelSelectionRequest): ModelInfo {
    const stable = eligible.filter(model => model.status === 'stable');
    const pool = stable.length ? stable : eligible;

    const stableChannel = selectLatestModelByReleaseChannel(pool, request.provider, 'stable');
    if (stableChannel) return stableChannel;

    if (!pool.length) {
        throw new Error(`No latest-stable model available for provider ${request.provider}.`);
    }

    const newestPerLine = new Map<string, ModelInfo>();
    for (const model of pool) {
        const line = inferLine(model);
        const current = newestPerLine.get(line);
        if (!current || compareNewestModels(model, current) < 0) {
            newestPerLine.set(line, model);
        }
    }
    return Array.from(newestPerLine.values()).sort(compareNewestModels)[0];
}

function selectLatestPro(eligible: ModelInfo[], request: ModelSelectionRequest): ModelInfo | null {
    const stable = eligible.filter(model => model.status === 'stable');
    const pool = stable.length ? stable : eligible;
    return selectLatestModelByReleaseChannel(pool, request.provider, 'pro') ?? null;
}

function shouldAvoidOpenAiPro(request: ModelSelectionRequest): boolean {
    return request.provider === 'openai' && request.requiredCapabilities.includes('jsonStrict');
}

export class ModelUnavailableError extends Error {
    constructor(readonly alias: string) {
        super(`Model ${alias} is unavailable. Choose an available model in AI settings.`);
    }
}

export function selectModel(models: ModelInfo[], request: ModelSelectionRequest): ModelSelectionResult {
    const warnings: string[] = [];
    // Named choices and Auto recommendations have the same size and certification
    // checks. Neither can silently switch a feature to a more expensive model.
    const automatic = request.policy.type === 'latestStable';
    const alias = request.policy.type === 'pinned' ? request.policy.pinnedAlias
        : automatic ? recommendedAlias(request.provider, request.feature) : undefined;
    if (alias) {
        const find = (id?: string) => models.find(model => model.provider === request.provider
            && model.alias === id && (automatic ? model.status === 'stable' : model.status !== 'deprecated'));
        const successor = automatic ? undefined : resolveRetiredAlias(alias);
        const chosen = find(alias) ?? (successor ? find(successor) : undefined);
        if (chosen) {
            const missing = request.requiredCapabilities.filter(cap => !chosen.capabilities.includes(cap));
            const cleared = !missing.length || isModelCertifiedFor(chosen, request.feature);
            if (!fitsRequestSize(chosen, request) || !cleared) {
                if (cleared && !holdsRequestText(chosen, request)) throw modelTooSmallError(models, chosen, request);
                throw new PinnedModelCannotRunError(chosen, missing, suggestAlternative(models, chosen, request), false);
            }
            const retired = chosen.alias !== alias;
            if (retired) warnings.push(`Pinned alias "${alias}" has retired; using its successor ${chosen.label}.`);
            const reason = automatic ? `Auto selected ${chosen.label} for ${request.feature}.`
                : retired ? `Pinned alias retired; using its successor: ${chosen.alias}.`
                    : `Pinned alias selected: ${chosen.alias}.`;
            return { provider: request.provider, model: chosen, warnings, reason };
        }
        if (request.feature) throw new ModelUnavailableError(alias);
    }

    const eligible = filterEligible(models, request);
    if (!eligible.length) {
        throw new Error(`No model satisfies capability floor for provider ${request.provider}.`);
    }

    if (request.policy.type === 'pinned') {
        const pinnedAlias = request.policy.pinnedAlias;
        const fallback = selectLatestStable(eligible, request);
        warnings.push(pinnedAlias
            ? `Pinned alias "${pinnedAlias}" unavailable; fallback to ${fallback.label}.`
            : 'Pinned policy had no alias; fallback to stable selection.');
        return {
            provider: request.provider,
            model: fallback,
            warnings,
            reason: `Pinned alias unavailable; using latest stable model: ${fallback.label}.`
        };
    }

    if (request.policy.type === 'latestPro') {
        if (shouldAvoidOpenAiPro(request)) {
            warnings.push('OpenAI pro auto-selection is disabled for schema-required workflows; fallback to latest stable.');
        } else {
            const latestPro = selectLatestPro(eligible, request);
            if (latestPro) {
                return {
                    provider: request.provider,
                    model: latestPro,
                    warnings,
                    reason: `Auto selected latest pro model in line ${inferLine(latestPro)}: ${latestPro.alias}.`
                };
            }
            warnings.push(`No pro-lane model available for provider ${request.provider}; fallback to latest stable.`);
        }
    }

    const selected = selectLatestStable(eligible, request);
    return {
        provider: request.provider,
        model: selected,
        warnings,
        reason: `Auto selected latest stable model in line ${inferLine(selected)}: ${selected.alias}.`
    };
}
