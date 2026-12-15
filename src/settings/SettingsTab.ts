import { setAccessibleLabel, withAccessibleLabel } from '../utils/domTooltip';
import { App, ButtonComponent, Component, type Modal, Notice, PluginSettingTab, SettingPage, setIcon, TextComponent, type SettingDefinitionItem } from 'obsidian';
import { renderGeneralSection } from './sections/GeneralSection';
import { renderProgressSection } from './sections/ProgressSection';
import { renderChronologueSection } from './sections/ChronologueSection';
import { renderBackdropSection } from './sections/BackdropSection';
import { renderBeatPropertiesSection } from './sections/BeatPropertiesSection';
import { renderAuthorProgressSection } from './sections/AuthorProgressSection';
import { setSelectedSocialReportId } from './sections/CampaignManagerSection';
import { renderCommunityShareSection, setSelectedCommunityWorkspace } from './sections/CommunityShareSection';
import type { QuestionSession } from './sections/inquiry/questionLibrary';
import { renderInquirySection, type InquirySettingsTarget } from './sections/InquirySection';
import { validateProviderKeyQuick } from '../ai/credentials/keyValidation';
import RadialTimelinePlugin from '../main';
import { renderColorsSection } from './sections/ColorsSection';
import { renderConfigurationSection } from './sections/ConfigurationSection';
import { renderAiSection, type AiSectionLifecycle } from './sections/AiSection';
import { createLocalCheckMemory, type LocalCheckMemory } from './sections/AiLocalLlmValidation';
import { renderReleaseNotesSection } from './sections/ReleaseNotesSection';
import { renderPovSection } from './sections/PovSection';
import { renderPlanetaryTimeSection } from './sections/PlanetaryTimeSection';

import { renderRuntimeSection } from './sections/RuntimeSection';
import { renderGoalsSessionsSection } from './sections/GoalsSessionsSection';
import { renderBonusVaultsSection } from './sections/BonusVaultsSection';
import { renderPublishSection } from './sections/PublishSection';
import { FolderSuggest } from './FolderSuggest';
import { t, tCount } from '../i18n';
import { ERT_CLASSES, ERT_DATA } from '../ui/classes';
import {
    getActiveRefactorAlerts,
    getAllNotificationsForHistory,
    applyAlertMigrations,
    dismissAlert,
    TEMPLATE_HOTFIX_ALERT_ID,
    type RefactorAlert
} from './refactorAlerts';
import { applyPovToNarration, renderPovReviewList } from './povToNarrationAlert';
import { pendingNoteMigrations, POV_TO_NARRATION_ALERT_ID } from '../utils/narrationMigration';
import { acknowledgeHotfixHistory } from '../utils/pandocBundledLayouts';
import { getTemplateParts } from '../utils/yamlTemplateNormalize';
import { getCredential } from '../ai/credentials/credentials';
import type { AIProviderId } from '../ai/types';
import { getCanonicalAiSettings } from '../ai/runtime/runtimeSelection';
import { getLocalLlmBackend } from '../ai/localLlm/backends';
import { getLocalLlmSettings } from '../ai/localLlm/settings';
import { COMMUNITY_PRIVATE_SCENES_SECTION_KEY, CORE_ALERTS_SECTION_KEY, type RadialTimelineSettingsTabId } from './settingsAnchors';
import { docsUrl } from '../utils/docsUrl';
import { renderInstrumentHeader } from '../ui/ErtModal';

export class RadialTimelineSettingsTab extends PluginSettingTab {
    private dashboardEl: HTMLElement | null = null;

    /** Search destinations open the original settings dashboard at its relevant section. */
    getSettingDefinitions(): SettingDefinitionItem[] {
        const destinations: Array<{ name: string; tab: RadialTimelineSettingsTabId; section: string }> = [
            { name: t('ui.settingsTab.guardGeneral'), tab: 'core', section: 'general' },
            { name: t('ui.settingsTab.guardProgress'), tab: 'core', section: 'progress-status' },
            { name: t('ui.settingsTab.guardRuntime'), tab: 'core', section: 'runtime' },
            { name: t('ui.settingsTab.guardChronologue'), tab: 'core', section: 'chronologue' },
            { name: t('ui.settingsTab.guardPov'), tab: 'core', section: 'pov' },
            { name: t('ui.settingsTab.guardBackdrop'), tab: 'core', section: 'backdrop' },
            { name: t('ui.settingsTab.guardInquiry'), tab: 'inquiry', section: 'inquiry' },
            { name: t('ui.settingsTab.guardPublish'), tab: 'publishing', section: 'export-check' },
            { name: t('ui.settingsTab.search.sceneProperties'), tab: 'core', section: 'scene-properties' },
            { name: t('ui.settingsTab.search.storyBeats'), tab: 'core', section: 'beats-story' },
            { name: t('ui.settingsTab.search.actsStructure'), tab: 'core', section: 'beats-acts' },
            { name: t('ui.settingsTab.guardColors'), tab: 'core', section: 'colors-subplot' },
            { name: t('ui.settingsTab.search.planetaryTime'), tab: 'core', section: 'planetary' },
            { name: t('ui.settingsTab.search.goalsSessions'), tab: 'core', section: 'goals-sessions' },
            { name: t('ui.settingsTab.search.pdfStyles'), tab: 'publishing', section: 'pdf-style' },
            { name: t('ui.settingsTab.search.pandocExport'), tab: 'publishing', section: 'pandoc-advanced' },
            { name: t('ui.settingsTab.search.bookDetails'), tab: 'publishing', section: 'book-details' },
            { name: t('ui.settingsTab.search.bookPages'), tab: 'publishing', section: 'book-pages' },
            { name: t('ui.settingsTab.search.aiProvider'), tab: 'ai', section: 'ai' },
            { name: t('ui.settingsTab.search.advancedConfiguration'), tab: 'advanced', section: 'configuration' },
            { name: t('ui.settingsTab.search.authorProgress'), tab: 'social', section: 'social' },
            { name: t('ui.settingsTab.search.communitySharing'), tab: 'community', section: 'community' },
            { name: t('ui.settingsTab.search.resources'), tab: 'resources', section: 'resources' },
            ...[
                t('ui.settingsTab.search.openAiKey'), t('ui.settingsTab.search.anthropicKey'), t('ui.settingsTab.search.geminiKey'), t('ui.settingsTab.search.ollama'),
            ].map(name => ({ name, tab: 'ai' as const, section: 'ai' })),
            ...[
                t('ui.settingsTab.search.pdfFonts'), t('ui.settingsTab.search.pdfLayout'), t('ui.settingsTab.search.pdfWizard'),
            ].map(name => ({ name, tab: 'publishing' as const, section: 'pdf-style' })),
            { name: t('ui.settingsTab.search.colors'), tab: 'core', section: 'colors-subplot' },
            { name: t('ui.settingsTab.search.workingStatus'), tab: 'core', section: 'colors-working-pattern' },
            { name: t('ui.settingsTab.search.publishingColors'), tab: 'core', section: 'colors-publish' },
            { name: t('ui.settingsTab.search.sceneTime'), tab: 'core', section: 'chronologue' },
            { name: t('ui.settingsTab.search.pov'), tab: 'core', section: 'pov' },
            { name: t('ui.settingsTab.search.bookSelection'), tab: 'core', section: 'general' },
            { name: t('ui.settingsTab.search.aiLogging'), tab: 'advanced', section: 'configuration' },
        ];
        return [
            { name: 'Dashboard', searchable: false, render: (setting) => {
                setting.settingEl.empty();
                setting.settingEl.removeClass('setting-item');
                // Obsidian groups definition rows by default. This row hosts the
                // whole dashboard, so group styles must not flatten its settings.
                setting.settingEl.closest('.setting-group')?.classList.remove('setting-group');
                this.dashboardEl = setting.settingEl.createDiv();
                this.renderDashboard();
            } },
            { type: 'group', cls: 'ert-settings-search-index', items: destinations.map(({ name, tab, section }) => ({
                type: 'page' as const, name, page: () => this.searchPage(tab, section),
            })) },
        ];
    }

