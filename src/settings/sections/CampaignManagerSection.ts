import { setAccessibleLabel, setTooltip, withAccessibleLabel } from '../../utils/domTooltip';
/**
 * Reports workbench for the Social settings tab.
 *
 * Reports (Default and campaigns) sit along a Core-style horizontal underline
 * tab strip with one inline "+ Add campaign" preset bar. The active report
 * displays a compact sticky live SVG preview paired with segmented sub-tabs
 * (1. Delivery & schedule, 2. Style, 3. Teaser reveal). Publishing and file
 * handoff live in AuthorProgressModal ("Open publisher…").
 */

import { App, Setting, setIcon, ButtonComponent, Notice, DropdownComponent } from 'obsidian';
import { NamePromptModal } from '../../ui/NamePromptModal';
import { AuthorProgressModal } from '../../modals/AuthorProgressModal';
import type RadialTimelinePlugin from '../../main';
import type {
    AprExportFormat,
    AprExportQuality,
    AuthorProgressCampaign,
    AuthorProgressFrequency,
    TeaserPreset,
    TeaserRevealLevel
} from '../../types/settings';
import { AprProgressService } from '../../services/apr/AprProgressService';
import { AprStyleService } from '../../services/apr/AprStyleService';
import { getTeaserThresholds, getTeaserRevealLevel, teaserLevelToRevealOptions, TEASER_LEVEL_INFO } from '../../renderer/apr/AprConstants';
import { createAprSVG } from '../../renderer/apr/AprRenderer';
import { DEFAULT_REPORT_ID } from '../../utils/aprPaths';
import { missingReportBook, resolveBookTitle } from '../../renderer/apr/aprHelpers';
import type { TimelineItem } from '../../types/timeline';
import { DEFAULT_STYLE_ID, buildNewCampaign } from '../../authorProgress/authorProgressConfig';
import { aprReportLabel, aprStyleLabel } from '../../authorProgress/aprLabels';

import { ERT_CLASSES } from '../../ui/classes';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { mountSvgPreview } from '../../utils/svgDom';
import { getActiveBook } from '../../utils/books';
import { bookSetup } from '../../utils/bookSetup';
import { AuthorProgressService } from '../../services/AuthorProgressService';
import { aprOutputFingerprint } from '../../services/authorProgress/AuthorProgressRenderService';
import { aprDelivery } from '../../authorProgress/aprDelivery';
import { canShareAprToCommunity, normalizeCommunityShareSettings } from '../../communityShare/communityShareSettings';
import { findCommunityBookConflict, moveCommunitySending, resolveCampaignBookId } from '../../authorProgress/campaignCommunityBinding';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import { renderAprStyleDesigner } from './authorProgress/AprStyleDesigner';
import { t } from '../../i18n';

export interface CampaignManagerProps {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    /** Called after each redraw of the workbench, so the header and flow meter stay in sync. */
    onRedraw?: () => void;
}

type ReportSubtab = 'delivery' | 'style' | 'teaser';

interface ReportWorkbenchContext {
    app: App;
    plugin: RadialTimelinePlugin;
    service: AuthorProgressService;
    styleService: AprStyleService;
    rerender: (opts?: { focusActiveTab?: boolean }) => void;
    onRedraw?: () => void;
    updateActiveTabIcon: () => void;
}

/** Selected report tab, preserved across settings redraws within the session. */
let selectedReportId: string = DEFAULT_REPORT_ID;
let activeSubtab: ReportSubtab = 'delivery';
let presetBarOpen = false;

export function setSelectedSocialReportId(reportId: string): void {
    selectedReportId = reportId;
    presetBarOpen = false;
}

export function getSelectedSocialReport(plugin: RadialTimelinePlugin): AuthorProgressCampaign | undefined {
    const campaigns = plugin.settings.authorProgress?.campaigns ?? []; // SAFE: before Social settings initialize, there are no reports yet
    return campaigns.find(c => c.id === selectedReportId)
        ?? campaigns.find(c => c.id === DEFAULT_REPORT_ID)
        ?? campaigns[0];
}

const CAMPAIGN_TEMPLATES = [
    { name: 'Kickstarter', icon: 'rocket', days: 7 },
    { name: 'Patreon', icon: 'heart', days: 14 },
    { name: 'Newsletter', icon: 'mail', days: 14 },
    { name: 'Website', icon: 'globe', days: 30 },
];

const VIEW_MODES: TeaserRevealLevel[] = ['full', 'colors', 'scenes', 'ring'];

function getDaysSince(date?: string): number | null {
    if (!date) return null;
    const time = new Date(date).getTime();
    if (!Number.isFinite(time)) return null;
    return Math.floor((Date.now() - time) / (1000 * 60 * 60 * 24));
}

function getNextUpdateLabel(campaign: AuthorProgressCampaign): string {
    if (!campaign.isActive) return t('ui.campaignManagerSection.statusPaused');
    if (!campaign.lastPublishedDate?.trim()) return t('ui.campaignManagerSection.unpublished');

    const daysSince = getDaysSince(campaign.lastPublishedDate) ?? 0; // SAFE: an unreadable date counts as published today, so no reminder fires on bad data
    if (campaign.updateFrequency === 'manual') {
        if (campaign.refreshThresholdDays <= 0) return t('ui.campaignManagerSection.manualNoReminder');
        const remaining = Math.max(0, campaign.refreshThresholdDays - daysSince);
        return remaining === 0 ? t('ui.campaignManagerSection.reminderDue') : t('ui.campaignManagerSection.reminderIn', { days: remaining });
    }

    const intervalDays = campaign.updateFrequency === 'daily' ? 1 : campaign.updateFrequency === 'weekly' ? 7 : 30;
    const remaining = Math.max(0, intervalDays - daysSince);
    return remaining === 0 ? t('ui.campaignManagerSection.autoUpdateDue') : t('ui.campaignManagerSection.autoUpdateIn', { days: remaining });
}

function parseValidTimestamp(raw?: string): number | null {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    const ms = new Date(trimmed).getTime();
    return Number.isFinite(ms) ? ms : null;
}

