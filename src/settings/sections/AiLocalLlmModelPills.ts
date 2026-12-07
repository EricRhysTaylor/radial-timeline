import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';
import { Component} from 'obsidian';
import type { LocalLlmCapabilityAssessment, LocalLlmFeatureSupport } from '../../ai/localLlm/capabilityInference';
import { ERT_CLASSES } from '../../ui/classes';
import { t } from '../../i18n';

// LM Studio / MLX serve the model id as a full filesystem path
// (…/Qwen3-30B-A3B-Instruct-2507-MLX-4bit). Show just the leaf name in the UI;
// the full id is still the stored value used for API calls.
export const abbreviateLocalModelId = (id: string): string => {
    const trimmed = (id || '').trim(); // SAFE: an empty model id is the "nothing selected" state the caller checks for
    if (!trimmed) return trimmed;
    return trimmed.split(/[\\/]/).pop() || trimmed;
};

const formatLocalCapabilitySymbol = (support: LocalLlmFeatureSupport): string => {
    if (support === 'yes') return '✓';
    if (support === 'partial') return '~';
    return '✗';
};
// A guess from the model's size and its check results. Every feature still
// runs on a Local model (Eric, 2026-12-06); these labels only set expectations.
const formatLocalCapabilitySupportLabel = (support: LocalLlmFeatureSupport): string => {
    if (support === 'yes') return 'Likely to work';
    if (support === 'partial') return 'May struggle';
    return 'Unlikely to work';
};
const LOCAL_FEATURES = [
    ['summary', 'Summary'],
    ['pulses', 'Pulses'],
    ['gossamer', 'Gossamer'],
    ['inquiry', 'Inquiry']
] as const;
const buildLocalCapabilityTooltip = (assessment: LocalLlmCapabilityAssessment): string => [
    `${assessment.tierName} — ${assessment.tierSummary}`,
    ...LOCAL_FEATURES.map(([key, label]) =>
        `${label} — ${formatLocalCapabilitySymbol(assessment.featureSupport[key])} ${formatLocalCapabilitySupportLabel(assessment.featureSupport[key])}`),
    assessment.explanation
].join('\n');
/**
 * Every feature, with how well this model will likely handle it, for the pills
 * beside it. Every feature runs on a Local model, so none is left out. When no
 * book text fits beside Inquiry's instructions, Inquiry's label says so.
 */
export const buildLocalFeatureLabels = (
    assessment: LocalLlmCapabilityAssessment,
    options: { inquiryNoRoomForBookText?: boolean } = {}
): string[] =>
    LOCAL_FEATURES.map(([key, label]) => {
        if (key === 'inquiry' && options.inquiryNoRoomForBookText) return t('ui.aiSection.localInquiryNoRoomPill');
        const support = assessment.featureSupport[key];
        if (support === 'yes') return label;
        if (support === 'partial') return `${label} (may struggle)`;
        return `${label} (unlikely to work)`;
    });


/** Renders model choices; each redraw releases the previous pills' listeners. */
export function createLocalLlmModelPills(
    list: HTMLElement,
    legend: HTMLElement,
    scope: Component,
    onSelect: (modelId: string) => Promise<void>
) {
    const renderScope = scope.addChild(new Component());
    let disposed = false;
    scope.register(() => { disposed = true; });
    function clear(): void {
        renderScope.unload();
        list.empty();
        legend.empty();
    }
    function render(models: ReadonlyArray<{ id: string; capability: LocalLlmCapabilityAssessment; note?: string }>, selectedModelId: string): void {
        if (disposed) return;
        clear();
        renderScope.load();
        if (!models.length) return;
        const appendLegendItem = (tier: 0 | 1 | 3 | 4, label: string): void => {
            const item = legend.createSpan({ cls: 'ert-ai-local-llm-legend-item' });
            item.createSpan({ cls: `ert-ai-local-llm-legend-swatch ert-ai-local-llm-legend-swatch--tier${tier}` });
            item.createSpan({ text: label });
        };
        appendLegendItem(0, t('settings.ai.localLlm.legendNotUsable'));
        appendLegendItem(1, t('settings.ai.localLlm.legendLimited'));
        appendLegendItem(3, t('settings.ai.localLlm.legendStrong'));
        appendLegendItem(4, t('settings.ai.localLlm.legendInquiryEligible'));

        models.forEach(model => {
            const pill = list.createSpan({
                cls: `${ERT_CLASSES.BADGE_PILL} ${ERT_CLASSES.BADGE_PILL_SM} ert-ai-resolved-preview-pill ert-ai-local-model-pill`
            });
            const capability = model.capability;
            pill.addClass(`ert-ai-local-model-pill--tier${capability.tier}`);
            const isActiveModel = model.id === selectedModelId;
            if (isActiveModel) {
                pill.addClass(ERT_CLASSES.IS_ACTIVE);
            }
            pill.createSpan({ cls: 'ert-ai-local-model-pill-label', text: abbreviateLocalModelId(model.id) });
            if (isActiveModel) {
                pill.createSpan({ cls: 'ert-ai-local-model-pill-active', text: t('settings.ai.localLlm.modelActive') });
            }
            // A model outside the Developer country filter still runs (Eric, 2026-12-06); the pill only says so.
            if (model.note) {
                pill.addClass('ert-ai-local-model-pill--noted');
                pill.createSpan({ cls: 'ert-ai-local-model-pill-note', text: model.note });
            }
            pill.setAttribute('role', 'button');
            pill.setAttribute('tabindex', '0');
            setAccessibleLabel(pill, `Use local model ${model.id}. ${capability.tierName} ${capability.tierSummary}.${model.note ? ` ${model.note}.` : ''}`);
            setTooltip(pill, [model.note, buildLocalCapabilityTooltip(capability)].filter(Boolean).join('\n'), { placement: 'top' });
            const applyModel = (): void => { void onSelect(model.id); };
            renderScope.registerDomEvent(pill, 'click', applyModel);
            renderScope.registerDomEvent(pill, 'keydown', (event: KeyboardEvent) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    applyModel();
                }
            });
        });
    }
    return { render, clear };
}
