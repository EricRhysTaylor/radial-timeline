import { setTooltip } from '../../utils/domTooltip';
import type { AIProviderId } from '../types';
import type RadialTimelinePlugin from '../../main';
import { t } from '../../i18n';
import { passageModels, type PassageChoice } from '../../sceneAnalysis/passageModels';
import { featurePurpose } from '../router/featureModels';
import { computeCaps } from '../caps/computeCaps';
import { estimateHeuristicInputTokens } from '../tokens/inputTokenEstimate';
import type { PreviewTask } from './outputProfile';
import { type PriceRange, previewInputs, previewProfile, previewReplies, previewWriteRatio } from './previewProfile';
import { estimateTokensFromChars } from '../estimates';
import { ANTHROPIC_REQUESTED_CACHE_TTL } from '../settings/aiSettings';
import { validateAiSettings } from '../settings/validateAiSettings';
import { featureRequiredCapabilities, type CapabilityCheckedFeature } from '../runtime/featureCapabilities';
import { CANONICAL_PROVIDER_LABELS, resolveConfiguredSelection } from '../runtime/runtimeSelection';
import { estimateCorpusCost, formatExactUsdCost } from './estimateCorpusCost';

type Task = CapabilityCheckedFeature | 'Onboarding' | 'PassageLookup';

export interface PreviewCall {
    /** Onboarding gives stage totals. Other previews already describe one call. */
    calls?: number;
    units?: number;
    synopsis?: boolean;
    inputTokens: number;
    outputTokens: number;
}

export interface RunPreview {
    identity: string;
    name: string;
    detail: string;
    modelId: string;
    provider: AIProviderId;
    local: boolean;
    costUSD: number | null;
    range?: PriceRange;
}

// Planning allowances for the instruction/schema envelope and the expected answer,
// not request limits. Charge each call at its own context tier. No cache discount,
// retries or speculative requests, and never send manuscript text for this preview.
export function sceneCalls(task: Exclude<Task, 'InquiryMode' | 'Gossamer' | 'Onboarding'>,
    chars: number[], words = 0, modelId = '', synopsis = false): PreviewCall[] {
    const profile = previewProfile(modelId);
    return chars.map(size => {
        const body = Number.isFinite(size) ? estimateTokensFromChars(size, profile?.charsPerToken) : Number.NaN;
        const call = (overhead: number, outputTokens: number) => ({ inputTokens: body + overhead, outputTokens });
        switch (task) {
            case 'PulseAnalysis': return call(profile?.pulse.overhead ?? 1200, profile?.pulse.output ?? 4000);
            case 'PassageLookup': return call(900, 600);
            case 'SummaryRefresh': return {
                ...call(profile?.summary?.overhead ?? 500,
                    Math.ceil(words * 1.5) + 30 + (profile?.summary?.extraOutput ?? 0)),
                units: words, synopsis
            };
            case 'RuntimeAI': return call(profile?.runtime?.overhead ?? 450, profile?.runtime?.output ?? 150);
            case 'TimelineAuditAI': return call(profile?.date?.overhead ?? 1100, profile?.date?.output ?? 350);
        }
    });
}

export type PreviewPlan = (modelId: string) => PreviewCall[];

// Retain counts only. If the author changes the model in the confirmation
// window, reprice the same prompt without keeping another copy of the book.
export function gossamerPlan(prompt: Parameters<typeof estimateHeuristicInputTokens>[0], beats: number): PreviewPlan {
    // The envelope counter reserves UTF-8 bytes for non-ASCII characters.
    // Keep that allowance intact when adjusting the ASCII prose estimate.
    const standard = estimateHeuristicInputTokens(prompt);
    const counts = {
        3: estimateHeuristicInputTokens({ ...prompt, charsPerToken: 3 }),
        4.5: estimateHeuristicInputTokens({ ...prompt, charsPerToken: 4.5 })
    };
    return modelId => {
        const profile = previewProfile(modelId);
        const inputTokens = profile ? counts[profile.bookCharsPerToken] : standard;
        return [{ inputTokens, units: beats, outputTokens: profile ? Math.max(1000, profile.beatOutput * beats) : 2000 + 150 * beats }];
    };
}