    private searchPage(tab: RadialTimelineSettingsTabId, section: string): SettingPage {
        const render = (container: HTMLElement): void => {
            this.dashboardEl = container;
            this.setActiveTab(tab);
            this.renderDashboard();
            this.revealSettingsSection(tab, section, { force: true });
        };
        const dispose = (): void => {
            this.disposeAsyncWork();
            this.inquirySession = { drafts: new Map() };
            this.dashboardEl = null;
        };
        return new class extends SettingPage {
            display(): void { render(this.containerEl); }
            hide(): void { dispose(); }
        }();
    }
    /** Owns the listeners of the panels that read the active book (Progress and status, Story beats system). */
    private _activeBookScope: Component | null = null;

    private disposeActiveBookSections(): void {
        this._activeBookScope?.unload();
        this._activeBookScope = null;
    }

    private resetActiveBookScope(): Component {
        this.disposeActiveBookSections();
        const scope = new Component();
        scope.load();
        this._activeBookScope = scope;
        return scope;
    }

    private releaseNotesComponent: Component | null = null;
    private _aiSectionLifecycle: AiSectionLifecycle | null = null;

    private disposeAiSection(): void {
        this._aiSectionLifecycle?.dispose();
        this._aiSectionLifecycle = null;
    }

    /** Stop settings-owned async work when the plugin itself is reloaded. */
    public disposeAsyncWork(): void {
        this.disposeActiveBookSections();
        this.publishScope?.unload();
        this.publishScope = undefined;
        this.publishHost = undefined;
        this.disposeAiSection();
        this._aiTabActivationHandler = null;
        this.inquiryPanel?.dispose();
        this.inquiryPanel = undefined;
        this._redrawSocialHeader = undefined;
        this._redrawCommunitySection = undefined;
        this.expandCalendar = undefined;
    }

    hide(): void {
        this.disposeAsyncWork();
        this.inquirySession = { drafts: new Map() };
        // Opening Settings again checks the Local server again.
        Object.assign(this._localCheckMemory, createLocalCheckMemory());
        this.releaseNotesComponent?.unload();
        this.releaseNotesComponent = null;
        super.hide();
    }

    plugin: RadialTimelinePlugin;
    private _providerSections: { anthropic?: HTMLElement; google?: HTMLElement; openai?: HTMLElement; ollama?: HTMLElement } = {};
    private _keyValidateTimers: Partial<Record<'anthropic' | 'google' | 'openai' | 'ollama', number>> = {};
    private _anthropicKeyInput?: HTMLInputElement;
    private _googleKeyInput?: HTMLInputElement;
    private _openaiKeyInput?: HTMLInputElement;
    private _ollamaBaseUrlInput?: HTMLInputElement;
    private _ollamaModelIdInput?: HTMLInputElement;
    private _aiRelatedElements: HTMLElement[] = [];
    private _aiTabActivationHandler: (() => void) | null = null;
    /** The last Local server check. Kept while Settings is open, so a redraw does not check again. */
    private readonly _localCheckMemory: LocalCheckMemory = createLocalCheckMemory();
    private _activeTab: RadialTimelineSettingsTabId = 'core';
    private _hasExplicitTabRequest = false;
    private expandCalendar?: () => void;
    private readonly calendarListeners = new Set<() => void>();

    onCalendarChange(listener: () => void): () => void {
        this.calendarListeners.add(listener);
        return () => this.calendarListeners.delete(listener);
    }

    private _forceExpandCoreCompletionPreview = false;
    private _pendingSectionRevealTimer: number | null = null;
    private _tabEls: Partial<Record<RadialTimelineSettingsTabId, HTMLElement>> = {};
    private _tabContentEls: Partial<Record<RadialTimelineSettingsTabId, HTMLElement>> = {};
    private _progressStatusStack?: HTMLElement;
    private _beatsWrapper?: HTMLElement;
    private _backdropYamlTarget?: HTMLElement;
    /** Narration names the active book's narration, so it redraws with the active book. */
    private _narrationSection?: HTMLElement;
    private _coreHeaderContext?: HTMLElement | null;
    private inquirySession: QuestionSession = { drafts: new Map() };
    private inquiryPanel?: ReturnType<typeof renderInquirySection>;
    private inquiryTarget?: InquirySettingsTarget;

    public revealInquirySource(target: InquirySettingsTarget): void {
        this.setActiveTab('inquiry');
        if (this.inquiryPanel && this.dashboardEl?.isConnected) {
            this.inquiryPanel.reveal(target);
        } else {
            this.inquiryTarget = target;
        }
    }

    private _redrawSocialHeader?: () => void;
    private _redrawCommunitySection?: () => void;

    /** Settings changed while this window is open (another computer's, through Sync): draw it again on the same tab. */
    public redrawIfOpen(): void {
        if (!this.dashboardEl?.isConnected) return;
        this._hasExplicitTabRequest = true;
        this.renderDashboard();
    }

    /** Public method to set active tab before/after opening settings */
    public setActiveTab(tab: RadialTimelineSettingsTabId): void {
        this._activeTab = tab;
        this._hasExplicitTabRequest = true;
        this.updateRenderedTabState();
        if (tab === 'ai') this._aiTabActivationHandler?.();
    }

    /** Switch to Social settings with a specific report selected. */
    public openSocialReport(reportId?: string): void {
        if (reportId) {
            setSelectedSocialReportId(reportId);
        }
        this.setActiveTab('social');
        if (this.dashboardEl?.isConnected) {
            this._redrawSocialHeader?.();
        }
    }

    /**
     * Re-render, in place, the Core panels that read the active book:
     * Progress and status (its title and stage target dates) and the Story
     * beats system (its source folder and adopted beat systems). The plugin
     * calls this whenever the active book changes or its settings are saved,
     * so these panels never show one book while their inputs write to
     * another. No-op when the Core panels aren't displayed.
     */
    public refreshActiveBookSections(): void {
        if (this._coreHeaderContext?.isConnected) {
            this._coreHeaderContext.setText(this.plugin.getActiveBookTitle());
        }
        if (this.publishHost?.isConnected) this.renderPublishPanel();
        // Social's title bar and Community's active book follow the active book too.
        this._redrawSocialHeader?.();
        if (this.dashboardEl?.isConnected) this._redrawCommunitySection?.();
        this.inquiryPanel?.refresh();
        // AI's title bar and "What gets sent to the AI" name the active book.
        this._aiSectionLifecycle?.refreshActiveBook();
        const narrationSection = this._narrationSection;
        if (narrationSection?.isConnected) {
            narrationSection.empty();
            this.renderNarration(narrationSection);
        }
        const progressStack = this._progressStatusStack;
        const beatsWrapper = this._beatsWrapper;
        if (!progressStack?.isConnected || !beatsWrapper?.isConnected) return;
        const scope = this.resetActiveBookScope();
        progressStack.empty();
        this.renderProgressStatus(progressStack, scope);
        beatsWrapper.empty();
        // The beats panel also renders the Backdrop properties editor here.
        this._backdropYamlTarget?.empty();
        this.renderBeatProperties(beatsWrapper, scope);
    }

    private renderNarration(containerEl: HTMLElement): void {
        this.renderGuarded(t('ui.settingsTab.guardPov'), containerEl, () => {
            renderPovSection({ plugin: this.plugin, containerEl });
        });
    }

    private renderProgressStatus(containerEl: HTMLElement, scope: Component): void {
        this.renderGuarded(t('ui.settingsTab.guardProgress'), containerEl, () => {
            const forceExpanded = this._forceExpandCoreCompletionPreview;
            this._forceExpandCoreCompletionPreview = false;
            renderProgressSection({ scope, plugin: this.plugin, containerEl, forceExpanded });
        });
    }

    private renderBeatProperties(containerEl: HTMLElement, scope: Component): void {
        this.renderGuarded(t('ui.settingsTab.guardStoryProperties'), containerEl, () => {
            renderBeatPropertiesSection({
                scope,
                app: this.app,
                plugin: this.plugin,
                containerEl,
                backdropYamlTargetEl: this._backdropYamlTarget,
            });
            // Story beats, acts and beat YAML read after the scene properties.
            for (const key of ['beats-story', 'beats-acts', 'beats-yaml']) {
                const section = containerEl.querySelector<HTMLElement>(`[${ERT_DATA.SECTION}="${key}"]`);
                if (section) containerEl.appendChild(section);
            }
        });
    }

