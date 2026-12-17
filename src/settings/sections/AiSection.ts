import { setTooltip, withAccessibleLabel, withTooltip } from '../../utils/domTooltip';
import { createLocalLlmDiscovery } from './LocalLlmDiscovery';
import { buildLocalStatus, formatLocalLlmUiError, formatLocalTimestamp } from './aiLocalStatus';
import { createLocalLlmModelPills, abbreviateLocalModelId, buildLocalFeatureLabels } from './AiLocalLlmModelPills';
import { localCheckSettingsKey, renderAiLocalLlmValidation, type LocalCheckMemory } from './AiLocalLlmValidation';
import { createLocalModelRecommendations, outsideCountryFilterNote } from './AiLocalModelRecommendations';
import { renderAiCredentialPanel, type ProviderKeyUiState } from './AiCredentialPanel';
import { renderAiConfiguration } from './AiConfiguration';
import { ButtonComponent, Component, Setting as Settings, Notice, DropdownComponent,setIcon} from 'obsidian';
import type { App, TextComponent } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { buildCostComparisonRows, costComparisonRowKey, listCostComparisonModels, type CostComparisonRow } from '../../ai/cost/costComparison';
import { chooseAutoLocalModel, chooseAutoLocalServer, type DetectedLocalServer } from '../../ai/localLlm/detection';
import { forecastVaultFeatures, type PromptRequestBreakdown, type VaultForecasts } from '../../ai/forecast/vaultForecast';
import { isInquiryCorpusSetupError, type InquiryCorpusSetupError } from '../../inquiry/corpusSetupError';
import { AiContextModal } from '../AiContextModal';
import { executeCommandById } from '../../utils/obsidianInternals';
import { renderInstrumentHeader } from '../../ui/ErtModal';
import { ERT_CLASSES } from '../../ui/classes';
import { IMPACT_FULL } from '../SettingImpact';
import { ANTHROPIC_REQUESTED_CACHE_TTL, buildDefaultAiSettings, isValidLocalAnswerLimit, isValidLocalContextWindow, LOCAL_ANSWER_LIMIT_MAX, LOCAL_ANSWER_LIMIT_MIN, LOCAL_CONTEXT_WINDOW_MAX, LOCAL_CONTEXT_WINDOW_MIN, LOCAL_WAIT_DEFAULT_MS, LOCAL_WAIT_MINUTES_MAX, LOCAL_WAIT_MINUTES_MIN } from '../../ai/settings/aiSettings';
import { formatProviderCacheWindowLabel } from '../../ai/settings/cacheWindows';
import { formatGossamerCacheClock, formatGossamerCacheCostHint, getGossamerCacheContext, resolveGossamerCacheWindow } from '../../gossamer/cacheWindow';
import { validateAiSettings } from '../../ai/settings/validateAiSettings';
import { BUILTIN_MODELS } from '../../ai/registry/builtinModels';
import { getPickerModelsForProvider, PROVIDER_DISPLAY_LABELS, selectLatestModelByReleaseChannel } from '../../ai/registry/releaseChannels';
import { resolveCitationsEnabled } from '../../ai/caps/computeCaps';
import { getModelUiSignals } from '../../ai/caps/engineCapabilities';
import { getAIClient } from '../../ai/runtime/aiClient';
import { getLocalLlmClient } from '../../ai/localLlm/client';
import { isLoopbackUrl, isUnencryptedNetworkUrl, isUnencryptedOffNetworkUrl } from '../../ai/localLlm/networkLocality';
import {
    migrateLegacyKeysToSecretStorage,
    needsLegacyKeyMigration
} from '../../ai/credentials/credentials';
import { isSecretStorageAvailable } from '../../ai/credentials/secretStorage';
import { hasLocalLlmKey, removeLocalLlmKey, saveLocalLlmKey } from '../../ai/credentials/localLlmKey';
import type { AIProviderId, Capability, LocalLlmConfigurationMode, LocalLlmSettings, ModelInfo } from '../../ai/types';
import { featureRequiredCapabilities } from '../../ai/runtime/featureCapabilities';
import {
    getLocalLlmDiagnosticTimeoutMs
} from '../../ai/localLlm/diagnostics';
import {
    buildCanonicalExecutionEstimate
} from '../../ai/forecast/estimateTokensFromVault';
import {estimateUsageCost,
    formatExactUsdCost
} from '../../ai/cost/estimateCorpusCost';
import { getActivePricingMeta, getActivePromos, getPricingFreshnessLabel, getActivePricingTable } from '../../ai/cost/providerPricing';
import { resolveActiveRoleTemplate } from '../../ai/roleTemplate';
import { INQUIRY_CANONICAL_ESTIMATE_QUESTION } from '../../inquiry/constants';
import {getActiveFrontmatterMappings } from '../../utils/frontmatter';
import { InquirySessionStore } from '../../inquiry/InquirySessionStore';
import { getFormattingLocale, t, tCount } from '../../i18n';
import { addSettingDetails } from '../settingDetails';
import { foldAfterLocalLlmCheck, isLocalLlmAdvancedOpen, localLlmAdvancedLimits, type LocalLlmAdvancedFold } from './localLlmAdvanced';
import { getResolvedModelId } from '../../utils/modelResolver';
import {
    buildLocalLlmModelIdentity,
    buildLocalLlmServerKey,
    getLocalLlmSettings,
    LOCAL_LLM_BACKEND_LABELS,
    LOCAL_LLM_JSON_MODE_LABEL_KEYS,
    normalizeLocalLlmServerBaseUrl,
    resolveLocalLlmModelInfoFor,
    getDeclaredAnswerLimitForActiveModel,
    getDeclaredContextWindowForActiveModel,
    withAnswerLimitForActiveModel,
    withContextWindowForActiveModel
} from '../../ai/localLlm/settings';
import { inferLocalLlmCapability } from '../../ai/localLlm/capabilityInference';
import type { LocalLlmCapabilityAssessment } from '../../ai/localLlm/capabilityInference';
import type { LocalLlmModelEntry } from '../../ai/localLlm/transport';
import type { LocalLlmBackendId, LocalLlmJsonMode } from '../../ai/types';
import {
    CACHE_ARMED_PILL_TEXT,
    buildKeyBlockedPreviewCopy,
    formatCorpusStructureSummary,
    formatCorpusTokenSummary,
    isCloudKeyBlockedState,
    formatPreviewCacheObservedLabel,
    formatPreviewCacheRemaining,
    formatPreviewReasonLabel,
    mergePreviewCachePills,
    resolvePreviewSignals
} from './aiSettingsPreview';
import type { PreviewPill } from './aiSettingsPreview';
import {
    buildPanelViewModel,
    formatExpectedPassesLabel,
    formatProviderInputSummary,
    type FeatureForecastInput,
    type PanelViewModel
} from './aiPanelEstimate';
import { formatTokenHeadline, formatTokenShorthand } from '../../ai/estimates';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { docsUrl } from '../../utils/docsUrl';
import { getSynopsisGenerationWordLimit } from '../../utils/synopsisLimits';

type Provider = 'anthropic' | 'google' | 'openai' | 'ollama';

/**
 * Which folds the author opened on the AI tab. Settings is drawn again on
 * every change to data.json, so the folds are remembered here, for the rest
 * of the Obsidian session, rather than closing under the author's hand.
 */
const aiPanelFolds = { cost: false, role: false, summaries: false };
/** How long the AI tab waits after the last note change before it checks the panel again. */
export const NOTE_CHANGE_RECHECK_DELAY_MS = 1500;
export type AiSectionLifecycle = {
    dispose: () => void;
    /** Redraw what names the active book: the title bar and the payload zone. */
    refreshActiveBook: () => void;
};