function formatShortSpec(plugin: RadialTimelinePlugin, campaign: AuthorProgressCampaign): string {
    const format = campaign.exportFormat.toUpperCase();
    const res = campaign.aprExportQuality === 'print'
        ? '4800px'
        : campaign.aprExportQuality === 'ultra'
            ? '2400px'
            : '1200px';
    const formatSpec = `${format} ${res}`;
    const freqLabel = campaign.updateFrequency === 'daily'
        ? t('settings.authorProgress.publishing.frequencyDaily')
        : campaign.updateFrequency === 'weekly'
            ? t('settings.authorProgress.publishing.frequencyWeekly')
            : campaign.updateFrequency === 'monthly'
                ? t('settings.authorProgress.publishing.frequencyMonthly')
                : t('ui.campaignManagerSection.frequencyManual');
    const pubMs = parseValidTimestamp(campaign.lastPublishedDate);
    const lastPub = pubMs !== null
        ? t('ui.campaignManagerSection.updatedOn', { date: new Date(pubMs).toLocaleDateString() })
        : t('ui.campaignManagerSection.neverPublished');
    const parts = [lastPub, formatSpec, freqLabel];
    if (campaign.sendToCommunity) {
        parts.push(aprDelivery(plugin.settings, campaign).kind === 'community'
            ? t('ui.campaignManagerSection.heroSpecCommunity') : t('ui.authorProgressModal.communityUnavailable'));
    }
    return parts.join(' · ');
}

export function renderCampaignManagerSection({ app, plugin, containerEl, onRedraw }: CampaignManagerProps): () => void {
    const styleService = new AprStyleService(plugin);
    const authorProgress = styleService.ensureAuthorProgressSettings();
    const service = new AuthorProgressService(plugin, app);

    const zone = containerEl.createDiv({ cls: `ert-apr-zone ert-campaign-card ${ERT_CLASSES.STACK}` });
    const headerRow = zone.createDiv({ cls: ERT_CLASSES.PANEL_HEADER });
    new Setting(headerRow)
        .setName(t('ui.aprReports.title'))
        .setDesc(t('ui.aprReports.desc'))
        .setHeading();

    const stripHost = zone.createDiv({ cls: 'ert-apr-stripHost' });
    const presetBarHost = zone.createDiv({ cls: 'ert-apr-presetHost' });
    const workbenchHost = zone.createDiv({ cls: `ert-apr-workbench ${ERT_CLASSES.STACK}` });

    const nameTaken = (name: string): boolean =>
        authorProgress.campaigns.some(c => c.name.toLowerCase() === name.toLowerCase());

    const addCampaign = async (name: string, reminderDays: number): Promise<void> => {
        const campaign = buildNewCampaign(name, reminderDays);
        authorProgress.campaigns.push(campaign);
        selectedReportId = campaign.id;
        presetBarOpen = false;
        activeSubtab = 'delivery';
        await plugin.saveSettings();
        new Notice(t('ui.campaignManagerSection.createdNotice', { name }));
        rerender();
    };

    const openCustomCampaignPrompt = (): void => {
        new NamePromptModal(app, {
            badge: t('ui.campaignManagerSection.newBadge'),
            placeholder: t('ui.campaignManagerSection.campaignNamePlaceholder'),
            emptyNotice: t('ui.campaignManagerSection.emptyNameNotice'),
            title: t('ui.campaignManagerSection.newCampaignTitle'),
            subtitle: t('ui.campaignManagerSection.newCampaignSubtitle'),
            initialValue: '',
            actionLabel: t('ui.campaignManagerSection.createAction'),
            onSubmit: async (name) => {
                if (nameTaken(name)) {
                    new Notice(t('ui.campaignManagerSection.duplicateNameNotice'));
                    return false;
                }
                await addCampaign(name, 7);
                return true;
            }
        }).open();
    };

    const populateTabIcon = (
        tabBtn: HTMLButtonElement,
        iconSpan: HTMLElement,
        report: AuthorProgressCampaign
    ): void => {
        iconSpan.empty();
        iconSpan.removeClass('ert-apr-tabIcon--due', 'ert-apr-tabIcon--paused', 'ert-apr-tabIcon--ok');
        const needsRefresh = service.campaignNeedsRefresh(report);
        if (needsRefresh) {
            iconSpan.addClass('ert-apr-tabIcon--due');
            setIcon(iconSpan, 'alert-triangle');
            setTooltip(tabBtn, t('ui.campaignManagerSection.refreshNeededTooltip'));
        } else if (!report.isActive) {
            iconSpan.addClass('ert-apr-tabIcon--paused');
            setIcon(iconSpan, 'pause-circle');
        } else if (parseValidTimestamp(report.lastPublishedDate) !== null) {
            iconSpan.addClass('ert-apr-tabIcon--ok');
            setIcon(iconSpan, 'check');
        }
    };

    const rerender = (opts?: { focusActiveTab?: boolean }): void => {
        const activeReport = getSelectedSocialReport(plugin);
        if (activeReport) {
            selectedReportId = activeReport.id;
        }

        // 1. Horizontal underline report strip (reusing Core's .ert-mini-tabs).
        // Keep "+ Add campaign" adjacent to, not inside, role="tablist" for valid ARIA.
        stripHost.empty();
        const stripRow = stripHost.createDiv({ cls: 'ert-apr-reportTabs' });
        const tabStrip = stripRow.createDiv({
            cls: 'ert-mini-tabs',
            attr: { role: 'tablist' }
        });

        let activeTabBtn: HTMLButtonElement | null = null;
        let activeTabIconSpan: HTMLElement | null = null;

        authorProgress.campaigns.forEach(report => {
            const isSelected = activeReport?.id === report.id;
            const label = aprReportLabel(report);

            const tabBtn = tabStrip.createEl('button', {
                cls: `ert-mini-tab${isSelected ? ' is-active' : ''}`,
                attr: {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': String(isSelected)
                }
            });

            const iconSpan = tabBtn.createSpan({ cls: 'ert-mini-tab-icon' });
            populateTabIcon(tabBtn, iconSpan, report);
            if (isSelected) {
                activeTabBtn = tabBtn;
                activeTabIconSpan = iconSpan;
            }

            tabBtn.createSpan({ cls: 'ert-mini-tab-label', text: label });
            tabBtn.onclick = (evt: MouseEvent) => {
                selectedReportId = report.id;
                presetBarOpen = false;
                // Preserve keyboard focus when activated via Enter/Space (detail === 0).
                rerender({ focusActiveTab: evt.detail === 0 });
            };
        });

        const addTabBtn = stripRow.createEl('button', {
            cls: `ert-mini-tab ert-mini-tab--overflow${presetBarOpen ? ' is-active' : ''}`,
            text: t('ui.campaignManagerSection.addCampaignTab'),
            attr: {
                type: 'button',
                'aria-expanded': String(presetBarOpen)
            }
        });
        addTabBtn.onclick = () => {
            presetBarOpen = !presetBarOpen;
            renderPresetBar();
            addTabBtn.toggleClass('is-active', presetBarOpen);
            addTabBtn.setAttribute('aria-expanded', String(presetBarOpen));
        };

        // 2. Inline preset creation bar (collapsed unless "+ Add campaign" is toggled)
        const renderPresetBar = (): void => {
            presetBarHost.empty();
            if (!presetBarOpen) return;
            const bar = presetBarHost.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-presetBar` });
            bar.createSpan({
                cls: 'ert-apr-presetBar__label',
                text: t('ui.campaignManagerSection.presetBarLabel')
            });
            const btnRow = bar.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-presetBar__buttons` });
            CAMPAIGN_TEMPLATES.forEach(template => {
                const btn = btnRow.createEl('button', {
                    cls: ERT_CLASSES.PILL_BTN,
                    attr: { type: 'button' }
                });
                setIcon(btn.createSpan({ cls: ERT_CLASSES.PILL_BTN_ICON }), template.icon);
                btn.createSpan({ cls: ERT_CLASSES.PILL_BTN_LABEL, text: template.name });
                if (nameTaken(template.name)) {
                    btn.addClass(ERT_CLASSES.PILL_BTN_USED);
                    btn.disabled = true;
                    return;
                }
                btn.onclick = () => { void addCampaign(template.name, template.days); };
            });

            const customBtn = btnRow.createEl('button', {
                cls: ERT_CLASSES.PILL_BTN,
                attr: { type: 'button' }
            });
            setIcon(customBtn.createSpan({ cls: ERT_CLASSES.PILL_BTN_ICON }), 'plus');
            customBtn.createSpan({
                cls: ERT_CLASSES.PILL_BTN_LABEL,
                text: t('ui.campaignManagerSection.customCampaignPreset')
            });
            customBtn.onclick = openCustomCampaignPrompt;
        };
        renderPresetBar();

        // 3. Active report workbench
        workbenchHost.empty();
        if (activeReport) {
            const context: ReportWorkbenchContext = {
                app,
                plugin,
                service,
                styleService,
                rerender,
                onRedraw,
                updateActiveTabIcon: () => {
                    if (activeTabBtn && activeTabIconSpan && activeReport) {
                        populateTabIcon(activeTabBtn, activeTabIconSpan, activeReport);
                    }
                }
            };
            renderActiveReportWorkbench(workbenchHost, activeReport, context);
        }

        if (opts?.focusActiveTab) {
            (activeTabBtn as HTMLButtonElement | null)?.focus();
        }

        onRedraw?.();
    };

    rerender();
    return rerender;
}