    /** A dialog launched from Settings covers the controls it needs. Leave a
     * way back to that same draft beside the actual setting. */
    public revealBehindDialog(tab: RadialTimelineSettingsTabId, section: string, dialog: Modal): boolean {
        if (!this.dashboardEl?.isConnected || this.dashboardEl.ownerDocument !== dialog.contentEl.ownerDocument) return false;
        const target = this.dashboardEl.querySelector<HTMLElement>(`[${ERT_DATA.SECTION}="${section}"]`);
        if (!target) return false;
        const title = dialog.contentEl.querySelector('.ert-modal-title')?.textContent;
        if (!title) return false;
        dialog.close();
        this.revealSettingsSection(tab, section, { force: true });
        const row = target.createDiv({ cls: 'ert-row' });
        target.prepend(row);
        new ButtonComponent(row).setButtonText(t('modalSetup.returnTo', { title })).setCta().onClick(() => {
            row.remove();
            dialog.open();
        });
        return true;
    }

    public revealSettingsSection(
        tab: RadialTimelineSettingsTabId,
        sectionKey: string,
        options: { force?: boolean } = {}
    ): void {
        this._activeTab = tab;
        this._hasExplicitTabRequest = true;
        this.updateRenderedTabState();
        if (tab === 'ai') this._aiTabActivationHandler?.();
        if (tab === 'community' && sectionKey === COMMUNITY_PRIVATE_SCENES_SECTION_KEY) {
            setSelectedCommunityWorkspace('send', this._tabContentEls.community ?? this.dashboardEl ?? undefined);
            this._redrawCommunitySection?.();
        }
        if (this._pendingSectionRevealTimer !== null) {
            window.clearTimeout(this._pendingSectionRevealTimer);
            this._pendingSectionRevealTimer = null;
        }

        window.requestAnimationFrame(() => {
            // Settings may still be opening (in its own window since Obsidian 1.15)
            // or laying out around the section: scroll, then check, until the
            // section's top is in view, for at most about two seconds.
            let attempts = 0;
            const attempt = (): void => {
                this._pendingSectionRevealTimer = null;
                const state = this.scrollToSettingsSection(sectionKey, attempts === 0 && options.force ? 'force' : 'check');
                attempts += 1;
                if (state !== 'visible' && attempts < 12) {
                    this._pendingSectionRevealTimer = window.setTimeout(attempt, 180);
                }
            };
            attempt();
        });
    }

    public forceExpandCoreCompletionPreview(): void {
        this._forceExpandCoreCompletionPreview = true;
    }