export function previewRun(plugin: RadialTimelinePlugin, task: Task, plan: PreviewCall[] | PreviewPlan = [],
    linker?: PassageChoice): RunPreview | null {
    const settings = validateAiSettings(plugin.settings.aiSettings).value;
    const feature = task === 'PassageLookup' ? 'PulseAnalysis' : task;
    if (task === 'PassageLookup' && (!linker || linker === 'script')) return null;
    const pin = task === 'PassageLookup' && passageModels.find(entry => entry.choice === linker);
    const profile = settings.featureProfiles?.[feature];
    const policy = pin ? { type: 'pinned' as const, pinnedAlias: pin.id } : profile?.modelPolicy ?? settings.modelPolicy;
    let selection;
    try {
        selection = resolveConfiguredSelection(pin
            ? { ...settings, provider: pin.provider, modelPolicy: policy, featureProfiles: {} }
            : settings, {
            feature, requiredCapabilities: feature === 'Onboarding' ? ['jsonStrict'] : featureRequiredCapabilities(feature)
        });
    } catch {
        // A pin that cannot run must never be advertised as a different model.
        return null;
    }
    if (!selection || (pin && selection.model.id !== pin.id)) return null;
    const { model, provider } = selection;
    const editorial = featurePurpose(task) === 'editorial';
    const caps = computeCaps({ feature, model, provider, overrides: { reasoningDepth: editorial ? 'deep' : 'standard' } });
    const local = provider === 'ollama';
    const effort = local ? t('ui.runPreview.localEffort')
        : caps.reasoningEffort || caps.thinkingBudgetTokens ? t('ui.runPreview.high')
        : provider === 'anthropic' && model.constraints?.thinkingAlwaysOn ? t('ui.runPreview.medium') : '';
    const name = local ? model.id : model.label;
    const auto = !local && policy.type === 'latestStable';
    const detail = [auto ? t('ui.runPreview.auto') : '', effort].filter(Boolean).join(' · ');
    const identity = [name, detail].filter(Boolean).join(' · ');
    const calls = typeof plan === 'function' ? plan(model.id) : plan;
    let range: PriceRange | undefined;
    let costUSD: number | null = local ? 0 : null;
    if (!local && calls.length && calls.every(call => call.inputTokens > 0 && call.outputTokens > 0)) {
        try {
            // A new whole-book prefix may incur a write even without a prior read.
            const pricing = task === 'Gossamer'
                ? { cacheReuseRatio: 0, cacheWriteRatio: previewWriteRatio(provider, model.id),
                    cacheWriteTtl: ANTHROPIC_REQUESTED_CACHE_TTL }
                : { cacheReuseRatio: 0 };
            const history = plugin.getOutputProfileStore?.();
            const totals = { low: 0, high: 0, typical: 0 };
            for (const call of calls) {
                const passes = task === 'Onboarding' && call.calls ? call.calls : 1;
                const price = (out: number, input = call.inputTokens) =>
                    estimateCorpusCost(provider, model.id, input / passes, out / passes, passes, pricing).freshCostUSD;
                // Onboarding stages already have a separate volume forecast.
                if (task === 'Onboarding' || task === 'InquiryMode') {
                    const cost = price(call.outputTokens);
                    totals.typical += cost;
                    totals.low += cost;
                    totals.high += cost;
                    continue;
                }
                const kind: PreviewTask = call.synopsis ? 'Synopsis' : task;
                const samples = history?.previewReplies?.(provider, model.id, kind, call.inputTokens, call.units ?? 0);
                const replies = previewReplies(kind, model.id, call.outputTokens, samples);
                totals.typical += price(replies.typical);
                const inputs = previewInputs(call.inputTokens);
                totals.low += price(replies.low, inputs.low);
                totals.high += price(replies.high, inputs.high);
            }
            costUSD = totals.typical;
            if (totals.high > totals.low) range = { low: totals.low, high: totals.high };
        } catch {
            // Missing prices do not imply a free run.
        }
    }
    return { identity, name, detail, modelId: model.id, provider, local, costUSD, range };
}

export function previewAmount(costUSD: number, range?: PriceRange): string {
    const amount = (usd: number) => formatExactUsdCost(usd).replace(/(\.\d{2}\d*?)0+$/, '$1');
    if (range && amount(range.low) !== amount(range.high)) return `${amount(range.low)}–${amount(range.high)}`;
    return amount(costUSD);
}

export function previewPrice(costUSD: number | null, range?: PriceRange): string {
    if (costUSD === null) return t('ui.runPreview.unknown');
    const cost = previewAmount(costUSD, range);
    return t('ui.runPreview.estimate', { cost });
}

/** The picker itself names the model when it is already visible on this row. */
export function renderRunLine(parent: HTMLElement, row: RunPreview | null, options: {
    label?: string;
    inPicker?: boolean;
    price?: string;
} = {}): void {
    const line = parent.createDiv({ cls: 'ert-run-line' });
    if (options.label) line.createSpan({ cls: 'ert-run-label', text: options.label });
    if (!row) {
        line.createSpan({ text: t('ui.runPreview.unavailable') });
        return;
    }
    if (!options.inPicker || row.detail) {
        const info = line.createSpan({ cls: 'ert-run-info' });
        if (!options.inPicker) {
            info.addClass('ert-run-info--named');
            info.createEl('strong', { text: row.name });
        }
        if (row.detail) info.createSpan({ text: row.detail });
        setTooltip(info, CANONICAL_PROVIDER_LABELS[row.provider] + ' · ' + row.modelId);
    }
    const amount = line.createEl('strong', { cls: 'ert-run-price',
        text: row.local ? t('ui.runPreview.localCost') : options.price ?? previewPrice(row.costUSD, row.range) });
    if (!row.local) setTooltip(amount, t('ui.runPreview.caveat'));
}

export function showRunPreview(el: HTMLElement, rows: (RunPreview | null)[],
    slots?: { linker: HTMLElement; total: HTMLElement }): void {
    el.empty();
    slots?.linker.empty();
    const split = rows.length > 1;
    let total: number | null = 0;
    const range = { low: 0, high: 0 };
    for (const [index, row] of rows.entries()) {
        if (index && slots) renderRunLine(slots.linker, row, { inPicker: true });
        else renderRunLine(el, row, {
            label: split || slots ? t(index ? 'ui.runPreview.links' : 'ui.aiActivity.jobNames.pulse') : undefined
        });
        if (row?.costUSD != null) {
            range.low += row.range?.low ?? row.costUSD;
            range.high += row.range?.high ?? row.costUSD;
        }
        total = total === null || row?.costUSD == null ? null : total + row.costUSD;
    }
    if (split && rows.some(row => !row?.local)) {
        (slots?.total ?? el).createEl('strong', { cls: 'ert-run-price',
            text: t('ui.runPreview.total', { estimate: previewPrice(total, range) }) });
    }
}
