import { setAccessibleLabel } from '../utils/domTooltip';
import { App, ButtonComponent, Component, type Modal, PluginSettingTab, SettingPage, setIcon, TextComponent, type SettingDefinitionItem } from 'obsidian';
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
import { renderConfigurationSection, type AdvancedSectionLifecycle } from './sections/ConfigurationSection';
import { renderAiSection, type AiSectionLifecycle } from './sections/AiSection';
import { createLocalCheckMemory, type LocalCheckMemory } from './sections/AiLocalLlmValidation';
import { renderReleaseNotesSection } from './sections/ReleaseNotesSection';
import { renderPovSection } from './sections/PovSection';
import { renderPlanetaryTimeSection } from './sections/PlanetaryTimeSection';

import { renderRuntimeSection } from './sections/RuntimeSection';
import { renderGoalsSessionsSection } from './sections/GoalsSessionsSection';
import { renderBonusVaultsSection } from './sections/BonusVaultsSection';
import { renderResourceLinks } from './sections/ResourceLinksSection';
import { renderPublishSection } from './sections/PublishSection';
import { forgetDescriptionCursors } from './sections/publish/publicName';
import { TOOL_PATHS_SECTION } from '../utils/publishingProgress';
import { FolderSuggest } from './FolderSuggest';
import { t } from '../i18n';
import { ERT_CLASSES, ERT_DATA } from '../ui/classes';
import { renderCoreNotifications } from './coreNotifications';
import { getCredential } from '../ai/credentials/credentials';
import type { AIProviderId } from '../ai/types';
import { getCanonicalAiSettings } from '../ai/runtime/runtimeSelection';
import { getLocalLlmBackend } from '../ai/localLlm/backends';
import { getLocalLlmSettings } from '../ai/localLlm/settings';
import { COMMUNITY_PRIVATE_SCENES_SECTION_KEY, CORE_ALERTS_SECTION_KEY, type RadialTimelineSettingsTabId } from './settingsAnchors';
import { hasDesktopFeatures } from '../platform/nodeModules';