    constructor(app: App, plugin: RadialTimelinePlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    private attachFolderSuggest(text: TextComponent) {
        const inputEl = text.inputEl;
        new FolderSuggest(this.app, inputEl, this.plugin, text);
    }

    private getSelectedAiProvider(): Exclude<AIProviderId, 'none'> {
        const provider = this.plugin.settings.aiSettings?.provider;
        if (provider === 'anthropic' || provider === 'google' || provider === 'openai' || provider === 'ollama') {
            return provider;
        }
        return 'openai';
    }

    private refreshProviderDimming() {
        const selected = this.getSelectedAiProvider();
        const map = this._providerSections;
        (['anthropic', 'google', 'openai', 'ollama'] as const).forEach(key => {
            const el = map[key];
            if (!el) return;
            const isSelected = key === selected;
            if (isSelected) {
                el.classList.remove('dimmed');
                el.classList.remove('ert-settings-hidden');
                el.classList.add('ert-settings-visible');
            } else {
                el.classList.add('dimmed');
                el.classList.remove('ert-settings-visible');
                el.classList.add('ert-settings-hidden');
            }
            const inputs = el.querySelectorAll('input, textarea, button, select');
            inputs.forEach(input => {
                if (isSelected) input.removeAttribute('disabled');
                else input.setAttribute('disabled', 'true');
            });
            const clickableIcons = el.querySelectorAll('.clickable-icon');
            clickableIcons.forEach(icon => {
                const htmlIcon = icon as HTMLElement;
                if (isSelected) {
                    htmlIcon.removeAttribute('aria-disabled');
                    htmlIcon.classList.remove('ert-pointer-events-none');
                } else {
                    htmlIcon.setAttribute('aria-disabled', 'true');
                    htmlIcon.classList.add('ert-pointer-events-none');
                }
            });
        });
    }

    private toggleAiSettingsVisibility(show: boolean) {
        this._aiRelatedElements.forEach(el => {
            if (show) {
                el.classList.remove('ert-settings-hidden');
                el.classList.add('ert-settings-visible');
            } else {
                el.classList.remove('ert-settings-visible');
                el.classList.add('ert-settings-hidden');
            }
        });
        if (show) {
            this.refreshProviderDimming();
        }
        if (this._aiSectionLifecycle) {
            this.inquiryPanel?.refresh();
        }
    }

    private updateRenderedTabState(): void {
        const tabEntries = Object.entries(this._tabEls) as Array<[RadialTimelineSettingsTabId, HTMLElement | undefined]>;
        const contentEntries = Object.entries(this._tabContentEls) as Array<[RadialTimelineSettingsTabId, HTMLElement | undefined]>;

        tabEntries.forEach(([tab, el]) => {
            el?.toggleClass('ert-settings-tab-active', this._activeTab === tab);
        });
        contentEntries.forEach(([tab, el]) => {
            el?.toggleClass('ert-hidden', this._activeTab !== tab);
        });
    }

    private async scheduleKeyValidation(provider: 'anthropic' | 'google' | 'openai' | 'ollama') {
        const prior = this._keyValidateTimers[provider];
        if (prior) window.clearTimeout(prior);
        // A key or server check is a network call; AI off contacts nothing.
        if (this.plugin.settings.enableAiSceneAnalysis !== true) return;

        if (provider === 'ollama') {
            const selectedProvider = this.getSelectedAiProvider();
            if (selectedProvider !== 'ollama') return;
            const baseInput = this._ollamaBaseUrlInput;
            const modelInput = this._ollamaModelIdInput;
            if (!baseInput || !modelInput) return;
            const baseUrl = baseInput.value?.trim();
            const modelId = modelInput.value?.trim();
            if (!baseUrl || !modelId) return;

            this._keyValidateTimers[provider] = window.setTimeout(() => { void (async () => {
                delete this._keyValidateTimers[provider];
                [baseInput, modelInput].forEach(el => {
                    el.removeClass('ert-setting-input-success');
                    el.removeClass('ert-setting-input-error');
                });
                const aiSettings = getCanonicalAiSettings(this.plugin);
                const localLlm = getLocalLlmSettings(aiSettings);
                const backend = getLocalLlmBackend(localLlm.backend);
                const apiKey = await getCredential(this.plugin, 'ollama');
                let reachable = false;
                let hasModel = false;
                try {
                    const models = await backend.listModels({
                        baseUrl,
                        timeoutMs: localLlm.timeoutMs,
                        apiKey,
                        allowUnencryptedNetwork: localLlm.allowUnencryptedNetwork
                    });
                    reachable = true;
                    hasModel = models.some(model => model.id === modelId);
                } catch {
                    reachable = false;
                }
                if (reachable && hasModel) {
                    [baseInput, modelInput].forEach(el => {
                        el.addClass('ert-setting-input-success');
                        window.setTimeout(() => el.removeClass('ert-setting-input-success'), 1200);
                    });
                } else {
                    [baseInput, modelInput].forEach(el => {
                        el.addClass('ert-setting-input-error');
                        window.setTimeout(() => el.removeClass('ert-setting-input-error'), 1400);
                    });
                }
            })(); }, 800);
            return;
        }

        const inputEl = provider === 'anthropic' ? this._anthropicKeyInput
            : provider === 'google' ? this._googleKeyInput
                : this._openaiKeyInput;
        if (!inputEl) return;

        const key = await getCredential(this.plugin, provider);
        if (!key || key.length < 8) return;

        this._keyValidateTimers[provider] = window.setTimeout(() => { void (async () => {
            delete this._keyValidateTimers[provider];
            inputEl.removeClass('ert-setting-input-success');
            inputEl.removeClass('ert-setting-input-error');

            const validation = await validateProviderKeyQuick(provider, key);
            if (validation.state === 'ready') {
                inputEl.addClass('ert-setting-input-success');
                window.setTimeout(() => inputEl.removeClass('ert-setting-input-success'), 1200);
            } else if (validation.state === 'rejected') {
                inputEl.addClass('ert-setting-input-error');
                window.setTimeout(() => inputEl.removeClass('ert-setting-input-error'), 1400);
            }
        })(); }, 800);
    }

    /**
     * Render refactor alerts at the top of Core settings.
     * Shows a persistent notification panel that can be collapsed/expanded.
     * Active alerts are shown with full interaction; dismissed alerts shown in history.
     */
    private renderRefactorAlerts(containerEl: HTMLElement): void {
        // Scenes in any book that still say POV offer the Narration update, templates or not.
        const pendingNotes = pendingNoteMigrations(this.app, this.plugin.settings);
        const activeAlerts = getActiveRefactorAlerts(this.plugin.settings, pendingNotes);
        const historyAlerts = getAllNotificationsForHistory(this.plugin.settings, pendingNotes);
        const hasActive = activeAlerts.length > 0;
        const hasHistory = historyAlerts.length > 0;

        // Don't render anything if no alerts exist at all
        if (!hasActive && !hasHistory) return;

        // Create the notification panel wrapper
        const panelEl = containerEl.createDiv({
            cls: ['ert-notification-panel', hasActive ? 'ert-notification-panel--active' : 'ert-notification-panel--muted']
        });

        if (hasActive) {
            // Sort active alerts by severity (critical first, then warning, then info)
            const sortedAlerts = [...activeAlerts].sort((a, b) => {
                const severityOrder = { critical: 0, warning: 1, info: 2 };
                return severityOrder[a.severity] - severityOrder[b.severity];
            });

            // Render each active alert
            for (const alert of sortedAlerts) {
                this.renderActiveAlert(panelEl, alert);
            }

            // If there's also history, add a separator and collapsed history section
            if (hasHistory) {
                this.renderHistorySection(panelEl, historyAlerts, false);
            }
        } else {
            // No active alerts - show collapsed stub with history
            this.renderHistorySection(panelEl, historyAlerts, true);
        }
    }

    /**
     * Render a single active (actionable) alert
     */
    private renderActiveAlert(containerEl: HTMLElement, alert: RefactorAlert): void {
        const alertEl = containerEl.createDiv({
            cls: ['ert-refactor-alert', `ert-refactor-alert--${alert.severity}`],
            attr: { 'data-alert-id': alert.id }
        });

        // Left side: Icon + Content
        const contentSide = alertEl.createDiv({ cls: 'ert-refactor-alert__content' });

        const heading = contentSide.createDiv({ cls: 'ert-refactor-alert__heading' });
        const iconWrapper = heading.createDiv({ cls: 'ert-refactor-alert__icon' });
        setIcon(iconWrapper, alert.icon);
        heading.createSpan({ text: alert.title, cls: 'ert-refactor-alert__title' });

        const description = contentSide.createDiv({ cls: 'ert-refactor-alert__description' });
        description.setText(alert.description);
        if (alert.id === POV_TO_NARRATION_ALERT_ID) renderPovReviewList(this.app, this.plugin, contentSide);

        // Reassurance text inside alert - for migration and cleanup alerts
        if (alert.migrations?.length || alert.id === 'advanced-template-cleanup-v7') {
            const reassurance = contentSide.createDiv({ cls: 'ert-refactor-alert__reassurance' });
            reassurance.setText(t('ui.settingsTab.alertReassurance'));
        }

        // Right side: Action buttons (stacked vertically)
        const actionSide = alertEl.createDiv({ cls: 'ert-refactor-alert__actions' });

        // Dismiss button (X) - only for non-critical alerts
        if (alert.severity !== 'critical') {
            const dismissBtn = withAccessibleLabel(actionSide.createEl('button', {
                cls: 'ert-iconBtn ert-refactor-alert__btn--dismiss',
            }), t('ui.settingsTab.dismissAlert'));
            setIcon(dismissBtn, 'x');
            this.plugin.registerDomEvent(dismissBtn, 'click', async () => {
                if (alert.id === TEMPLATE_HOTFIX_ALERT_ID) {
                    // Synthetic alert is generated from templateHotfixHistory.
                    // Acknowledge entries instead of pushing to dismissedAlerts so
                    // the alert can re-appear after a future hotfix.
                    this.plugin.settings.templateHotfixHistory = acknowledgeHotfixHistory(
                        this.plugin.settings.templateHotfixHistory
                    );
                } else {
                    dismissAlert(alert.id, this.plugin.settings);
                }
                await this.plugin.saveSettings();

                // Re-render the entire alerts section
                const panelParent = alertEl.closest('.ert-notification-panel')?.parentElement;
                if (panelParent) {
                    panelParent.empty();
                    this.renderRefactorAlerts(panelParent);
                }
            });
        }

        // Auto Update button - for migration alerts
        if (alert.migrations?.length) {
            const autoUpdateBtn = withAccessibleLabel(actionSide.createEl('button', {
                cls: 'ert-iconBtn ert-refactor-alert__btn--update',
            }), t('ui.settingsTab.applyUpdate'));
            setIcon(autoUpdateBtn, 'check');
            this.plugin.registerDomEvent(autoUpdateBtn, 'click', async () => {
                if (alert.migratesNotes) {
                    // Rewrites scene notes: applied only after the writer confirms the plan.
                    if (!await applyPovToNarration(this.app, this.plugin)) return;
                    const panelParent = alertEl.closest('.ert-notification-panel')?.parentElement;
                    if (panelParent) {
                        panelParent.empty();
                        this.renderRefactorAlerts(panelParent);
                    }
                    return;
                }
                const template = this.plugin.settings.sceneYamlTemplates?.advanced ?? '';
                const updated = applyAlertMigrations(alert, template);
                const migrationMap = new Map((alert.migrations ?? []).map(migration => [migration.oldKey, migration.newKey]));

                this.plugin.settings.sceneYamlTemplates = { base: getTemplateParts('Scene', this.plugin.settings).base, advanced: updated };
                if (migrationMap.size && Array.isArray(this.plugin.settings.hoverMetadataFields)) {
                    this.plugin.settings.hoverMetadataFields = this.plugin.settings.hoverMetadataFields.map(field => {
                        const nextKey = migrationMap.get(field.key);
                        if (!nextKey) return field;
                        return {
                            ...field,
                            key: nextKey,
                            label: field.label === field.key ? nextKey : field.label,
                        };
                    });
                }

                dismissAlert(alert.id, this.plugin.settings);
                await this.plugin.saveSettings();

                // Re-render the entire alerts section
                const panelParent = alertEl.closest('.ert-notification-panel')?.parentElement;
                if (panelParent) {
                    panelParent.empty();
                    this.renderRefactorAlerts(panelParent);
                }
                new Notice(t('ui.settingsTab.templateUpdatedNotice'));
            });

            // View YAML button (↓): the template row to migrate. A note migration has none.
            if (!alert.migratesNotes) {
                const viewBtn = withAccessibleLabel(actionSide.createEl('button', {
                    cls: 'ert-iconBtn ert-refactor-alert__btn--view',
                }), t('ui.settingsTab.viewInYamlEditor'));
                setIcon(viewBtn, 'chevron-down');
                this.plugin.registerDomEvent(viewBtn, 'click', async () => {
                    // Enable advanced YAML editor if not already
                    this.plugin.settings.enableAdvancedYamlEditor = true;
                    await this.plugin.saveSettings();

                    // Small delay to let the editor expand, then scroll to the migration row or advanced card
                    window.setTimeout(() => {
                        // Try to scroll to the specific migration row first
                        const migrationRow = viewBtn.ownerDocument.querySelector('.ert-yaml-row--needs-migration');
                        if (migrationRow) {
                            migrationRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            return;
                        }
                        // Fallback: scroll to the advanced template card
                        const advancedCard = viewBtn.ownerDocument.querySelector('.ert-advanced-template-card');
                        if (advancedCard) {
                            advancedCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                    }, 100);
                });
            }
        }
    }

    /**
     * Render the notification history section (collapsed or expanded)
     */
    private renderHistorySection(containerEl: HTMLElement, alerts: RefactorAlert[], startCollapsed: boolean): void {
        const historyWrapper = containerEl.createDiv({
            cls: ['ert-notification-history', startCollapsed ? 'ert-notification-history--collapsed' : '']
        });

        // Header row (always visible) - clickable to toggle
        const headerRow = historyWrapper.createDiv({ cls: 'ert-notification-history__header' });

        const toggleBtn = withAccessibleLabel(headerRow.createEl('button', {
            cls: 'ert-iconBtn ert-notification-history__toggle',
        }), t('ui.settingsTab.toggleHistory'));
        setIcon(toggleBtn, startCollapsed ? 'chevron-right' : 'chevron-down');

        const headerText = headerRow.createSpan({
            cls: 'ert-notification-history__label',
            text: t('ui.settingsTab.notificationsProcessed', { notifications: tCount('notification', alerts.length) })
        });

        // Content area (collapsible)
        const contentArea = historyWrapper.createDiv({ cls: 'ert-notification-history__content' });

        // Render each history item
        for (const alert of alerts) {
            this.renderHistoryItem(contentArea, alert);
        }

        // Toggle behavior
        const toggle = () => {
            const isCollapsed = historyWrapper.hasClass('ert-notification-history--collapsed');
            historyWrapper.toggleClass('ert-notification-history--collapsed', !isCollapsed);
            setIcon(toggleBtn, isCollapsed ? 'chevron-down' : 'chevron-right');
        };

        this.plugin.registerDomEvent(toggleBtn, 'click', toggle);
        this.plugin.registerDomEvent(headerText, 'click', toggle);
    }

    /**
     * Render a single history item (dismissed notification with checkmark)
     */
    private renderHistoryItem(containerEl: HTMLElement, alert: RefactorAlert): void {
        const itemEl = containerEl.createDiv({
            cls: ['ert-notification-history__item', `ert-notification-history__item--${alert.severity}`]
        });

        // Checkmark icon
        const checkIcon = itemEl.createDiv({ cls: 'ert-notification-history__check' });
        setIcon(checkIcon, 'check-circle-2');

        // Alert info
        const infoEl = itemEl.createDiv({ cls: 'ert-notification-history__info' });
        infoEl.createSpan({ text: alert.title, cls: 'ert-notification-history__title' });
        infoEl.createSpan({ text: alert.description, cls: 'ert-notification-history__description' });
        // Scenes whose POV stayed for review remain listed after the alert is applied.
        if (alert.id === POV_TO_NARRATION_ALERT_ID) renderPovReviewList(this.app, this.plugin, infoEl);
    }

    private applyElementBlockLayout(containerEl: HTMLElement): void {
        const settingItems = containerEl.querySelectorAll('.ert-settings-searchable-content .setting-item');
        settingItems.forEach(settingEl => {
            const el = settingEl as HTMLElement;
            // Settings headings must use native Obsidian setting-item-heading markup.
            // Do not convert headers at runtime.
            if (el.classList.contains('setting-item-heading')) return;
            if (el.closest('.ert-color-grid-controls')) return;
            if (el.classList.contains('mod-toggle')) {
                el.classList.remove(ERT_CLASSES.ELEMENT_BLOCK, 'ert-settingRow');
                return;
            }
            if (el.classList.contains(ERT_CLASSES.ELEMENT_BLOCK_SKIP)) return;
            if (el.classList.contains(ERT_CLASSES.ROW)) return;
        });
    }

    private renderSettingsHero(
        containerEl: HTMLElement,
        options: {
            badgeLabel: string;
            badgeIcon: string;
            badgeVariant?: string;
            wikiHref: string;
            title: string;
            subtitle: string;
            helperLine?: string;
            kicker?: string;
            features?: { icon: string; text: string; targetSection?: string }[];
        }
    ): void {
        const hero = containerEl.createDiv({
            cls: `${ERT_CLASSES.CARD} ${ERT_CLASSES.CARD_HERO} ${ERT_CLASSES.STACK}`
        });
        const badgeRow = hero.createDiv({ cls: ERT_CLASSES.INLINE });
        const badgeClasses = options.badgeVariant ?
            `${ERT_CLASSES.BADGE_PILL} ${options.badgeVariant}` :
            ERT_CLASSES.BADGE_PILL;
        const badge = badgeRow.createSpan({ cls: badgeClasses });
        const badgeIcon = badge.createSpan({ cls: ERT_CLASSES.BADGE_PILL_ICON });
        setIcon(badgeIcon, options.badgeIcon);
        badge.createSpan({ cls: ERT_CLASSES.BADGE_PILL_TEXT, text: options.badgeLabel });
        // Place wiki link inline with the badge label, not far right
        const wikiLink = withAccessibleLabel(badge.createEl('a', {
            href: options.wikiHref,
            cls: ERT_CLASSES.BADGE_PILL_WIKI,
            attr: { 'target': '_blank', 'rel': 'noopener' }
        }), t('ui.settingsTab.wikiAria'));
        setIcon(wikiLink, 'external-link');

        // Wrap hero title in a title row for inline/legacy layout
        const titleRow = hero.createDiv({ cls: 'ert-hero-titleRow' });
        titleRow.createDiv({
            cls: `${ERT_CLASSES.SECTION_TITLE} ert-hero-title`,
            text: options.title
        });
        hero.createEl('p', {
            cls: `${ERT_CLASSES.SECTION_DESC} ert-hero-subtitle`,
            text: options.subtitle
        });
        if (options.helperLine) {
            hero.createEl('p', {
                cls: ERT_CLASSES.FIELD_NOTE,
                text: options.helperLine
            });
        }
        const features = options.features || [];
        if (features.length > 0 && options.kicker) {
            const featuresSection = hero.createDiv({
                cls: `${ERT_CLASSES.HERO_FEATURES} ${ERT_CLASSES.STACK} ${ERT_CLASSES.STACK_TIGHT}`
            });
            featuresSection.createDiv({ text: options.kicker, cls: 'ert-kicker' });
            const featuresList = featuresSection.createEl('ul', { cls: ERT_CLASSES.STACK });
            features.forEach(feature => {
                const li = featuresList.createEl('li', {
                    cls: `${ERT_CLASSES.INLINE} ert-feature-item${feature.targetSection ? ' ert-feature-item--link' : ''}`
                });
                const iconSpan = li.createSpan({ cls: 'ert-feature-icon' });
                setIcon(iconSpan, feature.icon);
                li.createSpan({ text: feature.text });
                if (feature.targetSection) {
                    li.setAttr('role', 'button');
                    li.setAttr('tabindex', '0');
                    setAccessibleLabel(li, t('ui.settingsTab.jumpToAria', { section: feature.text }));
                    this.plugin.registerDomEvent(li, 'click', () => this.revealSettingsSection(this._activeTab, feature.targetSection!));
                    this.plugin.registerDomEvent(li, 'keydown', (evt: KeyboardEvent) => {
                        if (evt.key !== 'Enter' && evt.key !== ' ') return;
                        evt.preventDefault();
                        this.revealSettingsSection(this._activeTab, feature.targetSection!);
                    });
                }
            });
        }
    }

    /** The pane that scrolls: the settings page, never the tab's own (unscrolled, full-height) content box. */
    private findSettingsScrollHost(target: HTMLElement): HTMLElement | null {
        const host = target.closest<HTMLElement>('.ert-settings-scroll-host, .vertical-tab-content');
        return host?.instanceOf(HTMLElement) ? host : null;
    }

    /** The section's top is in the pane's view (a tall section cannot fit whole). */
    private isSectionVisibleWithinHost(target: HTMLElement, host: HTMLElement): boolean {
        const hostRect = host.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        if (targetRect.top < hostRect.top - 8) return false;
        if (targetRect.top <= hostRect.top + hostRect.height / 3) return true;
        // A short section near the end of the page cannot scroll up that far.
        // Once the page is scrolled to its end, a section whose top shows is in view.
        const atEnd = host.scrollTop + host.clientHeight >= host.scrollHeight - 2;
        return atEnd && targetRect.top < hostRect.bottom;
    }

    private markSettingsSectionRevealed(target: HTMLElement): void {
        target.addClass('ert-settings-section--revealed');
        if (!target.hasAttribute('tabindex')) {
            target.setAttr('tabindex', '-1');
        }
        try {
            target.focus({ preventScroll: true });
        } catch {
            // Focus is a non-critical affordance; scrolling already completed.
        }
        window.setTimeout(() => {
            target.removeClass('ert-settings-section--revealed');
        }, 1600);
    }

    /** Scroll a section into view: 'missing' (not drawn yet), 'visible' (already in view) or 'scrolled'. */
    private scrollToSettingsSection(sectionKey: string, mode: 'check' | 'force' | 'jump'): 'missing' | 'visible' | 'scrolled' {
        const target = (this.dashboardEl ?? this.containerEl).querySelector<HTMLElement>(`[${ERT_DATA.SECTION}="${sectionKey}"]`);
        if (!target) return 'missing';
        if (this.publishHost?.contains(target)) {
            target.dispatchEvent(new CustomEvent('ert-publish-reveal', { bubbles: true }));
            target.closest('details')?.setAttribute('open', '');
            target.tabIndex = -1;
            target.focus({ preventScroll: true });
        }
        // Not yet drawn in an open Settings window: nothing to scroll to.
        if (!target.isShown()) return 'missing';
        if (sectionKey === 'planetary') this.expandCalendar?.();
        // Quick links start inside the open panel. Jump immediately, then let Tab continue from the section.
        if (mode === 'jump') target.scrollIntoView({ behavior: 'instant', block: 'start' });
        const host = mode === 'check' && this.findSettingsScrollHost(target);
        if (mode === 'jump' || (host && this.isSectionVisibleWithinHost(target, host))) {
            this.markSettingsSectionRevealed(target);
            return 'visible';
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return 'scrolled';
    }

    private publishHost?: HTMLElement;
    private publishScope?: Component;

    private renderPublishPanel(): void {
        const host = this.publishHost;
        if (!host) return;
        this.publishScope?.unload();
        const scope = new Component();
        scope.load();
        this.publishScope = scope;
        host.empty();
        this.renderGuarded(t('ui.settingsTab.guardPublish'), host, () => {
            renderPublishSection({
                app: this.app, plugin: this.plugin, containerEl: host, scope,
                rerender: () => { if (this.publishScope === scope) this.renderPublishPanel(); },
            });
        });
    }

    private renderAdvancedHero(containerEl: HTMLElement): void {
        this.renderSettingsHero(containerEl, {
            badgeLabel: t('ui.settingsTab.advancedBadge'),
            badgeIcon: 'pyramid',
            badgeVariant: ERT_CLASSES.BADGE_PILL_NEUTRAL,
            wikiHref: docsUrl('Settings-Advanced#configuration'),
            title: t('ui.settingsTab.advancedTitle'),
            subtitle: t('ui.settingsTab.advancedSubtitle'),
            kicker: t('ui.settingsTab.advancedKicker'),
            features: [
                { icon: 'monitor', text: t('ui.settingsTab.advancedFeatureDisplay') },
                { icon: 'folder-cog', text: t('ui.settingsTab.advancedFeatureLogs') },
                { icon: 'waypoints', text: t('ui.settingsTab.advancedFeatureMetadata') },
            ]
        });
    }

    private renderCoreQuickLinks(nav: HTMLElement, content: HTMLElement): void {
        const labels = new Map([
            ['general', t('ui.settingsTab.quickLinkBooks')],
            ['progress-status', t('timeline.modes.progress.name')],
            ['goals-sessions', t('ui.settingsTab.quickLinkSessions')],
            ['runtime', t('ui.timeLineView.subNavRuntime')],
            ['beats-story', t('ui.settingsTab.quickLinkBeats')],
            ['scene-properties', t('ui.settingsTab.quickLinkProperties')],
            ['chronologue', t('ui.settingsTab.quickLinkChronology')],
            ['pov', t('ui.settingsTab.quickLinkPov')],
            ['planetary', t('ui.settingsTab.quickLinkPlanetary')],
            ['backdrop', t('ui.settingsTab.quickLinkBackdrop')],
            ['colors-working-pattern', t('ui.settingsTab.quickLinkColors')],
            ['release-notes', t('ui.settingsTab.quickLinkReleaseNotes')],
        ]);

        // Follow the sections on this page. Resolve the key again on click because a book change replaces panels.
        content.querySelectorAll(`[${ERT_DATA.SECTION}]`).forEach(target => {
            const key = target.getAttribute(ERT_DATA.SECTION);
            if (!key) return;
            const text = labels.get(key);
            if (!text) return;
            const button = nav.createEl('button', { text, attr: { type: 'button' } });
            const icon = button.createSpan({ cls: 'ert-coreQuickLinks__icon', attr: { 'aria-hidden': 'true' } });
            setIcon(icon, 'corner-right-down');
            button.onclick = () => { this.scrollToSettingsSection(key, 'jump'); };
        });
    }

    private renderGuarded(label: string, containerEl: HTMLElement, render: () => void): boolean {
        try {
            render();
            return true;
        } catch (error) {
            console.error(`[Settings] Failed to render ${label}:`, error);
            const fallback = containerEl.createDiv({ cls: `${ERT_CLASSES.CARD} ${ERT_CLASSES.STACK}` });
            fallback.createDiv({ cls: ERT_CLASSES.SECTION_TITLE, text: t('ui.settingsTab.sectionUnavailable', { label }) });
            fallback.createDiv({
                cls: ERT_CLASSES.SECTION_DESC,
                text: t('ui.settingsTab.sectionUnavailableDesc')
            });
            return false;
        }
    }

    private renderDashboard(): void {
        const containerEl = this.dashboardEl ?? this.containerEl;
        this.disposeAsyncWork();
        containerEl.empty();
        containerEl.addClass('ert-ui', 'ert-settings-root', 'ert-scope--settings');
        containerEl.closest('.vertical-tab-content')?.classList.add('ert-settings-scroll-host');
        this._aiRelatedElements = [];
        this._aiTabActivationHandler = null;

        // Restore the last tab the user had open only when the caller did not
        // request a specific destination such as Core alerts.
        const hasExplicitTabRequest = this._hasExplicitTabRequest;
        if (!hasExplicitTabRequest && this.plugin.settings.lastSettingsTab) {
            this._activeTab = this.plugin.settings.lastSettingsTab;
        }
        this._hasExplicitTabRequest = false;

        // Auto-migrate: Clean up legacy advanced template if needed

        const tabBar = containerEl.createDiv({ cls: 'ert-settings-tab-bar' });
        const coreTab = tabBar.createDiv({ cls: 'ert-settings-tab' });
        const coreIcon = coreTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(coreIcon, 'settings');
        coreTab.createSpan({ text: t('ui.settingsTab.tabCore'), cls: 'ert-settings-tab-label' });

        const socialTab = tabBar.createDiv({ cls: 'ert-settings-tab' });
        const socialIcon = socialTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(socialIcon, 'radio');
        socialTab.createSpan({ text: t('ui.settingsTab.tabSocial'), cls: 'ert-settings-tab-label' });
        const communityTab = tabBar.createDiv({ cls: 'ert-settings-tab ert-settings-tab-community' });
        const communityIcon = communityTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(communityIcon, 'users');
        communityTab.createSpan({ text: t('ui.settingsTab.tabCommunity'), cls: 'ert-settings-tab-label' });
        const inquiryTab = tabBar.createDiv({ cls: 'ert-settings-tab' });
        const inquiryIcon = inquiryTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(inquiryIcon, 'ri-logo');
        inquiryTab.createSpan({ text: t('ui.settingsTab.tabInquiry'), cls: 'ert-settings-tab-label' });
        const publishingTab = tabBar.createDiv({ cls: 'ert-settings-tab ert-settings-tab-publishing' });
        const publishingIcon = publishingTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(publishingIcon, 'book-open-text');
        publishingTab.createSpan({ text: t('ui.settingsTab.tabPublishing'), cls: 'ert-settings-tab-label' });
        const aiTab = tabBar.createDiv({ cls: 'ert-settings-tab' });
        const aiIcon = aiTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(aiIcon, 'cpu');
        aiTab.createSpan({ text: t('ui.settingsTab.tabAi'), cls: 'ert-settings-tab-label' });
        const advancedTab = tabBar.createDiv({ cls: 'ert-settings-tab' });
        const advancedIcon = advancedTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(advancedIcon, 'pyramid');
        advancedTab.createSpan({ text: t('ui.settingsTab.tabAdvanced'), cls: 'ert-settings-tab-label' });
        const resourcesTab = tabBar.createDiv({ cls: 'ert-settings-tab' });
        const resourcesIcon = resourcesTab.createSpan({ cls: 'ert-settings-tab-icon' });
        setIcon(resourcesIcon, 'library');
        resourcesTab.createSpan({ text: t('ui.settingsTab.tabPro'), cls: 'ert-settings-tab-label' });

        const coreContent = containerEl.createDiv({ cls: 'ert-settings-tab-content ert-settings-core-content ert-scope--settings' });
        const socialContent = containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-social-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact',
            attr: { [ERT_DATA.SECTION]: 'social' }
        });
        const communityContent = containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-community-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact',
            attr: { [ERT_DATA.SECTION]: 'community' }
        });
        const inquiryContent = containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-inquiry-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact'
        });
        const publishingContent = containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-publishing-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact'
        });
        const aiContent = containerEl.createDiv({ cls: 'ert-settings-tab-content ert-settings-ai-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact' });
        const advancedContent = containerEl.createDiv({ cls: 'ert-settings-tab-content ert-settings-advanced-content ert-scope--settings' });
        const resourcesContent = containerEl.createDiv({ cls: 'ert-settings-tab-content ert-scope--settings', attr: { [ERT_DATA.SECTION]: 'resources' } });

        this._tabEls = {
            core: coreTab,
            social: socialTab,
            community: communityTab,
            inquiry: inquiryTab,
            publishing: publishingTab,
            ai: aiTab,
            advanced: advancedTab,
            resources: resourcesTab
        };
        this._tabContentEls = {
            core: coreContent,
            social: socialContent,
            community: communityContent,
            inquiry: inquiryContent,
            publishing: publishingContent,
            ai: aiContent,
            advanced: advancedContent,
            resources: resourcesContent
        };

        // Persist tab selection so Settings reopens on the user's last tab.
        // Saving via void-promise — failure to persist is non-fatal; the in-memory
        // _activeTab still drives the current view.
        const persistTab = (tab: typeof this._activeTab) => {
            // Clicking the tab already open starts no new check, and an
            // unchanged last tab is not saved again.
            const arriving = tab !== this._activeTab;
            this._activeTab = tab;
            if (this.plugin.settings.lastSettingsTab !== tab) {
                this.plugin.settings.lastSettingsTab = tab;
                void this.plugin.saveSettings();
            }
            this.updateRenderedTabState();
            if (tab === 'ai' && arriving) this._aiTabActivationHandler?.();
        };
        this.plugin.registerDomEvent(coreTab, 'click', () => persistTab('core'));
        this.plugin.registerDomEvent(socialTab, 'click', () => persistTab('social'));
        this.plugin.registerDomEvent(communityTab, 'click', () => persistTab('community'));
        this.plugin.registerDomEvent(inquiryTab, 'click', () => persistTab('inquiry'));
        this.plugin.registerDomEvent(publishingTab, 'click', () => persistTab('publishing'));
        this.plugin.registerDomEvent(aiTab, 'click', () => persistTab('ai'));
        this.plugin.registerDomEvent(advancedTab, 'click', () => persistTab('advanced'));
        this.plugin.registerDomEvent(resourcesTab, 'click', () => persistTab('resources'));
        this.updateRenderedTabState();

        // Core is drawn as an Instrument Panel: the dialogs' title bar, then
        // zones divided by hairlines (styles under .ert-settings-panel).
        coreContent.addClass('ert-settings-panel');
        const coreStack = coreContent.createDiv({ cls: ERT_CLASSES.STACK });
        const coreHeader = renderInstrumentHeader(coreStack, {
            title: t('ui.settingsTab.coreHeaderTitle'),
            subtitle: t('ui.settingsTab.coreTitle'),
            context: this.plugin.getActiveBookTitle(),
            wikiUrl: docsUrl('Settings-Core'),
            wikiLabel: t('ui.settingsTab.wikiAria'),
        });
        // The book name follows the active book (refreshActiveBookSections).
        this._coreHeaderContext = coreHeader.querySelector<HTMLElement>('.ert-modal-context');

        // Refactor alerts (shown at top when migrations are needed)
        const alertsRow = coreStack.createDiv({ attr: { [ERT_DATA.SECTION]: CORE_ALERTS_SECTION_KEY } });
        this.renderRefactorAlerts(alertsRow);

        let backdropSection: HTMLElement | null = null;
        let chronologueSection: HTMLElement | null = null;
        let generalSection: HTMLElement | null = null;
        let progressSection: HTMLElement | null = null;
        let goalsSessionsSection: HTMLElement | null = null;

        const quickLinks = coreStack.createEl('nav', { cls: 'ert-coreQuickLinks' });
        setAccessibleLabel(quickLinks, t('ui.settingsTab.quickLinksLabel'));

        const coreBody = coreStack.createDiv();
        const searchableContent = coreBody.createDiv({ cls: `ert-settings-searchable-content ${ERT_CLASSES.STACK}` });

        generalSection = searchableContent.createDiv({
            attr: { [ERT_DATA.SECTION]: 'general' }
        });
        const generalStack = generalSection.createDiv({ cls: ERT_CLASSES.STACK });
        this.renderGuarded(t('ui.settingsTab.guardGeneral'), generalStack, () => {
            renderGeneralSection({
                app: this.app,
                plugin: this.plugin,
                attachFolderSuggest: (text) => this.attachFolderSuggest(text),
                containerEl: generalStack,
                addAiRelatedElement: (el) => this._aiRelatedElements.push(el)
            });
        });

        progressSection = searchableContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'progress' } });
        const progressStack = progressSection.createDiv({ cls: ERT_CLASSES.STACK });

        const progressStatusSection = progressStack.createDiv({ attr: { [ERT_DATA.SECTION]: 'progress-status' } });
        const progressStatusStack = progressStatusSection.createDiv({ cls: ERT_CLASSES.STACK });
        this._progressStatusStack = progressStatusStack;
        const activeBookScope = this.resetActiveBookScope();
        this.renderProgressStatus(progressStatusStack, activeBookScope);

        goalsSessionsSection = searchableContent.createDiv({
            attr: { [ERT_DATA.SECTION]: 'goals-sessions' }
        });
        const goalsSessionsTarget = goalsSessionsSection;
        this.renderGuarded(t('ui.settingsTab.guardGoalsSessions'), goalsSessionsTarget, () => {
            renderGoalsSessionsSection({ plugin: this.plugin, containerEl: goalsSessionsTarget });
        });

        const runtimeSection = searchableContent.createDiv({
            cls: `${ERT_CLASSES.ROOT} ${ERT_CLASSES.STACK}`,
            attr: { [ERT_DATA.SECTION]: 'runtime' }
        });
        this.renderGuarded(t('ui.settingsTab.guardRuntime'), runtimeSection, () => {
            renderRuntimeSection({ app: this.app, plugin: this.plugin, containerEl: runtimeSection });
        });

        const beatsWrapper = searchableContent.createDiv();
        const backdropYamlTarget = createDiv();
        this._beatsWrapper = beatsWrapper;
        this._backdropYamlTarget = backdropYamlTarget;
        this.renderBeatProperties(beatsWrapper, activeBookScope);

        chronologueSection = searchableContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'chronologue' } });
        const chronologueTarget = chronologueSection;
        this.renderGuarded(t('ui.settingsTab.guardChronologue'), chronologueTarget, () => {
            renderChronologueSection({ app: this.app, plugin: this.plugin, containerEl: chronologueTarget });
        });

        const povSection = searchableContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'pov' } });
        this._narrationSection = povSection;
        this.renderNarration(povSection);

        const planetarySection = searchableContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'planetary' } });
        this.renderGuarded(t('ui.settingsTab.guardPlanetary'), planetarySection, () => {
            this.expandCalendar = renderPlanetaryTimeSection({
                app: this.app, plugin: this.plugin, containerEl: planetarySection,
                onChange: () => this.calendarListeners.forEach(listener => listener()),
            });
        });

        backdropSection = searchableContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'backdrop' } });
        const backdropTarget = backdropSection;
        this.renderGuarded(t('ui.settingsTab.guardBackdrop'), backdropTarget, () => {
            renderBackdropSection({ app: this.app, plugin: this.plugin, containerEl: backdropTarget });
            backdropTarget.appendChild(backdropYamlTarget);
        });

        const colorsWrapper = searchableContent.createDiv();
        this.renderGuarded(t('ui.settingsTab.guardColors'), colorsWrapper, () => {
            renderColorsSection(colorsWrapper, this.plugin);
        });

        const releaseNotesSection = searchableContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'release-notes' } });
        this.releaseNotesComponent?.unload();
        this.releaseNotesComponent = new Component();
        this.releaseNotesComponent.load();
        this.renderGuarded(t('ui.settingsTab.guardReleaseNotes'), releaseNotesSection, () => {
            void renderReleaseNotesSection({ plugin: this.plugin, containerEl: releaseNotesSection, component: this.releaseNotesComponent! });
        });

        this.renderCoreQuickLinks(quickLinks, searchableContent);

        this.renderGuarded(t('ui.settingsTab.guardSocial'), socialContent, () => {
            this._redrawSocialHeader = renderAuthorProgressSection({ app: this.app, plugin: this.plugin, containerEl: socialContent });
        });

        this.renderGuarded(t('ui.settingsTab.guardCommunity'), communityContent, () => {
            this._redrawCommunitySection = renderCommunityShareSection({
                app: this.app,
                plugin: this.plugin,
                containerEl: communityContent,
                openCoreBooks: () => {
                    if (this.plugin.settings.lastSettingsTab !== 'core') {
                        this.plugin.settings.lastSettingsTab = 'core';
                        void this.plugin.saveSettings();
                    }
                    this.revealSettingsSection('core', 'general', { force: true });
                },
            });
        });

        const inquiryStack = inquiryContent.createDiv({ cls: ERT_CLASSES.STACK });
        const inquiryBody = inquiryStack.createDiv({ cls: `ert-settings-searchable-content ${ERT_CLASSES.STACK}` });
        const inquirySection = inquiryBody.createDiv({
            cls: ERT_CLASSES.STACK,
            attr: { [ERT_DATA.SECTION]: 'inquiry' }
        });
        this.renderGuarded(t('ui.settingsTab.guardInquiry'), inquirySection, () => {
            this.inquiryPanel = renderInquirySection({
                app: this.app,
                plugin: this.plugin,
                containerEl: inquirySection,
                session: this.inquirySession
            });
        });

        if (this.inquiryTarget && this.inquiryPanel) {
            this.inquiryPanel.reveal(this.inquiryTarget);
            this.inquiryTarget = undefined;
        }

        const publishingStack = publishingContent.createDiv({ cls: ERT_CLASSES.STACK });
        this.publishHost = publishingStack.createDiv({ cls: 'ert-publish-panel' });
        this.renderPublishPanel();

        const aiSection = aiContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'ai' } });
        try {
            this._aiSectionLifecycle = renderAiSection({
                app: this.app,
                plugin: this.plugin,
                containerEl: aiSection,
                addAiRelatedElement: (el: HTMLElement) => this._aiRelatedElements.push(el),
                toggleAiSettingsVisibility: (show: boolean) => this.toggleAiSettingsVisibility(show),
                refreshProviderDimming: () => this.refreshProviderDimming(),
                scheduleKeyValidation: (p: 'anthropic' | 'google' | 'openai' | 'ollama') => { void this.scheduleKeyValidation(p); },
                setProviderSections: (sections) => { this._providerSections = sections; },
                setKeyInputRef: (provider, input) => {
                    if (provider === 'anthropic') this._anthropicKeyInput = input;
                    if (provider === 'google') this._googleKeyInput = input;
                    if (provider === 'openai') this._openaiKeyInput = input;
                },
                setOllamaConnectionInputs: ({ baseInput, modelInput }) => {
                    if (baseInput) this._ollamaBaseUrlInput = baseInput;
                    if (modelInput) this._ollamaModelIdInput = modelInput;
                },
                isAiTabActive: () => this._activeTab === 'ai',
                setAiTabActivationHandler: (handler) => { this._aiTabActivationHandler = handler; },
                localCheckMemory: this._localCheckMemory,
            });
        } catch (error) {
            console.error('[Settings] Failed to render AI tab content:', error);
            const fallback = aiSection.createDiv({ cls: `${ERT_CLASSES.CARD} ${ERT_CLASSES.STACK}` });
            fallback.createDiv({ cls: ERT_CLASSES.SECTION_TITLE, text: t('ui.settingsTab.aiUnavailableTitle') });
            fallback.createDiv({
                cls: ERT_CLASSES.SECTION_DESC,
                text: t('ui.settingsTab.aiUnavailableDesc')
            });
        }

        const advancedStack = advancedContent.createDiv({ cls: ERT_CLASSES.STACK });
        const advancedIntro = advancedStack.createDiv({ cls: ERT_CLASSES.STACK });
        this.renderAdvancedHero(advancedIntro);
        const advancedConfigurationSection = advancedStack.createDiv({ attr: { [ERT_DATA.SECTION]: 'configuration' } });
        this.renderGuarded(t('ui.settingsTab.guardAdvanced'), advancedConfigurationSection, () => {
            renderConfigurationSection({
                app: this.app,
                plugin: this.plugin,
                containerEl: advancedConfigurationSection
            });
        });

        const resourcesStack = resourcesContent.createDiv({ cls: ERT_CLASSES.STACK });
        this.renderGuarded(t('ui.settingsTab.guardBonusVaults'), resourcesStack, () => {
            renderBonusVaultsSection({
                app: this.app,
                plugin: this.plugin,
                containerEl: resourcesStack
            });
        });

        const resources = resourcesStack.createDiv({ cls: `${ERT_CLASSES.CARD} ${ERT_CLASSES.STACK}` });
        resources.createDiv({ cls: ERT_CLASSES.SECTION_TITLE, text: t('ui.settingsTab.resourcesHelp') });
        const resourceLinks = resources.createDiv({ cls: 'ert-resource-links' });
        [
            { label: t('ui.settingsTab.resourcesGettingStarted'), icon: 'compass', href: docsUrl('Getting-Started') },
            { label: t('ui.settingsTab.resourcesWiki'), icon: 'book-open', href: docsUrl() },
            { label: t('ui.settingsTab.resourcesVideos'), icon: 'circle-play', href: 'https://www.youtube.com/@RadialTimeline' }
        ].forEach(({ label, icon, href }) => {
            const link = resourceLinks.createEl('a', {
                cls: 'ert-resource-link', href, attr: { target: '_blank', rel: 'noopener noreferrer' }
            });
            const leadingIcon = link.createSpan({ cls: 'ert-resource-link__icon', attr: { 'aria-hidden': 'true' } });
            setIcon(leadingIcon, icon);
            link.createSpan({ cls: 'ert-resource-link__label', text: label });
            const externalIcon = link.createSpan({ cls: 'ert-resource-link__external', attr: { 'aria-hidden': 'true' } });
            setIcon(externalIcon, 'external-link');
        });

        this.applyElementBlockLayout(containerEl);
    }

}
