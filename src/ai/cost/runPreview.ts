import { setTooltip } from '../../utils/domTooltip';
import type { AIProviderId } from '../types';
import type RadialTimelinePlugin from '../../main';
import { t } from '../../i18n';
import { passageModels, type PassageChoice } from '../../sceneAnalysis/passageModels';
import { featurePurpose } from '../router/featureModels';
import { computeCaps } from '../caps/computeCaps';
import { estimateTokensFromChars } from '../estimates';
import { validateAiSettings } from '../settings/validateAiSettings';
import { featureRequiredCapabilities, type CapabilityCheckedFeature } from '../runtime/featureCapabilities';
import { CANONICAL_PROVIDER_LABELS, resolveConfiguredSelection } from '../runtime/runtimeSelection';
import { estimateCorpusCost, formatExactUsdCost } from './estimateCorpusCost';

type Task = CapabilityCheckedFeature | 'Onboarding' | 'PassageLookup';

export interface PreviewCall {
    inputTokens: number;
    outputTokens: number;
}

export interface RunPreview {
    identity: string;
    modelId: string;
    provider: AIProviderId;
    local: boolean;
    costUSD: number | null;
}

// Planning allowances for the instruction/schema envelope and the expected answer,
// not request limits. Charge each call at its own context tier. No cache discount,
// retries or speculative requests, and never send manuscript text for this preview.
export function sceneCalls(task: Exclude<Task, 'InquiryMode' | 'Gossamer' | 'Onboarding'>, chars: number[], words = 0): PreviewCall[] {
    return chars.map(size => {
        const body = Number.isFinite(size) ? estimateTokensFromChars(size) : Number.NaN;
        switch (task) {
            case 'PulseAnalysis': return { inputTokens: body + 1200, outputTokens: 4000 };
            case 'PassageLookup': return { inputTokens: body + 900, outputTokens: 600 };
            case 'SummaryRefresh': return { inputTokens: body + 500, outputTokens: Math.ceil(words * 1.5) + 30 };
            case 'RuntimeAI': return { inputTokens: body + 450, outputTokens: 150 };
            case 'TimelineAuditAI': return { inputTokens: body + 1100, outputTokens: 350 };
        }
    });
}

export function previewRun(plugin: RadialTimelinePlugin, task: Task, calls: PreviewCall[] = [],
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
        : provider !== 'anthropic' ? t('ui.runPreview.providerDefault')
        : model.constraints?.thinkingAlwaysOn ? t('ui.runPreview.medium') : t('ui.runPreview.off');
    const name = local ? model.id : model.label;
    const identity = [
        !local && policy.type === 'latestStable' ? t('ui.runPreview.auto') : '',
        CANONICAL_PROVIDER_LABELS[provider], name, t('ui.runPreview.reasoning', { effort })
    ].filter(Boolean).join(' · ');
    let costUSD: number | null = local ? 0 : null;
    if (!local && calls.length && calls.every(call => call.inputTokens > 0 && call.outputTokens > 0)) {
        try {
            costUSD = calls.reduce((sum, call) => sum + estimateCorpusCost(provider, model.id,
                call.inputTokens, call.outputTokens, 1, { cacheReuseRatio: 0 }).freshCostUSD, 0);
        } catch {
            // Missing prices do not imply a free run.
        }
    }
    return { identity, modelId: model.id, provider, local, costUSD };
}

export function previewPrice(costUSD: number | null): string {
    return costUSD === null ? t('ui.runPreview.unknown')
        : t('ui.runPreview.estimate', { cost: formatExactUsdCost(costUSD) });
}

export function showRunPreview(el: HTMLElement, rows: (RunPreview | null)[]): void {
    el.empty();
    if (!rows.length) return;
    let total: number | null = 0;
    for (const [index, row] of rows.entries()) {
        const line = el.createDiv({ cls: 'ert-field-note' });
        if (row) {
            if (rows.length > 1) line.createEl('strong', { text: t(index ? 'sceneAnalysis.links.method' : 'ui.aiActivity.jobNames.pulse') + ' · ' });
            const identity = line.createSpan({ text: row.identity });
            setTooltip(identity, row.modelId);
            line.createEl('strong', { text: ' · ' + (row.local ? t('ui.runPreview.localCost') : previewPrice(row.costUSD)) });
        } else {
            line.setText(t('ui.runPreview.unavailable'));
        }
        total = total === null || row?.costUSD == null ? null : total + row.costUSD;
    }
    if (rows.length > 1) el.createEl('strong', { text: t('ui.runPreview.total', { estimate: previewPrice(total) }) });
    if (rows.some(row => row && !row.local)) el.createDiv({ cls: 'ert-field-note', text: t('ui.runPreview.caveat') });
}