export function renderAiSection(params: {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    addAiRelatedElement: (el: HTMLElement) => void;
    toggleAiSettingsVisibility: (show: boolean) => void;
    refreshProviderDimming: () => void;
    scheduleKeyValidation: (provider: Provider) => void;
    setProviderSections: (sections: { anthropic?: HTMLElement; google?: HTMLElement; openai?: HTMLElement; ollama?: HTMLElement }) => void;
    setKeyInputRef: (provider: Provider, input: HTMLInputElement | undefined) => void;
    setOllamaConnectionInputs: (refs: { baseInput?: HTMLInputElement; modelInput?: HTMLInputElement }) => void;
    isAiTabActive: () => boolean;
    setAiTabActivationHandler: (handler: () => void) => void;
    /** The last Local check, kept by Settings across redraws. */
    localCheckMemory: LocalCheckMemory;
}): AiSectionLifecycle {
    const { app, plugin, containerEl } = params;
    containerEl.classList.add(ERT_CLASSES.STACK);

    const getResolvedRoleTemplate = () => resolveActiveRoleTemplate(
        plugin,
        validateAiSettings(plugin.settings.aiSettings ?? buildDefaultAiSettings()).value
    );
    const getActiveTemplatePrompt = (): string => getResolvedRoleTemplate().prompt.trim();
    // Instrument Panel title bar: its pill says ON or OFF, or names what
    // needs the author (no usable key, no local server).
    const headerHost = containerEl.createDiv();
    const drawHeader = (): void => {
        headerHost.empty();
        renderInstrumentHeader(headerHost, {
            title: t('settings.ai.panel.title'),
            subtitle: t('settings.ai.panel.subtitle'),
            context: plugin.getActiveBookTitle(),
            tag: aiHeaderTag(),
            wikiUrl: docsUrl('Settings-AI'),
            wikiLabel: t('settings.ai.panel.wikiAriaLabel')
        });
    };

    // The master switch stays visible while AI is off: it is how AI comes back.
    // Its name follows its state: "Enable AI features" while off, "AI
    // features enabled" while on (Eric, 2026-12-15). updateEnableRow sets it.
    const enableSetting = new Settings(containerEl);
    enableSetting.settingEl.setAttr('data-ert-role', 'ai-setting:enable-features');
    enableSetting.settingEl.addClass('ert-ai-enable-row');
    const enableStandbyFeaturesEl = enableSetting.infoEl.createDiv({
        cls: 'ert-ai-off-features',
        text: t('settings.ai.panel.standbyFeatures')
    });

    const promoBannerContainer = containerEl.createDiv({ cls: 'ert-ai-promo-banners' });
    params.addAiRelatedElement(promoBannerContainer);

    const renderPromoBanners = (): void => {
        promoBannerContainer.empty();
        const activePromos = getActivePromos();
        if (!activePromos.length) return;

        for (const promo of activePromos) {
            const modelInfo = BUILTIN_MODELS.find(m => m.provider === promo.provider && m.id === promo.modelId);
            const modelLabel = modelInfo?.label ?? promo.modelId;
            const providerLabel = promo.provider !== 'none'
                ? PROVIDER_DISPLAY_LABELS[promo.provider]
                : promo.provider;
            const isFree = promo.inputPer1M === 0 && promo.outputPer1M === 0;
            const title = isFree
                ? t('ui.aiSection.promoFreeTitle', { model: modelLabel })
                : `${modelLabel} — ${promo.promo.label}`;
            const expiry = promo.promo.expiresAt
                ? t('ui.aiSection.promoUntil', { date: new Date(promo.promo.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) })
                : '';
            const body = isFree
                ? t('ui.aiSection.promoFreeBody', { provider: providerLabel, expiry })
                : t('ui.aiSection.promoPricingBody', { provider: providerLabel, expiry });

            const alertEl = promoBannerContainer.createDiv({
                cls: 'ert-refactor-alert ert-refactor-alert--promo'
            });
            const contentSide = alertEl.createDiv({ cls: 'ert-refactor-alert__content' });
            const heading = contentSide.createDiv({ cls: 'ert-refactor-alert__heading' });
            const iconWrapper = heading.createDiv({ cls: 'ert-refactor-alert__icon' });
            setIcon(iconWrapper, 'gift');
            heading.createSpan({ text: title, cls: 'ert-refactor-alert__title' });
            contentSide.createDiv({ cls: 'ert-refactor-alert__description', text: body });
        }
    };

    const aiStateContent = containerEl.createDiv({ cls: ERT_CLASSES.STACK });
    params.addAiRelatedElement(aiStateContent);

    const updateEnableRow = (enabled: boolean): void => {
        enableSetting.setName(enabled ? t('settings.ai.panel.enableName') : t('settings.ai.panel.enableNameOff'));
        enableSetting.setDesc(enabled ? t('settings.ai.panel.enableOnDesc') : t('settings.ai.panel.enableOffDesc'));
        enableSetting.settingEl.toggleClass('is-ai-on', enabled);
        enableSetting.settingEl.toggleClass('is-ai-off', !enabled);
        enableStandbyFeaturesEl.toggleClass('ert-settings-hidden', enabled);
        drawHeader();
    };

    const onAiToggleChanged = async (value: boolean): Promise<void> => {
        plugin.settings.enableAiSceneAnalysis = value;
        // The switch's name, description and the title bar pill change as it flips.
        updateEnableRow(value);
        await plugin.saveSettings();
        params.toggleAiSettingsVisibility(value);
        plugin.getInquiryService().notifyAiSettingsChanged();
        plugin.onSettingChanged(IMPACT_FULL); // Tier 3: redraw the timeline for the new AI state (saved pulse and grades show either way)
        // Nothing was checked or fetched while AI was off, so the panel checks
        // and re-resolves routing immediately when turned back on. Turning AI
        // off drops any check or estimate still in flight.
        if (value) {
            onAiTabActivated();
            void getAIClient(plugin).refreshModelDataForAiOn();
        } else {
            routingRefreshId += 1;
            costComparisonRequestId += 1;
            localValidation.invalidate();
        }
    };

    enableSetting.addToggle(toggle => {
        toggle.setValue(plugin.settings.enableAiSceneAnalysis === true);
        toggle.onChange(value => { void onAiToggleChanged(value); });
    });

    const aiSettingsGroup = aiStateContent.createDiv({ cls: ERT_CLASSES.STACK });
    params.addAiRelatedElement(aiSettingsGroup);

    /**
     * A zone of the Instrument Panel: a hairline, a title, and room on the
     * right for the zone's one action. No card around it.
     */
    const createZone = (title: string, role?: string): { zone: HTMLElement; actions: HTMLElement } => {
        const zone = aiSettingsGroup.createDiv({ cls: 'ert-ai-zone' });
        if (role) zone.setAttr('data-ert-role', role);
        const head = zone.createDiv({ cls: 'ert-ai-zone__head' });
        head.createDiv({ cls: 'ert-ai-zone__title', text: title });
        const actions = head.createDiv({ cls: 'ert-ai-zone__actions' });
        return { zone, actions };
    };

    // Zone 1, Engine: the readout of what will run, the choices that decide it
    // (Provider, Model, and Setup for Local), then the active provider's key or
    // the Local server's setup.
    const engineZone = createZone(t('settings.ai.panel.engineTitle'));
    engineZone.actions.createSpan({ cls: 'ert-ai-zone__meta', text: t('settings.ai.panel.engineMeta') });
    const quickSetupSection = engineZone.zone;
    const engineReadoutHost = quickSetupSection.createDiv({ cls: 'ert-ai-engine-readout' });
    const quickSetupGrid = quickSetupSection.createDiv({ cls: 'ert-ai-engine-rows' });
    const apiKeysFold = quickSetupSection.createDiv({ cls: `${ERT_CLASSES.STACK} ert-ai-engine-key` });
    const configurationBody = apiKeysFold.createDiv({ cls: ERT_CLASSES.STACK });
    const quickSetupPreviewSection = quickSetupSection.createDiv({
        cls: `${ERT_CLASSES.STACK} ert-ai-preview-section`
    });

    // Listeners on the panel's own controls; unloaded when the section is disposed.
    const panelScope = new Component();
    panelScope.load();

    // The cost table folds inside "What gets sent to the AI"; its summary
    // line names the active model's price, so the fold rarely needs opening.
    const costEstimateSection = aiSettingsGroup.createEl('details', { cls: 'ert-ai-disclosure ert-ai-cost-fold' });
    costEstimateSection.open = aiPanelFolds.cost;
    const costEstimateSummaryEl = costEstimateSection.createEl('summary', { cls: 'ert-ai-disclosure__summary' });
    // Title on the left; the price summary and the chevron on the right.
    costEstimateSummaryEl.createSpan({ cls: 'ert-ai-disclosure__title', text: t('settings.ai.costEstimate.title') });
    const costEstimateSummaryMeta = costEstimateSummaryEl.createSpan({ cls: 'ert-ai-disclosure__meta' });
    const costEstimateChevron = costEstimateSummaryEl.createSpan({ cls: 'ert-ai-disclosure__chevron', attr: { 'aria-hidden': 'true' } });
    const syncCostFold = (): void => {
        setIcon(costEstimateChevron, costEstimateSection.open ? 'chevron-down' : 'chevron-right');
        costEstimateSummaryMeta.toggleClass('ert-settings-hidden', costEstimateSection.open);
    };
    panelScope.registerDomEvent(costEstimateSection, 'toggle', () => {
        aiPanelFolds.cost = costEstimateSection.open;
        syncCostFold();
    });
    syncCostFold();
    const costEstimateBody = costEstimateSection.createDiv({ cls: `${ERT_CLASSES.STACK} ert-ai-disclosure__body` });
    const costEstimateCorpusSummary = costEstimateBody.createDiv({ cls: `${ERT_CLASSES.STACK_TIGHT}` });
    const costEstimateCorpusSize = costEstimateCorpusSummary.createDiv({
        cls: 'ert-section-desc',
        text: t('settings.ai.costEstimate.corpusCalculating')
    });
    const costEstimateCorpusStructure = costEstimateCorpusSummary.createDiv({
        cls: 'ert-field-note',
        text: t('settings.ai.costEstimate.corpusScanning')
    });
    const costEstimateTable = costEstimateBody.createDiv({ cls: 'ert-ai-models-table' });
    const costEstimateFreshness = costEstimateBody.createDiv({ cls: 'ert-ai-cost-freshness' });
    const costEstimateFootnote = costEstimateBody.createDiv({ cls: 'ert-ai-cost-footnote' });
    costEstimateFootnote.appendText(t('ui.aiSection.costFootnotePricing'));
    costEstimateFootnote.createSpan({ text: t('ui.aiSection.costFootnoteSeePricing') });
    [
        { label: t('settings.ai.provider.optionOpenai'), href: 'https://openai.com/api/pricing/' },
        { label: t('settings.ai.provider.optionAnthropic'), href: 'https://platform.claude.com/docs/en/about-claude/pricing' },
        { label: t('settings.ai.provider.optionGoogle'), href: 'https://ai.google.dev/gemini-api/docs/pricing' }
    ].forEach((link, index, list) => {
        const anchor = costEstimateFootnote.createEl('a', {
            href: link.href,
            text: link.label,
            cls: 'ert-ai-cost-link',
            attr: {
                'target': '_blank',
                'rel': 'noopener'
            }
        });
        if (index < list.length - 1) {
            anchor.after(anchor.ownerDocument.createTextNode(' · '));
        }
    });
    costEstimateFootnote.appendText('. ');
    costEstimateFootnote.createEl('strong', { text: t('settings.ai.provider.optionLocalLlm') });
    costEstimateFootnote.appendText(t('ui.aiSection.costFootnoteLocal'));
    costEstimateFootnote.createEl('br');
    costEstimateFootnote.createEl('strong', { text: t('ui.aiSection.costFootnoteGeminiLabel') });
    costEstimateFootnote.appendText(t('ui.aiSection.costFootnoteGeminiBody'));
    costEstimateFootnote.createEl('br');
    costEstimateFootnote.appendText(t('ui.aiSection.costFootnoteOutputEstimate'));

    const ensureCanonicalAiSettings = () => {
        if (!plugin.settings.aiSettings) {
            plugin.settings.aiSettings = validateAiSettings(buildDefaultAiSettings()).value;
        }
        const validated = validateAiSettings(plugin.settings.aiSettings);
        Object.assign(plugin.settings.aiSettings, validated.value);
        return plugin.settings.aiSettings;
    };

    const getOllamaBaseUrl = (): string => {
        const configuredBaseUrl = getLocalLlmSettings(ensureCanonicalAiSettings()).baseUrl.trim();
        return configuredBaseUrl ? configuredBaseUrl : 'http://localhost:11434/v1';
    };
    const getConfiguredLocalServerKey = (): string => buildLocalLlmServerKey(getLocalLlmBackendId(), getOllamaBaseUrl());

    const getOllamaModelId = (): string => {
        const aiSettings = ensureCanonicalAiSettings();
        const configured = getLocalLlmSettings(aiSettings).defaultModelId.trim();
        if (configured) return configured;
        if (aiSettings.modelPolicy.type === 'pinned') {
            const pinnedAlias = aiSettings.modelPolicy.pinnedAlias;
            const pinned = BUILTIN_MODELS.find(model =>
                model.provider === 'ollama' && model.alias === pinnedAlias
            );
            if (pinned?.id) return pinned.id;
        }
        const stableModel = BUILTIN_MODELS.find(model => model.provider === 'ollama' && model.status === 'stable')?.id;
        return stableModel ? stableModel : 'llama3';
    };

    // Context window, Answer limit and the capability toggles belong to the
    // active model. Each registers how to re-read itself, so choosing another
    // model or server shows that model's values instead of saving the last
    // model's numbers onto it.
    const modelScopedFieldRefreshers: Array<() => void> = [];
    const refreshModelScopedFields = (): void => {
        for (const refresh of modelScopedFieldRefreshers) refresh();
    };

    const setOllamaModelId = (modelId: string): void => {
        const aiSettings = ensureCanonicalAiSettings();
        const normalized = modelId.trim();
        aiSettings.localLlm = {
            ...getLocalLlmSettings(aiSettings),
            defaultModelId: normalized || getLocalLlmSettings(aiSettings).defaultModelId
        };
        const model = BUILTIN_MODELS.find(entry =>
            entry.provider === 'ollama' && (entry.id === normalized || entry.alias === normalized)
        );
        aiSettings.modelPolicy = model
            ? { type: 'pinned', pinnedAlias: model.alias }
            : { type: 'latestStable' };
        refreshModelScopedFields();
    };
    const setLocalServerSelection = (backend: LocalLlmBackendId, baseUrl: string): void => {
        const aiSettings = ensureCanonicalAiSettings();
        aiSettings.localLlm = {
            ...getLocalLlmSettings(aiSettings),
            backend,
            baseUrl: normalizeLocalLlmServerBaseUrl(baseUrl)
        };
        // The Base URL alerts and Allow unencrypted connections follow the picked server's address.
        updateBaseUrlPlainTextWarning(aiSettings.localLlm.baseUrl);
        refreshModelScopedFields();
    };

    const getLocalLlmBackendId = (): LocalLlmBackendId => getLocalLlmSettings(ensureCanonicalAiSettings()).backend;
    const getLocalLlmConfigurationMode = (): LocalLlmConfigurationMode => getLocalLlmSettings(ensureCanonicalAiSettings()).configurationMode;
    const getLocalLlmUiTimeoutMs = (): number => (
        Math.max(4000, Math.min(getLocalLlmSettings(ensureCanonicalAiSettings()).timeoutMs, 10000))
    );
    const getLocalLlmValidationDeadlineMs = (): number => {
        const configured = getLocalLlmSettings(ensureCanonicalAiSettings()).timeoutMs;
        // Detect, load, and the diagnostics availability probe are each cheap but
        // separately bounded by the UI timeout. Diagnostics then performs one
        // generation with its cold-start allowance. The overall ceiling must be
        // larger than that complete sequential budget or it can abandon a healthy
        // in-flight generation.
        return getLocalLlmDiagnosticTimeoutMs(configured) + (3 * getLocalLlmUiTimeoutMs()) + 5_000;
    };
    const getLocalLlmUiOverrides = (): Partial<LocalLlmSettings> => ({
        timeoutMs: getLocalLlmUiTimeoutMs()
    });
    const getLocalStrategyModelOptions = (): Array<{ value: string; label: string }> => {
        const selectedModelId = getOllamaModelId().trim();
        const values = new Set<string>();
        const options: Array<{ value: string; label: string }> = [];

        localLlmLoadedModels.forEach(model => {
            const normalizedId = model.id.trim();
            if (!normalizedId || values.has(normalizedId)) return;
            values.add(normalizedId);
            options.push({ value: normalizedId, label: abbreviateLocalModelId(normalizedId) });
        });

        if (selectedModelId && !values.has(selectedModelId)) {
            options.unshift({
                value: selectedModelId,
                label: localLlmLoadedModels.length
                    ? t('ui.aiSection.localModelConfigured', { model: abbreviateLocalModelId(selectedModelId) })
                    : abbreviateLocalModelId(selectedModelId)
            });
        }

        if (!options.length) {
            options.push({
                value: selectedModelId ? selectedModelId : 'local-model',
                label: selectedModelId ? abbreviateLocalModelId(selectedModelId) : t('ui.aiSection.localModelFallback')
            });
        }

        return options;
    };
    const setLocalLlmConfigurationMode = (mode: LocalLlmConfigurationMode): void => {
        const aiSettings = ensureCanonicalAiSettings();
        aiSettings.localLlm = {
            ...getLocalLlmSettings(aiSettings),
            configurationMode: mode
        };
    };

    let isSyncingRoutingUi = false;

    // Zone 2, What gets sent to the AI: how much of the book each feature
    // sends, and what that costs. Cloud only; hidden while the key is blocked.
    const payloadZone = createZone(t('settings.ai.largeHandling.name'), 'ai-setting:large-manuscript-handling');
    const largeHandlingSection = payloadZone.zone;
    largeHandlingSection.addClass('ert-ai-large-handling');
    const payloadMeta = payloadZone.actions.createSpan({ cls: 'ert-ai-zone__meta' });
    const detailsBtn = payloadZone.actions.createEl('button', {
        cls: 'ert-ai-zone__action',
        text: t('settings.ai.panel.passesButton'),
        attr: { type: 'button' }
    });
    panelScope.registerDomEvent(detailsBtn, 'click', () => {
        void import('../../modals/AiPassStrategyDetailsModal').then(({ AiPassStrategyDetailsModal }) => {
            new AiPassStrategyDetailsModal(plugin.app).open();
        });
    });
    // Inquiry measures the book; until it has, one line says so and offers
    // the way to fix it, in place of "not loaded" in every cell.
    const corpusNotice = largeHandlingSection.createDiv({ cls: 'ert-ai-corpus-notice ert-settings-hidden' });
    const corpusNoticeText = corpusNotice.createDiv({ cls: 'ert-ai-corpus-notice__text' });
    const openInquiryButton = new ButtonComponent(corpusNotice)
        .setButtonText(t('settings.ai.panel.openInquiry'))
        .setCta();
    openInquiryButton.onClick(async () => {
        openInquiryButton.setDisabled(true);
        try {
            // Inquiry measures the book once its view has opened.
            await plugin.getInquiryService().openView();
        } catch {
            new Notice(t('inquiry.notice.inquiryViewFailed'));
            return;
        } finally {
            if (!aiSectionDisposed) openInquiryButton.setDisabled(false);
        }
        if (aiSectionDisposed) return;
        applyPayloadVisibility();
        void refreshRoutingUi();
    });
    const capacityGrid = largeHandlingSection.createDiv({ cls: 'ert-ai-capacity-grid' });
    const createCapacityCell = (label: string): { cellEl: HTMLElement; valueEl: HTMLElement; labelEl: HTMLElement; chipEl: HTMLElement } => {
        const cell = capacityGrid.createDiv({ cls: 'ert-ai-capacity-cell' });
        const head = cell.createDiv({ cls: 'ert-ai-capacity-head' });
        const labelEl = head.createDiv({ cls: 'ert-ai-capacity-label', text: label });
        const chipEl = head.createSpan({ cls: 'ert-ai-chip ert-settings-hidden' });
        const valueEl = cell.createDiv({ cls: 'ert-ai-capacity-value' });
        return { cellEl: cell, valueEl, labelEl, chipEl };
    };
    /** A card with no figures to show says why, in one quiet line per reason. */
    const renderCapacityNotes = (container: HTMLElement, notes: string[]): void => {
        container.empty();
        notes.forEach(text => container.createDiv({ cls: 'ert-ai-capacity-note', text }));
    };
    /**
     * Render a card's lines from the typed view-model: each part that costs
     * tokens as its label and its count, as a ledger. The headline above is
     * the total, so the total row is not repeated. Until the figures exist,
     * the view-model's own wording says why, as a quiet note.
     */
    const renderPanelViewModelSections = (
        container: HTMLElement,
        viewModel: PanelViewModel
    ): void => {
        const tokenRows = viewModel.sections.flatMap(section => section.items.flatMap(item => item.kind === 'token_row' ? [item.row] : []));
        if (!tokenRows.length) {
            renderCapacityNotes(container, viewModel.sections.flatMap(section =>
                section.items.flatMap(item => item.kind === 'plain_text' ? [item.text] : [])));
            return;
        }
        container.empty();
        tokenRows.forEach(row => {
            const line = container.createDiv({ cls: 'ert-ai-capacity-line' });
            line.createSpan({ cls: 'ert-ai-capacity-line__label', text: row.label });
            line.createSpan({
                cls: 'ert-ai-capacity-line__value',
                text: row.estimate.source === 'unavailable' ? '' : formatTokenShorthand(row.estimate)
            });
        });
    };
    /**
     * Render the panel header (token figure + provenance disclosure +
     * expected passes + provider input summary) from a view-model. Handles
     * the unavailable-source case by hiding the unit pill and showing
     * "Unavailable" instead of a misleading ~0k figure.
     */
    const renderPanelViewModelHeader = (params: {
        tokenEl: HTMLElement;
        chipEl: HTMLElement;
        viewModel: PanelViewModel;
    }): void => {
        const { tokenEl, chipEl, viewModel } = params;
        const headlineFmt = formatTokenHeadline(viewModel.header.headline);
        tokenEl.empty();
        tokenEl.createSpan({ cls: 'ert-ai-token-value', text: headlineFmt.numericText });
        if (headlineFmt.unitText) {
            tokenEl.createSpan({ cls: 'ert-ai-token-unit', text: headlineFmt.unitText });
        }
        const passes = viewModel.header.expectedPasses;
        // The chip says how many passes; "no room" and "unknown" say so in full.
        chipEl.setText(passes.kind === 'known' ? tCount('pass', passes.passes) : formatExpectedPassesLabel(passes));
        chipEl.toggleClass('ert-settings-hidden', false);
        chipEl.toggleClass('is-warning', passes.kind !== 'known');
        // How the figure was counted stays one hover away, on the figure.
        setTooltip(tokenEl, [
            formatProviderInputSummary(viewModel.header.providerInputSummary),
            viewModel.header.headlineDisclosure
        ].filter(Boolean).join('\n'));
    };
    const capacityInquiry = createCapacityCell(t('settings.ai.config.inquiryTitle'));
    const capacityInquiryToken = capacityInquiry.valueEl.createDiv({
        cls: 'ert-ai-capacity-meta',
        text: t('ui.aiSection.calculating')
    });
    const capacityInquirySections = capacityInquiry.valueEl.createDiv({ cls: 'ert-ai-capacity-composition' });
    renderPanelViewModelSections(capacityInquirySections, buildPanelViewModel({
        feature: 'inquiry',
        forecast: { kind: 'pending', reason: t('ui.aiSection.calculatingReason') }
    }));

    const capacityGossamer = createCapacityCell(t('ui.aiSection.gossamerLabel'));
    const capacityGossamerToken = capacityGossamer.valueEl.createDiv({
        cls: 'ert-ai-capacity-meta',
        text: t('ui.aiSection.calculating')
    });
    // Live cache-window line — hidden unless a prior Gossamer run armed a still-open
    // provider-cache window the remaining signals can reuse. Ticked by the preview interval.
    const capacityGossamerCache = capacityGossamer.valueEl.createDiv({
        cls: 'ert-ai-capacity-meta ert-ai-capacity-meta--cache ert-settings-hidden'
    });
    const capacityGossamerSections = capacityGossamer.valueEl.createDiv({ cls: 'ert-ai-capacity-composition' });
    renderPanelViewModelSections(capacityGossamerSections, buildPanelViewModel({
        feature: 'gossamer',
        forecast: { kind: 'pending', reason: t('ui.aiSection.calculatingReason') }
    }));
    largeHandlingSection.appendChild(costEstimateSection);
    // Zone 3, Editorial role & feature defaults: who the AI reads as, and
    // the defaults each feature starts from.
    const defaultsZone = createZone(t('settings.ai.panel.defaultsTitle'), 'ai-setting:configuration');
    const roleContextSection = defaultsZone.zone;
    const refreshSummariesBtn = defaultsZone.actions.createEl('button', {
        cls: 'ert-ai-zone__action',
        text: t('settings.ai.panel.refreshSummaries'),
        attr: { type: 'button' }
    });
    panelScope.registerDomEvent(refreshSummariesBtn, 'click', () => {
        if (!executeCommandById(app, 'radial-timeline:refresh-scene-synopses-ai')) {
            new Notice(t('ui.aiConfiguration.summaryRefreshUnavailableNotice'));
        }
    });

    const fitAiSelect = (dropdown: DropdownComponent | null, maxPx = 320): void => {
        if (!dropdown) return;
        fitSelectToSelectedLabel(dropdown.selectEl, { minPx: 140, maxPx, extraPx: 18 });
    };

    const createDefaultsFold = (key: 'role' | 'summaries', title: string) => {
        const details = roleContextSection.createEl('details', { cls: `ert-ai-disclosure ert-ai-defaults-fold ert-ai-defaults-fold--${key}` });
        details.open = aiPanelFolds[key];
        const summary = details.createEl('summary', { cls: 'ert-ai-disclosure__summary' });
        summary.createSpan({ cls: 'ert-ai-disclosure__title', text: title });
        const meta = summary.createSpan({ cls: 'ert-ai-disclosure__meta' });
        const chevron = summary.createSpan({ cls: 'ert-ai-disclosure__chevron', attr: { 'aria-hidden': 'true' } });
        const sync = (): void => {
            setIcon(chevron, details.open ? 'chevron-down' : 'chevron-right');
            meta.toggleClass('ert-settings-hidden', details.open);
        };
        panelScope.registerDomEvent(details, 'toggle', () => {
            aiPanelFolds[key] = details.open;
            sync();
        });
        sync();
        const body = details.createDiv({ cls: `${ERT_CLASSES.STACK} ert-ai-disclosure__body` });
        return { details, body, meta, sync };
    };

    const roleFold = createDefaultsFold('role', t('settings.ai.panel.roleFoldTitle'));
    const summariesFold = createDefaultsFold('summaries', t('settings.ai.panel.summariesFoldTitle'));

    const syncDefaultsFoldSummaries = (): void => {
        const activeTemplate = getResolvedRoleTemplate();
        const roleLabel = activeTemplate.name ? activeTemplate.name : activeTemplate.id;
        const pulseOn = plugin.settings.showFullTripletAnalysis !== false;
        roleFold.meta.setText(t('settings.ai.panel.roleFoldSummary', {
            role: roleLabel,
            pulse: pulseOn ? t('settings.ai.panel.stateOn') : t('settings.ai.panel.stateOff')
        }));

        const targetWords = typeof plugin.settings.synopsisTargetWords === 'number' ? plugin.settings.synopsisTargetWords : 200;
        const weakWords = typeof plugin.settings.synopsisWeakThreshold === 'number' ? plugin.settings.synopsisWeakThreshold : 75;
        if (plugin.settings.alsoUpdateSynopsis === true) {
            summariesFold.meta.setText(t('settings.ai.panel.summariesFoldSummaryOn', {
                target: targetWords,
                weak: weakWords,
                max: getSynopsisGenerationWordLimit(plugin.settings)
            }));
        } else {
            summariesFold.meta.setText(t('settings.ai.panel.summariesFoldSummaryOff', {
                target: targetWords,
                weak: weakWords
            }));
        }
    };

    const contextTemplateSetting = new Settings(roleFold.body)
        .setName(t('settings.ai.panel.roleName'))
        .setDesc(t('settings.ai.panel.roleDesc'));
    let roleTemplateDropdown: DropdownComponent | null = null;
    const fillRoleTemplates = (): void => {
        if (!roleTemplateDropdown) return;
        const aiSettings = ensureCanonicalAiSettings();
        roleTemplateDropdown.selectEl.empty();
        (aiSettings.roleTemplates ?? []).forEach(template => {
            roleTemplateDropdown?.addOption(template.id, template.name || template.id);
        });
        roleTemplateDropdown.setValue(getResolvedRoleTemplate().id);
        fitAiSelect(roleTemplateDropdown, 340);
        syncDefaultsFoldSummaries();
    };
    contextTemplateSetting.addDropdown(dropdown => {
        roleTemplateDropdown = dropdown;
        dropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected');
        fillRoleTemplates();
        dropdown.onChange(async value => {
            ensureCanonicalAiSettings().roleTemplateId = value;
            fitAiSelect(roleTemplateDropdown, 340);
            syncDefaultsFoldSummaries();
            await persistCanonical();
            void refreshRoutingUi();
        });
    });
    contextTemplateSetting.addButton(button => button
        .setButtonText(t('settings.ai.panel.editTemplates'))
        .setClass('ert-ai-zone__action')
        .onClick(() => {
            new AiContextModal(app, plugin, () => {
                fillRoleTemplates();
                void refreshRoutingUi();
            }).open();
        }));
    const aiConfigBody = roleFold.body;

    const capabilityFloor: Capability[] = featureRequiredCapabilities('InquiryMode');
    const providerLabel: Record<AIProviderId, string> = {
        anthropic: t('settings.ai.provider.optionAnthropic'),
        openai: t('settings.ai.provider.optionOpenai'),
        google: t('settings.ai.provider.optionGoogle'),
        ollama: t('settings.ai.provider.optionLocalLlm'),
        none: t('ui.aiSection.providerDisabled')
    };

    // formatApproxTokens, PreviewPill / PreviewSignal types,
    // CACHE_ARMED_PILL_TEXT, PREVIEW_SIGNAL_PRIORITY, and
    // MAX_PREVIEW_SIGNALS live in ./aiSettingsPreview.

    const resolvePreviewCitationSignal = (_model: ModelInfo): PreviewPill | null => {
        // Citation/sources/annotation pills are suppressed in the preview card
        // while inline provider citations are paused (see resolveCitationsEnabled
        // in computeCaps.ts). The pill would only confuse the user — every
        // model would show "Citations off" or a muted mechanism label that has
        // no operational meaning. Restoring this requires re-enabling the
        // resolver. Original implementation is preserved in git history.
        return null;
    };

    const resolvePreviewReuseSignal = (model: ModelInfo): PreviewPill | null => {
        const label = getModelUiSignals(model).reuseLabel;
        if (!label) return null;
        const cacheAvailable = /^Reuse\s*·\s*Provider cache$/i.test(label);
        const exclusiveWithCitations = model.constraints?.cacheVsCitationsExclusive === true;
        const citationsOn = resolveCitationsEnabled(
            model.provider,
            'inquiry',
            ensureCanonicalAiSettings().citationsEnabled !== false
        );
        if (exclusiveWithCitations && cacheAvailable) {
            return citationsOn
                ? { text: 'Cache off (exclusive of citations)', extraCls: 'ert-ai-pill--muted' }
                : { text: CACHE_ARMED_PILL_TEXT, extraCls: 'ert-ai-pill--active' };
        }
        return cacheAvailable
            ? { text: CACHE_ARMED_PILL_TEXT, extraCls: 'ert-ai-pill--active' }
            : { text: label, extraCls: 'ert-ai-pill--muted' };
    };

    // resolvePreviewSignals lives in ./aiSettingsPreview.

    const getProviderAllowedAliases = (provider: AIProviderId): string[] =>
        BUILTIN_MODELS
            .filter(model => model.provider === provider && model.status !== 'deprecated')
            .map(model => model.alias);

    const getProviderPickerModels = (provider: AIProviderId): ModelInfo[] =>
        getPickerModelsForProvider(BUILTIN_MODELS, provider);

    const getProviderPickerAliases = (provider: AIProviderId): string[] =>
        getProviderPickerModels(provider).map(model => model.alias);

    const isOpenAiInternalAlias = (alias: string): boolean =>
        !!alias
        && BUILTIN_MODELS.some(model => model.provider === 'openai' && model.alias === alias)
        && !getProviderPickerAliases('openai').includes(alias);

    const formatOpenAiInternalPinnedLabel = (alias: string): string => {
        const model = BUILTIN_MODELS.find(entry => entry.provider === 'openai' && entry.alias === alias);
        if (!model) return t('ui.aiSection.pinnedInternalModel');
        if (model.rollout?.datedVariantOf) {
            const canonical = BUILTIN_MODELS.find(entry => entry.alias === model.rollout?.datedVariantOf);
            const canonicalLabel = canonical?.label || model.label;
            const dated = model.id.match(/(\d{4}-\d{2}-\d{2})$/)?.[1];
            return dated
                ? t('ui.aiSection.snapshotPinnedDated', { model: canonicalLabel, date: dated })
                : t('ui.aiSection.snapshotPinned', { model: canonicalLabel });
        }
        return t('ui.aiSection.pinnedInternalLabel', { model: model.label });
    };

    const getProviderDefaultAlias = (provider: AIProviderId): string | undefined =>
        (provider === 'openai'
            ? selectLatestModelByReleaseChannel(BUILTIN_MODELS, 'openai', 'stable')?.alias
            : undefined)
        ?? getProviderPickerAliases(provider)[0]
        ?? BUILTIN_MODELS.find(model => model.provider === provider && model.status === 'stable')?.alias
        ?? BUILTIN_MODELS.find(model => model.provider === provider)?.alias;

    const resolveDisplayModelForLatestAlias = (models: ModelInfo[], selected: ModelInfo): {
        displayModel: ModelInfo;
        resolvedModelId: string | null;
        isPending: boolean;
    } => {
        const aliasId = selected.id.includes('latest')
            ? selected.id
            : (selected.alias.includes('latest') ? selected.alias : '');
        if (!aliasId) {
            return {
                displayModel: selected,
                resolvedModelId: selected.id,
                isPending: false
            };
        }

        const cachedResolvedId = getResolvedModelId(aliasId);
        if (cachedResolvedId) {
            const cached = models.find(model => model.id === cachedResolvedId || model.alias === cachedResolvedId);
            if (cached) {
                return {
                    displayModel: cached,
                    resolvedModelId: cached.id,
                    isPending: false
                };
            }
        }

        return {
            displayModel: selected,
            resolvedModelId: null,
            isPending: true
        };
    };

    const persistCanonical = async (): Promise<void> => {
        ensureCanonicalAiSettings();
        await plugin.saveSettings();
        params.refreshProviderDimming();
        plugin.getInquiryService().notifyAiSettingsChanged();
    };

    const providerKeyStates: Record<string, string> = {};
    /**
     * The title bar's pill says whether AI is on: OFF (muted) or ON (green).
     * When AI is on but the active provider cannot run, the pill names the
     * problem instead. Until the first key or server check has an answer,
     * ON stays muted: it never shows green and then turns into a warning.
     * A re-check keeps the last answer, so the pill does not flicker.
     */
    const headerSettledStates: Record<string, string> = {};
    const aiHeaderTag = (): { text: string; tone: 'warn' | 'neutral' | 'ok'; icon?: string } => {
        if (plugin.settings.enableAiSceneAnalysis !== true) {
            return { text: t('settings.ai.panel.tagOff'), tone: 'neutral' };
        }
        const provider = ensureCanonicalAiSettings().provider;
        const live = providerKeyStates[provider];
        // Local LLM's '' means server detection has not finished yet (a
        // finished search that found no server reports network_blocked).
        const unanswered = live === undefined || live === 'checking' || (provider === 'ollama' && live === '');
        if (!unanswered) headerSettledStates[provider] = live;
        const state = headerSettledStates[provider];
        if (state === undefined) return { text: t('settings.ai.panel.tagOn'), tone: 'neutral' };
        if (provider === 'ollama') {
            return state === 'not_configured' || state === 'rejected' || state === 'network_blocked'
                ? { text: t('settings.ai.panel.tagNoServer'), tone: 'warn', icon: 'alert-triangle' }
                : { text: t('settings.ai.panel.tagOn'), tone: 'ok' };
        }
        if (state === 'not_configured') return { text: t('settings.ai.panel.tagNoKey'), tone: 'warn', icon: 'alert-triangle' };
        if (state === 'rejected') return { text: t('settings.ai.panel.tagKeyRejected'), tone: 'warn', icon: 'alert-triangle' };
        if (state === 'network_blocked') return { text: t('settings.ai.panel.tagNoConnection'), tone: 'warn', icon: 'alert-triangle' };
        return { text: t('settings.ai.panel.tagOn'), tone: 'ok' };
    };
    updateEnableRow(plugin.settings.enableAiSceneAnalysis === true);
    /**
     * Re-check the selected provider's key when the author is actually looking.
     *
     * A verdict captured once, when Settings opened, goes stale: a check that
     * failed transiently (or was still in flight) would keep reporting an
     * unusable provider for the life of the pane, and switching providers would
     * repaint that old verdict as if it were current. These re-run the same
     * check on the moments that matter — opening the AI tab, and picking a
     * different provider — so the dropdown states what is true now.
     */
    const providerKeyRefreshers: Record<string, () => Promise<void>> = {};
    /**
     * Credential state as WORDS, not just colour.
     *
     * The colour classes below are a redundant cue; they cannot be the only
     * one. Two reasons: colour alone fails WCAG 1.4.1 (use of colour), and an
     * author who cannot see why a provider is unusable has no way to act on
     * it. `ollama` is local — it needs a reachable server, and a key only when
     * that server asks for one — so it gets connection wording rather than key
     * wording.
     */
    const PROVIDER_KEY_SUFFIX: Record<string, string> = {
        ready: '',
        not_configured: t('ui.aiSection.keySuffixNoKey'),
        rejected: t('ui.aiSection.keySuffixRejected'),
        network_blocked: t('ui.aiSection.keySuffixNetworkBlocked'),
        checking: t('ui.aiSection.keySuffixChecking')
    };
    const LOCAL_KEY_SUFFIX: Record<string, string> = {
        ready: '',
        not_configured: t('ui.aiSection.localSuffixNotConnected'),
        rejected: t('ui.aiSection.localSuffixNotConnected'),
        network_blocked: t('ui.aiSection.localSuffixNotReachable'),
        checking: t('ui.aiSection.keySuffixChecking')
    };
    const providerOptionBaseLabels: Record<string, string> = {
        anthropic: t('settings.ai.provider.optionAnthropic'),
        openai: t('settings.ai.provider.optionOpenai'),
        google: t('settings.ai.provider.optionGoogle'),
        ollama: t('settings.ai.provider.optionLocalLlm')
    };

    const describeProviderKeyState = (provider: string, state: string | undefined): string => {
        if (!state) return '';
        const table = provider === 'ollama' ? LOCAL_KEY_SUFFIX : PROVIDER_KEY_SUFFIX;
        return table[state] ?? '';
    };

    const refreshDropdownKeyIndicators = (): void => {
        if (!providerDropdown) return;
        const selectEl = providerDropdown.selectEl;
        // Every option carries its own state, so the closed dropdown names the
        // active provider's state and the open list shows which alternatives
        // are actually usable — without opening Settings further.
        for (let i = 0; i < selectEl.options.length; i++) {
            const option = selectEl.options[i];
            const base = providerOptionBaseLabels[option.value];
            if (!base) continue;
            option.text = `${base}${describeProviderKeyState(option.value, providerKeyStates[option.value])}`;
        }
        const selectedState = providerKeyStates[selectEl.value];
        selectEl.toggleClass('is-ready', selectedState === 'ready');
        selectEl.toggleClass('is-warning', isCloudKeyBlockedState(selectedState));
        fitAiSelect(providerDropdown);
        // The title bar's tag follows the active provider's state.
        drawHeader();
    };

    // The Provider row's description is the disclosure: where the
    // manuscript goes is said on the control that decides it.
    const providerSetting = new Settings(quickSetupGrid)
        .setName(t('settings.ai.provider.name'));
    providerSetting.settingEl.setAttr('data-ert-role', 'ai-setting:provider');
    providerSetting.descEl.setAttr('data-ert-role', 'ai-setting:provider-disclosure');
    /**
     * Say where the author's manuscript actually goes, on the control that
     * decides it.
     *
     * A local model is a different privacy fact from a hosted one, and the
     * dropdown is the only place that difference is chosen — so the sentence
     * follows the selection rather than sitting in a policy page nobody reads
     * at the moment it matters. The cloud wording names the PROVIDER'S terms
     * instead of promising anything on their behalf: manuscript text sent to
     * an API is governed by an agreement Radial Timeline is not a party to,
     * and a plugin that implied otherwise would be asserting a fact about
     * someone else's conduct.
     */
    const refreshProviderDisclosure = (provider: string): void => {
        const label = providerOptionBaseLabels[provider] ?? provider;
        providerSetting.setDesc(
            provider === 'ollama'
                ? t('settings.ai.provider.disclosureLocal')
                : t('settings.ai.provider.disclosureCloud', { provider: label }) + (provider === 'google' ? t('ui.aiSection.disclosureGoogleNote') : t('ui.aiSection.disclosureEstimatesLocal'))
        );
    };
    let providerDropdown: DropdownComponent | null = null;
    providerSetting.addDropdown(dropdown => {
        providerDropdown = dropdown;
        dropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected');
        dropdown.addOption('anthropic', providerOptionBaseLabels.anthropic);
        dropdown.addOption('openai', providerOptionBaseLabels.openai);
        dropdown.addOption('google', providerOptionBaseLabels.google);
        dropdown.addOption('ollama', providerOptionBaseLabels.ollama);
        refreshDropdownKeyIndicators();
        dropdown.onChange(async value => {
            if (isSyncingRoutingUi) return;
            const aiSettings = ensureCanonicalAiSettings();
            const nextProvider = value as AIProviderId;
            aiSettings.provider = nextProvider;
            refreshProviderDisclosure(nextProvider);

            if (aiSettings.modelPolicy.type === 'pinned') {
                const allowed = new Set(getProviderAllowedAliases(nextProvider));
                if (!aiSettings.modelPolicy.pinnedAlias || !allowed.has(aiSettings.modelPolicy.pinnedAlias)) {
                    aiSettings.modelPolicy.pinnedAlias = getProviderDefaultAlias(nextProvider);
                }
            }

            await persistCanonical();
            void refreshRoutingUi();
            refreshDropdownKeyIndicators();
            if (nextProvider === 'ollama') {
                markLocalLlmConfigurationDirty();
                localValidation.queue();
            } else {
                localDiscovery.invalidate();
                localValidation.invalidate();
                // The author just chose this provider — say whether its key
                // works now, rather than replaying the verdict from whenever
                // Settings happened to open.
                void providerKeyRefreshers[nextProvider]?.();
            }
        });
    });
    params.addAiRelatedElement(providerSetting.settingEl);

    const modelOverrideSetting = new Settings(quickSetupGrid)
        .setName(t('settings.ai.modelOverride.name'))
        .setDesc(t('ui.aiSection.modelStrategyCopy'));
    modelOverrideSetting.settingEl.setAttr('data-ert-role', 'ai-setting:model-override');
    let modelOverrideDropdown: DropdownComponent | null = null;
    modelOverrideSetting.addDropdown(dropdown => {
        modelOverrideDropdown = dropdown;
        dropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected');
        dropdown.onChange(async value => {
            if (isSyncingRoutingUi) return;
            const aiSettings = ensureCanonicalAiSettings();
            if (aiSettings.provider === 'ollama') {
                fitAiSelect(modelOverrideDropdown);
                await selectLocalLlmModel(value);
                return;
            }
            if (value === 'auto') {
                aiSettings.modelPolicy = { type: 'latestStable' };
            } else {
                aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: value };
            }
            fitAiSelect(modelOverrideDropdown);
            await persistCanonical();
            void refreshRoutingUi();
        });
    });
    // Kept off addAiRelatedElement: its Engine zone hides with AI off, and
    // refreshRoutingUi hides Model while a cloud provider still needs a key.

    const LOCAL_MODEL_STRATEGY_COPY = t('ui.aiSection.localModelStrategyCopy');

    // Local LLM only: Auto finds the server, Custom sets it by hand. Cloud
    // providers have no row here (the Access tier setting was retired 2026-12-14).
    const localSetupSetting = new Settings(quickSetupGrid)
        .setName(t('ui.aiSection.setupName'))
        .setDesc(t('ui.aiSection.localOverrideCopy'));
    localSetupSetting.settingEl.setAttr('data-ert-role', 'ai-setting:local-setup');
    let localSetupDropdown: DropdownComponent | null = null;
    localSetupSetting.addDropdown(dropdown => {
        localSetupDropdown = dropdown;
        dropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected');
        dropdown.addOption('auto', t('ui.aiSection.autoOption'));
        dropdown.addOption('custom', t('ui.aiSection.customOption'));
        dropdown.onChange(async value => {
            if (isSyncingRoutingUi) return;
            setLocalLlmConfigurationMode(value === 'custom' ? 'custom' : 'auto');
            fitAiSelect(localSetupDropdown);
            await persistCanonical();
            renderLocalLlmModelList();
            renderLocalLlmStatus();
            void refreshRoutingUi();
        });
    });
    // Not an AI-related element: the AI switch would re-show it for cloud
    // providers. Its zone hides with AI off; refreshRoutingUi shows it for Local.

    const resolvedPreviewFrame = engineReadoutHost.createDiv({
        cls: [ERT_CLASSES.PREVIEW_FRAME, ERT_CLASSES.STACK, 'ert-previewFrame--flush', 'ert-ai-resolved-preview'],
        attr: { 'data-ert-role': 'ai-setting:resolved-model-preview' }
    });
    // Top line of the readout: what will run on the left, its chips on the right.
    const resolvedPreviewTop = resolvedPreviewFrame.createDiv({ cls: 'ert-ai-engine-top' });
    const resolvedPreviewHead = resolvedPreviewTop.createDiv({ cls: 'ert-ai-engine-top__name' });
    const resolvedPreviewPills = resolvedPreviewTop.createDiv({ cls: 'ert-ai-resolved-preview-pills' });
    const resolvedPreviewModel = resolvedPreviewHead.createDiv({
        cls: 'ert-ai-resolved-preview-model',
        text: t('settings.ai.preview.resolving')
    });
    const resolvedPreviewProvider = resolvedPreviewHead.createDiv({
        cls: 'ert-ai-resolved-preview-provider is-sentence',
        text: t('settings.ai.preview.providerPlaceholder')
    });
    /**
     * A heartbeat for checks the author cannot see.
     *
     * Resolving a local server takes ten seconds or more — a probe, a model
     * list, then real generations against the model. For that whole stretch
     * the card held one motionless line of text, which reads as a panel that
     * has hung rather than one that is working. These dots say "still going",
     * so the wait is legible as progress instead of breakage. Decorative:
     * the card's own copy already carries the meaning for screen readers.
     */
    const resolvedPreviewBusy = resolvedPreviewFrame.createDiv({
        cls: 'ert-ai-resolved-preview-busy ert-settings-hidden',
        attr: { 'aria-hidden': 'true' }
    });
    for (let dot = 0; dot < 3; dot += 1) {
        resolvedPreviewBusy.createSpan({ cls: 'ert-ai-resolved-preview-busy-dot' });
    }
    /** Depth, not a flag: overlapping resolves must not switch the dots off early. */
    let routingUiRunCount = 0;
    const refreshResolvedPreviewBusy = (): void => {
        const activeProvider = ensureCanonicalAiSettings().provider;
        // One source of truth with the provider dropdown: whatever makes an
        // option read "(Checking…)" is what makes this card pulse.
        const busy = routingUiRunCount > 0 || providerKeyStates[activeProvider] === 'checking';
        resolvedPreviewBusy.toggleClass('ert-settings-hidden', !busy);
        resolvedPreviewFrame.toggleClass('is-checking', busy);
    };

    const resolvedPreviewComparator = resolvedPreviewFrame.createDiv({
        cls: 'ert-ai-resolved-preview-comparator ert-settings-hidden'
    });
    const resolvedPreviewComparatorLabel = resolvedPreviewComparator.createDiv({
        cls: 'ert-ai-resolved-preview-comparator-label'
    });
    const resolvedPreviewComparatorValue = resolvedPreviewComparator.createDiv({
        cls: 'ert-ai-resolved-preview-comparator-value'
    });
    const resolvedPreviewStatus = resolvedPreviewFrame.createDiv({
        cls: 'ert-preview-status-line ert-preview-status-line--muted ert-ai-resolved-preview-status ert-settings-hidden'
    });
    const resolvedPreviewStatusIcon = resolvedPreviewStatus.createSpan({
        cls: 'ert-preview-status-icon'
    });
    const resolvedPreviewStatusText = resolvedPreviewStatus.createSpan({
        cls: 'ert-ai-resolved-preview-status-text'
    });
    const resolvedPreviewCacheMeter = resolvedPreviewFrame.createEl('progress', {
        cls: 'ert-ai-resolved-preview-cache-meter ert-settings-hidden'
    });
    resolvedPreviewCacheMeter.max = 1;
    resolvedPreviewCacheMeter.value = 0;
    const resolvedPreviewCacheMeterLabel = resolvedPreviewFrame.createDiv({
        cls: 'ert-ai-resolved-preview-cache-meter-label ert-settings-hidden'
    });
    // Gossamer cache-window pill — independent of the Inquiry cache certificate
    // above; shows a live countdown while a Gossamer run's manuscript cache is open.
    const resolvedPreviewGossamerCacheEl = resolvedPreviewFrame.createDiv({
        cls: 'ert-ai-resolved-preview-gossamer-cache ert-settings-hidden'
    });
    // Kept off addAiRelatedElement: its Engine zone hides with AI off, and
    // refreshRoutingUi hides the readout while a cloud provider needs a key.

    // Forward-declared; populated after credential helpers are defined.
    let localLlmConfigSectionEl: HTMLElement | null = null;
    let localLlmStatusSectionEl: HTMLElement | null = null;
    let localLlmAdvancedSectionEl: HTMLElement | null = null;
    let localModelRecommendations: ReturnType<typeof createLocalModelRecommendations> | null = null;

    const dropdownHasValue = (dropdown: DropdownComponent | null, value: string): boolean => {
        if (!dropdown) return false;
        return Array.from(dropdown.selectEl.options).some(option => option.value === value);
    };

    const setDropdownValueSafe = (dropdown: DropdownComponent | null, preferred: string, fallback?: string): void => {
        if (!dropdown) return;
        if (dropdownHasValue(dropdown, preferred)) {
            dropdown.setValue(preferred);
            return;
        }
        if (fallback && dropdownHasValue(dropdown, fallback)) {
            dropdown.setValue(fallback);
        }
    };

    interface ResolvedPreviewRenderState {
        provider: AIProviderId;
        modelId: string;
        modelLabel: string;
        modelAlias: string;
        idPending: boolean;
        contextWindow: number | null;
        maxInputTokens: number | null;
        maxOutputTokens: number | null;
        citationLabel: PreviewPill | null;
        reuseLabel: PreviewPill | null;
        passBehaviorLabel: PreviewPill | null;
        isPreview: boolean;
    }

    type PreviewCertificateContext = {
        provider: AIProviderId;
        modelId: string;
    };

    type PreviewCertificateState = {
        tone: 'default' | 'success' | 'warning' | 'error';
        comparatorLabel: string | null;
        comparatorValue: string | null;
        statusIcon: string | null;
        statusText: string | null;
        extraPills: PreviewPill[];
        cacheRatio?: number;
        cacheLabel?: string | null;
        /**
         * True when a prior run has primed/reused the provider cache for this
         * engine+corpus (warm or armed branch). Drives the single cache pill:
         * armed → "Cache armed"; otherwise → "Provider cache supported".
         */
        cacheArmed?: boolean;
    };

    let lastResolvedPreviewState: ResolvedPreviewRenderState | null = null;
    let lastPreviewCertificateContext: PreviewCertificateContext | null = null;

    /**
     * Local-engine preview certificate — the local analogue of the cloud
     * certificate state. Re-applied by the 1s certificate tick so the local
     * status line and pills survive the shared reset, exactly like cloud.
     */
    type LocalPreviewCertificate = {
        tone: 'success' | 'warning';
        statusIcon: string;
        statusText: string;
        pills: PreviewPill[];
    };
    let lastLocalPreviewCertificate: LocalPreviewCertificate | null = null;
    // Set by the preview refresh from the Inquiry estimate for the selected
    // Local model: no book text fits beside the instructions at its Context window.
    let localInquiryNoRoomForBookText = false;

    const getInquirySessionStoreSnapshot = (): InquirySessionStore => new InquirySessionStore(plugin);

    // formatPreviewReasonLabel + formatPreviewCacheRemaining live in ./aiSettingsPreview.

    const formatPreviewRunCompletedAt = (timestamp: number): string => {
        const formatted = new Date(timestamp).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
        });
        return formatted.replace(/\s+(AM|PM)$/i, (_, meridiem: string) => meridiem.toLowerCase());
    };

    // formatPreviewCacheObservedLabel + mergePreviewCachePills live in ./aiSettingsPreview.

    const getPreviewCurrentCacheReuseFingerprint = (): string | null =>
        getCurrentCorpusContext()?.cacheReuseFingerprint?.trim() || null;

    const resetResolvedPreviewCertificateUi = (): void => {
        resolvedPreviewFrame.classList.remove(
            'ert-ai-resolved-preview-frame--success',
            'ert-ai-resolved-preview-frame--warning',
            'ert-ai-resolved-preview-frame--error'
        );
        resolvedPreviewComparatorLabel.setText('');
        resolvedPreviewComparatorValue.setText('');
        resolvedPreviewComparatorValue.toggleClass('ert-settings-hidden', false);
        resolvedPreviewComparator.toggleClass('ert-settings-hidden', true);
        resolvedPreviewStatus.classList.remove(
            'ert-preview-status-line--success',
            'ert-preview-status-line--warning',
            'ert-preview-status-line--muted'
        );
        resolvedPreviewStatus.classList.add('ert-preview-status-line--muted');
        resolvedPreviewStatus.toggleClass('ert-settings-hidden', true);
        resolvedPreviewStatusText.setText('');
        resolvedPreviewStatusIcon.empty();
        resolvedPreviewCacheMeter.toggleClass('ert-settings-hidden', true);
        resolvedPreviewCacheMeter.value = 0;
        resolvedPreviewCacheMeterLabel.toggleClass('ert-settings-hidden', true);
        resolvedPreviewCacheMeterLabel.setText('');
    };

    const resolvePreviewCertificateState = (
        context: PreviewCertificateContext | null
    ): PreviewCertificateState => {
        if (!context || !context.modelId) {
            return {
                tone: 'default',
                comparatorLabel: null,
                comparatorValue: null,
                statusIcon: null,
                statusText: null,
                extraPills: []
            };
        }
        if (context.provider === 'none' || context.provider === 'ollama') {
            return {
                tone: 'default',
                comparatorLabel: null,
                comparatorValue: null,
                statusIcon: null,
                statusText: null,
                extraPills: []
            };
        }

        const inquirySessionStore = getInquirySessionStoreSnapshot();
        const currentCorpus = getCurrentCorpusContext();
        const latestCurrentScopeSession = currentCorpus
            ? inquirySessionStore.getLatestSessionForEngineInScope(context.provider, context.modelId, currentCorpus.scope)
            : undefined;
        const latestSession = latestCurrentScopeSession
            ?? inquirySessionStore.getLatestSessionForEngine(context.provider, context.modelId);
        if (!latestSession) {
            return {
                tone: 'default',
                comparatorLabel: null,
                comparatorValue: null,
                statusIcon: null,
                statusText: null,
                extraPills: []
            };
        }

        const currentFingerprint = currentCorpus?.cacheReuseFingerprint?.trim() || getPreviewCurrentCacheReuseFingerprint();
        const activeCacheSession = inquirySessionStore.getLatestActiveCacheSessionForEngine(context.provider, context.modelId, {
            cacheReuseFingerprint: currentFingerprint ?? undefined,
            scope: currentCorpus?.scope
        });
        const cacheSession = activeCacheSession;
        const hasCurrentCorpusMatch = !!activeCacheSession;
        const latestScope = latestSession.scope ?? latestSession.result.scope;
        const latestScopeLabel = latestScope === 'saga' ? t('ui.aiSection.scopeSaga') : t('ui.aiSection.scopeBook');
        const resultStatus = latestSession.result.aiStatus;
        const reasonLabel = formatPreviewReasonLabel(resultStatus, latestSession.result.aiReason);
        const extraPills: PreviewPill[] = [];
        const hasUsagePricing = !!getActivePricingTable()[context.provider]?.[context.modelId];
        const latestUsageCost = hasUsagePricing
            ? estimateUsageCost(context.provider, context.modelId, latestSession.result.tokenUsage, latestSession.providerCacheStatus, ANTHROPIC_REQUESTED_CACHE_TTL)?.totalCostUSD
            : undefined;
        if (typeof latestUsageCost === 'number' && Number.isFinite(latestUsageCost)) {
            extraPills.push({
                text: `Last run cost · ${formatExactUsdCost(latestUsageCost)}`,
                extraCls: 'ert-ai-pill--active'
            });
        }
        if (latestSession.cacheWindowExpiresAt && latestSession.cacheWindowExpiresAt <= Date.now()) {
            extraPills.push({
                text: 'Cache window expired',
                extraCls: 'ert-ai-pill--muted'
            });
        }
        const cacheRemainingLabel = cacheSession?.cacheWindowExpiresAt && cacheSession.cacheWindowExpiresAt > Date.now()
            ? formatPreviewCacheRemaining(cacheSession.cacheWindowExpiresAt - Date.now())
            : null;
        // DOCTRINE (matches the AI Engine popover's TTL-pill gate): a numeric
        // countdown is only honest once the provider payload PROVES a cache
        // resource exists (cache_read or cache_creation tokens > 0). The
        // cacheWindowExpiresAt timestamp alone is setting-derived optimism —
        // a run whose usage shows neither a cache read nor a cache write has
        // no proof its cache exists and must NOT show a countdown. (All three
        // providers now report both sides; OpenAI GPT-5.6+ via
        // cache_write_tokens.) Such runs still show the armed state, just
        // without a fabricated countdown.
        const cacheUsage = cacheSession?.result.tokenUsage;
        const cacheProven = !!cacheUsage
            && (((cacheUsage.cacheReadInputTokens ?? 0) > 0)
                || ((cacheUsage.cacheCreationInputTokens ?? 0) > 0));
        const provenCacheRemainingLabel = cacheProven ? cacheRemainingLabel : null;
        const cacheRatio = typeof cacheSession?.cachedStableRatio === 'number' && Number.isFinite(cacheSession.cachedStableRatio)
            ? Math.max(0, Math.min(1, cacheSession.cachedStableRatio))
            : undefined;
        const cacheLabel = formatPreviewCacheObservedLabel(cacheRatio);

        if (resultStatus && resultStatus !== 'success') {
            const isWarning = resultStatus === 'degraded';
            const quotaFailure = latestSession.result.aiReason === 'quota_exceeded';
            return {
                tone: isWarning ? 'warning' : 'error',
                comparatorLabel: t('ui.aiSection.lastRunLabel'),
                comparatorValue: isWarning ? t('ui.aiSection.lastRunDegraded', { reason: reasonLabel }) : t('ui.aiSection.lastRunFailed', { reason: reasonLabel }),
                statusIcon: isWarning ? 'alert-triangle' : 'x-circle',
                statusText: isWarning
                    ? t('ui.aiSection.runValidationIssues', { scope: latestScopeLabel })
                    : quotaFailure
                        ? t('ui.aiSection.runQuotaFailed', { scope: latestScopeLabel })
                        : t('ui.aiSection.runFailed', { scope: latestScopeLabel }),
                extraPills
            };
        }

        // DOCTRINE (updated): there are now TWO honest proof states, not one.
        //
        //   1. WARM REUSE — `cacheReuseState === 'warm'`. A prior cache
        //      resource was reused on the last run. Provider payload
        //      confirmed it (cacheUsed=true from the cache manager). Show
        //      "Warm cache confirmed … • Xm remaining" + observed ratio.
        //
        //   2. ARMED — `providerCacheStatus === 'created'` with a live
        //      TTL window. The cache manager confirms a new resource
        //      was created and is ready for the NEXT run. This is not
        //      reuse; it's "primed." Honest to show a countdown because
        //      the manager (not optimism) proves the resource exists.
        //
        //   3. ELIGIBLE without created/hit status, or no TTL — falls
        //      through to the neutral "completed" default. A countdown
        //      here would still be optimism.
        if (
            cacheSession?.cacheReuseState === 'warm'
            && cacheSession.cacheWindowExpiresAt
            && cacheSession.cacheWindowExpiresAt > Date.now()
        ) {
            // Only append a numeric countdown when the provider proves the
            // cache exists. A warm reuse is itself proof for payload providers,
            // but providers that never report an expiry (OpenAI) show the
            // confirmed-reuse state without a fabricated remaining-time.
            const warmTimeSuffix = provenCacheRemainingLabel ? ` • ${provenCacheRemainingLabel}` : '';
            return {
                tone: 'success',
                comparatorLabel: null,
                comparatorValue: null,
                statusIcon: 'badge-check',
                statusText: hasCurrentCorpusMatch
                    ? t('ui.aiSection.warmCacheCurrent', { suffix: warmTimeSuffix })
                    : t('ui.aiSection.warmCacheLast', { suffix: warmTimeSuffix }),
                extraPills,
                cacheArmed: true,
                cacheRatio,
                cacheLabel
            };
        }

        // ARMED state — cache was created this run, ready for next.
        // Matches the AI Engine popover's "Cache armed" + "Cache: 12m left"
        // pills so the two surfaces tell the same story.
        if (
            cacheSession?.providerCacheStatus === 'created'
            && cacheSession.cacheWindowExpiresAt
            && cacheSession.cacheWindowExpiresAt > Date.now()
        ) {
            // Countdown only when the cache is payload-proven. An unproven
            // "primed" run (usage shows no cache read or write) shows the
            // armed state WITHOUT a fabricated remaining-time.
            const armedTimeSuffix = provenCacheRemainingLabel ? ` • ${provenCacheRemainingLabel}` : '';
            return {
                tone: 'success',
                comparatorLabel: null,
                comparatorValue: null,
                statusIcon: 'shield-check',
                statusText: hasCurrentCorpusMatch
                    ? t('ui.aiSection.cacheArmedCurrent', { suffix: armedTimeSuffix })
                    : t('ui.aiSection.cacheArmedLast', { suffix: armedTimeSuffix }),
                // The single cache pill is shaped by the assembler from
                // `cacheArmed`; no per-branch pill injection here.
                extraPills,
                cacheArmed: true
            };
        }

        return {
            tone: 'default',
            comparatorLabel: null,
            comparatorValue: null,
            statusIcon: 'check-circle-2',
            statusText: t('ui.aiSection.runCompletedAt', { scope: latestScopeLabel, date: formatPreviewRunCompletedAt(latestSession.createdAt || latestSession.lastAccessed) }),
            extraPills
        };
    };

    const applyResolvedPreviewCertificate = (): void => {
        resetResolvedPreviewCertificateUi();
        if (lastLocalPreviewCertificate) {
            const cert = lastLocalPreviewCertificate;
            renderResolvedPreviewPills(cert.pills);
            setIcon(resolvedPreviewStatusIcon, cert.statusIcon);
            resolvedPreviewStatusText.setText(cert.statusText);
            resolvedPreviewStatus.toggleClass('ert-settings-hidden', false);
            resolvedPreviewStatus.classList.remove('ert-preview-status-line--muted');
            if (cert.tone === 'success') {
                resolvedPreviewFrame.classList.add('ert-ai-resolved-preview-frame--success');
                resolvedPreviewStatus.classList.add('ert-preview-status-line--success');
            } else {
                resolvedPreviewFrame.classList.add('ert-ai-resolved-preview-frame--warning');
                resolvedPreviewStatus.classList.add('ert-preview-status-line--warning');
            }
            return;
        }
        if (!lastResolvedPreviewState) return;
        const certificate = resolvePreviewCertificateState(lastPreviewCertificateContext);
        const basePreviewPills = resolvePreviewSignals({
            citationLabel: lastResolvedPreviewState.citationLabel,
            reuseLabel: lastResolvedPreviewState.reuseLabel,
            passBehaviorLabel: lastResolvedPreviewState.passBehaviorLabel
        });
        const previewPills = mergePreviewCachePills((
            typeof certificate.cacheRatio === 'number' && certificate.cacheRatio > 0
                ? basePreviewPills.filter(pill => !/^Cache off\b/i.test(pill.text))
                : basePreviewPills
        ).concat(certificate.extraPills));

        // Author-priority ordering: cost first (what they care about most),
        // then exactly ONE cache pill, anything else (e.g. citations), and the
        // single/multi-pass context pill last. The cache pill collapses to one:
        //   - cache disabled            → keep the "Cache off …" pill verbatim
        //   - prior run primed/reused   → "Cache armed"   (certificate.cacheArmed)
        //   - otherwise (no prior run)  → "Provider cache supported"
        const isCostPill = (pill: PreviewPill): boolean => /^Last run cost\b/i.test(pill.text);
        const isPassPill = (pill: PreviewPill): boolean => /^Context\s*·/i.test(pill.text);
        const isCachePill = (pill: PreviewPill): boolean =>
            /^(Provider cache supported|Provider cache enabled|Cache armed|Cache enabled|Cache off)\b/i.test(pill.text);

        const costPill = previewPills.find(isCostPill) ?? null;
        const passPill = previewPills.find(isPassPill) ?? null;
        const existingCachePill = previewPills.find(isCachePill) ?? null;
        const cachePill: PreviewPill | null = existingCachePill
            ? (/^Cache off\b/i.test(existingCachePill.text)
                ? existingCachePill
                : { text: certificate.cacheArmed ? 'Cache armed' : CACHE_ARMED_PILL_TEXT, extraCls: 'ert-ai-pill--active' })
            : null;
        const otherPills = previewPills.filter(pill => !isCostPill(pill) && !isPassPill(pill) && !isCachePill(pill));

        const orderedPills = [costPill, cachePill, ...otherPills, passPill]
            .filter((pill): pill is PreviewPill => pill !== null);
        renderResolvedPreviewPills(orderedPills);

        if (certificate.comparatorLabel) {
            resolvedPreviewComparatorLabel.setText(certificate.comparatorLabel);
            resolvedPreviewComparatorValue.setText(certificate.comparatorValue ? certificate.comparatorValue : '');
            resolvedPreviewComparatorValue.toggleClass('ert-settings-hidden', !certificate.comparatorValue);
            resolvedPreviewComparator.toggleClass('ert-settings-hidden', false);
        }

        if (certificate.statusIcon && certificate.statusText) {
            setIcon(resolvedPreviewStatusIcon, certificate.statusIcon);
            resolvedPreviewStatusText.setText(certificate.statusText);
            resolvedPreviewStatus.toggleClass('ert-settings-hidden', false);
        }

        if (certificate.tone === 'success') {
            resolvedPreviewFrame.classList.add('ert-ai-resolved-preview-frame--success');
            resolvedPreviewStatus.classList.remove('ert-preview-status-line--muted', 'ert-preview-status-line--warning');
            resolvedPreviewStatus.classList.add('ert-preview-status-line--success');
        } else if (certificate.tone === 'warning') {
            resolvedPreviewFrame.classList.add('ert-ai-resolved-preview-frame--warning');
            resolvedPreviewStatus.classList.remove('ert-preview-status-line--muted', 'ert-preview-status-line--success');
            resolvedPreviewStatus.classList.add('ert-preview-status-line--warning');
        } else if (certificate.tone === 'error') {
            resolvedPreviewFrame.classList.add('ert-ai-resolved-preview-frame--error');
            resolvedPreviewStatus.classList.remove('ert-preview-status-line--muted', 'ert-preview-status-line--success');
            resolvedPreviewStatus.classList.add('ert-preview-status-line--warning');
        }

        if (typeof certificate.cacheRatio === 'number' && certificate.cacheRatio > 0 && certificate.cacheLabel) {
            resolvedPreviewCacheMeter.toggleClass('ert-settings-hidden', false);
            resolvedPreviewCacheMeter.value = Math.max(0, Math.min(1, certificate.cacheRatio));
            resolvedPreviewCacheMeterLabel.setText(certificate.cacheLabel);
            resolvedPreviewCacheMeterLabel.toggleClass('ert-settings-hidden', false);
        }
    };

    // Gossamer cache-window countdown — drives both the preview pill and the
    // capacity-table line from the plugin's live window. Hidden when no window
    // is open. Reuses the preview's existing 1s tick (no extra interval).
    const updateGossamerCacheSettingsUi = (): void => {
        const win = resolveGossamerCacheWindow(plugin.gossamerCacheWindows, getGossamerCacheContext(plugin.settings), Date.now());
        const clock = formatGossamerCacheClock(win, Date.now());
        if (!clock || !win) {
            resolvedPreviewGossamerCacheEl.toggleClass('ert-settings-hidden', true);
            resolvedPreviewGossamerCacheEl.setText('');
            capacityGossamerCache.toggleClass('ert-settings-hidden', true);
            capacityGossamerCache.setText('');
            return;
        }
        const costHint = formatGossamerCacheCostHint(win);
        resolvedPreviewGossamerCacheEl.toggleClass('ert-settings-hidden', false);
        resolvedPreviewGossamerCacheEl.setText(costHint
            ? t('ui.aiSection.recentGossamerCacheHint', { clock, hint: costHint })
            : t('ui.aiSection.recentGossamerCache', { clock }));
        capacityGossamerCache.toggleClass('ert-settings-hidden', false);
        capacityGossamerCache.setText(
            costHint
                ? t('ui.aiSection.lastCacheWindowHint', { clock, provider: win.provider, hint: costHint })
                : t('ui.aiSection.lastCacheWindowUnchanged', { clock, provider: win.provider })
        );
    };
    updateGossamerCacheSettingsUi();

    const previewCertificateIntervalId = window.setInterval(() => {
        applyResolvedPreviewCertificate();
        updateGossamerCacheSettingsUi();
        if (lastCostComparisonRows.length > 0) {
            renderCostComparisonRows(lastCostComparisonRows);
        }
    }, 1000);
    panelScope.register(() => {
        window.clearInterval(previewCertificateIntervalId);
    });

    const renderPreviewUnavailable = (title: string, detail: string): void => {
        lastResolvedPreviewState = null;
        lastPreviewCertificateContext = null;
        lastLocalPreviewCertificate = null;
        resolvedPreviewModel.setText(title);
        resolvedPreviewProvider.setText(detail);
        resolvedPreviewProvider.addClass('is-sentence');
        renderResolvedPreviewPills([]);
        resetResolvedPreviewCertificateUi();
    };

    /**
     * Local engines get the same first-class preview card as cloud engines:
     * big model name, server line, validation status line, and capability
     * pills — sourced from the Local LLM detection/validation state instead
     * of the cloud capacity estimator (which cannot price local runs).
     */
    const renderLocalResolvedPreview = (): void => {
        lastResolvedPreviewState = null;
        lastPreviewCertificateContext = null;
        const localLlm = getLocalLlmSettings(ensureCanonicalAiSettings());
        const selectedModelId = getOllamaModelId().trim();
        const liveEntry = localLlmLoadedModels.find(model => model.id === selectedModelId) ?? null;
        const capability = getLocalCapabilityAssessment(selectedModelId, liveEntry);

        resolvedPreviewModel.setText(abbreviateLocalModelId(selectedModelId) || t('ui.aiSection.localModelFallback')); // SAFE: preview caption only — a model id that abbreviates to nothing still needs a readable label
        resolvedPreviewProvider.setText(`${LOCAL_LLM_BACKEND_LABELS[localLlm.backend]} · ${getOllamaBaseUrl()}`);
        resolvedPreviewProvider.removeClass('is-sentence');

        const localStatus = getLocalStatus();
        const statusValue = localStatus.label;
        const statusStamp = localValidation.state.pending ? null : formatLocalTimestamp(localValidation.state.lastValidatedAt);
        const validated = localStatus.validated;

        const pills: PreviewPill[] = [{
            text: `${capability.tierSummary} (${capability.tierName})`,
            extraCls: `ert-ai-pill--active ert-ai-local-model-pill--tier${capability.tier}`
        }];
        buildLocalFeatureLabels(capability, { inquiryNoRoomForBookText: localInquiryNoRoomForBookText })
            .forEach(feature => pills.push({ text: feature }));
        const contextWindow = liveEntry?.contextWindow;
        if (typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0) {
            pills.push({ text: t('ui.aiSection.localContextPill', { count: Math.round(contextWindow / 1000) }) });
        }
        if (isLoopbackUrl(getOllamaBaseUrl())) {
            pills.push({ text: t('ui.aiSection.onDevicePill') });
        }

        lastLocalPreviewCertificate = {
            tone: validated ? 'success' : 'warning',
            statusIcon: validated ? 'shield-check' : 'alert-triangle',
            statusText: validated
                ? (statusStamp
                    ? t('ui.aiSection.localValidatedStamped', { stamp: statusStamp })
                    : t('ui.aiSection.localValidated'))
                : `${statusValue}${statusStamp ? ` · ${statusStamp}` : ''}`,
            pills
        };
        applyResolvedPreviewCertificate();
    };

    const createResolvedPreviewPill = (container: HTMLElement, pill: PreviewPill): void => {
        const cls = [
            ERT_CLASSES.BADGE_PILL,
            ERT_CLASSES.BADGE_PILL_SM,
            'ert-ai-resolved-preview-pill',
            pill.extraCls
        ].filter(Boolean).join(' ');
        container.createSpan({ cls, text: pill.text });
    };

    const renderResolvedPreviewPills = (pills: PreviewPill[]): void => {
        resolvedPreviewPills.empty();
        if (!pills.length) return;

        const firstRowEl = resolvedPreviewPills.createDiv({ cls: 'ert-ai-resolved-preview-pill-row' });
        pills.forEach(pill => createResolvedPreviewPill(firstRowEl, pill));
    };

    const renderResolvedPreview = (state: ResolvedPreviewRenderState): void => {
        lastLocalPreviewCertificate = null;
        lastResolvedPreviewState = state;
        lastPreviewCertificateContext = {
            provider: state.provider,
            modelId: state.modelId
        };
        const previewModelLabel = state.provider === 'ollama'
            ? state.modelLabel.replace(/^Local LLM:\s*/i, '').trim() || state.modelLabel
            : state.modelLabel;
        resolvedPreviewModel.setText(previewModelLabel);
        const labelAlreadySaysPreview = state.modelLabel.toLowerCase().includes('preview');
        const previewSuffix = state.isPreview && !labelAlreadySaysPreview ? t('ui.aiSection.previewSuffix') : '';
        const providerDetail = state.provider === 'ollama'
            ? (state.idPending
                ? t('ui.aiSection.idPending', { alias: state.modelAlias })
                : `${state.modelId || previewModelLabel}${previewSuffix}`)
            : (state.idPending
                ? t('ui.aiSection.providerIdPending', { provider: providerLabel[state.provider], alias: state.modelAlias })
                : `${providerLabel[state.provider]} · ${(state.modelId || state.modelLabel)}${previewSuffix}`);
        resolvedPreviewProvider.setText(providerDetail);
        // Monospace only when the line ends in a real model ID.
        resolvedPreviewProvider.toggleClass('is-sentence', !state.modelId || state.idPending === true);
        applyResolvedPreviewCertificate();
    };

    const getProviderCacheWindowLabel = (provider: AIProviderId): string | null =>
        formatProviderCacheWindowLabel(provider, ensureCanonicalAiSettings());

    const createCostTableCell = (rowEl: HTMLElement, text: string, extraCls?: string): HTMLDivElement => {
        return rowEl.createDiv({
            cls: ['ert-ai-models-cell', extraCls].filter(Boolean).join(' '),
            text
        });
    };
    /** "$0.99 (1h cache window)": the price on its own line, its note quieter below. */
    const leadingPrice = (text: string): string | null => /^\$[\d.,]+/.exec(text.trim())?.[0] ?? null;
    const createCostPriceCell = (rowEl: HTMLElement, text: string): HTMLDivElement => {
        // Keep a footnote mark (Google's "**") with the price it belongs to.
        const price = /^\$[\d.,]+\**/.exec(text.trim())?.[0] ?? null;
        const note = price ? text.trim().slice(price.length).trim() : '';
        if (!price || !note) return createCostTableCell(rowEl, text);
        const cell = createCostTableCell(rowEl, '', 'ert-ai-models-cell--price');
        cell.createSpan({ text: price });
        cell.createSpan({ cls: 'ert-ai-models-cell__note', text: note });
        return cell;
    };

    // formatCorpusStructureSummary + formatCorpusTokenSummary live in ./aiSettingsPreview.

    const renderCostEstimateCorpusSummary = (options: {
        sizeText: string;
        structureText: string;
    }): void => {
        costEstimateCorpusSize.setText(options.sizeText);
        costEstimateCorpusStructure.setText(options.structureText);
    };
    const COST_ESTIMATE_CORPUS_UNAVAILABLE = t('ui.aiSection.costCorpusUnavailable');

    let inquiryActionsScope = panelScope.addChild(new Component());
    let costActionsScope = panelScope.addChild(new Component());
    const resetInquiryActionsScope = (): Component => {
        panelScope.removeChild(inquiryActionsScope);
        inquiryActionsScope = panelScope.addChild(new Component());
        return inquiryActionsScope;
    };
    const resetCostActionsScope = (): Component => {
        panelScope.removeChild(costActionsScope);
        costActionsScope = panelScope.addChild(new Component());
        return costActionsScope;
    };

    const openInquirySources = (): void => {
        const tab = plugin.settingsTab;
        if (!tab) {
            new Notice(t('settings.ai.panel.openInquirySourcesFailed'));
            return;
        }
        tab.revealInquirySource('material-rules');
    };

    const appendInquiryRecoveryActions = (host: HTMLElement, error: InquiryCorpusSetupError, actionScope: Component): void => {
        const actions = host.createDiv({ cls: 'ert-ai-capacity-actions' });
        const sourcesBtn = actions.createEl('button', {
            cls: 'ert-ai-zone__action',
            text: t('settings.ai.panel.openInquirySources'),
            attr: { type: 'button' }
        });
        actionScope.registerDomEvent(sourcesBtn, 'click', openInquirySources);
        if (error.reason === 'summary-missing') {
            const refreshBtn = actions.createEl('button', {
                cls: 'ert-ai-zone__action',
                text: t('settings.ai.panel.refreshSummaries'),
                attr: { type: 'button' }
            });
            actionScope.registerDomEvent(refreshBtn, 'click', () => {
                if (!executeCommandById(app, 'radial-timeline:refresh-scene-synopses-ai')) {
                    new Notice(t('ui.aiConfiguration.summaryRefreshUnavailableNotice'));
                }
            });
        }
    };

    const renderCostComparisonFailure = (error: unknown): void => {
        lastCostComparisonRows = [];
        costEstimateTable.empty();
        const scope = resetCostActionsScope();
        const message = error instanceof Error ? error.message : String(error);
        const isCorpusUnavailable = message === COST_ESTIMATE_CORPUS_UNAVAILABLE;
        const setupError = isInquiryCorpusSetupError(error) ? error : null;
        const isSetupIssue = setupError !== null;
        costEstimateSummaryMeta.setText(isSetupIssue ? t('settings.ai.panel.needsSetupChip') : '');
        const errHost = costEstimateTable.createDiv({
            cls: isCorpusUnavailable ? 'ert-completion-no-data' : 'ert-completion-error'
        });
        errHost.createDiv({
            text: isCorpusUnavailable
                ? COST_ESTIMATE_CORPUS_UNAVAILABLE
                : isSetupIssue
                    ? message
                    : t('ui.aiSection.costEstimateUnavailableReason', { message })
        });
        if (setupError) {
            appendInquiryRecoveryActions(errHost, setupError, scope);
        }
    };

    let activeCostComparisonRowKey: string | null = null;
    let activeCostRowCredentialState: string | null = null;
    let lastCostComparisonRows: CostComparisonRow[] = [];

    const getCurrentCorpusContext = () => plugin.getInquiryService().getCurrentCorpusContext();

    /**
     * One place decides what "What gets sent to the AI" shows: nothing while
     * the cloud key is blocked; the Open Inquiry line until Inquiry has
     * measured the book; the per-feature payload cards for every provider;
     * and the cloud pricing table for cloud providers only.
     */
    const payloadVisibility = { isOllama: false, cloudKeyBlocked: false };
    const applyPayloadVisibility = (): void => {
        const corpus = getCurrentCorpusContext();
        const bookTitle = plugin.getActiveBookTitle();
        largeHandlingSection.toggleClass('ert-settings-hidden', payloadVisibility.cloudKeyBlocked);
        corpusNotice.toggleClass('ert-settings-hidden', Boolean(corpus));
        corpusNoticeText.setText(t('settings.ai.panel.corpusNotLoaded', { book: bookTitle }));
        capacityGrid.toggleClass('ert-settings-hidden', !corpus);
        costEstimateSection.toggleClass('ert-settings-hidden', !corpus || payloadVisibility.isOllama);
        payloadMeta.setText(corpus
            // The counts are for what Inquiry measured, which may be the
            // whole saga rather than the active book: name it that way.
            ? [corpus.scope === 'saga' ? t('ui.aiSection.scopeSaga') : bookTitle,
                formatCorpusStructureSummary(corpus.corpus.sceneCount, corpus.corpus.outlineCount)].filter(Boolean).join(' · ')
            : '');
    };

    const getActiveCostComparisonCacheRowKey = (): string | null => {
        const currentFingerprint = getPreviewCurrentCacheReuseFingerprint();
        if (!currentFingerprint) return null;
        const activeEngine = lastPreviewCertificateContext;
        if (!activeEngine || !activeEngine.modelId) {
            return null;
        }
        if (activeEngine.provider === 'none' || activeEngine.provider === 'ollama') {
            return null;
        }
        const inquirySessionStore = getInquirySessionStoreSnapshot();
        const activeCacheSession = inquirySessionStore.getLatestActiveCacheSessionForEngine(
            activeEngine.provider,
            activeEngine.modelId,
            {
                cacheReuseFingerprint: currentFingerprint,
                scope: getCurrentCorpusContext()?.scope
            }
        );
        if (!activeCacheSession?.cacheWindowExpiresAt || activeCacheSession.cacheWindowExpiresAt <= Date.now()) {
            return null;
        }
        return costComparisonRowKey(activeEngine.provider, activeEngine.modelId);
    };

    const buildCurrentInquiryExecutionEstimate = async (params: {
        provider: AIProviderId;
        modelId: string;
        questionText: string;
    }) => {
        const currentCorpus = getCurrentCorpusContext();
        if (!currentCorpus) {
            throw new Error(t('ui.aiSection.corpusNotAvailableError'));
        }
        return await buildCanonicalExecutionEstimate({
            plugin,
            provider: params.provider,
            modelId: params.modelId,
            questionText: params.questionText,
            scope: currentCorpus.scope,
            activeBookId: currentCorpus.activeBookId,
            scopeLabel: currentCorpus.scopeLabel,
            manifestEntries: currentCorpus.manifestEntries,
            vault: app.vault,
            metadataCache: app.metadataCache,
            frontmatterMappings: getActiveFrontmatterMappings(plugin.settings),
            citationsEnabled: resolveCitationsEnabled(
                params.provider,
                'inquiry',
                ensureCanonicalAiSettings().citationsEnabled !== false
            )
        });
    };

    const renderCostComparisonRows = (rows: CostComparisonRow[]): void => {
        lastCostComparisonRows = rows;
        costEstimateTable.empty();
        resetCostActionsScope();
        const activeCacheRowKey = getActiveCostComparisonCacheRowKey();

        const headerRow = costEstimateTable.createDiv({ cls: 'ert-ai-models-row ert-ai-models-row--header' });
        [
            t('settings.ai.provider.name'),
            t('settings.ai.modelOverride.name'),
            t('ui.aiSection.costHeaderFresh'),
            t('ui.aiSection.costHeaderCached'),
            t('ui.aiSection.costHeaderPasses')
        ].forEach(text => {
            createCostTableCell(headerRow, text);
        });

        const sorted = [...rows].sort((a, b) => {
            const aPromo = a.promoLabel ? 0 : 1;
            const bPromo = b.promoLabel ? 0 : 1;
            return aPromo - bPromo;
        });

        sorted.forEach(row => {
            const rowEl = costEstimateTable.createDiv({ cls: 'ert-ai-models-row' });
            if (activeCostComparisonRowKey === costComparisonRowKey(row.model.provider, row.model.modelId)) {
                rowEl.addClass('ert-ai-models-row--active');
                if (activeCostRowCredentialState === 'ready') {
                    rowEl.addClass('ert-ai-models-row--ready');
                } else if (activeCostRowCredentialState === 'not_configured' || activeCostRowCredentialState === 'rejected') {
                    rowEl.addClass('ert-ai-models-row--warning');
                }
            }
            if (row.promoLabel) {
                rowEl.addClass('ert-ai-models-row--promo');
            }
            createCostTableCell(rowEl, row.model.providerLabel);
            const modelCell = rowEl.createDiv({
                cls: 'ert-ai-models-cell ert-ai-models-cell--model'
            });
            modelCell.createSpan({ text: row.model.modelLabel });
            if (row.promoLabel) {
                modelCell.createSpan({
                    cls: 'ert-ai-cost-promo-badge',
                    text: row.promoLabel
                });
            }
            createCostPriceCell(rowEl, row.freshText);
            const cachedCell = createCostPriceCell(rowEl, row.cachedText);
            if (activeCacheRowKey === costComparisonRowKey(row.model.provider, row.model.modelId)) {
                cachedCell.addClass('ert-ai-models-cell--cache-active');
            }
            createCostTableCell(rowEl, row.passesText);
        });
        const activeRow = sorted.find(row => activeCostComparisonRowKey === costComparisonRowKey(row.model.provider, row.model.modelId));
        // The summary names the price alone; the table's cells carry the notes.
        const freshPrice = activeRow ? leadingPrice(activeRow.freshText) : null;
        const cachedPrice = activeRow ? leadingPrice(activeRow.cachedText) : null;
        costEstimateSummaryMeta.setText(!activeRow || !freshPrice
            ? ''
            : cachedPrice
                ? t('settings.ai.panel.costSummary', { model: activeRow.model.modelLabel, fresh: freshPrice, cached: cachedPrice })
                : t('settings.ai.panel.costSummaryFresh', { model: activeRow.model.modelLabel, fresh: freshPrice }));
    };

    const setActiveCostComparisonRow = (provider: AIProviderId | null, modelId: string | null): void => {
        activeCostComparisonRowKey = provider && modelId
            ? costComparisonRowKey(provider, modelId)
            : null;
        activeCostRowCredentialState = provider ? (providerKeyStates[provider] ?? null) : null;
        if (lastCostComparisonRows.length > 0) {
            renderCostComparisonRows(lastCostComparisonRows);
        }
    };
    const refreshActiveCostComparisonRowState = (provider: AIProviderId, credentialState: string | null): void => {
        if (!activeCostComparisonRowKey?.startsWith(`${provider}::`)) return;
        activeCostRowCredentialState = credentialState;
        if (lastCostComparisonRows.length > 0) {
            renderCostComparisonRows(lastCostComparisonRows);
        }
    };

    const buildLoadingCostRows = (): CostComparisonRow[] => listCostComparisonModels().map(model => ({
        model,
        freshText: t('ui.aiSection.calculating'),
        cachedText: t('ui.aiSection.calculating'),
        passesText: t('ui.aiSection.calculating')
    }));

    let costComparisonRequestId = 0;

    const computeCostEstimateCorpusSummary = async (): Promise<{
        sizeText: string;
        structureText: string;
    }> => {
        const currentCorpus = getCurrentCorpusContext();
        if (!currentCorpus) {
            throw new Error(COST_ESTIMATE_CORPUS_UNAVAILABLE);
        }
        const activeModel = lastResolvedPreviewState;
        const citationsOn = activeModel
            ? resolveCitationsEnabled(
                activeModel.provider,
                'inquiry',
                ensureCanonicalAiSettings().citationsEnabled !== false
            )
            : false;
        const citationsSuffix = citationsOn ? t('ui.aiSection.citationsSuffix') : '';
        // Three states for the Full Request label:
        //   1. requestTokens > 0 → provider/local count succeeded; show it.
        //   2. method === 'unavailable' → snapshot completed but the
        //      provider count call failed (e.g. Gemini countTokens threw).
        //      Show "unavailable" honestly — NOT "Estimating..." which
        //      misleadingly implies in-flight work. Per the no-fallback
        //      doctrine we do not silently substitute the corpus chars/4
        //      number here as if it were the request total.
        //   3. method is undefined → snapshot truly still building.
        //      "Estimating..." is the honest label.
        const requestText = currentCorpus.requestTokens > 0
            ? t('ui.aiSection.fullRequestTokens', { tokens: formatCorpusTokenSummary(currentCorpus.requestTokens), suffix: citationsSuffix })
            : currentCorpus.requestEstimateMethod === 'unavailable'
                ? t('ui.aiSection.fullRequestUnavailable', { suffix: citationsSuffix })
                : t('ui.aiSection.fullRequestEstimating', { suffix: citationsSuffix });
        const corpusText = currentCorpus.corpus.estimatedTokens > 0
            ? t('ui.aiSection.corpusTokens', { tokens: formatCorpusTokenSummary(currentCorpus.corpus.estimatedTokens) })
            : t('ui.aiSection.corpusEstimating');
        return {
            sizeText: requestText,
            structureText: [
                corpusText,
                formatCorpusStructureSummary(
                    currentCorpus.corpus.sceneCount,
                    currentCorpus.corpus.outlineCount
                )
            ].filter(Boolean).join(' · ')
        };
    };

    const computeCostComparisonRows = (registryModels?: ModelInfo[]): Promise<CostComparisonRow[]> => {
        const currentCorpus = getCurrentCorpusContext();
        return buildCostComparisonRows(listCostComparisonModels(registryModels), {
            session: currentCorpus
                ? {
                    sessionStore: getInquirySessionStoreSnapshot(),
                    scope: currentCorpus.scope,
                    cacheReuseFingerprint: getPreviewCurrentCacheReuseFingerprint()
                }
                : null,
            estimateExecution: (provider, modelId) => buildCurrentInquiryExecutionEstimate({
                provider,
                modelId,
                questionText: INQUIRY_CANONICAL_ESTIMATE_QUESTION
            }),
            predictExpectedOutput: (provider, modelId, inputTokens) =>
                plugin.getOutputProfileStore().predictExpectedOutput(provider, modelId, inputTokens),
            cacheWindowLabel: getProviderCacheWindowLabel
        });
    };

    const refreshCostComparisonTable = async (): Promise<void> => {
        const requestId = ++costComparisonRequestId;
        applyPayloadVisibility();
        renderCostEstimateCorpusSummary({
            sizeText: t('ui.aiSection.fullRequestCalculating'),
            structureText: t('settings.ai.costEstimate.corpusScanning')
        });
        setActiveCostComparisonRow(null, null);
        renderCostComparisonRows(buildLoadingCostRows());
        const aiClient = getAIClient(plugin);
        try {
            const registryModels = await aiClient.getRegistryModels();
            const [corpusSummary, rows] = await Promise.all([
                computeCostEstimateCorpusSummary(),
                computeCostComparisonRows(registryModels)
            ]);
            if (requestId !== costComparisonRequestId) return;
            renderCostEstimateCorpusSummary(corpusSummary);
            renderCostComparisonRows(rows);
            costEstimateFreshness.setText(getPricingFreshnessLabel(getActivePricingMeta()));
            renderPromoBanners();
        } catch (error) {
            if (requestId !== costComparisonRequestId) return;
            const message = error instanceof Error ? error.message : String(error);
            const isCorpusUnavailable = message === COST_ESTIMATE_CORPUS_UNAVAILABLE;
            renderCostEstimateCorpusSummary({
                sizeText: isCorpusUnavailable ? t('ui.aiSection.costEstimatesUnavailable') : t('ui.aiSection.costEstimateUnavailable'),
                structureText: isCorpusUnavailable ? COST_ESTIMATE_CORPUS_UNAVAILABLE : message
            });
            setActiveCostComparisonRow(null, null);
            renderCostComparisonFailure(error);
            costEstimateFreshness.setText(isCorpusUnavailable ? '' : t('ui.aiSection.pricingLoadUnavailable'));
            promoBannerContainer.empty();
        }
    };

    const computeVaultForecasts = (engine?: { provider: AIProviderId; modelId: string }): Promise<VaultForecasts> =>
        forecastVaultFeatures({
            plugin,
            app,
            corpus: getCurrentCorpusContext(),
            roleTemplatePrompt: getActiveTemplatePrompt(),
            engine,
            estimateInquiryExecution: (provider, modelId) => buildCurrentInquiryExecutionEstimate({
                provider,
                modelId,
                questionText: INQUIRY_CANONICAL_ESTIMATE_QUESTION
            })
        });

    /**
     * Convert promptBreakdown's nullable fields into the non-null shape the
     * pure builder expects. Null entries (formatter convention for "not
     * counted") become 0 — that's safe because the builder only sums
     * positive token values when computing local estimates.
     */
    const toBuilderPromptBreakdown = (b: PromptRequestBreakdown) => ({
        requestTokens: b.requestTokens ?? 0,
        roleTemplateTokens: b.roleTemplateTokens ?? 0,
        instructionTokens: b.instructionTokens ?? 0,
        outputContractTokens: b.outputContractTokens ?? 0,
        transformTokens: b.transformTokens ?? 0
    });

    /**
     * The status line reads this flag too, so it is redrawn whenever the
     * flag changes. A refresh that cannot estimate the book clears it.
     */
    const setLocalInquiryNoRoom = (value: boolean): void => {
        if (localInquiryNoRoomForBookText === value) return;
        localInquiryNoRoomForBookText = value;
        renderLocalLlmStatus();
    };
    // Refreshes overlap (a field change, a blur, a finished check). Only the
    // newest may set the flag, so an older one that read the settings before
    // the author changed them cannot put a stale label back.
    let routingRefreshId = 0;

    const renderInquiryForecastError = (error: InquiryCorpusSetupError): void => {
        const scope = resetInquiryActionsScope();
        capacityInquiryToken.setText(t('settings.ai.panel.needsSetupTitle'));
        setTooltip(capacityInquiryToken, '');
        capacityInquiry.chipEl.setText(t('settings.ai.panel.needsSetupChip'));
        capacityInquiry.chipEl.toggleClass('ert-settings-hidden', false);
        capacityInquiry.chipEl.toggleClass('is-warning', true);
        renderCapacityNotes(capacityInquirySections, [error.message]);
        appendInquiryRecoveryActions(capacityInquirySections, error, scope);
    };

    const refreshPayloadForecastCards = async (options: {
        provider: AIProviderId;
        modelId: string;
        /** Undefined when the model's context size is unknown: no pass count is shown. */
        safeBudgetTokens: number | undefined;
        superseded: () => boolean;
        skipProviderCount?: boolean;
    }): Promise<void> => {
        const forecasts = await computeVaultForecasts(options.skipProviderCount ? undefined : {
            provider: options.provider,
            modelId: options.modelId
        });
        if (options.superseded()) return;
        if (forecasts.inquiry.available && forecasts.inquiry.error) {
            renderInquiryForecastError(forecasts.inquiry.error);
        } else {
            resetInquiryActionsScope();
            const inquiryForecastInput: FeatureForecastInput = forecasts.inquiry.available
                ? {
                      kind: 'available',
                      providerCount: forecasts.inquiry.providerCount,
                      corpusBreakdown: forecasts.inquiry.breakdown,
                      promptBreakdown: toBuilderPromptBreakdown(forecasts.inquiry.promptBreakdown),
                      sceneCount: forecasts.inquiry.sceneCount,
                      outlineCount: forecasts.inquiry.outlineCount,
                      referenceCount: forecasts.inquiry.referenceCount,
                      safeInputBudget: options.safeBudgetTokens,
                      providerKnownPassCount: forecasts.inquiry.providerCount.source === 'provider_count'
                          ? forecasts.inquiry.expectedPassCount
                          : undefined,
                      noRoomForBookText: forecasts.inquiry.noRoomForBookText
                  }
                : { kind: 'pending', reason: t('ui.aiSection.corpusContextNotLoaded') };
            const inquiryViewModel = buildPanelViewModel({
                feature: 'inquiry',
                provider: options.provider,
                modelId: options.modelId,
                forecast: inquiryForecastInput
            });
            renderPanelViewModelHeader({
                tokenEl: capacityInquiryToken,
                chipEl: capacityInquiry.chipEl,
                viewModel: inquiryViewModel
            });
            renderPanelViewModelSections(capacityInquirySections, inquiryViewModel);
        }

        const gossamerForecastInput: FeatureForecastInput = {
            kind: 'available',
            providerCount: forecasts.gossamer.providerCount,
            corpusBreakdown: forecasts.gossamer.breakdown,
            promptBreakdown: toBuilderPromptBreakdown(forecasts.gossamer.promptBreakdown),
            sceneCount: forecasts.gossamer.sceneCount,
            outlineCount: forecasts.gossamer.outlineCount,
            referenceCount: forecasts.gossamer.referenceCount,
            safeInputBudget: options.safeBudgetTokens
            // No providerKnownPassCount — Gossamer is always single-pass.
        };
        const gossamerViewModel = buildPanelViewModel({
            feature: 'gossamer',
            provider: options.provider,
            modelId: options.modelId,
            forecast: gossamerForecastInput
        });
        renderPanelViewModelHeader({
            tokenEl: capacityGossamerToken,
            chipEl: capacityGossamer.chipEl,
            viewModel: gossamerViewModel
        });
        renderPanelViewModelSections(capacityGossamerSections, gossamerViewModel);
    };

    /** Both cards say the estimate failed, and why, in place of their figures. */
    const showPayloadForecastFailed = (message: string): void => {
        capacityInquiryToken.setText(t('ui.aiSection.forecastFailedShort'));
        setTooltip(capacityInquiryToken, '');
        capacityInquiry.chipEl.addClass('ert-settings-hidden');
        renderCapacityNotes(capacityInquirySections, [t('ui.aiSection.inquiryForecastFailed', { message })]);
        capacityGossamerToken.setText(t('ui.aiSection.forecastFailedShort'));
        setTooltip(capacityGossamerToken, '');
        capacityGossamer.chipEl.addClass('ert-settings-hidden');
        renderCapacityNotes(capacityGossamerSections, [t('ui.aiSection.gossamerForecastFailed', { message })]);
    };

    const refreshOfflineLocalPayloadForecastCards = async (superseded: () => boolean): Promise<void> => {
        if (!getCurrentCorpusContext()) return;
        const localInfo = resolveLocalLlmModelInfoFor(getLocalLlmSettings(ensureCanonicalAiSettings()));
        // Offline, the server cannot say how much the model holds; without that
        // the cards give no pass count rather than one from a guessed size.
        const safeBudgetTokens = localInfo.contextWindow
            ? Math.max(0, localInfo.contextWindow - (localInfo.maxOutput ?? 4_000))
            : undefined;
        try {
            await refreshPayloadForecastCards({
                provider: 'ollama',
                modelId: getOllamaModelId(),
                safeBudgetTokens,
                superseded,
                skipProviderCount: true
            });
        } catch (error) {
            // Say so, rather than leave the cards on Estimating….
            if (superseded()) return;
            showPayloadForecastFailed(error instanceof Error ? error.message : String(error));
        }
    };

    const runRefreshRoutingUi = async (): Promise<void> => {
        const refreshId = ++routingRefreshId;
        const setNoRoomIfCurrent = (value: boolean): void => {
            if (refreshId === routingRefreshId) setLocalInquiryNoRoom(value);
        };
        // A newer refresh has started (the key check settled, the provider
        // changed): this one's results are stale and must not draw over it.
        const superseded = (): boolean => refreshId !== routingRefreshId;
        const aiSettings = ensureCanonicalAiSettings();
        const provider = aiSettings.provider === 'none' ? 'openai' : aiSettings.provider;
        const providerAllowedAliases = getProviderAllowedAliases(provider);
        const providerPickerAliases = getProviderPickerAliases(provider);

        if (aiSettings.modelPolicy.type === 'pinned') {
            const allowed = new Set(providerAllowedAliases);
            if (!aiSettings.modelPolicy.pinnedAlias || !allowed.has(aiSettings.modelPolicy.pinnedAlias)) {
                aiSettings.modelPolicy.pinnedAlias = getProviderDefaultAlias(provider);
            }
        }

        const policy = aiSettings.modelPolicy;

        const isOllama = provider === 'ollama';

        isSyncingRoutingUi = true;
        try {
            setDropdownValueSafe(providerDropdown, provider, 'openai');
            // The menu's colour follows the provider it now shows.
            refreshDropdownKeyIndicators();
            refreshProviderDisclosure(provider);

            if (modelOverrideDropdown) {
                modelOverrideDropdown.selectEl.empty();
                if (isOllama) {
                    modelOverrideDropdown.selectEl.disabled = false;
                    const localModelOptions = getLocalStrategyModelOptions();
                    localModelOptions.forEach(option => {
                        modelOverrideDropdown?.addOption(option.value, option.label);
                    });
                    const fallbackLocalModel = localModelOptions[0]?.value;
                    setDropdownValueSafe(modelOverrideDropdown, getOllamaModelId().trim(), fallbackLocalModel);
                } else {
                    modelOverrideDropdown.selectEl.disabled = false;
                    modelOverrideDropdown.addOption('auto', t('ui.aiSection.autoOption'));
                    getProviderPickerModels(provider).forEach(model => {
                        modelOverrideDropdown?.addOption(model.alias, model.label);
                    });
                    if (provider === 'openai'
                        && policy.type === 'pinned'
                        && policy.pinnedAlias
                        && isOpenAiInternalAlias(policy.pinnedAlias)
                        && !providerPickerAliases.includes(policy.pinnedAlias)) {
                        modelOverrideDropdown.addOption(
                            policy.pinnedAlias,
                            formatOpenAiInternalPinnedLabel(policy.pinnedAlias)
                        );
                    }
                    const overrideValue = policy.type === 'pinned'
                        ? policy.pinnedAlias || 'auto'
                        : 'auto';
                    setDropdownValueSafe(modelOverrideDropdown, overrideValue, 'auto');
                }
                fitAiSelect(modelOverrideDropdown);
            }

            if (localSetupDropdown && isOllama) {
                setDropdownValueSafe(localSetupDropdown, getLocalLlmConfigurationMode(), 'auto');
            }

        } finally {
            isSyncingRoutingUi = false;
        }

        const cloudKeyState = isOllama ? undefined : providerKeyStates[provider];
        const cloudKeyBlocked = !isOllama && isCloudKeyBlockedState(cloudKeyState);
        const isCloudSetupNeeded = !isOllama && (cloudKeyState === 'not_configured' || cloudKeyState === 'rejected');

        providerSetting.settingEl.toggleClass('ert-settings-hidden', false);
        providerSetting.settingEl.toggleClass('ert-settings-visible', true);
        // While a cloud provider still needs a key, focus Engine on Provider +
        // the key setup card; reveal the model readout and Model selector once
        // a key is stored.
        resolvedPreviewFrame.toggleClass('ert-settings-hidden', isCloudSetupNeeded);
        modelOverrideSetting.settingEl.toggleClass('ert-settings-hidden', isCloudSetupNeeded);
        modelOverrideSetting.settingEl.toggleClass('ert-settings-visible', !isCloudSetupNeeded);
        // Setup (Auto / Custom) belongs to Local LLM only.
        localSetupSetting.settingEl.toggleClass('ert-settings-hidden', !isOllama);
        localSetupSetting.settingEl.toggleClass('ert-settings-visible', isOllama);

        modelOverrideSetting.setDesc(isOllama ? LOCAL_MODEL_STRATEGY_COPY : t('ui.aiSection.modelStrategyCopy'));
        fitAiSelect(localSetupDropdown);

        apiKeysFold.toggleClass('ert-settings-hidden', isOllama);
        apiKeysFold.toggleClass('ert-settings-visible', !isOllama);
        apiKeysFold.toggleClass('is-setup-card', isCloudSetupNeeded);
        const providerCannotRun = isOllama ? isCloudKeyBlockedState(providerKeyStates.ollama) : cloudKeyBlocked;
        refreshSummariesBtn.toggleClass('ert-settings-hidden', providerCannotRun);

        const showLocalLlmStatusDetails = isOllama;
        // Config card (raw transport controls) is Custom-only now; auto mode stays
        // a clean status line. A model mismatch self-heals via auto model selection.
        const showLocalLlmConfigDetails = isOllama && getLocalLlmConfigurationMode() === 'custom';

        if (localLlmConfigSectionEl) {
            localLlmConfigSectionEl.toggleClass('ert-settings-hidden', !showLocalLlmConfigDetails);
            localLlmConfigSectionEl.toggleClass('ert-settings-visible', showLocalLlmConfigDetails);
        }
        if (localLlmStatusSectionEl) {
            localLlmStatusSectionEl.toggleClass('ert-settings-hidden', !showLocalLlmStatusDetails);
            localLlmStatusSectionEl.toggleClass('ert-settings-visible', showLocalLlmStatusDetails);
        }
        // Advanced holds the limits every Local setup may need (Auto or Custom).
        if (localLlmAdvancedSectionEl) {
            localLlmAdvancedSectionEl.toggleClass('ert-settings-hidden', !isOllama);
            localLlmAdvancedSectionEl.toggleClass('ert-settings-visible', isOllama);
        }
        localModelRecommendations?.setVisible(isOllama);
        // A cloud provider without a usable key cannot run anything, so the
        // card must say exactly that instead of dressing a stored certificate,
        // last-run cost, and forecasts up as if a run were possible. The
        // rendering comes back untouched the moment the key validates.
        payloadVisibility.isOllama = isOllama;
        payloadVisibility.cloudKeyBlocked = cloudKeyBlocked;
        applyPayloadVisibility();
        if (!isOllama && isCloudKeyBlockedState(cloudKeyState)) {
            const copy = buildKeyBlockedPreviewCopy(providerLabel[provider], cloudKeyState);
            renderPreviewUnavailable(copy.title, copy.detail);
            costComparisonRequestId += 1; // drop any in-flight table refresh
            setActiveCostComparisonRow(null, null);
            setTooltip(capacityInquiryToken, '');
            setTooltip(capacityGossamerToken, '');
            renderPanelViewModelSections(capacityInquirySections, buildPanelViewModel({
                feature: 'inquiry',
                forecast: { kind: 'pending', reason: copy.forecastReason }
            }));
            renderPanelViewModelSections(capacityGossamerSections, buildPanelViewModel({
                feature: 'gossamer',
                forecast: { kind: 'pending', reason: copy.forecastReason }
            }));
            return;
        }

        capacityInquiryToken.setText(t('ui.aiSection.calculating'));
        setTooltip(capacityInquiryToken, '');
        capacityInquiry.chipEl.addClass('ert-settings-hidden');
        renderPanelViewModelSections(capacityInquirySections, buildPanelViewModel({
            feature: 'inquiry',
            forecast: { kind: 'pending', reason: t('ui.aiSection.calculatingReason') }
        }));
        capacityGossamerToken.setText(t('ui.aiSection.calculating'));
        setTooltip(capacityGossamerToken, '');
        capacityGossamer.chipEl.addClass('ert-settings-hidden');
        renderPanelViewModelSections(capacityGossamerSections, buildPanelViewModel({
            feature: 'gossamer',
            forecast: { kind: 'pending', reason: t('ui.aiSection.calculatingReason') }
        }));
        if (!isOllama) {
            void refreshCostComparisonTable();
        } else {
            costComparisonRequestId += 1;
            setActiveCostComparisonRow(null, null);
        }

        if (isOllama) {
            if (localDiscovery.discovering || localDiscovery.loading) {
                renderPreviewUnavailable(t('ui.aiSection.checkingServerTitle'), t('ui.aiSection.checkingServerDetail'));
                setActiveCostComparisonRow(null, null);
                await refreshOfflineLocalPayloadForecastCards(superseded);
                return;
            }
            if (!localLlmDetectedServers.length) {
                setNoRoomIfCurrent(false);
                renderPreviewUnavailable(t('ui.aiSection.noServerTitle'), t('ui.aiSection.noServerDetail'));
                setActiveCostComparisonRow(null, null);
                await refreshOfflineLocalPayloadForecastCards(superseded);
                return;
            }
        }

        try {
            const prepared = await getAIClient(plugin).prepareRunEstimate({
                feature: 'InquiryMode',
                task: 'SettingsCapacityPreview',
                requiredCapabilities: capabilityFloor,
                featureModeInstructions: 'Estimate Inquiry capacity for current settings.',
                userInput: 'Capacity preview request.',
                promptText: 'Capacity preview request.',
                returnType: 'json',
                responseSchema: { type: 'object' },
                providerOverride: provider,
                policyOverride: policy,
                overrides: aiSettings.overrides
            });
            if (superseded()) return;
            if (!prepared.ok) {
                throw new Error(prepared.result.error || prepared.result.reason || t('ui.aiSection.capacityUnresolved'));
            }
            const estimate = prepared.estimate;
            const registryModels = await getAIClient(plugin).getRegistryModels();
            if (superseded()) return;
            const latestResolution = resolveDisplayModelForLatestAlias(registryModels, estimate.model);
            const displayModel = latestResolution.displayModel;
            const safeBudgetTokens = Math.max(0, Math.floor(estimate.effectiveInputCeiling));
            const previewState: ResolvedPreviewRenderState = {
                provider,
                modelId: latestResolution.resolvedModelId ?? '',
                modelLabel: displayModel.label,
                modelAlias: estimate.model.alias,
                idPending: latestResolution.isPending,
                contextWindow: estimate.model.contextWindow,
                maxInputTokens: estimate.maxInputTokens,
                maxOutputTokens: estimate.maxOutputTokens,
                citationLabel: resolvePreviewCitationSignal(estimate.model),
                reuseLabel: resolvePreviewReuseSignal(estimate.model),
                passBehaviorLabel: null,
                isPreview: estimate.model.status === 'preview'
            };
            const currentCorpus = getCurrentCorpusContext();
            if (!currentCorpus) setNoRoomIfCurrent(false);
            if (currentCorpus) {
                try {
                    const executionEstimate = await buildCurrentInquiryExecutionEstimate({
                        provider,
                        modelId: estimate.model.id,
                        questionText: INQUIRY_CANONICAL_ESTIMATE_QUESTION
                    });
                    if (superseded()) return;
                    setNoRoomIfCurrent(isOllama && executionEstimate?.noRoomForBookText === true);
                    if (executionEstimate?.noRoomForBookText) {
                        previewState.passBehaviorLabel = { text: 'Context · No room for book text beside the instructions' };
                    } else if (executionEstimate && executionEstimate.estimatedTokens > 0) {
                        const passes = executionEstimate.expectedPassCount ?? 1;
                        previewState.passBehaviorLabel = passes <= 1
                            ? { text: 'Context · Single-pass at this corpus' }
                            : { text: `Context · ${passes}-pass likely at this corpus` };
                    }
                } catch (passLabelError) {
                    // An Inquiry corpus problem (e.g. a missing scene summary)
                    // belongs on the Inquiry forecast card below — never let it
                    // replace the resolved Engine model with "No eligible model".
                    // Any other error is shown like every estimate failure.
                    if (!isInquiryCorpusSetupError(passLabelError)) throw passLabelError;
                    if (superseded()) return;
                    setNoRoomIfCurrent(false);
                }
            }
            if (isOllama) {
                // Local engines render from live detection/validation state so
                // the card matches the cloud presentation (status + capability).
                renderLocalResolvedPreview();
                setActiveCostComparisonRow(null, null);
            } else {
                renderResolvedPreview(previewState);
                setActiveCostComparisonRow(provider, displayModel.id);
            }
            try {
                await refreshPayloadForecastCards({
                    provider,
                    modelId: estimate.model.id,
                    safeBudgetTokens,
                    superseded
                });
            } catch (forecastError) {
                if (superseded()) return;
                showPayloadForecastFailed(forecastError instanceof Error ? forecastError.message : String(forecastError));
            }
        } catch (error) {
            setNoRoomIfCurrent(false);
            if (superseded()) return;
            const message = error instanceof Error ? error.message : String(error);
            if (isOllama) {
                // The cost/capacity forecast is cloud-oriented and can't resolve a
                // local model's path id, but the local state has everything the
                // card needs — render the same first-class local preview instead
                // of a false "No eligible model" contradiction.
                renderLocalResolvedPreview();
                setActiveCostComparisonRow(null, null);
                await refreshOfflineLocalPayloadForecastCards(superseded);
                return;
            }
            renderResolvedPreview({
                provider,
                modelId: '',
                modelLabel: t('ui.aiSection.noEligibleModel'),
                modelAlias: providerLabel[provider],
                idPending: false,
                contextWindow: null,
                maxInputTokens: null,
                maxOutputTokens: null,
                citationLabel: null,
                reuseLabel: null,
                passBehaviorLabel: null,
                isPreview: false
            });
            setActiveCostComparisonRow(null, null);
            showPayloadForecastFailed(message);
        }

    };

    /**
     * The pulse belongs to the whole resolve, not to the repaints inside it.
     * Wrapping is what guarantees the dots stop on the failure path too.
     */
    const refreshRoutingUi = async (): Promise<void> => {
        routingUiRunCount += 1;
        refreshResolvedPreviewBusy();
        try {
            await runRefreshRoutingUi();
        } finally {
            routingUiRunCount -= 1;
            refreshResolvedPreviewBusy();
        }
    };

    // Provider sections
    const anthropicSection = configurationBody.createDiv({
        cls: ['ert-provider-section', 'ert-provider-anthropic', ERT_CLASSES.STACK]
    });
    const googleSection = configurationBody.createDiv({
        cls: ['ert-provider-section', 'ert-provider-google', ERT_CLASSES.STACK]
    });
    const openaiSection = configurationBody.createDiv({
        cls: ['ert-provider-section', 'ert-provider-openai', ERT_CLASSES.STACK]
    });
    params.setProviderSections({ anthropic: anthropicSection, google: googleSection, openai: openaiSection });

    const secretStorageAvailable = isSecretStorageAvailable(app);

    if (!secretStorageAvailable) {
        const warningSetting = new Settings(configurationBody)
            .setName(t('settings.ai.secureKey.unavailableName'))
            .setDesc(t('settings.ai.secureKey.unavailableDesc'));
        params.addAiRelatedElement(warningSetting.settingEl);
    }

    if (secretStorageAvailable && needsLegacyKeyMigration(plugin)) {
        const migrateKeysSetting = new Settings(configurationBody)
            .setName(t('settings.ai.secureKey.migrateName'))
            .setDesc(t('settings.ai.secureKey.migrateDesc'));
        migrateKeysSetting.addButton(button => button
            .setButtonText(t('settings.ai.secureKey.migrateButton'))
            .onClick(async () => {
                button.setDisabled(true);
                try {
                    const migration = await migrateLegacyKeysToSecretStorage(plugin);
                    if (migration.migratedProviders.length) {
                        new Notice(t('ui.aiSection.securedKeysNotice', { count: migration.migratedProviders.length }));
                    } else {
                        new Notice(t('settings.ai.secureKey.noLegacyKeysNotice'));
                    }
                    if (migration.warnings.length) {
                        new Notice(migration.warnings[0]);
                    }
                    void refreshRoutingUi();
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    new Notice(t('ui.aiSection.keyMigrationFailed', { message }));
                } finally {
                    button.setDisabled(false);
                }
            }));
        params.addAiRelatedElement(migrateKeysSetting.settingEl);
    }

    const credentialScope = new Component();
    credentialScope.load();
    let aiSectionMounted = false;
    let configuration: ReturnType<typeof renderAiConfiguration> | undefined;
    const renderCredentialSettings = (options: {
        section: HTMLElement;
        provider: 'openai' | 'anthropic' | 'google';
        providerName: string;
        keyPlaceholder: string;
        docsUrl: string;
    }): void => {
        let lastSettledKeyState: ProviderKeyUiState | undefined;
        const panel = renderAiCredentialPanel({
            ...options, app, plugin, secretStorageAvailable,
            parentScope: credentialScope, ensureCanonicalAiSettings, persistCanonical,
            onInput: input => params.setKeyInputRef(options.provider, input),
            onStateChange: next => {
                providerKeyStates[options.provider] = next;
                refreshDropdownKeyIndicators();
                refreshResolvedPreviewBusy();
                refreshActiveCostComparisonRowState(options.provider, next);
                // `checking` is transient: compare settled states only, so a
                // rejected → checking → rejected round trip does not flash the
                // old preview back for a second, while any settled change
                // (including not_configured ↔ network_blocked) updates Engine.
                if (next !== 'checking') {
                    const prevKeyState = lastSettledKeyState;
                    lastSettledKeyState = next;
                    if (options.provider === 'openai' && prevKeyState !== next) {
                        configuration?.setOpenAiReady(next === 'ready');
                    }
                    if (aiSectionMounted
                        && prevKeyState !== next
                        && ensureCanonicalAiSettings().provider === options.provider) {
                        void refreshRoutingUi();
                    }
                }
                params.refreshProviderDimming();
            }
        });
        providerKeyRefreshers[options.provider] = panel.refresh;
    };

    renderCredentialSettings({
        section: anthropicSection,
        provider: 'anthropic',
        providerName: PROVIDER_DISPLAY_LABELS.anthropic,
        keyPlaceholder: t('settings.ai.credential.placeholderAnthropic'),
        docsUrl: 'https://platform.claude.com'
    });
    renderCredentialSettings({
        section: googleSection,
        provider: 'google',
        providerName: PROVIDER_DISPLAY_LABELS.google,
        keyPlaceholder: t('settings.ai.credential.placeholderGoogle'),
        docsUrl: 'https://aistudio.google.com'
    });
    renderCredentialSettings({
        section: openaiSection,
        provider: 'openai',
        providerName: PROVIDER_DISPLAY_LABELS.openai,
        keyPlaceholder: t('settings.ai.credential.placeholderOpenai'),
        docsUrl: 'https://platform.openai.com'
    });

    params.setProviderSections({ anthropic: anthropicSection, google: googleSection, openai: openaiSection });

    let localLlmModelText: TextComponent | null = null;
    let localLlmServerDropdown: DropdownComponent | null = null;
    const getLocalCheckSettingsKey = () => localCheckSettingsKey(getLocalLlmSettings(ensureCanonicalAiSettings()));
    const rememberedDiscovery = params.localCheckMemory.settingsKey === getLocalCheckSettingsKey()
        ? params.localCheckMemory.discovery
        : null;
    let localLlmLoadedModels = rememberedDiscovery?.models ?? [];
    let localLlmDetectedServers = rememberedDiscovery?.servers ?? [];
    let localLlmServerDetectionError = rememberedDiscovery?.serverError ?? null;
    let localLlmModelLoadError = rememberedDiscovery?.modelError ?? null;
    let localLlmLastLoadedAt = rememberedDiscovery?.lastLoadedAt ?? null;
    let aiSectionDisposed = false;
    const localDiscovery = createLocalLlmDiscovery({
        settings: () => getLocalLlmSettings(ensureCanonicalAiSettings()),
        provider: () => ensureCanonicalAiSettings().provider,
        listModels: settings => getLocalLlmClient(plugin).listModels(settings)
    });
    const localLlmScope = new Component();
    localLlmScope.load();

    const getDetectedLocalServerByKey = (serverKey: string): DetectedLocalServer | null =>
        localLlmDetectedServers.find(server => server.serverKey === serverKey) ?? null;

    const hasLocalLlmSelectedModelMismatch = (): boolean => {
        const selectedModelId = getOllamaModelId().trim();
        if (!selectedModelId || !localLlmLoadedModels.length) return false;
        const selectedModelKey = buildLocalLlmModelIdentity(getLocalLlmBackendId(), getOllamaBaseUrl(), selectedModelId);
        return !localLlmLoadedModels.some(model => buildLocalLlmModelIdentity(getLocalLlmBackendId(), getOllamaBaseUrl(), model.id) === selectedModelKey);
    };

    // The raw transport controls (backend / base URL / manual model / JSON mode)
    // are shown ONLY when the user explicitly opts into Custom ("Advanced") mode.
    // Previously they auto-revealed on any detection failure or unreachable server,
    // which dumped the whole config card exactly when the user least wanted it. Auto
    // mode now stays a simple status line + Re-check; switch to Custom to edit these.
    const shouldRevealLocalLlmTransportSettings = (): boolean => {
        return getLocalLlmConfigurationMode() === 'custom';
    };
    const shouldRevealLocalLlmActionRow = (): boolean => {
        if (getLocalLlmConfigurationMode() === 'custom') return true;
        if (!localLlmDetectedServers.length) return true;
        if (localLlmModelLoadError || localValidation.state.error) return true;
        if (!localLlmLoadedModels.length) return true;
        if (hasLocalLlmSelectedModelMismatch()) return true;
        if (!localValidation.state.report) return false;
        return !localValidation.state.report.reachable.ok
            || !localValidation.state.report.modelAvailable.ok
            || !localValidation.state.report.basicCompletion.ok
            || !localValidation.state.report.structuredJson.ok;
    };
    const getLocalCapabilityAssessment = (
        modelId: string,
        liveEntry?: Partial<LocalLlmModelEntry> | null
    ): LocalLlmCapabilityAssessment => {
        const canonical = BUILTIN_MODELS.find(model =>
            model.provider === 'ollama' && (model.id === modelId || model.alias === modelId)
        );
        const diagnostics = localValidation.state.report?.modelId === modelId
            ? localValidation.state.report
            : null;
        return inferLocalLlmCapability({
            modelId,
            contextWindow: liveEntry?.contextWindow ?? canonical?.contextWindow ?? null,
            maxOutput: liveEntry?.maxOutput ?? canonical?.maxOutput ?? null,
            diagnostics
        });
    };

    const localLlmConfigSection = quickSetupPreviewSection.createDiv({
        cls: [`${ERT_CLASSES.CARD}`, `${ERT_CLASSES.PANEL}`, `${ERT_CLASSES.STACK}`, 'ert-ai-local-llm-config', 'ert-settings-hidden']
    });
    localLlmConfigSectionEl = localLlmConfigSection;
    localLlmConfigSection.createDiv({ cls: 'ert-section-title', text: t('settings.ai.localLlm.configTitle') });
    localLlmConfigSection.createDiv({
        cls: 'ert-section-desc',
        text: t('settings.ai.localLlm.configDesc')
    });

    const localLlmStatusSection = quickSetupPreviewSection.createDiv({
        cls: [`${ERT_CLASSES.CARD}`, `${ERT_CLASSES.PANEL}`, `${ERT_CLASSES.STACK}`, 'ert-ai-local-llm-status', 'ert-settings-hidden']
    });
    localLlmStatusSectionEl = localLlmStatusSection;
    // Header row doubles as the collapse control: when everything is healthy
    // the card folds down to this one line (the preview card above already
    // carries the full story) and expands on click or on any problem.
    const localLlmStatusHeader = localLlmStatusSection.createDiv({ cls: 'ert-ai-local-llm-status-header' });
    localLlmStatusHeader.createDiv({ cls: 'ert-section-title', text: t('settings.ai.localLlm.statusTitle') });
    const localLlmStatusHeaderSummary = localLlmStatusHeader.createDiv({ cls: 'ert-ai-local-llm-status-header-summary' });
    const localLlmStatusChevron = withAccessibleLabel(localLlmStatusHeader.createEl('button', {
        cls: 'clickable-icon ert-ai-local-llm-status-chevron',
        attr: { type: 'button', 'aria-expanded': 'true' }
    }), t('ui.aiSection.toggleStatusDetails'));
    let localLlmStatusManuallyExpanded = false;
    localLlmScope.registerDomEvent(localLlmStatusHeader, 'click', () => {
        if (!localLlmStatusSection.hasClass('is-collapsible')) return;
        localLlmStatusManuallyExpanded = !localLlmStatusManuallyExpanded;
        renderLocalLlmStatus();
    });
    const localLlmServerSetting = new Settings(localLlmStatusSection)
        .setName(t('settings.ai.localLlm.serverName'))
        .setDesc(t('settings.ai.localLlm.serverDesc'))
        .addDropdown(dropdown => {
            localLlmServerDropdown = dropdown;
            dropdown.onChange((value) => {
                const server = getDetectedLocalServerByKey(value);
                if (!server) return;
                void (async () => {
                    setLocalServerSelection(server.backend, server.baseUrl);
                    localLlmLoadedModels = [...server.models].sort((left, right) => left.id.localeCompare(right.id));
                    localLlmLastLoadedAt = server.detectedAt;
                    localValidation.invalidate();
                    await persistCanonical();
                    renderLocalLlmModelList();
                    renderLocalLlmStatus();
                    localValidation.queue();
                    void refreshRoutingUi();
                })();
            });
        });
    localLlmServerSetting.settingEl.addClass(ERT_CLASSES.ROW, 'ert-settings-hidden');
    const localLlmStatusGrid = localLlmStatusSection.createDiv({ cls: 'ert-ai-local-llm-status-grid' });
    const localLlmStatusSummaryCol = localLlmStatusGrid.createDiv({ cls: `${ERT_CLASSES.STACK_TIGHT} ert-ai-local-llm-status-column` });
    const localLlmStatusServerCol = localLlmStatusGrid.createDiv({ cls: `${ERT_CLASSES.STACK_TIGHT} ert-ai-local-llm-status-column` });
    const localLlmStatusCapabilityCol = localLlmStatusGrid.createDiv({ cls: `${ERT_CLASSES.STACK_TIGHT} ert-ai-local-llm-status-column` });
    const localLlmChecksDetail = localLlmStatusSection.createDiv({ cls: 'ert-ai-local-llm-status-grid ert-ai-local-llm-checks-detail' });
    const localLlmModelsSummary = localLlmStatusSection.createDiv({ cls: 'ert-field-note ert-ai-local-llm-model-summary' });
    const localLlmModelsList = localLlmStatusSection.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-llm-model-list` });
    const localLlmModelsLegend = localLlmStatusSection.createDiv({ cls: 'ert-field-note ert-ai-local-llm-model-legend' });
    const modelPills = createLocalLlmModelPills(localLlmModelsList, localLlmModelsLegend, localLlmScope, selectLocalLlmModel);
    localModelRecommendations = createLocalModelRecommendations({
        container: quickSetupPreviewSection,
        scope: localLlmScope,
        getSettings: () => getLocalLlmSettings(ensureCanonicalAiSettings()),
        saveSettings: async patch => {
            const aiSettings = ensureCanonicalAiSettings();
            aiSettings.localLlm = { ...getLocalLlmSettings(aiSettings), ...patch };
            await persistCanonical();
        },
        getInstalledModelIds: () => localLlmLoadedModels.map(model => model.id),
        onFilterChange: () => renderLocalLlmModelList()
    });
    localModelRecommendations.setVisible(false);

    // Advanced: the server key and the limits Local servers don't report.
    // Folded by default, so a working setup stays short; it opens on its own
    // when the checks fail, because these settings are what fixes most of
    // those failures. The author's own click wins until the next failure.
    const localLlmAdvancedSection = quickSetupPreviewSection.createDiv({
        cls: [`${ERT_CLASSES.CARD}`, `${ERT_CLASSES.PANEL}`, `${ERT_CLASSES.STACK}`, 'ert-ai-local-llm-advanced', 'ert-settings-hidden']
    });
    localLlmAdvancedSectionEl = localLlmAdvancedSection;
    const localLlmAdvancedHeader = localLlmAdvancedSection.createDiv({ cls: 'ert-ai-local-llm-status-header' });
    localLlmAdvancedHeader.createDiv({ cls: 'ert-section-title', text: t('settings.ai.localLlmConfig.advancedTitle') });
    const localLlmAdvancedSummary = localLlmAdvancedHeader.createDiv({ cls: 'ert-ai-local-llm-status-header-summary' });
    const localLlmAdvancedChevron = withAccessibleLabel(localLlmAdvancedHeader.createEl('button', {
        cls: 'clickable-icon ert-ai-local-llm-status-chevron',
        attr: { type: 'button', 'aria-expanded': 'false' }
    }), t('settings.ai.localLlmConfig.advancedTooltip'));
    const localLlmAdvancedBody = localLlmAdvancedSection.createDiv({ cls: ERT_CLASSES.STACK });
    localLlmAdvancedBody.createDiv({ cls: 'ert-section-desc', text: t('settings.ai.localLlmConfig.advancedDesc') });
    let localLlmAdvancedFold: LocalLlmAdvancedFold = { expanded: null, checksFailed: false, failedCheckAt: null };
    const renderLocalLlmAdvanced = (): void => {
        const open = isLocalLlmAdvancedOpen(localLlmAdvancedFold);
        localLlmAdvancedSection.toggleClass('is-collapsed', !open);
        localLlmAdvancedBody.toggleClass('ert-settings-hidden', !open);
        localLlmAdvancedChevron.setAttribute('aria-expanded', String(open));
        setIcon(localLlmAdvancedChevron, open ? 'chevron-down' : 'chevron-right');
        const localLlm = getLocalLlmSettings(ensureCanonicalAiSettings());
        const limits = localLlmAdvancedLimits(resolveLocalLlmModelInfoFor(localLlm));
        const numbers = new Intl.NumberFormat(getFormattingLocale());
        localLlmAdvancedSummary.setText(open ? '' : t('settings.ai.localLlmConfig.advancedSummary', {
            context: numbers.format(limits.context),
            answer: numbers.format(limits.answer),
            minutes: Math.round(localLlm.timeoutMs / 60_000)
        }));
    };
    // Right under the status card, above Recommended models: when a check
    // fails, the settings that fix it are the next thing the author sees.
    quickSetupPreviewSection.insertBefore(localLlmAdvancedSection, localModelRecommendations.section);
    localLlmScope.registerDomEvent(localLlmAdvancedHeader, 'click', () => {
        localLlmAdvancedFold = { ...localLlmAdvancedFold, expanded: !isLocalLlmAdvancedOpen(localLlmAdvancedFold) };
        renderLocalLlmAdvanced();
    });
    const localLlmActionsRow = localLlmStatusSection.createDiv({
        cls: `${ERT_CLASSES.STACK_TIGHT} ert-card-subtle ert-ai-local-llm-actions-row ert-settings-hidden`
    });

    async function selectLocalLlmModel(value: string): Promise<void> {
        if (aiSectionDisposed) return;
        setOllamaModelId(value);
        if (localLlmModelText) localLlmModelText.setValue(value);
        localValidation.invalidate();
        await persistCanonical();
        if (aiSectionDisposed) return;
        params.scheduleKeyValidation('ollama');
        renderLocalLlmModelList();
        renderLocalLlmStatus();
        localValidation.queue();
        void refreshRoutingUi();
    }

    function clearLocalLlmModelLoadState(): void {
        localLlmLoadedModels = [];
        localLlmModelLoadError = null;
        localLlmLastLoadedAt = null;
    }

    function clearLocalLlmDetectedServerState(): void {
        localLlmDetectedServers = [];
        localLlmServerDetectionError = null;
    }

    function markLocalLlmConfigurationDirty(): void {
        localDiscovery.invalidate();
        clearLocalLlmDetectedServerState();
        clearLocalLlmModelLoadState();
        localValidation.invalidate();
        renderLocalLlmModelList();
        renderLocalLlmStatus();
    }

    async function detectLocalLlmServers(options: { quiet?: boolean } = {}): Promise<void> {
        const request = localDiscovery.detect();
        localLlmServerDetectionError = null;
        renderLocalLlmModelList();
        renderLocalLlmStatus();
        try {
            const detectedServers = await request;
            if (detectedServers === null) return;
            localLlmDetectedServers = detectedServers;
            localLlmServerDetectionError = localLlmDetectedServers.length
                ? null
                : t('ui.aiSection.noHealthyServersDetected');

            if (!localLlmDetectedServers.length) {
                clearLocalLlmModelLoadState();
                localValidation.reset();
            }

            if (getLocalLlmConfigurationMode() === 'auto') {
                const selectedServer = chooseAutoLocalServer(localLlmDetectedServers, getConfiguredLocalServerKey());
                if (selectedServer) {
                    const current = getLocalLlmSettings(ensureCanonicalAiSettings());
                    const serverChanged = current.backend !== selectedServer.backend
                        || buildLocalLlmServerKey(current.backend, current.baseUrl) !== selectedServer.serverKey;
                    localLlmLoadedModels = [...selectedServer.models];
                    localLlmModelLoadError = null;
                    localLlmLastLoadedAt = selectedServer.detectedAt;
                    // The hands-off half of the 1-click flow: pick a model when
                    // the saved one is not among the loaded ones (or none is set).
                    const nextModel = chooseAutoLocalModel(
                        selectedServer.models,
                        getOllamaModelId().trim(),
                        model => getLocalCapabilityAssessment(model.id, model).tier
                    );
                    if (nextModel) setOllamaModelId(nextModel.id);
                    if (serverChanged) {
                        setLocalServerSelection(selectedServer.backend, selectedServer.baseUrl);
                    }
                    if (serverChanged || nextModel) {
                        await persistCanonical();
                    }
                }
            }

            if (!options.quiet) {
                new Notice(
                    localLlmDetectedServers.length
                        ? t('ui.aiSection.detectedServersNotice', { servers: tCount('healthyLocalServer', localLlmDetectedServers.length) })
                        : t('ui.aiSection.noHealthyServersNotice')
                );
            }
        } catch (error: unknown) {
            localLlmServerDetectionError = error instanceof Error ? error.message : String(error);
            localLlmDetectedServers = [];
        } finally {
            renderLocalLlmModelList();
            renderLocalLlmStatus();
            // Only the local provider's card is waiting on this. If the author
            // has since switched to a cloud provider, their preview is already
            // resolved — recomputing it here would throw it back to
            // "Calculating…" long after they moved on.
            if (!aiSectionDisposed && ensureCanonicalAiSettings().provider === 'ollama') void refreshRoutingUi();
        }
    }

    const localLlmBackendSetting = new Settings(localLlmConfigSection)
        .setName(t('settings.ai.localLlmConfig.serverName'))
        .setDesc(t('settings.ai.localLlmConfig.serverDesc'))
        .addDropdown(dropdown => {
            dropdown
                .addOption('ollama', t('settings.ai.localLlmConfig.optionOllama'))
                .addOption('lmStudio', t('settings.ai.localLlmConfig.optionLmStudio'))
                .addOption('openaiCompatible', t('settings.ai.localLlmConfig.optionOpenaiCompat'))
                .setValue(getLocalLlmBackendId())
                .onChange(async (value) => {
                    const aiSettings = ensureCanonicalAiSettings();
                    aiSettings.localLlm = {
                        ...getLocalLlmSettings(aiSettings),
                        backend: value as LocalLlmBackendId
                    };
                    markLocalLlmConfigurationDirty();
                    await persistCanonical();
                    params.scheduleKeyValidation('ollama');
                    localValidation.queue();
                    void refreshRoutingUi();
                });
        });
    localLlmBackendSetting.settingEl.addClass(ERT_CLASSES.ROW);

    const localLlmBaseUrlSetting = new Settings(localLlmConfigSection)
        .setName(t('settings.ai.localLlmConfig.baseUrlName'))
        .setDesc(t('settings.ai.localLlmConfig.baseUrlDesc'))
        .addText(text => {
            text.inputEl.addClass('ert-input--full');
            text
                .setPlaceholder('http://localhost:11434/v1')
                .setValue(getOllamaBaseUrl());
            text.onChange((value) => {
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
                updateBaseUrlPlainTextWarning(value);
            });
            localLlmScope.registerDomEvent(text.inputEl, 'keydown', (evt: KeyboardEvent) => {
                if (evt.key === 'Enter') {
                    evt.preventDefault();
                    text.inputEl.blur();
                }
            });
            localLlmScope.registerDomEvent(text.inputEl, 'blur', () => {
                void (async () => {
                    const aiSettings = ensureCanonicalAiSettings();
                    aiSettings.localLlm = {
                        ...getLocalLlmSettings(aiSettings),
                        baseUrl: text.getValue().trim() || 'http://localhost:11434/v1'
                    };
                    updateBaseUrlPlainTextWarning(getLocalLlmSettings(aiSettings).baseUrl);
                    refreshModelScopedFields();
                    markLocalLlmConfigurationDirty();
                    await persistCanonical();
                    params.scheduleKeyValidation('ollama');
                    localValidation.queue();
                })();
            });
            params.setOllamaConnectionInputs({ baseInput: text.inputEl });
        });
    localLlmBaseUrlSetting.settingEl.addClass('ert-setting-full-width-input');
    // Plain http goes to this computer without asking (local servers serve
    // nothing else). Anywhere else it needs Allow unencrypted connections, and
    // an address off the local network keeps its warning once allowed.
    const baseUrlUnencryptedBlocked = localLlmBaseUrlSetting.descEl.createDiv({
        cls: 'ert-section-desc ert-section-desc--alert',
        text: t('settings.ai.localLlmConfig.unencryptedBlocked')
    });
    const baseUrlPlainTextWarning = localLlmBaseUrlSetting.descEl.createDiv({
        cls: 'ert-section-desc ert-section-desc--alert',
        text: t('settings.ai.localLlmConfig.baseUrlPlainTextWarning')
    });
    let typedBaseUrl = getOllamaBaseUrl();
    const allowUnencryptedSetting = new Settings(localLlmConfigSection)
        .setName(t('settings.ai.localLlmConfig.allowUnencryptedName'))
        .setDesc(t('settings.ai.localLlmConfig.allowUnencryptedDesc'))
        .addToggle(toggle => toggle
            .setValue(getLocalLlmSettings(ensureCanonicalAiSettings()).allowUnencryptedNetwork)
            .onChange(async (value) => {
                const aiSettings = ensureCanonicalAiSettings();
                aiSettings.localLlm = { ...getLocalLlmSettings(aiSettings), allowUnencryptedNetwork: value };
                updateBaseUrlPlainTextWarning(typedBaseUrl);
                markLocalLlmConfigurationDirty();
                await persistCanonical();
                params.scheduleKeyValidation('ollama');
                localValidation.queue();
            }));
    allowUnencryptedSetting.settingEl.addClass(ERT_CLASSES.ROW);

    // An optional key for a Local server that asks for one (issue #78). The
    // request path already sends it; this row saves it in secret storage.
    const localKeySetting = new Settings(localLlmAdvancedBody)
        .setName(t('settings.ai.localLlmConfig.apiKeyName'))
        .setDesc(t('settings.ai.localLlmConfig.apiKeyDesc'));
    localKeySetting.settingEl.addClass('ert-setting-full-width-input');
    const localKeyState = localKeySetting.descEl.createDiv({ cls: 'ert-field-note' });
    let localKeyRemoveButton: ButtonComponent | null = null;
    const afterLocalKeyChange = async (): Promise<void> => {
        markLocalLlmConfigurationDirty();
        params.scheduleKeyValidation('ollama');
        localValidation.queue();
        await renderLocalKeyState();
        void detectLocalLlmServers({ quiet: true });
    };
    const renderLocalKeyState = async (): Promise<void> => {
        if (!secretStorageAvailable) {
            localKeyState.setText(t('settings.ai.localLlmConfig.apiKeyNoSecretStorage'));
            localKeyRemoveButton?.buttonEl.toggleClass('ert-settings-hidden', true);
            return;
        }
        const saved = await hasLocalLlmKey(app, ensureCanonicalAiSettings());
        if (aiSectionDisposed) return;
        localKeyState.setText(saved ? t('settings.ai.localLlmConfig.apiKeySaved') : t('settings.ai.localLlmConfig.apiKeyNone'));
        localKeyRemoveButton?.buttonEl.toggleClass('ert-settings-hidden', !saved);
    };
    localKeySetting.addText(text => {
        text.inputEl.addClass('ert-input--full');
        text.inputEl.type = 'password';
        text.inputEl.autocomplete = 'new-password';
        text.inputEl.spellcheck = false;
        text.setPlaceholder(t('settings.ai.localLlmConfig.apiKeyPlaceholder'));
        text.setDisabled(!secretStorageAvailable);
        localLlmScope.registerDomEvent(text.inputEl, 'keydown', (evt: KeyboardEvent) => {
            if (evt.key === 'Enter') {
                evt.preventDefault();
                text.inputEl.blur();
            }
        });
        localLlmScope.registerDomEvent(text.inputEl, 'blur', () => {
            const value = text.getValue().trim();
            if (!value) return;
            text.setValue('');
            void (async () => {
                const aiSettings = ensureCanonicalAiSettings();
                const result = await saveLocalLlmKey(app, aiSettings, value);
                if (!result.saved) {
                    new Notice(t('settings.ai.localLlmConfig.apiKeySaveFailedNotice'));
                    return;
                }
                if (result.settingsChanged) await persistCanonical();
                new Notice(t('settings.ai.localLlmConfig.apiKeySavedNotice'));
                await afterLocalKeyChange();
            })();
        });
    });
    localKeySetting.addButton(button => {
        localKeyRemoveButton = button;
        button.setButtonText(t('settings.ai.localLlmConfig.apiKeyRemove'));
        button.buttonEl.addClass('ert-settings-hidden');
        button.onClick(async () => {
            button.setDisabled(true);
            try {
                const removed = await removeLocalLlmKey(app, ensureCanonicalAiSettings());
                if (removed) new Notice(t('settings.ai.localLlmConfig.apiKeyRemovedNotice'));
                await afterLocalKeyChange();
            } finally {
                button.setDisabled(false);
            }
        });
    });
    void renderLocalKeyState();

    function updateBaseUrlPlainTextWarning(url: string): void {
        typedBaseUrl = url;
        const allowed = getLocalLlmSettings(ensureCanonicalAiSettings()).allowUnencryptedNetwork;
        const network = isUnencryptedNetworkUrl(url);
        baseUrlUnencryptedBlocked.toggleClass('ert-settings-hidden', !network || allowed);
        baseUrlPlainTextWarning.toggleClass('ert-settings-hidden', !allowed || !isUnencryptedOffNetworkUrl(url));
        // Shown while it matters, and while on, so it can be turned off again.
        allowUnencryptedSetting.settingEl.toggleClass('ert-settings-hidden', !network && !allowed);
    }
    updateBaseUrlPlainTextWarning(getOllamaBaseUrl());

    const localLlmModelSetting = new Settings(localLlmConfigSection)
        .setName(t('settings.ai.localLlmConfig.manualModelName'))
        .setDesc(t('settings.ai.localLlmConfig.manualModelDesc'))
        .addText(text => {
            text.inputEl.addClass('ert-input--lg');
            localLlmModelText = text;
            text
                .setPlaceholder('llama3')
                .setValue(getOllamaModelId());
            text.onChange(() => {
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
            });
            localLlmScope.registerDomEvent(text.inputEl, 'keydown', (evt: KeyboardEvent) => {
                if (evt.key === 'Enter') {
                    evt.preventDefault();
                    text.inputEl.blur();
                }
            });
            localLlmScope.registerDomEvent(text.inputEl, 'blur', () => {
                void (async () => {
                    setOllamaModelId(text.getValue());
                    markLocalLlmConfigurationDirty();
                    await persistCanonical();
                    params.scheduleKeyValidation('ollama');
                    localValidation.queue();
                    void refreshRoutingUi();
                })();
            });
            params.setOllamaConnectionInputs({ modelInput: text.inputEl });
        });
    localLlmModelSetting.settingEl.addClass(ERT_CLASSES.ROW);

    const localLlmJsonModeSetting = new Settings(localLlmAdvancedBody)
        .setName(t('settings.ai.localLlmConfig.jsonModeName'))
        .setDesc(t('settings.ai.localLlmConfig.jsonModeDesc'))
        .addDropdown(dropdown => {
            for (const [mode, labelKey] of Object.entries(LOCAL_LLM_JSON_MODE_LABEL_KEYS)) {
                dropdown.addOption(mode, t(labelKey));
            }
            dropdown
                .setValue(getLocalLlmSettings(ensureCanonicalAiSettings()).jsonMode)
                .onChange(async (value) => {
                    const aiSettings = ensureCanonicalAiSettings();
                    aiSettings.localLlm = {
                        ...getLocalLlmSettings(aiSettings),
                        jsonMode: value as LocalLlmJsonMode
                    };
                    markLocalLlmConfigurationDirty();
                    await persistCanonical();
                    params.scheduleKeyValidation('ollama');
                    localValidation.queue();
                });
        });
    localLlmJsonModeSetting.settingEl.addClass(ERT_CLASSES.ROW);
    addSettingDetails(localLlmJsonModeSetting.descEl, t('settings.ai.localLlmConfig.jsonModeDetails'));

    // One limit for the server, not per model. Shown in whole minutes; stored
    // in milliseconds. Model-list checks keep their own short limit.
    const localWaitSetting = new Settings(localLlmAdvancedBody)
        .setName(t('settings.ai.localLlmConfig.waitName'))
        .setDesc(t('settings.ai.localLlmConfig.waitDesc'))
        .addText(text => {
            text.inputEl.addClass('ert-input--sm');
            text.inputEl.inputMode = 'numeric';
            const minutes = Math.round(getLocalLlmSettings(ensureCanonicalAiSettings()).timeoutMs / 60_000);
            text.setPlaceholder(String(LOCAL_WAIT_DEFAULT_MS / 60_000)).setValue(String(minutes));
            text.onChange(() => {
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
            });
            localLlmScope.registerDomEvent(text.inputEl, 'blur', () => {
                void (async () => {
                    const raw = text.getValue().trim();
                    const minutes = raw === '' ? LOCAL_WAIT_DEFAULT_MS / 60_000 : Number(raw);
                    if (!Number.isInteger(minutes) || minutes < LOCAL_WAIT_MINUTES_MIN || minutes > LOCAL_WAIT_MINUTES_MAX) {
                        text.inputEl.addClass('ert-setting-input-error');
                        new Notice(t('settings.ai.localLlmConfig.waitInvalid', {
                            min: LOCAL_WAIT_MINUTES_MIN,
                            max: LOCAL_WAIT_MINUTES_MAX
                        }));
                        return;
                    }
                    const aiSettings = ensureCanonicalAiSettings();
                    aiSettings.localLlm = { ...getLocalLlmSettings(aiSettings), timeoutMs: minutes * 60_000 };
                    await persistCanonical();
                    text.setValue(String(minutes));
                    text.inputEl.addClass('ert-setting-input-success');
                    renderLocalLlmAdvanced();
                })();
            });
        });
    localWaitSetting.settingEl.addClass(ERT_CLASSES.ROW);

    // The context window and Answer limit the author's server really uses.
    // Local servers don't report them. There are no feature toggles here:
    // every feature may run on a Local model (Eric, 2026-12-06).

    // A token count as typed: separators allowed, digits only otherwise.
    // Empty means the default (null); anything else that is not digits is NaN.
    const parseTokenCount = (value: string): number | null => {
        const raw = value.replace(/[,_\s]/g, '');
        if (raw === '') return null;
        return /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
    };

    // Scoped to the active model like the capability toggles below. Empty means
    // the registry default; an invalid entry is flagged and not saved.
    const contextWindowSetting = new Settings(localLlmAdvancedBody)
        .setName(t('settings.ai.localLlmConfig.contextWindowName'))
        .setDesc(t('settings.ai.localLlmConfig.contextWindowDesc'))
        .addText(text => {
            text.inputEl.addClass('ert-input--md');
            text.inputEl.inputMode = 'numeric';
            const showDeclared = (): void => {
                const declared = getDeclaredContextWindowForActiveModel(getLocalLlmSettings(ensureCanonicalAiSettings()));
                text.setValue(declared === null ? '' : String(declared));
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
            };
            text.setPlaceholder('32000');
            showDeclared();
            modelScopedFieldRefreshers.push(showDeclared);
            text.onChange(() => {
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
            });
            localLlmScope.registerDomEvent(text.inputEl, 'blur', () => {
                void (async () => {
                    const tokens = parseTokenCount(text.getValue());
                    if (tokens !== null && !isValidLocalContextWindow(tokens)) {
                        text.inputEl.addClass('ert-setting-input-error');
                        new Notice(t('settings.ai.localLlmConfig.contextWindowInvalid', {
                            min: LOCAL_CONTEXT_WINDOW_MIN,
                            max: LOCAL_CONTEXT_WINDOW_MAX
                        }));
                        return;
                    }
                    const aiSettings = ensureCanonicalAiSettings();
                    const changed = tokens !== getDeclaredContextWindowForActiveModel(getLocalLlmSettings(aiSettings));
                    aiSettings.localLlm = withContextWindowForActiveModel(getLocalLlmSettings(aiSettings), tokens);
                    await persistCanonical();
                    text.inputEl.addClass('ert-setting-input-success');
                    renderLocalLlmStatus();
                    if (changed) localValidation.queue();
                    void refreshRoutingUi();
                })();
            });
        });
    contextWindowSetting.settingEl.addClass(ERT_CLASSES.ROW);
    addSettingDetails(contextWindowSetting.descEl, t('settings.ai.localLlmConfig.contextWindowDetails'));

    // Scoped to the active model like Context window. Empty means the registry
    // default. Sent as the request's token limit; see computeCaps.
    const answerLimitSetting = new Settings(localLlmAdvancedBody)
        .setName(t('settings.ai.localLlmConfig.answerLimitName'))
        .setDesc(t('settings.ai.localLlmConfig.answerLimitDesc'))
        .addText(text => {
            text.inputEl.addClass('ert-input--md');
            text.inputEl.inputMode = 'numeric';
            const showDeclared = (): void => {
                const declared = getDeclaredAnswerLimitForActiveModel(getLocalLlmSettings(ensureCanonicalAiSettings()));
                text.setValue(declared === null ? '' : String(declared));
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
            };
            text.setPlaceholder('4000');
            showDeclared();
            modelScopedFieldRefreshers.push(showDeclared);
            text.onChange(() => {
                text.inputEl.removeClass('ert-setting-input-success');
                text.inputEl.removeClass('ert-setting-input-error');
            });
            localLlmScope.registerDomEvent(text.inputEl, 'blur', () => {
                void (async () => {
                    const tokens = parseTokenCount(text.getValue());
                    if (tokens !== null && !isValidLocalAnswerLimit(tokens)) {
                        text.inputEl.addClass('ert-setting-input-error');
                        new Notice(t('settings.ai.localLlmConfig.answerLimitInvalid', {
                            min: LOCAL_ANSWER_LIMIT_MIN,
                            max: LOCAL_ANSWER_LIMIT_MAX
                        }));
                        return;
                    }
                    const aiSettings = ensureCanonicalAiSettings();
                    const changed = tokens !== getDeclaredAnswerLimitForActiveModel(getLocalLlmSettings(aiSettings));
                    aiSettings.localLlm = withAnswerLimitForActiveModel(getLocalLlmSettings(aiSettings), tokens);
                    await persistCanonical();
                    text.inputEl.addClass('ert-setting-input-success');
                    renderLocalLlmAdvanced();
                    if (changed) localValidation.queue();
                    void refreshRoutingUi();
                })();
            });
        });
    answerLimitSetting.settingEl.addClass(ERT_CLASSES.ROW);
    addSettingDetails(answerLimitSetting.descEl, t('settings.ai.localLlmConfig.answerLimitDetails'));

    // Advanced reads top down: the two limits its intro names, the time limit,
    // then the rarer JSON mode and key.
    [contextWindowSetting, answerLimitSetting, localWaitSetting, localLlmJsonModeSetting, localKeySetting]
        .forEach(setting => localLlmAdvancedBody.appendChild(setting.settingEl));

    const renderLocalLlmModelList = (): void => {
        localModelRecommendations?.render();
        if (aiSectionDisposed) return;
        const selectedModelId = getOllamaModelId().trim();
        const selectedModelKey = buildLocalLlmModelIdentity(getLocalLlmBackendId(), getOllamaBaseUrl(), selectedModelId);
        const selectedExists = localLlmLoadedModels.some(model =>
            buildLocalLlmModelIdentity(getLocalLlmBackendId(), getOllamaBaseUrl(), model.id) === selectedModelKey
        );
        const showTransportSettings = shouldRevealLocalLlmTransportSettings();
        const showManualModelFallback = getLocalLlmConfigurationMode() === 'custom'
            || !!localLlmModelLoadError
            || (!!localLlmLastLoadedAt && !selectedExists);

        localLlmBackendSetting.settingEl.toggleClass('ert-settings-hidden', !showTransportSettings);
        localLlmBackendSetting.settingEl.toggleClass('ert-settings-visible', showTransportSettings);
        localLlmBaseUrlSetting.settingEl.toggleClass('ert-settings-hidden', !showTransportSettings);
        localLlmBaseUrlSetting.settingEl.toggleClass('ert-settings-visible', showTransportSettings);

        localLlmModelSetting.settingEl.toggleClass('ert-settings-hidden', !showManualModelFallback);
        localLlmModelSetting.settingEl.toggleClass('ert-settings-visible', showManualModelFallback);

        if (localDiscovery.loading || localLlmModelLoadError || !localLlmLoadedModels.length) modelPills.clear();
        localLlmModelsSummary.toggleClass('ert-settings-hidden', false);
        if (localDiscovery.loading) {
            localLlmModelsSummary.setText(t('settings.ai.localLlm.modelsLoading'));
            return;
        }

        if (localLlmModelLoadError) {
            localLlmModelsSummary.setText(t('ui.aiSection.modelListUnavailable', { error: formatLocalLlmUiError(localLlmModelLoadError) }));
            return;
        }

        if (!localLlmLoadedModels.length) {
            localLlmModelsSummary.setText(
                getLocalLlmConfigurationMode() === 'auto'
                    ? t('settings.ai.localLlm.noModelsAuto')
                    : t('settings.ai.localLlm.noModelsCustom')
            );
            return;
        }

        // The healthy state is already covered by the status grid and the pills; only surface the mismatch warning.
        localLlmModelsSummary.setText(selectedExists ? '' : t('ui.aiSection.selectedModelMissing'));
        localLlmModelsSummary.toggleClass('ert-settings-hidden', selectedExists);
        const hiddenCountries = getLocalLlmSettings(ensureCanonicalAiSettings()).hiddenDeveloperCountries;
        modelPills.render(localLlmLoadedModels.map(model => ({
            id: model.id,
            capability: getLocalCapabilityAssessment(model.id, model),
            note: outsideCountryFilterNote(model.id, hiddenCountries)
        })), selectedModelId);
    };

    const getLocalStatus = () => buildLocalStatus({
        enabled: getLocalLlmSettings(ensureCanonicalAiSettings()).enabled,
        discovering: localDiscovery.discovering,
        loadingModels: localDiscovery.loading,
        validating: localValidation.state.pending,
        hasServers: localLlmDetectedServers.length > 0,
        detectionError: localLlmServerDetectionError,
        validationError: localValidation.state.error,
        report: localValidation.state.report
    });

    const buildLocalCheckValue = (
        label: 'Connection' | 'Model availability' | 'Basic validation' | 'Structured validation',
        check: { ok: boolean; message: string } | null,
        selectedExists: boolean
    ): string => {
        const hasHealthyServer = localLlmDetectedServers.length > 0;
        if (localValidation.state.pending) {
            if (label === 'Connection') return t('ui.aiSection.checkCheckingServer');
            return t('ui.aiSection.checkValidationInProgress');
        }
        if (!hasHealthyServer) {
            if (label === 'Connection') return t('ui.aiSection.checkNoServer');
            return t('ui.aiSection.checkWaitingForServer');
        }
        if (label === 'Model availability') {
            if (localDiscovery.loading) return t('ui.aiSection.checkLoadingModels');
            if (localLlmModelLoadError) return formatLocalLlmUiError(localLlmModelLoadError);
            if (!localLlmLoadedModels.length) return t('ui.aiSection.checkNoModels');
            if (!getOllamaModelId().trim()) return t('ui.aiSection.checkChooseModel');
            return selectedExists ? t('ui.aiSection.checkModelReady') : t('ui.aiSection.checkModelUnavailable');
        }
        if (!check) {
            if (label === 'Basic validation' || label === 'Structured validation') {
                return selectedExists ? t('ui.aiSection.checkNotChecked') : t('ui.aiSection.checkWaitingForModel');
            }
            return t('ui.aiSection.checkNotChecked');
        }
        if (label === 'Connection') {
            return check.ok ? t('ui.aiSection.checkConnected') : formatLocalLlmUiError(check.message);
        }
        if (!check.ok) {
            return formatLocalLlmUiError(check.message);
        }
        return t('ui.aiSection.checkPassed');
    };

    const renderLocalLlmStatus = (): void => {
        if (aiSectionDisposed) return;
        providerKeyStates.ollama = getLocalStatus().providerState;
        refreshDropdownKeyIndicators();
        refreshResolvedPreviewBusy();
        const localLlm = getLocalLlmSettings(ensureCanonicalAiSettings());
        const selectedModelId = localLlm.defaultModelId.trim();
        const selectedExists = localLlmLoadedModels.some(model =>
            buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, model.id)
                === buildLocalLlmModelIdentity(localLlm.backend, localLlm.baseUrl, selectedModelId)
        );
        const selectedCapability = getLocalCapabilityAssessment(selectedModelId, localLlmLoadedModels.find(model => model.id === selectedModelId) ?? null);
        const multipleDetectedServers = getLocalLlmConfigurationMode() === 'auto' && localLlmDetectedServers.length > 1;

        localLlmStatusSummaryCol.empty();
        localLlmStatusServerCol.empty();
        localLlmStatusCapabilityCol.empty();
        localLlmChecksDetail.empty();
        if (localLlmServerDropdown) {
            localLlmServerDropdown.selectEl.empty();
            localLlmDetectedServers.forEach(server => {
                localLlmServerDropdown?.addOption(server.serverKey, server.label);
            });
            if (localLlmDetectedServers.length) {
                localLlmServerDropdown.setValue(getConfiguredLocalServerKey());
            }
        }
        localLlmServerSetting.settingEl.toggleClass('ert-settings-hidden', !multipleDetectedServers);
        localLlmServerSetting.settingEl.toggleClass('ert-settings-visible', multipleDetectedServers);

        const statusValue = getLocalStatus().label;
        const statusStamp = localValidation.state.pending ? null : formatLocalTimestamp(localValidation.state.lastValidatedAt);

        const appendStatusItem = (container: HTMLElement, label: string, value: string): void => {
            const item = container.createDiv({ cls: 'ert-ai-local-llm-status-item' });
            item.createDiv({ cls: 'ert-ai-local-llm-status-label', text: label });
            item.createDiv({ cls: 'ert-ai-local-llm-status-value', text: value });
        };

        appendStatusItem(localLlmStatusSummaryCol, t('ui.aiSection.statusLabel'), statusStamp ? `${statusValue} · ${statusStamp}` : statusValue);
        appendStatusItem(localLlmStatusServerCol, t('settings.ai.localLlm.serverName'), localLlmDetectedServers.length
            ? `${LOCAL_LLM_BACKEND_LABELS[localLlm.backend]} · ${getOllamaBaseUrl()}`
            : t('ui.aiSection.noServerDetectedValue'));
        appendStatusItem(localLlmStatusCapabilityCol, t('ui.aiSection.capabilityLabel'), selectedModelId
            ? `${selectedCapability.tierSummary} (${selectedCapability.tierName})${selectedCapability.confidence === 'heuristic' ? t('ui.aiSection.heuristicSuffix') : ''} — ${buildLocalFeatureLabels(selectedCapability, { inquiryNoRoomForBookText: localInquiryNoRoomForBookText }).join(' · ')}`
            : t('ui.aiSection.noLocalModelSelected'));

        const checks: Array<[string, { ok: boolean; message: string } | null]> = [
            ['Connection', localValidation.state.report?.reachable ?? null],
            ['Model availability', localValidation.state.report?.modelAvailable ?? null],
            ['Basic validation', localValidation.state.report?.basicCompletion ?? null],
            ['Structured validation', localValidation.state.report?.structuredJson ?? null]
        ];
        const hasHealthyServer = localLlmDetectedServers.length > 0;
        const modelReady = !localDiscovery.loading && !localLlmModelLoadError
            && localLlmLoadedModels.length > 0 && !!selectedModelId && selectedExists;
        const allChecksPassed = modelReady
            && checks.every(([, check]) => check?.ok)
            && !localValidation.state.error
            && !localLlmServerDetectionError;
        const appendChecksRollup = (text: string, busy = false): void => {
            const rollup = localLlmChecksDetail.createDiv({ cls: 'ert-field-note ert-ai-local-llm-checks-rollup' });
            rollup.createSpan({ text });
            if (!busy) return;
            const dots = rollup.createSpan({
                cls: 'ert-ai-local-validation-dots',
                attr: { 'aria-hidden': 'true' }
            });
            for (let dot = 0; dot < 3; dot += 1) {
                dots.createSpan({ cls: 'ert-ai-local-validation-dot' });
            }
        };

        if (localValidation.state.pending) {
            appendChecksRollup(t('ui.aiSection.runningChecks'), true);
        } else if (allChecksPassed) {
            appendChecksRollup(t('ui.aiSection.allChecksPassed'));
            // The one finding that matters BECAUSE nothing is broken. Collapsing
            // it with the rest of the detail would hide the only actionable
            // result of a green run.
            const timing = localValidation.state.report?.jsonModeTiming;
            if (timing) {
                const note = localLlmChecksDetail.createDiv({
                    cls: 'ert-field-note ert-ai-local-llm-checks-rollup is-actionable'
                });
                note.setText(t('ui.aiSection.jsonModeTimingNote', {
                    mode: timing.label,
                    seconds: (timing.ms / 1000).toFixed(1),
                    alternate: timing.alternateLabel
                }));
            }
        } else if (!hasHealthyServer) {
            appendChecksRollup(localLlmServerDetectionError
                ? t('ui.aiSection.noHealthyServersDetected')
                : t('ui.aiSection.checksRunWhenDetected'));
        } else {
            checks.forEach(([label, check]) => {
                const value = buildLocalCheckValue(label as 'Connection' | 'Model availability' | 'Basic validation' | 'Structured validation', check, selectedExists);
                appendStatusItem(localLlmChecksDetail, label, value);
            });
            if (localValidation.state.error) {
                appendStatusItem(localLlmChecksDetail, t('ui.aiSection.validationLabel'), formatLocalLlmUiError(localValidation.state.error));
            }
            if (localLlmServerDetectionError) {
                appendStatusItem(localLlmChecksDetail, t('ui.aiSection.serverDetectionLabel'), t('ui.aiSection.noHealthyServersDetected'));
            }
        }
        const showActions = shouldRevealLocalLlmActionRow();
        localLlmActionsRow.toggleClass('ert-settings-hidden', !showActions);
        localLlmActionsRow.toggleClass('ert-settings-visible', showActions);

        // Collapse to the header line when fully healthy — the preview card
        // above already tells the whole story. Any pending or problem state
        // force-expands so issues are never hidden behind a fold.
        const statusHealthy = allChecksPassed && !localValidation.state.pending;
        if (!statusHealthy) localLlmStatusManuallyExpanded = false;
        const statusCollapsed = statusHealthy && !localLlmStatusManuallyExpanded;
        localLlmStatusSection.toggleClass('is-collapsible', statusHealthy);
        localLlmStatusSection.toggleClass('is-collapsed', statusCollapsed);
        localLlmStatusChevron.toggleClass('ert-settings-hidden', !statusHealthy);
        localLlmStatusChevron.setAttribute('aria-expanded', String(!statusCollapsed));
        setIcon(localLlmStatusChevron, statusCollapsed ? 'chevron-right' : 'chevron-down');
        localLlmStatusHeaderSummary.setText(statusCollapsed
            ? [statusValue, statusStamp, abbreviateLocalModelId(selectedModelId)].filter(Boolean).join(' · ')
            : '');

        // A finished check that failed opens Advanced; each new failure overrides
        // the author's earlier fold. While a check runs the last result stands,
        // so a card the author is typing in never folds under them.
        const checksRunning = localValidation.state.pending || localDiscovery.discovering || localDiscovery.loading;
        if (!checksRunning) {
            const checksFailed = !allChecksPassed
                && (!!localValidation.state.report || !!localValidation.state.error || !!localLlmServerDetectionError);
            localLlmAdvancedFold = foldAfterLocalLlmCheck(localLlmAdvancedFold, checksFailed, localValidation.state.lastValidatedAt);
        }
        renderLocalLlmAdvanced();
    };

    async function loadLocalLlmModels(options: { quiet?: boolean } = {}): Promise<void> {
        localLlmModelLoadError = null;
        renderLocalLlmModelList();
        renderLocalLlmStatus();
        try {
            const detectedServer = getDetectedLocalServerByKey(getConfiguredLocalServerKey());
            if (detectedServer) {
                localLlmLoadedModels = [...detectedServer.models];
                localLlmModelLoadError = null;
                localLlmLastLoadedAt = detectedServer.detectedAt;
                if (!options.quiet) {
                    new Notice(t('ui.aiSection.loadedModelsFromServer', { models: tCount('localModel', localLlmLoadedModels.length), server: detectedServer.label }));
                }
                return;
            }
            const request = localDiscovery.load();
            renderLocalLlmModelList();
            renderLocalLlmStatus();
            const models = await request;
            if (models === null) return;
            localLlmLoadedModels = [...models].sort((left, right) => left.id.localeCompare(right.id));
            localLlmModelLoadError = null;
            localLlmLastLoadedAt = new Date().toISOString();
            if (!options.quiet) {
                new Notice(localLlmLoadedModels.length
                    ? t('ui.aiSection.loadedModels', { models: tCount('localModel', localLlmLoadedModels.length) })
                    : t('ui.aiSection.noModelsReported'));
            }
        } catch (error) {
            localLlmLoadedModels = [];
            localLlmModelLoadError = error instanceof Error ? error.message : String(error);
            if (!options.quiet) {
                new Notice(t('ui.aiSection.loadModelsFailed', { error: localLlmModelLoadError }));
            }
        }
        finally {
            renderLocalLlmModelList();
            renderLocalLlmStatus();
            if (!aiSectionDisposed && ensureCanonicalAiSettings().provider === 'ollama') void refreshRoutingUi();
        }
    }

    const localValidation = renderAiLocalLlmValidation({
        container: localLlmActionsRow,
        scope: localLlmScope,
        memory: params.localCheckMemory,
        getSettingsKey: getLocalCheckSettingsKey,
        isLocalActive: () => plugin.settings.enableAiSceneAnalysis === true
            && ensureCanonicalAiSettings().provider === 'ollama'
            && getLocalLlmSettings(ensureCanonicalAiSettings()).enabled,
        getDeadlineMs: getLocalLlmValidationDeadlineMs,
        detect: () => detectLocalLlmServers({ quiet: true }),
        load: () => loadLocalLlmModels({ quiet: true }),
        diagnose: () => getLocalLlmClient(plugin).runDiagnostics(getLocalLlmUiOverrides()),
        onStateChange: () => renderLocalLlmStatus(),
        onSettled: () => {
            if (localValidation.isCurrent()) {
                params.localCheckMemory.discovery = {
                    models: localLlmLoadedModels,
                    servers: localLlmDetectedServers,
                    serverError: localLlmServerDetectionError,
                    modelError: localLlmModelLoadError,
                    lastLoadedAt: localLlmLastLoadedAt
                };
            }
            void refreshRoutingUi();
        }
    });

    localLlmModelSetting.addExtraButton(button => {
        withTooltip(button
            .setIcon('refresh-ccw'), t('settings.ai.localLlm.loadModelsTooltip'))
            .onClick(async () => {
                button.setDisabled(true);
                button.setIcon('loader-2');
                try {
                    await loadLocalLlmModels();
                } finally {
                    button.setDisabled(false);
                    button.setIcon('refresh-ccw');
                }
            });
    });

    renderLocalLlmModelList();
    renderLocalLlmStatus();

    const configurationScope = new Component();
    configurationScope.load();
    configuration = renderAiConfiguration(aiConfigBody, plugin, configurationScope, {
        pulseParent: roleFold.body,
        summariesParent: summariesFold.body,
        onChange: syncDefaultsFoldSummaries
    });
    configuration.setOpenAiReady(providerKeyStates.openai === 'ready');
    syncDefaultsFoldSummaries();

    // The AI tab, top to bottom: Engine, What gets sent to the AI, then
    // Editorial role & feature defaults.
    [quickSetupSection, largeHandlingSection, roleContextSection]
        .forEach(section => aiSettingsGroup.appendChild(section));

    // Apply provider dimming on first render
    params.refreshProviderDimming();
    // Refresh Inquiry/Gossamer forecasts automatically when Summary scene
    // refresh (or frontmatter edits) updates note metadata while AI is open.
    // A summary refresh saves one scene after another: the check (token
    // counts included) runs once, after the saves pause. A hidden tab waits
    // until it is shown; opening it checks the panel again.
    let metadataRefreshTimer: number | null = null;
    const cancelNoteChangeRecheck = (): void => {
        if (metadataRefreshTimer !== null) window.clearTimeout(metadataRefreshTimer);
        metadataRefreshTimer = null;
    };
    if (typeof app.metadataCache?.on === 'function') {
        panelScope.register(cancelNoteChangeRecheck);
        panelScope.registerEvent(app.metadataCache.on('changed', () => {
            if (aiSectionDisposed || !params.isAiTabActive() || plugin.settings.enableAiSceneAnalysis !== true) return;
            cancelNoteChangeRecheck();
            metadataRefreshTimer = window.setTimeout(() => {
                metadataRefreshTimer = null;
                if (!aiSectionDisposed && params.isAiTabActive() && plugin.settings.enableAiSceneAnalysis === true) {
                    void refreshRoutingUi();
                }
            }, NOTE_CHANGE_RECHECK_DELAY_MS);
        }));
    }
    let inInitialMountCheck = false;
    const checkPanel = (askLocalServer: boolean): void => {
        // While AI is off the panel contacts nothing: no server detection,
        // model list, diagnostics or key check. Turning AI on runs this.
        if (plugin.settings.enableAiSceneAnalysis !== true) return;
        // Both halves of the panel re-check on arrival: the local server (when
        // it is the active provider) and every cloud key. Whichever the author
        // is about to switch to, the dropdown they read is current.
        if (askLocalServer && ensureCanonicalAiSettings().provider === 'ollama') {
            localValidation.queue();
        }
        Object.values(providerKeyRefreshers).forEach(refresh => { void refresh(); });
        if (!inInitialMountCheck) {
            void refreshRoutingUi();
        }
    };
    // Opening the tab checks the whole panel, so a note-change check still
    // waiting from before the author left is dropped: one check, not two.
    const onAiTabActivated = (): void => {
        cancelNoteChangeRecheck();
        checkPanel(true);
    };
    params.setAiTabActivationHandler(onAiTabActivated);
    aiSectionMounted = true;
    void refreshRoutingUi().then(() => {
        if (!params.isAiTabActive() || aiSectionDisposed) return;
        // Settings is drawn again whenever data.json changes, and every draw
        // builds this panel anew. With the Local settings unchanged it shows
        // the last check instead of asking the server again.
        inInitialMountCheck = true;
        try {
            checkPanel(!localValidation.isCurrent());
        } finally {
            inInitialMountCheck = false;
        }
    });

    // Set initial visibility state
    params.toggleAiSettingsVisibility(plugin.settings.enableAiSceneAnalysis);

    return {
        refreshActiveBook: () => {
            if (aiSectionDisposed) return;
            drawHeader();
            applyPayloadVisibility();
            // The full check estimates every model and asks the provider to
            // count tokens. While the AI tab is hidden it waits: opening the
            // tab checks the panel again.
            if (plugin.settings.enableAiSceneAnalysis === true && params.isAiTabActive()) {
                void refreshRoutingUi();
            }
        },
        dispose: () => {
            aiSectionDisposed = true;
            panelScope.unload();
            configurationScope.unload();
            credentialScope.unload();
            localLlmScope.unload();
            localDiscovery.dispose();
        }
    };
}
