import { setAccessibleLabel, setTooltip, withAccessibleLabel } from '../../utils/domTooltip';
import { formatDateRange, parseDateRange } from './authorProgress/dateRange';
import { App, Setting, setIcon, DropdownComponent, TextComponent } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { AuthorProgressService } from '../../services/AuthorProgressService';
import { missingReportBook, resolveBookTitle } from '../../renderer/apr/aprHelpers';
import { getAllScenes } from '../../utils/manuscript';
import { getSelectedSocialReport, renderCampaignManagerSection } from './CampaignManagerSection';
import { ERT_CLASSES } from '../../ui/classes';
import { STAGE_ORDER } from '../../utils/constants';
import { addWikiLink } from '../wikiLink';
import { t, tCount } from '../../i18n';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { docsUrl } from '../../utils/docsUrl';
import { renderInstrumentHeader } from '../../ui/ErtModal';

export interface AuthorProgressSectionProps {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
}

/**
 * Social / authorProgress settings: how progress is measured for the active or
 * report-targeted book, followed by the reports workbench (Default and
 * campaigns).
 */
export function renderAuthorProgressSection({ app, plugin, containerEl }: AuthorProgressSectionProps): () => void {
    const section = containerEl.createDiv({
        cls: `ert-apr-section ${ERT_CLASSES.ROOT} ${ERT_CLASSES.STACK}`
    });

    const aprService = new AuthorProgressService(plugin, app);

    // ─────────────────────────────────────────────────────────────────────────
    // TITLE BAR
    // ─────────────────────────────────────────────────────────────────────────
    const headerHost = section.createDiv({ cls: ERT_CLASSES.STACK });
    const drawHeader = (): void => {
        headerHost.empty();
        renderInstrumentHeader(headerHost, {
            title: t('ui.settingsTab.socialHeaderTitle'),
            subtitle: t('settings.authorProgress.hero.title'),
            context: plugin.getActiveBookTitle(),
            tag: aprService.needsAnyRefresh()
                ? { text: t('settings.authorProgress.hero.badgeRefresh'), tone: 'warn', icon: 'alert-triangle' }
                : undefined,
            wikiUrl: docsUrl('Author-Progress-Report'),
            wikiLabel: t('settings.authorProgress.hero.wikiAriaLabel'),
        });
    };
    drawHeader();

    // ─────────────────────────────────────────────────────────────────────────
    // ZONE 1: PROGRESS TRACKING
    // Placed above Reports so the rule computing completion percentage sits
    // directly ahead of the wheels that display it.
    // ─────────────────────────────────────────────────────────────────────────
    const progressZone = section.createDiv({ cls: `ert-apr-zone ${ERT_CLASSES.STACK}` });
    const progressHeader = progressZone.createDiv({ cls: ERT_CLASSES.PANEL_HEADER });
    const progressHeading = new Setting(progressHeader)
        .setName(t('settings.authorProgress.configuration.name'))
        .setDesc(t('settings.authorProgress.configuration.desc'))
        .setHeading();
    addWikiLink(progressHeading, 'Author-Progress-Report#progress-tracking');

    // Framed Manuscript Flow meter — shows the book currently represented by
    // the active report tab (or the active vault book), stage breakdown, and
    // live calculated percentage.
    const flowCard = progressZone.createDiv({ cls: `ert-apr-flowCard ${ERT_CLASSES.STACK}` });
    const flowCardTop = flowCard.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-flowCard__top` });
    const flowCardLeft = flowCardTop.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-apr-flowCard__left` });
    const stageBadge = flowCardLeft.createSpan({
        cls: ERT_CLASSES.CHIP,
        text: t('ui.authorProgressSection.trackingStageBadge')
    });
    const flowBookBadge = flowCardLeft.createSpan({ cls: 'ert-apr-flowCard__book' });
    const flowSceneCountEl = flowCardTop.createSpan({ cls: 'ert-apr-flowCard__count' });

    const flowBar = flowCard.createDiv({ cls: 'ert-apr-flow' });
    const flowTick = flowBar.createDiv({ cls: 'ert-apr-flow__tick' });
    const flowTickLabel = flowTick.createSpan({ cls: 'ert-apr-flow__tick-label' });
    const flowTickLine = flowTick.createSpan({ cls: 'ert-apr-flow__tick-line' });
    const flowBarTrack = flowBar.createDiv({ cls: 'ert-apr-flow__track' });
    const flowSegments: Record<(typeof STAGE_ORDER)[number], HTMLDivElement> = {} as Record<(typeof STAGE_ORDER)[number], HTMLDivElement>;
    STAGE_ORDER.forEach(stage => {
        const seg = flowBarTrack.createDiv({ cls: `ert-apr-flow__segment ert-apr-flow__segment--${stage.toLowerCase()}` });
        const color = plugin.settings.publishStageColors[stage];
        seg.style.setProperty('--ert-flow-color', color);
        setTooltip(seg, `${stage}: 0`);
        flowSegments[stage] = seg;
    });
    const remaining = flowBarTrack.createDiv({ cls: 'ert-apr-flow__remaining' });
    const flowLegend = flowBar.createDiv({ cls: 'ert-apr-flow__legend' });

    // Clean Instrument Panel rows for progress mode, tracked stage, scene goal,
    // and date range. Preserves 100% of existing AprProgressService semantics.
    type AprProgressMode = 'stage' | 'date' | 'full';
    const progressRows = progressZone.createDiv({ cls: 'ert-apr-progressRows' });

    const modeSetting = new Setting(progressRows)
        .setName(t('ui.authorProgressSection.progressModeName'))
        .setDesc(t('ui.authorProgressSection.noteStageMode'));
    const modeDropdown = new DropdownComponent(modeSetting.controlEl);
    modeDropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected', 'ert-typography-select');
    modeDropdown.addOption('stage', t('ui.authorProgressSection.modeStage'));
    modeDropdown.addOption('full', t('ui.authorProgressSection.modeFull'));
    modeDropdown.addOption('date', t('ui.authorProgressSection.modeDate'));

    const trackedStageSetting = new Setting(progressRows)
        .setName(t('ui.authorProgressSection.trackedStageName'))
        .setDesc(t('ui.authorProgressSection.trackedStageDesc'));
    const trackedStageDropdown = new DropdownComponent(trackedStageSetting.controlEl);
    trackedStageDropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected', 'ert-typography-select');
    STAGE_ORDER.forEach(stage => { trackedStageDropdown.addOption(stage, stage); });

    // Scene goal applies in both Stage tracking and Full manuscript modes.
    const sceneGoalSetting = new Setting(progressRows)
        .setName(t('ui.authorProgressSection.sceneGoalName'))
        .setDesc(t('ui.authorProgressSection.sceneGoalDesc'));
    const targetCountGroup = sceneGoalSetting.controlEl.createDiv({ cls: 'ert-apr-targetGroup' });
    const targetCountInput = new TextComponent(targetCountGroup);
    targetCountInput.inputEl.type = 'number';
    targetCountInput.inputEl.min = '1';
    targetCountInput.inputEl.step = '1';
    targetCountInput.inputEl.addClass('ert-input', 'ert-input--xs');
    targetCountInput.setPlaceholder('—');
    setAccessibleLabel(targetCountInput.inputEl, t('ui.authorProgressSection.sceneGoalTooltip'));
    const targetCountResetBtn = withAccessibleLabel(targetCountGroup.createEl('button', {
        cls: ERT_CLASSES.ICON_BTN,
        attr: { type: 'button' }
    }), t('ui.authorProgressSection.matchTargetLabel'));
    setIcon(targetCountResetBtn, 'refresh-cw');
    setTooltip(targetCountResetBtn, t('ui.authorProgressSection.matchTargetLabel'));

    const dateRangeSetting = new Setting(progressRows)
        .setName(t('ui.authorProgressSection.dateRangeName'))
        .setDesc(t('ui.authorProgressSection.dateRangeDesc'));
    const dateRangeInput = new TextComponent(dateRangeSetting.controlEl);
    dateRangeInput.setPlaceholder(t('settings.authorProgress.progressMode.dateRangePlaceholder'));
    dateRangeInput.inputEl.addClass('ert-input', 'ert-input--lg');

    // ─────────────────────────────────────────────────────────────────────────
    // ZONE 2: REPORTS
    // ─────────────────────────────────────────────────────────────────────────
    let refreshReports: () => void = () => {};

    const applyStageBadgeTone = (stage: (typeof STAGE_ORDER)[number]) => {
        const color = plugin.settings.publishStageColors[stage];
        stageBadge.style.setProperty('--ert-chip-bg', `color-mix(in srgb, ${color} 18%, var(--background-secondary) 82%)`);
        stageBadge.style.setProperty('border', `1px solid ${color}`); // SAFE: the stage colour comes from settings at runtime
        stageBadge.style.setProperty('color', color); // SAFE: the stage colour comes from settings at runtime
    };

    const dateInputSuccessClass = 'ert-setting-input-success';
    const dateInputErrorClass = 'ert-setting-input-error';

    const flashDateInput = (cls: string, timeout: number) => {
        dateRangeInput.inputEl.addClass(cls);
        window.setTimeout(() => dateRangeInput.inputEl.removeClass(cls), timeout);
    };

    const clearDateInputState = () => {
        dateRangeInput.inputEl.removeClass(dateInputSuccessClass);
        dateRangeInput.inputEl.removeClass(dateInputErrorClass);
    };

    let isUpdatingMode = false;
    let lastKnownSceneCount = 0;

    const updateModeUI = (modeOverride?: AprProgressMode) => {
        isUpdatingMode = true;
        const nextMode = modeOverride ?? (plugin.settings.authorProgress?.defaults.aprProgressMode ?? 'stage'); // SAFE: stage tracking is the shipped progress mode
        modeDropdown.setValue(nextMode);
        trackedStageSetting.settingEl.toggleClass('ert-settings-hidden', nextMode !== 'stage');
        sceneGoalSetting.settingEl.toggleClass('ert-settings-hidden', nextMode === 'date');
        dateRangeSetting.settingEl.toggleClass('ert-settings-hidden', nextMode !== 'date');
        fitSelectToSelectedLabel(modeDropdown.selectEl, { minPx: 132, extraPx: 18 });
        fitSelectToSelectedLabel(trackedStageDropdown.selectEl, { minPx: 92, extraPx: 18 });
        isUpdatingMode = false;
    };

    const composeStageNote = (mode: AprProgressMode): string => {
        if (mode === 'date') return t('ui.authorProgressSection.noteDateMode');
        if (mode === 'full') return t('ui.authorProgressSection.noteFullMode');
        return t('ui.authorProgressSection.noteStageMode');
    };

    const updateStageUI = (
        mode: AprProgressMode,
        displayStage: (typeof STAGE_ORDER)[number],
        trackedStage: (typeof STAGE_ORDER)[number],
        note: string
    ) => {
        const badgeText = mode === 'stage'
            ? t('ui.authorProgressSection.trackingStageNamed', { stage: trackedStage.toUpperCase() })
            : mode === 'date'
                ? t('ui.authorProgressSection.dateRangeBadge')
                : t('ui.authorProgressSection.fullManuscriptBadge');
        stageBadge.setText(badgeText);
        applyStageBadgeTone(displayStage);
        modeSetting.setDesc(note);
        trackedStageDropdown.setValue(trackedStage);
        updateModeUI(mode);
    };

    const seedDateRange = () => {
        const start = plugin.settings.authorProgress?.defaults.aprProgressDateStart;
        const target = plugin.settings.authorProgress?.defaults.aprProgressDateTarget;
        dateRangeInput.setValue(formatDateRange(start, target));
    };

    let isUpdatingTarget = false;
    const seedTargetCount = (sceneCount: number, storedTarget: number | undefined): void => {
        isUpdatingTarget = true;
        const display = storedTarget && storedTarget > 0 ? String(storedTarget) : '';
        targetCountInput.setValue(display);
        targetCountInput.setPlaceholder(sceneCount > 0 ? String(sceneCount) : '—');
        isUpdatingTarget = false;
    };

    const renderFlowBar = (
        breakdown: Record<(typeof STAGE_ORDER)[number], number>,
        percent: number,
        unfilled = 0
    ): void => {
        remaining.style.setProperty('flex-grow', String(Math.max(0, unfilled))); // SAFE: unfilled scene slots use the same scale as the stages
        STAGE_ORDER.forEach(stage => {
            const seg = flowSegments[stage];
            const count = breakdown[stage] ?? 0; // SAFE: a stage with no scenes has no count
            seg.style.setProperty('flex-grow', String(count)); // SAFE: segment width is the live scene count
            seg.hidden = count === 0;
            setTooltip(seg, `${stage}: ${count}`);
        });
        const clamped = Math.max(0, Math.min(100, percent));
        flowTickLine.style.setProperty('left', `${clamped}%`); // SAFE: tick position is the live percent
        flowTickLabel.style.setProperty('left', `${clamped}%`); // SAFE: tick position is the live percent
        flowTickLabel.setText(`${clamped}%`);
        flowLegend.empty();
        STAGE_ORDER.forEach(stage => {
            const label = flowLegend.createSpan({ cls: 'ert-apr-flow__legend-item' });
            const color = plugin.settings.publishStageColors[stage];
            label.style.setProperty('--ert-flow-color', color);
            label.createSpan({ cls: 'ert-apr-flow__legend-dot' });
            label.createSpan({ cls: 'ert-apr-flow__legend-text', text: `${stage} ${breakdown[stage] ?? 0}` }); // SAFE: a stage with no scenes has no count
        });
    };

    let trackingRun = 0;
    const refreshTrackingState = async (): Promise<void> => {
        const run = ++trackingRun;
        const selectedReport = getSelectedSocialReport(plugin);
        const bookTitle = selectedReport && missingReportBook(selectedReport, plugin.settings.books)
            ? t('ui.campaignManagerSection.unavailableBook')
            : resolveBookTitle(selectedReport ?? null, plugin.settings.books, plugin.getActiveBookTitle());
        flowBookBadge.setText(t('ui.authorProgressSection.flowBookLabel', { book: bookTitle }));

        try {
            const scenes = selectedReport
                ? await aprService.loadReportScenes(selectedReport)
                : await getAllScenes(app, plugin);
            if (run !== trackingRun) return;
            const progressState = aprService.resolveProgressState(scenes);
            lastKnownSceneCount = progressState.sceneCount;
            flowSceneCountEl.setText(progressState.mode !== 'date' && progressState.effectiveDenominator > progressState.sceneCount
                ? t('ui.authorProgressSection.sceneGoalCount', { count: progressState.sceneCount, goal: progressState.effectiveDenominator })
                : tCount('scene', progressState.sceneCount));
            const storedTarget = plugin.settings.authorProgress?.defaults.aprTargetSceneCount;
            updateStageUI(progressState.mode, progressState.displayStage, progressState.trackedStage, composeStageNote(progressState.mode));
            seedTargetCount(progressState.sceneCount, storedTarget);
            renderFlowBar(progressState.stageBreakdown, progressState.percent,
                progressState.mode === 'date' ? 0 : progressState.effectiveDenominator - progressState.sceneCount);
            seedDateRange();
        } catch {
            if (run !== trackingRun) return;
            const trackedStage = plugin.settings.authorProgress?.defaults.aprTrackedStage ?? 'Zero'; // SAFE: Zero is the shipped tracked stage
            const mode = (plugin.settings.authorProgress?.defaults.aprProgressMode ?? 'stage'); // SAFE: stage tracking is the shipped progress mode
            lastKnownSceneCount = 0;
            flowSceneCountEl.setText(tCount('scene', 0));
            const storedTarget = plugin.settings.authorProgress?.defaults.aprTargetSceneCount;
            updateStageUI(mode, trackedStage, trackedStage, composeStageNote(mode));
            seedTargetCount(0, storedTarget);
            renderFlowBar({ Zero: 0, Author: 0, House: 0, Press: 0 }, 0);
            seedDateRange();
        }
    };

    modeDropdown.onChange(async (val) => {
        if (isUpdatingMode) return;
        if (!plugin.settings.authorProgress) return;
        const nextMode = (val === 'date' || val === 'full' ? val : 'stage');
        plugin.settings.authorProgress.defaults.aprProgressMode = nextMode;
        await plugin.saveSettings();
        await refreshTrackingState();
        refreshReports();
    });

    trackedStageDropdown.onChange(async (val) => {
        if (isUpdatingMode || !plugin.settings.authorProgress) return;
        const nextStage = STAGE_ORDER.find(stage => stage === val) ?? 'Zero'; // SAFE: the dropdown offers only stages; Zero is the shipped tracked stage
        plugin.settings.authorProgress.defaults.aprTrackedStage = nextStage;
        await plugin.saveSettings();
        await refreshTrackingState();
        refreshReports();
    });

    const commitTargetSceneCount = async (rawValue: string, fallbackSceneCount: number): Promise<void> => {
        if (!plugin.settings.authorProgress) return;
        const trimmed = rawValue.trim();
        if (!trimmed) {
            plugin.settings.authorProgress.defaults.aprTargetSceneCount = undefined;
        } else {
            const parsed = Number.parseInt(trimmed, 10);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                plugin.settings.authorProgress.defaults.aprTargetSceneCount = undefined;
            } else {
                plugin.settings.authorProgress.defaults.aprTargetSceneCount = Math.max(parsed, fallbackSceneCount);
            }
        }
        await plugin.saveSettings();
        await refreshTrackingState();
        refreshReports();
    };

    // SAFE: settings sections manage their own listener cleanup via the Obsidian settings tab lifecycle.
    targetCountInput.inputEl.addEventListener('blur', () => {
        if (isUpdatingTarget) return;
        void commitTargetSceneCount(targetCountInput.getValue(), lastKnownSceneCount);
    });
    // SAFE: settings sections manage their own listener cleanup via the Obsidian settings tab lifecycle.
    targetCountInput.inputEl.addEventListener('keydown', (evt: KeyboardEvent) => {
        if (evt.key === 'Enter') {
            evt.preventDefault();
            targetCountInput.inputEl.blur();
        }
    });
    // SAFE: settings sections manage their own listener cleanup via the Obsidian settings tab lifecycle.
    targetCountResetBtn.addEventListener('click', () => { void (async () => {
        if (!plugin.settings.authorProgress) return;
        plugin.settings.authorProgress.defaults.aprTargetSceneCount = undefined;
        await plugin.saveSettings();
        await refreshTrackingState();
        refreshReports();
    })(); });

    dateRangeInput.onChange(() => {
        clearDateInputState();
    });

    const handleDateRangeBlur = async (): Promise<void> => {
        if (!plugin.settings.authorProgress) return;
        clearDateInputState();
        const raw = dateRangeInput.getValue().trim();
        if (!raw) {
            plugin.settings.authorProgress.defaults.aprProgressDateStart = undefined;
            plugin.settings.authorProgress.defaults.aprProgressDateTarget = undefined;
            await plugin.saveSettings();
            await refreshTrackingState();
            refreshReports();
            return;
        }
        const parsed = parseDateRange(raw);
        if (!parsed.start || !parsed.target) {
            flashDateInput(dateInputErrorClass, 2000);
            return;
        }
        plugin.settings.authorProgress.defaults.aprProgressDateStart = parsed.start;
        plugin.settings.authorProgress.defaults.aprProgressDateTarget = parsed.target;
        await plugin.saveSettings();
        dateRangeInput.setValue(formatDateRange(parsed.start, parsed.target));
        flashDateInput(dateInputSuccessClass, 1000);
        await refreshTrackingState();
        refreshReports();
    };

    // SAFE: settings sections manage their own listener cleanup via the Obsidian settings tab lifecycle.
    dateRangeInput.inputEl.addEventListener('blur', () => { void handleDateRangeBlur(); });
    // SAFE: settings sections manage their own listener cleanup via the Obsidian settings tab lifecycle.
    dateRangeInput.inputEl.addEventListener('keydown', (evt: KeyboardEvent) => {
        if (evt.key === 'Enter') {
            evt.preventDefault();
            dateRangeInput.inputEl.blur();
        }
    });

    refreshReports = renderCampaignManagerSection({
        app,
        plugin,
        containerEl: section,
        onRedraw: () => {
            drawHeader();
            void refreshTrackingState();
        }
    });

    void refreshTrackingState();

    // Refresh header, flow meter, and active report preview when the active book
    // changes or openSocialReport(reportId) navigates directly to a report.
    return () => {
        drawHeader();
        refreshReports();
    };
}