/** Tabs whose features need a Mac or PC: not drawn on iPad or iPhone. */
function isDesktopOnlyTab(tab: RadialTimelineSettingsTabId): boolean {
    return tab === 'inquiry' || tab === 'publishing' || tab === 'ai';
}
import { docsUrl } from '../utils/docsUrl';
import { renderInstrumentHeader } from '../ui/ErtModal';
import { redrawAfterTyping } from './redrawAfterTyping';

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
            { name: t('settings.ai.modelTests.title'), tab: 'ai', section: 'ai' },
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
            { name: t('ui.settingsTab.search.statusLooks'), tab: 'core', section: 'colors-status' },
            { name: t('ui.settingsTab.search.publishingColors'), tab: 'core', section: 'colors-publish' },
            { name: t('ui.settingsTab.search.sceneTime'), tab: 'core', section: 'chronologue' },
            { name: t('ui.settingsTab.search.pov'), tab: 'core', section: 'pov' },
            { name: t('ui.settingsTab.search.bookSelection'), tab: 'core', section: 'general' },
            { name: t('markers.folder'), tab: 'advanced', section: 'marker-folder' },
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
            { type: 'group', cls: 'ert-settings-search-index', items: destinations.filter(({ tab }) => hasDesktopFeatures() || !isDesktopOnlyTab(tab)).map(({ name, tab, section }) => ({
                type: 'page' as const, name, page: () => this.searchPage(tab, section),
            })) },
        ];
    }

    private searchPage(tab: RadialTimelineSettingsTabId, section: string): SettingPage {
        const page = {};
        const render = (container: HTMLElement): void => {
            this.dashboardEl = container;
            this.setActiveTab(tab);
            this.renderDashboard();
            this.revealSettingsSection(tab, section, { force: true });
            this._requestOwner = page;
        };
        const dispose = (): void => {
            // Each display of this page asks for its tab and section again. A
            // request made after it (the export dialog's, before it opens
            // Settings) is not this page's to end.
            if (this._requestOwner === page) {
                this._requestOwner = null;
                this._hasExplicitTabRequest = false;
                this.endSectionReveal();
            }
            this.disposeAsyncWork();
            this.inquirySession = { drafts: new Map() };
            this.dashboardEl = null;
        };
        return new class extends SettingPage {
            display(): void { render(this.containerEl); }
            hide(): void { dispose(); }
        }();
    }
    /** The active book and its folder when the panels below were last drawn. */
    private _sectionsBook?: string;
    private activeBookKey(): string {
        const { activeBookId, books } = this.plugin.settings;
        return JSON.stringify([activeBookId, books?.find(book => book.id === activeBookId)?.sourceFolder]);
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
        if (this.publishHost) this._openPublishTab = this.publishHost.dataset.workspace;
        this.publishHost = undefined;
        this.disposeAiSection();
        this._aiTabActivationHandler = null;
        this.inquiryPanel?.dispose();
        this.inquiryPanel = undefined;
        this._redrawSocialHeader = undefined;
        this._redrawCommunitySection = undefined;
        this._refreshBookCards = undefined;
        this._redrawRingColors = undefined;
        this._colorsSection = undefined;
        this._advancedSectionLifecycle?.dispose();
        this._advancedSectionLifecycle = undefined;
        this._advancedBookStale = false;
        this._socialColorsStale = false;
        this.expandCalendar = undefined;
        this.refreshNotifications = undefined;
        this.sceneEditor = undefined;
    }

    hide(): void {
        // Obsidian also hides the tab to draw it again (openTabById after
        // open). Only a hide with no draw after it closes Settings: then the
        // requested tab and section end, and the next open shows the last tab.
        this._settingsShown = false;
        window.setTimeout(() => {
            if (this._settingsShown) return;
            this._hasExplicitTabRequest = false;
            this._openPublishTab = undefined;
            this.endSectionReveal();
        }, 0);
        this.disposeAsyncWork();
        // Unloading Publish saved the Description; its cursor is for a redraw, not the next visit.
        forgetDescriptionCursors();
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

    private _pendingSectionRevealTimer: number | null = null;
    /**
     * A section another view asked for (Export tools from the export dialog).
     * It lasts until the author acts or Settings closes, so a redraw shows it again.
     */
    private _revealRequest: { sectionKey: string; force: boolean; listeners: Component; watched: Set<Document> } | null = null;
    private _sectionRevealRun = 0;
    /** Settings is drawn; false from hide() until the next draw. */
    private _settingsShown = false;
    /** The search page that made the current tab request; null when another caller made it. */
    private _requestOwner: object | null = null;
    /** The scroll pane's height at the reveal's last check; null before the first. */
    private _revealHostHeight: number | null = null;
    private _tabEls: Partial<Record<RadialTimelineSettingsTabId, HTMLElement>> = {};
    private _tabContentEls: Partial<Record<RadialTimelineSettingsTabId, HTMLElement>> = {};
    private _progressStatusStack?: HTMLElement;
    private _beatsWrapper?: HTMLElement;
    private sceneEditor?: ReturnType<typeof renderBeatPropertiesSection>;
    private refreshNotifications?: () => void;
    private _backdropYamlTarget?: HTMLElement;
    /** Narration names the active book's narration, so it redraws with the active book. */
    private _narrationSection?: HTMLElement;
    /** Pattern, stage and ring colors; the ring colors are the active book's. */
    private _redrawRingColors?: () => void;
    private _colorsSection?: HTMLElement;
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
    /** Show a book that joined, left or moved in Book Manager from outside its cards. */
    private _refreshBookCards?: () => void;
    private _advancedSectionLifecycle?: AdvancedSectionLifecycle;
    /** The active book changed while Advanced was hidden: refresh it when it is shown. */
    private _advancedBookStale = false;

    /** A color or pattern changed while Social was hidden: its report preview redraws when it is shown. */
    private _socialColorsStale = false;

    /** Called after each color or pattern change, which can come many times while the author drags in a color picker. */
    public colorsChanged(): void {
        this._socialColorsStale = true;
    }

    private refreshSocialIfStale(): void {
        if (!this._socialColorsStale) return;
        this._socialColorsStale = false;
        this._redrawSocialHeader?.();
    }

    private refreshAdvancedIfStale(): void {
        if (!this._advancedBookStale) return;
        this._advancedBookStale = false;
        this._advancedSectionLifecycle?.refreshActiveBook();
    }

    /**
     * Obsidian calls this to list the settings, and again each time data.json changes. It can take this computer's own
     * save for another computer's change: it may look at the file before the save is marked as ours. Drawing the open
     * page again would then take the field, and the next letters, from an author who is typing. So an open page is
     * left as it is. A change that did come from another computer draws it through `redrawIfOpen`.
     */
    override update(): void {
        if (this.dashboardEl?.isConnected) return;
        super.update();
    }

    /** Settings changed while this window is open (another computer's, through Sync): draw it again on the same tab. */
    public redrawIfOpen(): void {
        if (!this.dashboardEl?.isConnected) return;
        this._hasExplicitTabRequest = true;
        this.renderDashboard();
    }

    /** Public method to set active tab before/after opening settings */
    public setActiveTab(tab: RadialTimelineSettingsTabId): void {
        this._activeTab = !hasDesktopFeatures() && isDesktopOnlyTab(tab) ? 'core' : tab;
        this._hasExplicitTabRequest = true;
        this._requestOwner = null;
        this.updateRenderedTabState();
        if (tab === 'ai') this._aiTabActivationHandler?.();
        if (tab === 'advanced') this.refreshAdvancedIfStale();
        if (tab === 'social') this.refreshSocialIfStale();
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
        // A panel the author is typing in waits until they leave the field, or the redraw would take it and their next
        // letters. When the active book or its folder changes no panel waits: its fields would write to the wrong notes.
        const book = this.activeBookKey();
        const sameBook = book === this._sectionsBook;
        this._sectionsBook = book;
        const draw = (panels: readonly (HTMLElement | null | undefined)[], redraw: () => void): void => {
            const drawn = panels.filter((panel): panel is HTMLElement => Boolean(panel?.isConnected));
            if (sameBook && drawn.length) redrawAfterTyping(drawn, redraw);
            else redraw();
        };
        if (this._coreHeaderContext?.isConnected) {
            this._coreHeaderContext.setText(this.plugin.getActiveBookTitle());
        }
        if (this.dashboardEl?.isConnected) this._refreshBookCards?.();
        if (this.publishHost?.isConnected) draw([this.publishHost], () => this.renderPublishPanel());
        // Social's title bar, Community's active book, and Advanced's chapter/renumber state follow the active book too.
        draw([this._tabContentEls.social], () => this._redrawSocialHeader?.());
        if (this.dashboardEl?.isConnected) draw([this._tabContentEls.community], () => this._redrawCommunitySection?.());
        // Advanced scans the book twice; while its tab is hidden, wait until it is shown.
        if (this.dashboardEl?.isConnected && this._advancedSectionLifecycle) {
            if (this._activeTab === 'advanced') this._advancedSectionLifecycle.refreshActiveBook();
            else this._advancedBookStale = true;
        }
        this.inquiryPanel?.refresh();
        // AI's title bar and "What gets sent to the AI" name the active book.
        this._aiSectionLifecycle?.refreshActiveBook();
        const narrationSection = this._narrationSection;
        if (narrationSection?.isConnected) {
            narrationSection.empty();
            this.renderNarration(narrationSection);
        }
        if (this.dashboardEl?.isConnected) draw([this._colorsSection], () => this._redrawRingColors?.());
        const progressStack = this._progressStatusStack;
        const beatsWrapper = this._beatsWrapper;
        if (!progressStack?.isConnected || !beatsWrapper?.isConnected) return;
        draw([progressStack, beatsWrapper, this._backdropYamlTarget], () => {
            const scope = this.resetActiveBookScope();
            progressStack.empty();
            this.renderProgressStatus(progressStack, scope);
            beatsWrapper.empty();
            // The beats panel also renders the Backdrop properties editor here.
            this._backdropYamlTarget?.empty();
            this.renderBeatProperties(beatsWrapper, scope);
        });
    }

    private renderColors(containerEl: HTMLElement): void {
        this.renderGuarded(t('ui.settingsTab.guardColors'), containerEl, () => {
            this._redrawRingColors = renderColorsSection(containerEl, this.plugin);
            this._colorsSection = containerEl;
        });
    }

    private renderNarration(containerEl: HTMLElement): void {
        this.renderGuarded(t('ui.settingsTab.guardPov'), containerEl, () => {
            renderPovSection({ plugin: this.plugin, containerEl });
        });
    }

    private renderProgressStatus(containerEl: HTMLElement, scope: Component): void {
        this.renderGuarded(t('ui.settingsTab.guardProgress'), containerEl, () => {
            renderProgressSection({ scope, plugin: this.plugin, containerEl });
        });
    }

    private renderBeatProperties(containerEl: HTMLElement, scope: Component): void {
        this.renderGuarded(t('ui.settingsTab.guardStoryProperties'), containerEl, () => {
            this.sceneEditor = renderBeatPropertiesSection({
                onMigrationComplete: () => this.refreshNotifications?.(),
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
        // Paths is a fold inside Export tools: the way back goes at the top of Export tools.
        const rowHost = section === TOOL_PATHS_SECTION ? target.parentElement : target;
        if (!rowHost) return false;
        dialog.close();
        this.revealSettingsSection(tab, section, { force: true });
        const row = rowHost.createDiv({ cls: 'ert-row' });
        rowHost.prepend(row);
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
        this.setActiveTab(tab);
        this.endSectionReveal();
        // The tab is not on this device (iPad, iPhone): Core opens, and there is no section to go to.
        if (this._activeTab !== tab) return;
        if (tab === 'community' && sectionKey === COMMUNITY_PRIVATE_SCENES_SECTION_KEY) {
            setSelectedCommunityWorkspace('send', this._tabContentEls.community ?? this.dashboardEl ?? undefined);
            this._redrawCommunitySection?.();
        }
        const listeners = new Component();
        listeners.load();
        this._revealRequest = { sectionKey, force: Boolean(options.force), listeners, watched: new Set() };
        this.runSectionReveal();
    }

    /**
     * Scroll to the requested section, then check, until it is in view, for at
     * most about two seconds. Settings may still be opening (in its own window
     * since Obsidian 1.15), and Obsidian draws it twice on open: each draw
     * runs this again, so the request outlives the first draw.
     */
    private runSectionReveal(): void {
        const request = this._revealRequest;
        if (!request) return;
        this.stopRevealRetries();
        const run = ++this._sectionRevealRun;
        this._revealHostHeight = null;
        window.requestAnimationFrame(() => {
            let attempts = 0;
            const attempt = (): void => {
                this._pendingSectionRevealTimer = null;
                if (run !== this._sectionRevealRun) return;
                // Once the author clicks, types or scrolls, the page is theirs: the request ends.
                const doc = (this.dashboardEl ?? this.containerEl).ownerDocument;
                if (doc && !request.watched.has(doc)) {
                    request.watched.add(doc);
                    for (const type of ['pointerdown', 'keydown', 'wheel'] as const) {
                        request.listeners.registerDomEvent(doc, type, () => this.endSectionReveal(), { capture: true });
                    }
                }
                const state = this.scrollToSettingsSection(request.sectionKey, attempts === 0 && request.force ? 'force' : 'check');
                attempts += 1;
                if (state !== 'visible' && attempts < 12) {
                    this._pendingSectionRevealTimer = window.setTimeout(attempt, 180);
                }
            };
            attempt();
        });
    }

    private stopRevealRetries(): void {
        this._sectionRevealRun += 1;
        if (this._pendingSectionRevealTimer !== null) window.clearTimeout(this._pendingSectionRevealTimer);
        this._pendingSectionRevealTimer = null;
    }

    /** End the section request: its retries, its redraw re-runs and its listeners. The plugin's unload calls it too. */
    public endSectionReveal(): void {
        this.stopRevealRetries();
        this._revealRequest?.listeners.unload();
        this._revealRequest = null;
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
        // In a narrow window the tab bar scrolls sideways: keep the open tab in view.
        const active = this._tabEls[this._activeTab];
        const bar = active?.parentElement;
        if (active && bar && bar.scrollWidth > bar.clientWidth) {
            const tabBox = active.getBoundingClientRect();
            const barBox = bar.getBoundingClientRect();
            if (tabBox.left < barBox.left) bar.scrollLeft -= barBox.left - tabBox.left;
            else if (tabBox.right > barBox.right) bar.scrollLeft += tabBox.right - barBox.right;
        }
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
            // Keep a control the section already focused (Publish → Export tools focuses Auto locate).
            if (!target.contains(target.ownerDocument.activeElement)) target.focus({ preventScroll: true });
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
            if (!target.contains(target.ownerDocument.activeElement)) target.focus({ preventScroll: true });
        }
        // Not yet drawn in an open Settings window: nothing to scroll to.
        if (!target.isShown()) return 'missing';
        if (sectionKey === 'planetary') this.expandCalendar?.();
        // Quick links start inside the open panel. Jump immediately, then let Tab continue from the section.
        if (mode === 'jump') target.scrollIntoView({ behavior: 'instant', block: 'start' });
        const host = mode === 'check' ? this.findSettingsScrollHost(target) : null;
        // Publish focused a control in the section (Export tools → Auto locate):
        // that control must show whole. A control taller than the pane, or not
        // drawn, can't, so the section's top is what counts.
        const focused = host && this.publishHost?.contains(target) ? target.ownerDocument.activeElement : null;
        if (host && focused && focused !== target && target.contains(focused)) {
            const hostRect = host.getBoundingClientRect();
            const box = focused.getBoundingClientRect();
            if (box.height > 0 && box.height <= hostRect.height) {
                // A first Settings open may still be sizing its window: trust
                // the check only once the pane's height matches the last one.
                const settled = this._revealHostHeight === host.clientHeight;
                this._revealHostHeight = host.clientHeight;
                if (settled && box.top >= hostRect.top && box.bottom <= hostRect.bottom) {
                    this.markSettingsSectionRevealed(target);
                    return 'visible';
                }
                focused.scrollIntoView({ block: 'nearest' });
                return 'scrolled';
            }
        }
        if (mode === 'jump' || (host && this.isSectionVisibleWithinHost(target, host))) {
            this.markSettingsSectionRevealed(target);
            return 'visible';
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return 'scrolled';
    }

    private publishHost?: HTMLElement;
    /** Publish's open tab, kept while Obsidian draws Settings again; forgotten when Settings closes (see hide). */
    private _openPublishTab?: string;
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
            ['colors-status', t('ui.settingsTab.quickLinkColors')],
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
        this._sectionsBook = this.activeBookKey();
        this.disposeAsyncWork();
        containerEl.empty();
        containerEl.addClass('ert-ui', 'ert-settings-root', 'ert-scope--settings');
        containerEl.closest('.vertical-tab-content')?.classList.add('ert-settings-scroll-host');
        this._aiRelatedElements = [];
        this._aiTabActivationHandler = null;

        // Restore the last tab the user had open only when the caller did not
        // request a specific destination such as Core alerts. The request
        // holds until Settings closes (see hide), because Obsidian draws
        // Settings twice on open and the second draw must keep it.
        if (!this._hasExplicitTabRequest && this.plugin.settings.lastSettingsTab) {
            this._activeTab = this.plugin.settings.lastSettingsTab;
        }
        // Inquiry, Publish and AI need a Mac or PC: on iPad and iPhone their
        // tabs are not drawn, and a last tab saved on the desktop opens Core.
        const desktop = hasDesktopFeatures();
        if (!desktop && isDesktopOnlyTab(this._activeTab)) this._activeTab = 'core';
        this._settingsShown = true;
        this.runSectionReveal();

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
        const makeDesktopTab = (cls: string, icon: string, label: string): HTMLElement | null => {
            if (!desktop) return null;
            const tab = tabBar.createDiv({ cls });
            setIcon(tab.createSpan({ cls: 'ert-settings-tab-icon' }), icon);
            tab.createSpan({ text: label, cls: 'ert-settings-tab-label' });
            return tab;
        };
        const inquiryTab = makeDesktopTab('ert-settings-tab', 'ri-logo', t('ui.settingsTab.tabInquiry'));
        const publishingTab = makeDesktopTab('ert-settings-tab ert-settings-tab-publishing', 'book-open-text', t('ui.settingsTab.tabPublishing'));
        const aiTab = makeDesktopTab('ert-settings-tab', 'cpu', t('ui.settingsTab.tabAi'));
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
        const inquiryContent = desktop ? containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-inquiry-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact'
        }) : null;
        const publishingContent = desktop ? containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-publishing-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact'
        }) : null;
        const aiContent = desktop ? containerEl.createDiv({ cls: 'ert-settings-tab-content ert-settings-ai-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact' }) : null;
        const advancedContent = containerEl.createDiv({
            cls: 'ert-settings-tab-content ert-settings-advanced-content ert-settings-panel ert-ui ert-scope--settings ert-density--compact'
        });
        const resourcesContent = containerEl.createDiv({ cls: 'ert-settings-tab-content ert-settings-panel ert-scope--settings', attr: { [ERT_DATA.SECTION]: 'resources' } });

        this._tabEls = {
            core: coreTab,
            social: socialTab,
            community: communityTab,
            ...(inquiryTab ? { inquiry: inquiryTab } : {}),
            ...(publishingTab ? { publishing: publishingTab } : {}),
            ...(aiTab ? { ai: aiTab } : {}),
            advanced: advancedTab,
            resources: resourcesTab
        };
        this._tabContentEls = {
            core: coreContent,
            social: socialContent,
            community: communityContent,
            ...(inquiryContent ? { inquiry: inquiryContent } : {}),
            ...(publishingContent ? { publishing: publishingContent } : {}),
            ...(aiContent ? { ai: aiContent } : {}),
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
            if (tab === 'advanced') this.refreshAdvancedIfStale();
            if (tab === 'social') this.refreshSocialIfStale();
        };
        this.plugin.registerDomEvent(coreTab, 'click', () => persistTab('core'));
        this.plugin.registerDomEvent(socialTab, 'click', () => persistTab('social'));
        this.plugin.registerDomEvent(communityTab, 'click', () => persistTab('community'));
        if (inquiryTab) this.plugin.registerDomEvent(inquiryTab, 'click', () => persistTab('inquiry'));
        if (publishingTab) this.plugin.registerDomEvent(publishingTab, 'click', () => persistTab('publishing'));
        if (aiTab) this.plugin.registerDomEvent(aiTab, 'click', () => persistTab('ai'));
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

        const alertsRow = coreStack.createDiv({ attr: { [ERT_DATA.SECTION]: CORE_ALERTS_SECTION_KEY } });
        this.refreshNotifications = renderCoreNotifications(alertsRow, this.plugin, {
            viewTemplate: () => { void this.sceneEditor?.revealMigration(); },
            refreshTemplate: () => this.sceneEditor?.refresh(),
        });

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
            this._refreshBookCards = renderGeneralSection({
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

        this.renderColors(searchableContent.createDiv());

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

        if (inquiryContent && publishingContent && aiContent) this.renderDesktopOnlyTabs(inquiryContent, publishingContent, aiContent);

        const advancedConfigurationSection = advancedContent.createDiv({ attr: { [ERT_DATA.SECTION]: 'configuration' } });
        this.renderGuarded(t('ui.settingsTab.guardAdvanced'), advancedConfigurationSection, () => {
            this._advancedSectionLifecycle = renderConfigurationSection({
                app: this.app,
                plugin: this.plugin,
                containerEl: advancedConfigurationSection
            });
        });

        this.renderResourcesPage(resourcesContent);

        this.applyElementBlockLayout(containerEl);
    }

    /** Inquiry, Publish and AI: drawn only on a Mac or PC. */
    private renderDesktopOnlyTabs(inquiryContent: HTMLElement, publishingContent: HTMLElement, aiContent: HTMLElement): void {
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
        if (this._openPublishTab) this.publishHost.dataset.workspace = this._openPublishTab;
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
    }

    /** Settings → Resources: the header, the Learn more links, then the story vault rows. */
    private renderResourcesPage(resourcesContent: HTMLElement): void {
        const resourcesStack = resourcesContent.createDiv({ cls: ERT_CLASSES.STACK });
        renderInstrumentHeader(resourcesStack, {
            title: t('ui.settingsTab.resourcesTitle'),
            context: t('ui.bonusVaultsSection.freeDemosBadge'),
            wikiUrl: docsUrl('Resources'),
            wikiLabel: t('ui.settingsTab.wikiAria'),
        });
        renderResourceLinks(resourcesStack);
        this.renderGuarded(t('ui.settingsTab.guardBonusVaults'), resourcesStack, () => {
            renderBonusVaultsSection(resourcesStack, this.plugin);
        });
    }

}