function renderActiveReportWorkbench(
    container: HTMLElement,
    campaign: AuthorProgressCampaign,
    context: ReportWorkbenchContext
): void {
    const { app, plugin, service, styleService, rerender, onRedraw, updateActiveTabIcon } = context;
    const books = plugin.settings.books;
    const unavailable = missingReportBook(campaign, books);
    const isDefault = campaign.id === DEFAULT_REPORT_ID;
    const label = aprReportLabel(campaign);
    const needsRefresh = service.campaignNeedsRefresh(campaign);

    const save = async (): Promise<void> => {
        await plugin.saveSettings();
        rerender();
    };

    // ─────────────────────────────────────────────────────────────────────────
    // STICKY HERO: Real live APR wheel preview on the left; report identity,
    // actions, Open publisher, and the 3-way sub-tab switcher on the right.
    // Stays visible while scrolling Style or Teaser reveal at desktop width.
    // ─────────────────────────────────────────────────────────────────────────
    const hero = container.createDiv({ cls: 'ert-apr-reportHero' });
    const previewContainer = hero.createDiv({
        cls: `ert-apr-preview-frame ert-apr-preview--actual ert-apr-reportHero__preview ${ERT_CLASSES.PREVIEW_FRAME} ert-previewFrame--flush`
    });

    const metaCol = hero.createDiv({ cls: `${ERT_CLASSES.STACK} ert-apr-reportHero__meta` });
    const topRow = metaCol.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-reportHero__top` });

    const titleGroup = topRow.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-reportHero__titleGroup` });
    titleGroup.createSpan({ cls: 'ert-apr-reportHero__title', text: label });
    titleGroup.createSpan({
        cls: 'ert-apr-reportHero__pill',
        text: unavailable ? t('ui.campaignManagerSection.unavailableBook') : resolveBookTitle(campaign, books, plugin.getActiveBookTitle())
    });

    const statusPill = titleGroup.createSpan({
        cls: `ert-apr-reportHero__pill${needsRefresh ? ' is-due' : (!campaign.isActive ? ' is-paused' : '')}`,
        text: getNextUpdateLabel(campaign)
    });

    const actionsRow = topRow.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-reportHero__actions` });

    if (!isDefault) {
        new ButtonComponent(actionsRow)
            .setButtonText(t('ui.campaignManagerSection.renameButton'))
            .onClick(() => {
                new NamePromptModal(plugin.app, {
                    badge: t('ui.campaignManagerSection.editBadge'),
                    placeholder: t('ui.campaignManagerSection.campaignNamePlaceholder'),
                    emptyNotice: t('ui.campaignManagerSection.emptyNameNotice'),
                    title: t('ui.campaignManagerSection.renameTitle'),
                    subtitle: t('ui.campaignManagerSection.renameSubtitle', { name: campaign.name }),
                    initialValue: campaign.name,
                    actionLabel: t('ui.campaignManagerSection.renameAction'),
                    onSubmit: async (nextName) => {
                        const newName = nextName.trim();
                        if (newName.toLowerCase() === campaign.name.toLowerCase()) return true;
                        const taken = plugin.settings.authorProgress?.campaigns.some(c => c.name.toLowerCase() === newName.toLowerCase());
                        if (taken) {
                            new Notice(t('ui.campaignManagerSection.duplicateNameNotice'));
                            return false;
                        }
                        campaign.name = newName;
                        await plugin.saveSettings();
                        rerender();
                        return true;
                    }
                }).open();
            });

        new ButtonComponent(actionsRow)
            .setButtonText(campaign.isActive
                ? t('ui.campaignManagerSection.pauseButton')
                : t('ui.campaignManagerSection.resumeButton'))
            .onClick(async () => {
                campaign.isActive = !campaign.isActive;
                await plugin.saveSettings();
                plugin.refreshTimelineIfNeeded(null, 50);
                rerender();
            });

        const deleteBtn = withAccessibleLabel(actionsRow.createEl('button', {
            cls: `${ERT_CLASSES.ICON_BTN} ert-iconBtn--danger`,
            attr: { type: 'button' }
        }), t('ui.campaignManagerSection.deleteTooltip'));
        setIcon(deleteBtn, 'trash-2');
        setTooltip(deleteBtn, t('ui.campaignManagerSection.deleteTooltip'));
        deleteBtn.onclick = async () => {
            const campaigns = plugin.settings.authorProgress?.campaigns;
            if (!campaigns) return;
            const idx = campaigns.indexOf(campaign);
            if (idx >= 0) campaigns.splice(idx, 1);
            selectedReportId = DEFAULT_REPORT_ID;
            await plugin.saveSettings();
            plugin.refreshTimelineIfNeeded(null, 50);
            new Notice(t('ui.campaignManagerSection.deletedNotice', { name: campaign.name }));
            rerender();
        };
    }

    const openPublisherBtn = new ButtonComponent(actionsRow)
        .setButtonText(t('ui.campaignManagerSection.openPublisherButton'))
        .onClick(() => {
            new AuthorProgressModal(app, plugin, {
                initialReportId: campaign.id,
                onPublished: () => rerender()
            }).open();
        });
    setTooltip(openPublisherBtn.buttonEl, t('ui.campaignManagerSection.openPublisherTooltip', { name: label }));

    const summaryLine = metaCol.createDiv({
        cls: 'ert-apr-reportHero__summary',
        text: formatShortSpec(plugin, campaign)
    });

    // Sub-tab stage switcher (reusing Core's .ert-stage-switcher)
    const switcherRow = metaCol.createDiv({ cls: 'ert-apr-reportHero__switcherRow' });
    const stageSwitcher = switcherRow.createDiv({
        cls: 'ert-stage-switcher',
        attr: { role: 'tablist' }
    });

    const subtabDefs: Array<{ id: ReportSubtab; label: string }> = [
        { id: 'delivery', label: t('ui.campaignManagerSection.subtabDelivery') },
        { id: 'style', label: t('ui.campaignManagerSection.subtabStyle') },
        { id: 'teaser', label: t('ui.campaignManagerSection.subtabTeaser') },
    ];

    const panelsHost = container.createDiv({ cls: 'ert-apr-subtabPanels' });
    const deliveryPanel = panelsHost.createDiv({ cls: 'ert-apr-subtabPanel' });
    const stylePanel = panelsHost.createDiv({ cls: 'ert-apr-subtabPanel' });
    const teaserPanel = panelsHost.createDiv({ cls: 'ert-apr-subtabPanel' });

    const subtabBtns: Record<ReportSubtab, HTMLButtonElement> = {} as Record<ReportSubtab, HTMLButtonElement>;
    let ensureTeaserStagesRendered: (() => void) | null = null;

    const applySubtabVisibility = (): void => {
        (['delivery', 'style', 'teaser'] as const).forEach(id => {
            const isAct = activeSubtab === id;
            subtabBtns[id].toggleClass('is-active', isAct);
            subtabBtns[id].setAttribute('aria-selected', String(isAct));
        });
        deliveryPanel.toggleClass('ert-settings-hidden', activeSubtab !== 'delivery');
        stylePanel.toggleClass('ert-settings-hidden', activeSubtab !== 'style');
        teaserPanel.toggleClass('ert-settings-hidden', activeSubtab !== 'teaser');
        if (activeSubtab === 'teaser') {
            ensureTeaserStagesRendered?.();
        }
    };

    subtabDefs.forEach(def => {
        const btn = stageSwitcher.createEl('button', {
            cls: `ert-stage-btn${activeSubtab === def.id ? ' is-active' : ''}`,
            text: def.label,
            attr: {
                type: 'button',
                role: 'tab',
                'aria-selected': String(activeSubtab === def.id)
            }
        });
        btn.onclick = () => {
            activeSubtab = def.id;
            applySubtabVisibility();
        };
        subtabBtns[def.id] = btn;
    });

    // Load scenes once for this report; reused across live style/teaser redraws.
    const scenesReady = unavailable ? null : service.loadReportScenes(campaign);
    const destination = aprDelivery(plugin.settings, campaign);
    let sendButton: ButtonComponent | undefined;
    let previewFingerprint: string | undefined;
    let previewRun = 0;
    const refreshPreview = (): void => {
        const run = ++previewRun;
        previewFingerprint = undefined;
        sendButton?.setDisabled(true);
        if (!scenesReady) {
            previewContainer.empty();
            previewContainer.createDiv({ cls: 'ert-apr-preview-error', text: t('ui.authorProgressCampaignService.chooseReportBook') });
            return;
        }
        void renderReportPreview(previewContainer, service, campaign, scenesReady, () => run === previewRun, (pct, fingerprint) => {
            previewFingerprint = fingerprint;
            sendButton?.setDisabled(destination.kind !== 'community' || !fingerprint);
            summaryLine.setText(`${Math.round(pct)}% · ${formatShortSpec(plugin, campaign)}`);
        });
    };
    refreshPreview();

    const styleRefreshers: Array<() => void> = [refreshPreview];

    // ─────────────────────────────────────────────────────────────────────────
    // SUB-TAB 1: DELIVERY & SCHEDULE
    // ─────────────────────────────────────────────────────────────────────────
    const activeLabel = getActiveBook(plugin.settings)?.title?.trim() || t('ui.campaignManagerSection.untitled');

    if (books.length > 1 || unavailable) {
        const bookSetting = new Setting(deliveryPanel)
            .setName(t('ui.campaignManagerSection.bookName'))
            .setDesc(t('ui.campaignManagerSection.bookDesc'));

        const bookDropdown = new DropdownComponent(bookSetting.controlEl);
        bookDropdown.selectEl.addClass('ert-input', 'ert-input--lg');
        if (unavailable && campaign.targetBookId) {
            bookDropdown.addOption(campaign.targetBookId, t('ui.campaignManagerSection.unavailableBook'));
        }
        bookDropdown.addOption('', t('ui.campaignManagerSection.activeBookOption', { title: activeLabel }));
        for (const book of books) {
            if (unavailable && book.id === campaign.targetBookId) continue;
            bookDropdown.addOption(book.id, book.title?.trim() || t('ui.campaignManagerSection.untitled'));
        }
        bookDropdown.setValue(campaign.targetBookId ?? ''); // SAFE: the empty option is 'follow the active book'
        bookDropdown.onChange(async (val) => {
            if (campaign.sendToCommunity) {
                if (!val) {
                    new Notice(t('ui.campaignManagerSection.explicitBookNotice'));
                    bookDropdown.setValue(campaign.targetBookId ?? ''); // SAFE: the empty option is 'follow the active book'
                    return;
                }
                const conflict = findCommunityBookConflict(plugin.settings, { id: campaign.id, targetBookId: val });
                if (conflict) {
                    new Notice(t('ui.campaignManagerSection.bookConflictNotice', { name: conflict.name }));
                    bookDropdown.setValue(campaign.targetBookId ?? ''); // SAFE: the empty option is 'follow the active book'
                    return;
                }
            }
            campaign.targetBookId = val || undefined;
            await save();
        });
    }

    new Setting(deliveryPanel)
        .setName(t('ui.aprReports.formatName'))
        .setDesc(t('ui.aprReports.formatDesc'))
        .addDropdown(drop => {
            drop.selectEl.addClass('ert-input', 'ert-input--md');
            drop.addOption('png', 'PNG');
            drop.addOption('svg', 'SVG');
            drop.setValue(campaign.exportFormat);
            drop.onChange(async (val) => {
                campaign.exportFormat = val as AprExportFormat; // SAFE: the dropdown offers only the two export formats
                await save();
            });
        });

    const qualityDescFor = (q: AprExportQuality): string => {
        if (q === 'print') return t('ui.campaignManagerSection.qualityPrintDesc');
        if (q === 'ultra') return t('ui.campaignManagerSection.qualityUltraDesc');
        return t('ui.campaignManagerSection.qualityStandardDesc');
    };
    new Setting(deliveryPanel)
        .setName(t('ui.campaignManagerSection.exportQualityName'))
        .setDesc(qualityDescFor(campaign.aprExportQuality))
        .addDropdown(drop => {
            drop.selectEl.addClass('ert-input', 'ert-input--md');
            drop.addOption('standard', t('ui.campaignManagerSection.qualityStandard'));
            drop.addOption('ultra', t('ui.campaignManagerSection.qualityUltra'));
            drop.addOption('print', t('ui.campaignManagerSection.qualityPrint'));
            drop.setValue(campaign.aprExportQuality);
            drop.onChange(async (val) => {
                campaign.aprExportQuality = val as AprExportQuality; // SAFE: the dropdown offers only the three export qualities
                await save();
            });
        });

    new Setting(deliveryPanel)
        .setName(t('ui.campaignManagerSection.postingModeName'))
        .setDesc(t('ui.campaignManagerSection.postingModeDesc'))
        .addDropdown(drop => {
            drop.selectEl.addClass('ert-input', 'ert-input--md');
            drop
                .addOption('manual', t('ui.campaignManagerSection.frequencyManual'))
                .addOption('daily', t('settings.authorProgress.publishing.frequencyDaily'))
                .addOption('weekly', t('settings.authorProgress.publishing.frequencyWeekly'))
                .addOption('monthly', t('settings.authorProgress.publishing.frequencyMonthly'))
                .setValue(campaign.updateFrequency)
                .onChange(async (val) => {
                    campaign.updateFrequency = val as AuthorProgressFrequency; // SAFE: the dropdown offers only the four posting modes
                    await save();
                });
        });

    if (campaign.updateFrequency === 'manual') {
        const refreshMin = 1;
        const refreshMax = 90;
        const clampRefreshValue = (value: number) => Math.min(refreshMax, Math.max(refreshMin, Math.round(value)));
        const reminderSetting = new Setting(deliveryPanel)
            .setName(t('ui.campaignManagerSection.reminderName'))
            .setDesc(t('ui.campaignManagerSection.reminderDesc'));
        const sliderEl = reminderSetting.controlEl.createEl('input', {
            type: 'range',
            attr: { min: String(refreshMin), max: String(refreshMax), step: '1', value: String(campaign.refreshThresholdDays) }
        });
        const refreshValueInput = withAccessibleLabel(reminderSetting.controlEl.createEl('input', {
            type: 'number',
            cls: 'ert-input ert-input--2digit',
            value: String(campaign.refreshThresholdDays),
            attr: { min: String(refreshMin), max: String(refreshMax), step: '1' }
        }), t('ui.campaignManagerSection.refreshThresholdAriaLabel'));

        // Save without rebuilding DOM so the slider keeps its grip, while keeping
        // status pills, header tag, and timeline indicator synchronized.
        const commitRefreshValue = async (val: number) => {
            const nextValue = clampRefreshValue(val);
            campaign.refreshThresholdDays = nextValue;
            await plugin.saveSettings();
            refreshValueInput.value = String(nextValue);
            sliderEl.value = String(nextValue);
            const nowDue = service.campaignNeedsRefresh(campaign);
            statusPill.setText(getNextUpdateLabel(campaign));
            statusPill.toggleClass('is-due', nowDue);
            updateActiveTabIcon();
            plugin.refreshTimelineIfNeeded(null, 100);
            onRedraw?.();
        };

        // SAFE: Settings sections are standalone functions without Component lifecycle; Obsidian manages settings tab cleanup
        sliderEl.addEventListener('input', () => {
            refreshValueInput.value = String(clampRefreshValue(Number(sliderEl.value)));
        });
        // SAFE: Settings sections are standalone functions without Component lifecycle; Obsidian manages settings tab cleanup
        sliderEl.addEventListener('change', () => {
            void commitRefreshValue(Number(sliderEl.value));
        });
        // SAFE: Settings sections are standalone functions without Component lifecycle; Obsidian manages settings tab cleanup
        refreshValueInput.addEventListener('blur', () => {
            const parsed = Number(refreshValueInput.value);
            void commitRefreshValue(Number.isFinite(parsed) ? parsed : campaign.refreshThresholdDays);
        });
        // SAFE: Settings sections are standalone functions without Component lifecycle; Obsidian manages settings tab cleanup
        refreshValueInput.addEventListener('keydown', (evt: KeyboardEvent) => {
            if (evt.key === 'Enter') { evt.preventDefault(); refreshValueInput.blur(); }
        });
    }

    // Community consent, upload status, and immediate Send now stay together on
    // one setting row (enforced by CampaignManagerSection.test.ts).
    const communitySettings = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const canSendToCommunity = canShareAprToCommunity(communitySettings);
    const communityStatus = campaign.lastCommunityUploadError
        ? t('ui.campaignManagerSection.lastSendFailed', { error: campaign.lastCommunityUploadError })
        : campaign.lastCommunityUploadedAt
            ? (campaign.lastCommunityUploadStatus === 'active'
                ? t('ui.campaignManagerSection.publicAprRefreshed', { date: new Date(campaign.lastCommunityUploadedAt).toLocaleString() })
                : t('ui.campaignManagerSection.privateAprSent', { date: new Date(campaign.lastCommunityUploadedAt).toLocaleString() }))
            : t('ui.campaignManagerSection.noAprSent');
    const holder = !campaign.sendToCommunity && canSendToCommunity
        ? findCommunityBookConflict(plugin.settings, campaign)
        : undefined;
    const sendDesc = destination.kind === 'blocked' ? destination.reason : canSendToCommunity
        ? t('ui.campaignManagerSection.sendToCommunityDesc', { status: communityStatus })
        : t('ui.campaignManagerSection.sendToCommunityLocked');
    new Setting(deliveryPanel)
        .setName(t('ui.campaignManagerSection.sendToCommunityName'))
        .setDesc(holder
            ? `${sendDesc} ${t('ui.campaignManagerSection.sendToCommunityHeldBy', { name: aprReportLabel(holder) })}`
            : sendDesc)
        .addToggle((toggle) => toggle
            .setValue(campaign.sendToCommunity ?? false) // SAFE: fail-closed privacy default — the toggle renders off until the author opts in
            .setDisabled(!canSendToCommunity && !(campaign.sendToCommunity ?? false)) // SAFE: fail-closed privacy default — a campaign that never opted in counts as not sharing
            .onChange(async (value) => {
                if (value && !canSendToCommunity) return;
                if (value) {
                    const bookId = resolveCampaignBookId(plugin.settings, campaign);
                    if (!bookId) {
                        new Notice(t('ui.campaignManagerSection.chooseBookNotice'));
                        toggle.setValue(false);
                        return;
                    }
                    const conflict = findCommunityBookConflict(plugin.settings, campaign);
                    if (conflict) {
                        const confirmed = await confirmWithErtModal(plugin.app, {
                            title: t('ui.campaignManagerSection.moveSendingTitle'),
                            message: t('ui.campaignManagerSection.moveSendingMessage', { to: label, from: aprReportLabel(conflict) }),
                            confirmText: t('ui.campaignManagerSection.moveSendingConfirm'),
                        });
                        if (!confirmed || !moveCommunitySending(plugin.settings, campaign.id, conflict.id)) {
                            toggle.setValue(false);
                            return;
                        }
                        await save();
                        return;
                    }
                    campaign.targetBookId = bookId;
                }
                campaign.sendToCommunity = value;
                await save();
            }))
        .addButton(button => {
            sendButton = button;
            button.setButtonText(t('ui.campaignManagerSection.sendNowButton'))
                .setDisabled(true)
                .onClick(async () => {
                    if (!previewFingerprint || destination.kind !== 'community') return;
                    button.setDisabled(true);
                    button.setButtonText(t('ui.campaignManagerSection.sendingButton'));
                    try {
                        const status = await service.sendCampaignToCommunity(campaign.id, {
                            previewBookKey: destination.bookKey,
                            previewFingerprint
                        });
                        if (!status) throw new Error(t('ui.campaignManagerSection.renderFailed'));
                    } catch (error) {
                        new Notice(error instanceof Error ? error.message : t('ui.campaignManagerSection.sendFailed'));
                    }
                    rerender();
                });
        });

    // ─────────────────────────────────────────────────────────────────────────
    // SUB-TAB 2: STYLE
    // Mounted directly in the Style sub-tab without an extra nested chevron.
    // ─────────────────────────────────────────────────────────────────────────
    const profile = styleService.getReportStyle(campaign);
    const otherUsers = styleService.getStyleUsers(profile.id).filter(report => report.id !== campaign.id);
    const styleSetting = new Setting(stylePanel)
        .setName(t('ui.aprReports.styleName'))
        .setDesc(otherUsers.length > 0
            ? t('ui.aprReports.styleSharedDesc', { names: otherUsers.map(aprReportLabel).join(', ') })
            : t('ui.aprReports.styleOwnDesc'));
    styleSetting.settingEl.addClass('ert-apr-styleRow');
    styleSetting.controlEl.addClass(ERT_CLASSES.INLINE);

    const styleDropdown = new DropdownComponent(styleSetting.controlEl);
    styleDropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected', 'ert-typography-select');
    styleService.getProfiles().forEach(entry => { styleDropdown.addOption(entry.id, aprStyleLabel(entry)); });
    styleDropdown.setValue(profile.id);
    fitSelectToSelectedLabel(styleDropdown.selectEl, { minPx: 120, extraPx: 18 });
    styleDropdown.onChange(async (val) => {
        campaign.styleProfileId = val;
        await save();
    });

    new ButtonComponent(styleSetting.controlEl)
        .setButtonText(t('ui.campaignManagerSection.saveAsNewButton'))
        .onClick(() => {
            new NamePromptModal(app, {
                badge: t('ui.campaignManagerSection.styleBadge'),
                placeholder: t('ui.campaignManagerSection.styleNamePlaceholder'),
                emptyNotice: t('ui.campaignManagerSection.emptyStyleNameNotice'),
                title: t('ui.aprReports.saveStyleTitle'),
                subtitle: t('ui.aprReports.saveStyleSubtitle', { name: aprStyleLabel(profile), report: label }),
                initialValue: '',
                actionLabel: t('common.save'),
                onSubmit: async (value) => {
                    const name = value.trim();
                    if (styleService.findProfileByName(name)) {
                        new Notice(t('ui.aprReports.duplicateStyleNotice'));
                        return false;
                    }
                    const copy = styleService.duplicateStyle(profile.id, name);
                    if (!copy) return false;
                    campaign.styleProfileId = copy.id;
                    new Notice(t('ui.campaignManagerSection.savedStyleNotice', { name: copy.name }));
                    await save();
                    return true;
                }
            }).open();
        });

    if (profile.id !== DEFAULT_STYLE_ID) {
        const deleteStyleBtn = withAccessibleLabel(styleSetting.controlEl.createEl('button', {
            cls: `${ERT_CLASSES.ICON_BTN} ert-iconBtn--danger`,
            attr: { type: 'button' }
        }), t('ui.aprReports.deleteStyleLabel', { name: profile.name }));
        setIcon(deleteStyleBtn, 'trash-2');
        deleteStyleBtn.onclick = async () => {
            const confirmed = await confirmWithErtModal(app, {
                title: t('ui.campaignManagerSection.deleteStyleTitle'),
                message: t('ui.aprReports.deleteStyleMessage', { name: profile.name }),
                confirmText: t('ui.campaignManagerSection.deleteButton'),
            });
            if (!confirmed || !styleService.deleteStyle(profile.id)) return;
            new Notice(t('ui.campaignManagerSection.deletedStyleNotice', { name: profile.name }));
            await save();
        };
    }

    const designerEl = stylePanel.createDiv({ cls: 'ert-apr-designer' });
    renderAprStyleDesigner(designerEl, {
        app,
        plugin,
        profileId: profile.id,
        onStyleChange: () => styleRefreshers.forEach(fn => fn())
    });

    // ─────────────────────────────────────────────────────────────────────────
    // SUB-TAB 3: TEASER REVEAL
    // ─────────────────────────────────────────────────────────────────────────
    const teaser = campaign.teaserReveal;

    new Setting(teaserPanel)
        .setName(t('ui.campaignManagerSection.teaserRevealName'))
        .setDesc(t('ui.campaignManagerSection.teaserRevealDesc'))
        .addToggle(toggle => {
            toggle.setValue(teaser.enabled)
                .onChange(async (val) => {
                    teaser.enabled = val;
                    await save();
                });
        });

    if (!teaser.enabled) {
        new Setting(teaserPanel)
            .setName(t('ui.aprReports.viewName'))
            .setDesc(t('ui.aprReports.viewDesc'))
            .addDropdown(drop => {
                drop.selectEl.addClass('ert-input', 'ert-input--md');
                VIEW_MODES.forEach(mode => { drop.addOption(mode, TEASER_LEVEL_INFO[mode].label); });
                drop.setValue(campaign.viewMode);
                drop.onChange(async (val) => {
                    campaign.viewMode = val as TeaserRevealLevel; // SAFE: the dropdown offers only the four reveal levels
                    await save();
                });
            });
    } else {
        const presetOptions: Array<{ value: TeaserPreset; label: string }> = [
            { value: 'slow', label: t('ui.campaignManagerSection.presetSlow') },
            { value: 'standard', label: t('ui.campaignManagerSection.presetStandard') },
            { value: 'fast', label: t('ui.campaignManagerSection.presetFast') },
            { value: 'custom', label: t('ui.campaignManagerSection.presetCustom') },
        ];

        new Setting(teaserPanel)
            .setName(t('ui.campaignManagerSection.revealScheduleLabel'))
            .setDesc(t('ui.campaignManagerSection.revealScheduleDesc'))
            .addDropdown(drop => {
                drop.selectEl.addClass('ert-input', 'ert-input--lg');
                for (const opt of presetOptions) drop.addOption(opt.value, opt.label);
                drop.setValue(teaser.preset);
                drop.onChange(async (val) => {
                    const next = val as TeaserPreset; // SAFE: the select offers only the four presets
                    if (next === 'custom' && !teaser.customThresholds) {
                        teaser.customThresholds = { ...getTeaserThresholds(teaser.preset, undefined) };
                    }
                    teaser.preset = next;
                    await save();
                });
            });

        if (teaser.preset === 'custom') {
            const customThresholds = teaser.customThresholds ?? { scenes: 10, colors: 30, full: 60 }; // SAFE: the standard thresholds, shown until the author saves their own
            const customRow = teaserPanel.createDiv({ cls: 'ert-teaser__customRow' });

            const saveBtn = customRow.createDiv({ cls: 'ert-teaser__saveCell' }).createEl('button', {
                cls: ERT_CLASSES.PILL_BTN,
                text: t('common.save'),
                attr: { type: 'button' }
            });

            const fields: { key: 'scenes' | 'colors' | 'full'; label: string }[] = [
                { key: 'scenes', label: t('settings.authorProgress.preview.teaserScenes') },
                { key: 'colors', label: t('ui.campaignManagerSection.fieldColors') },
                { key: 'full', label: t('ui.campaignManagerSection.fieldFull') },
            ];

            const inputs: Record<string, HTMLInputElement> = {};
            fields.forEach(({ key, label: fieldLabel }) => {
                const field = customRow.createDiv({ cls: 'ert-teaser__field' });
                field.createSpan({ text: fieldLabel, cls: 'ert-teaser__fieldLabel' });
                const input = field.createEl('input', {
                    type: 'text',
                    cls: 'ert-teaser__fieldInput ert-input',
                    value: String(customThresholds[key])
                });
                input.maxLength = 2;
                input.onblur = () => {
                    const val = parseInt(input.value) || 0; // SAFE: a blank or non-numeric threshold reads as 0 and is clamped to 1
                    if (val < 1) input.value = '1';
                    else if (val > 99) input.value = '99';
                };
                inputs[key] = input;
            });

            saveBtn.onclick = async () => {
                const vals = {
                    scenes: parseInt(inputs.scenes.value) || 0, // SAFE: a blank threshold reads as 0, which the range check rejects
                    colors: parseInt(inputs.colors.value) || 0, // SAFE: a blank threshold reads as 0, which the range check rejects
                    full: parseInt(inputs.full.value) || 0, // SAFE: a blank threshold reads as 0, which the range check rejects
                };
                for (const [k, v] of Object.entries(vals)) {
                    if (v < 1 || v > 99) {
                        new Notice(t('ui.campaignManagerSection.thresholdRangeNotice', { field: k }));
                        return;
                    }
                }
                if (vals.scenes >= vals.colors || vals.colors >= vals.full) {
                    new Notice(t('ui.campaignManagerSection.thresholdOrderNotice'));
                    return;
                }
                teaser.customThresholds = vals;
                new Notice(t('ui.campaignManagerSection.thresholdsSavedNotice'));
                await save();
            };
        }

        const svgPreviewRow = teaserPanel.createDiv({ cls: 'ert-teaser__previewRow' });
        let stagesRun = 0;
        let hasRenderedStages = false;
        const refreshStages = (): void => {
            if (activeSubtab !== 'teaser') {
                hasRenderedStages = false;
                return;
            }
            hasRenderedStages = true;
            const run = ++stagesRun;
            if (!scenesReady) {
                svgPreviewRow.setText(t('ui.authorProgressCampaignService.chooseReportBook'));
                return;
            }
            void renderTeaserStagesPreviews(svgPreviewRow, plugin, campaign, scenesReady, save, () => run === stagesRun);
        };
        ensureTeaserStagesRendered = () => {
            if (!hasRenderedStages) refreshStages();
        };
        styleRefreshers.push(refreshStages);
    }

    applySubtabVisibility();
}

/**
 * Draw the open report at screen size, through the same path that publishes it.
 */
async function renderReportPreview(
    container: HTMLElement,
    service: AuthorProgressService,
    report: AuthorProgressCampaign,
    scenesReady: Promise<TimelineItem[]>,
    isCurrent: () => boolean,
    onPercentResolved: (percent: number, fingerprint?: string) => void
): Promise<void> {
    if (container.children.length === 0) {
        container.createDiv({ cls: `ert-apr-preview-loading ${ERT_CLASSES.PREVIEW_INNER}`, text: t('settings.authorProgress.preview.loading') });
    }
    try {
        const scenes = await scenesReady;
        if (!isCurrent()) return;
        const result = service.drawReport(report, scenes);
        container.empty();
        if (result.sceneCount === 0) {
            onPercentResolved(result.percent);
            container.createDiv({ cls: 'ert-apr-preview-empty', text: t('settings.authorProgress.preview.emptyState') });
            return;
        }
        if (!mountSvgPreview(container.createDiv({ cls: 'ert-apr-svg-wrapper' }), result.svgString)) {
            throw new Error(t('settings.authorProgress.preview.renderError'));
        }
        onPercentResolved(result.percent, aprOutputFingerprint(service.getReportPath(report), result.svgString));
    } catch (e) {
        if (!isCurrent()) return;
        container.empty();
        container.createDiv({ cls: 'ert-apr-preview-error', text: t('settings.authorProgress.preview.renderError') });
        console.error('Social settings preview error:', e);
    }
}

/**
 * Render mini SVG previews for each teaser reveal stage (4 stages).
 * Clickable middle cards toggle skipping that stage.
 */
async function renderTeaserStagesPreviews(
    container: HTMLElement,
    plugin: RadialTimelinePlugin,
    campaign: AuthorProgressCampaign,
    scenesReady: Promise<TimelineItem[]>,
    save: () => Promise<void>,
    isCurrent: () => boolean
): Promise<void> {
    const settings = plugin.settings.authorProgress?.defaults;
    if (!settings) return;
    const progressService = new AprProgressService(plugin);
    const styleService = new AprStyleService(plugin);

    let scenes: TimelineItem[];
    try {
        scenes = await scenesReady;
    } catch (e) {
        if (!isCurrent()) return;
        container.empty();
        console.error('Social settings teaser stage preview error:', e);
        return;
    }
    if (!isCurrent()) return;
    container.empty();
    if (scenes.length === 0) {
        container.createEl('p', {
            text: t('ui.campaignManagerSection.noScenesPreview'),
            cls: 'ert-teaser__empty'
        });
        return;
    }

    const resolvedStyle = styleService.resolveStyle(campaign);
    const showRtAttribution = resolvedStyle.aprShowRtAttribution !== false;
    const teaser = campaign.teaserReveal;
    const thresholds = getTeaserThresholds(teaser.preset, teaser.customThresholds);
    const disabledStages = teaser.disabledStages ?? {}; // SAFE: a teaser that never skipped a stage has none disabled

    const currentProgress = progressService.resolveProgress(scenes, settings);
    const currentTeaserLevel = getTeaserRevealLevel(currentProgress.percent, thresholds, disabledStages);
    const currentStageColor = plugin.settings.publishStageColors[currentProgress.displayStage];

    const stages: {
        level: TeaserRevealLevel;
        progress: number;
        disableKey?: 'scenes' | 'colors';
    }[] = [
        { level: 'ring', progress: 5 },
        { level: 'scenes', progress: thresholds.scenes, disableKey: 'scenes' },
        { level: 'colors', progress: thresholds.colors, disableKey: 'colors' },
        { level: 'full', progress: thresholds.full },
    ];

    const bookTitle = resolveBookTitle(campaign, plugin.settings.books, plugin.getActiveBookTitle());

    stages.forEach(stage => {
        const info = TEASER_LEVEL_INFO[stage.level];
        const revealOptions = teaserLevelToRevealOptions(stage.level);
        const disableKey = stage.disableKey;
        const isDisabled = disableKey ? !!disabledStages[disableKey] : false;

        const cardClasses: string[] = [ERT_CLASSES.STAGE_CARD];
        if (isDisabled) cardClasses.push('is-disabled');
        if (disableKey) cardClasses.push('is-clickable');
        const isCurrent = stage.level === currentTeaserLevel && !isDisabled;
        if (isCurrent) cardClasses.push('is-current');

        const card = container.createDiv({ cls: cardClasses.join(' ') });
        if (isCurrent) card.style.setProperty('--ert-current-stage-color', currentStageColor);

        if (disableKey) {
            const tooltipText = isDisabled
                ? t('ui.campaignManagerSection.enableStageTooltip')
                : t('ui.campaignManagerSection.skipStageTooltip');
            setTooltip(card, tooltipText);
            setAccessibleLabel(card, `${info.label}: ${tooltipText}`);
            card.setAttribute('role', 'button');
            card.setAttribute('tabindex', '0');
            card.setAttribute('aria-pressed', String(!isDisabled));
            const toggleStage = async (): Promise<void> => {
                teaser.disabledStages = { ...disabledStages, [disableKey]: !isDisabled };
                await save();
            };
            card.onclick = () => { void toggleStage(); };
            card.onkeydown = (evt: KeyboardEvent) => {
                if (evt.key === 'Enter' || evt.key === ' ') {
                    evt.preventDefault();
                    void toggleStage();
                }
            };
        }

        const svgContainer = card.createDiv({ cls: 'ert-stageCard__svg' });

        try {
            const isRingOnly = stage.level === 'ring';
            const { svgString } = createAprSVG(scenes, {
                size: 'small',
                progressPercent: stage.progress,
                bookTitle,
                authorName: settings.authorName || '', // SAFE: no author name draws the ring without one
                showScenes: isRingOnly ? false : revealOptions.showScenes,
                showSubplots: revealOptions.showSubplots,
                showActs: revealOptions.showActs,
                showStatusColors: revealOptions.showStatusColors,
                showStageColors: revealOptions.showStageColors,
                grayCompletedScenes: revealOptions.grayCompletedScenes,
                grayscaleScenes: revealOptions.grayscaleScenes,
                showProgressPercent: !isRingOnly,
                showBranding: !isRingOnly,
                centerMark: 'none',
                stageColors: plugin.settings.publishStageColors,
                workingPatternId: plugin.settings.workingPatternId,
                customWorkingPatterns: plugin.settings.customWorkingPatterns,
                actCount: bookSetup(plugin.settings, campaign.targetBookId).actCount,
                ...styleService.buildRenderStyle(resolvedStyle),
                publishStageLabel: progressService.getDisplayStageForPercent(stage.progress),
                showRtAttribution,
                portableSvg: true
            });

            if (!mountSvgPreview(svgContainer, svgString)) {
                svgContainer.createSpan({ text: '⚠', cls: 'ert-stageCard__error' });
            }
        } catch {
            svgContainer.createSpan({ text: '⚠', cls: 'ert-stageCard__error' });
        }

        if (isDisabled) {
            const overlay = card.createDiv({ cls: 'ert-stageCard__overlay' });
            overlay.setText(t('ui.campaignManagerSection.skippedOverlay'));
        }

        const labelRow = card.createDiv({ cls: 'ert-stageCard__labelRow' });
        const iconSpan = labelRow.createSpan({ cls: 'ert-stageCard__icon' });
        setIcon(iconSpan, info.icon);
        labelRow.createSpan({ text: `${stage.progress}%`, cls: 'ert-stageCard__percent' });

        card.createDiv({ cls: 'ert-stageCard__name', text: info.label });
    });
}
