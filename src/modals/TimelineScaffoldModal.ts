import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Date Scaffold
 * One screen: every scene in book order, a proposed date for each undated
 * one, and Apply. The author picks the spacing, moves any date, and can let
 * a move ripple through the scenes after it. No text is read and no AI is used.
 */

import { App, Modal, Menu, ButtonComponent, Notice, setIcon, ToggleComponent } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { TFile } from 'obsidian';
import type { TimelineItem } from '../types';
import { t, tCount } from '../i18n';
import {
    type PatternPresetId,
    type RepairSceneEntry,
    type SessionDiffModel,
    type TimeBucket,
    SCAFFOLD_PATTERNS,
    TIME_BUCKET_HOURS,
    TIME_BUCKET_LABELS,
    describeWeekday,
    describeWhenLabel,
    getEffectiveWhen,
    keepsDateOnly,
    keepsUnreadableWhen,
    wasWrittenDateOnly
} from '../timelineRepair/types';
import type { FrontmatterUpdate } from '../timelineRepair/types';
import { detectTimeBucket, runPatternSync } from '../timelineRepair/patternSync';
import { buildSharedSceneNoteFileMap, loadScopedSceneNotes, mapSharedSceneNotesToTimelineItems } from '../timeline/sharedSceneNotes';
import {
    createSession,
    editSceneWhen,
    shiftSceneDays,
    setSceneTimeBucket,
    toggleRippleMode,
    undo,
    redo,
    canUndo,
    canRedo,
    getChangedCount,
    getNeedsReviewCount
} from '../timelineRepair/sessionDiff';
import { readWhenHistory, readWhenChangeLog } from '../timelineRepair/whenChangeLog';
import { prepareUpdates, writeFrontmatterUpdates, formatUpdateWhen } from '../timelineRepair/frontmatterWriter';
import { getActiveFrontmatterMappings } from '../utils/frontmatter';
import {
    buildSnapshotFromFiles,
    saveTimelineSnapshot,
    getLatestTimelineSnapshot,
    listTimelineSnapshots,
    restoreTimelineSnapshot,
    type SnapshotMeta
} from '../timelineRepair/timelineSnapshot';
import { createLocalDate, formatWhenDate, formatWhenForYaml, parseWhenField } from '../utils/date';
import { renderWithYamlTokens } from '../utils/yamlTokenRender';
import { whenTextHasClock } from '../utils/whenFormat';
import { homeDateToSceneWhen, sceneWhenToHomeDate } from '../utils/sceneClock';
import { zoneCity, zoneProblemMessage } from '../utils/sceneClockLabel';
import { confirmWithErtModal } from './ErtConfirmModal';
import { buildTimelineAuditAiContextKey } from '../services/TimelineAuditAiService';
import { ERT_CLASSES } from '../ui/classes';
import { createModalBar } from '../ui/modalBar';

const TIME_OF_DAY_ICONS: Array<{ id: TimeBucket; icon: string }> = [
    { id: 'morning', icon: 'sunrise' },
    { id: 'afternoon', icon: 'sun' },
    { id: 'evening', icon: 'sunset' },
    { id: 'night', icon: 'moon' }
];

export class TimelineScaffoldModal extends Modal {
    private readonly plugin: RadialTimelinePlugin;

    // Scene data
    private scenes: TimelineItem[] = [];
    private files: Map<string, TFile> = new Map();

    // The proposal and the author's changes to it
    private session: SessionDiffModel | null = null;
    private pattern: PatternPresetId = 'beats2';
    /** Where the pattern starts. Used only when no scene in the book has a date. */
    private anchorWhen: Date = TimelineScaffoldModal.defaultAnchor();
    private filterNeedsReview = false;

    // One-shot row highlights after an edit
    private lastEditedIndex?: number;
    private lastRippledIndices = new Set<number>();

    // UI references
    private sceneListEl?: HTMLElement;
    private needsReviewPillEl?: HTMLElement;
    private undoBtnEl?: HTMLButtonElement;
    private redoBtnEl?: HTMLButtonElement;
    private applyBtn?: ButtonComponent;

    constructor(app: App, plugin: RadialTimelinePlugin) {
        super(app);
        this.plugin = plugin;
    }

    private static defaultAnchor(): Date {
        const today = new Date();
        today.setHours(TIME_BUCKET_HOURS.morning, 0, 0, 0);
        return today;
    }

    async onOpen(): Promise<void> {
        const { contentEl, modalEl, titleEl } = this;
        titleEl.setText('');
        modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-timeline-repair-modal-shell');
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-timeline-repair-modal');

        const sceneNotes = await loadScopedSceneNotes(this.plugin);
        this.scenes = mapSharedSceneNotesToTimelineItems(sceneNotes);
        this.files = buildSharedSceneNoteFileMap(sceneNotes);

        this.buildSession();
        this.render();

        this.scope.register(['Mod'], 'z', () => this.handleUndo());
        this.scope.register(['Mod', 'Shift'], 'z', () => this.handleRedo());
    }

    private get datedCount(): number {
        return this.scenes.filter(scene => scene.when instanceof Date).length;
    }

    /**
     * Propose dates from the current spacing, replacing any review in
     * progress. Ripple stays as the author set it.
     */
    private buildSession(): void {
        const inputs = this.scenes
            .flatMap(scene => {
                const file = scene.path ? this.files.get(scene.path) : undefined;
                return file ? [{ scene, file }] : [];
            })
            // A row's index is its place in the session, which the edits use.
            .map((input, index) => ({ ...input, manuscriptIndex: index }));

        const rippleEnabled = this.session?.rippleEnabled === true;
        // The start date is typed on the clock of the scene it dates (the first undated one): 8:00 for a scene in Rome is 8:00 in Rome.
        const firstToDate = inputs.find(({ scene }) => !(scene.when instanceof Date) && scene.date.trim() === '' && !scene.timeZoneProblem);
        const anchorWhen = sceneWhenToHomeDate(this.anchorWhen, firstToDate?.scene.readsOn);
        this.session = {
            ...createSession(runPatternSync(inputs, { anchorWhen, patternPreset: this.pattern }), this.plugin.settings.planetaryProfiles),
            rippleEnabled
        };
    }

    /**
     * Change the spacing or the start date. Either one rebuilds every proposed
     * date, so the author is asked first when the review holds their own edits.
     */
    private async rebuildWith(change: () => void): Promise<void> {
        if (this.session && canUndo(this.session)) {
            const confirmed = await this.confirm({
                title: t('timelineScaffoldModal.rebuild.title'),
                body: t('timelineScaffoldModal.rebuild.body'),
                confirmLabel: t('timelineScaffoldModal.rebuild.confirmButton')
            });
            if (!confirmed) {
                this.render();
                return;
            }
        }
        change();
        this.buildSession();
        this.render();
    }

    // ========================================================================
    // Rendering
    // ========================================================================

    private render(): void {
        const { contentEl } = this;
        contentEl.empty();
        if (!this.session) return;

        // A When that cannot be read as a date is the author's text: it is kept, not filled.
        const keptAsWritten = this.scenes.filter(scene => !(scene.when instanceof Date) && (scene.date.trim() !== '' || scene.timeZoneProblem));
        const undatedCount = this.scenes.length - this.datedCount - keptAsWritten.length;
        // A readable date on a clock that can't be placed says why on its own row, not here.
        const unreadableCount = keptAsWritten.filter(scene => !scene.timeZoneProblem).length;

        const header = createModalBar(contentEl, 'ert-modal-header');
        const badgeRow = header.createDiv({ cls: 'ert-modal-badge-row' });
        badgeRow.createSpan({
            cls: 'ert-modal-badge',
            text: t('timelineScaffoldModal.header.badge', { scenes: tCount('scene', this.scenes.length), dated: this.datedCount })
        });
        const aiPill = badgeRow.createSpan({ cls: `${ERT_CLASSES.BADGE_PILL} ${ERT_CLASSES.BADGE_PILL_PRO} ert-timeline-tool-pill` });
        setIcon(aiPill.createSpan({ cls: ERT_CLASSES.BADGE_PILL_ICON }), 'circle-slash');
        aiPill.createSpan({ cls: ERT_CLASSES.BADGE_PILL_TEXT, text: t('timelineScaffoldModal.header.noAiPill') });
        header.createDiv({ cls: 'ert-modal-title', text: t('timelineScaffoldModal.header.title') });
        renderWithYamlTokens(
            contentEl.createDiv({ cls: 'ert-modal-subtitle' }),
            undatedCount > 0
                ? t('timelineScaffoldModal.header.subtitleFill', { undated: tCount('scene', undatedCount) })
                : t('timelineScaffoldModal.header.subtitleAllDated')
        );
        if (unreadableCount > 0) {
            renderWithYamlTokens(
                contentEl.createDiv({ cls: 'ert-modal-subtitle' }),
                t('timelineScaffoldModal.header.subtitleUnreadable', { scenes: tCount('scene', unreadableCount) })
            );
        }

        // Spacing only matters while there is something to fill.
        if (undatedCount > 0) this.renderSetup(contentEl);
        this.renderToolbar(contentEl);

        this.sceneListEl = contentEl.createDiv({ cls: 'ert-timeline-repair-scene-list' });
        this.renderSceneList();

        renderWithYamlTokens(
            contentEl.createDiv({ cls: 'ert-timeline-tool-snapshot-note' }),
            t('timelineScaffoldModal.footer.snapshotNote')
        );

        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });
        const restoreBtn = new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.footer.restoreButton'))
            .setDisabled(true)
            .onClick((evt) => {
                void this.openRestoreMenu(evt).catch((error: unknown) => {
                    console.error('[TimelineScaffold] Could not open the restore menu:', error);
                });
            });
        restoreBtn.buttonEl.addClass('ert-timeline-repair-restore-btn');
        void getLatestTimelineSnapshot(this.app).then(meta => {
            restoreBtn.setDisabled(!meta);
            setTooltip(restoreBtn.buttonEl, meta
                ? t('timelineScaffoldModal.footer.restoreTooltip', { label: meta.snapshot.displayLabel })
                : t('timelineScaffoldModal.footer.restoreEmptyTooltip'));
        }).catch((error: unknown) => {
            // Restore stays disabled: with no list of restore points there is nothing to offer.
            console.error('[TimelineScaffold] Could not read restore points:', error);
        });

        new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.footer.cancelButton'))
            .onClick(() => this.close());

        this.applyBtn = new ButtonComponent(buttonRow)
            .setCta()
            .onClick(() => { void this.applyChanges(); });

        this.refreshChrome();
    }

    /** Spacing choices, and a start date when the book has no date to start from. */
    private renderSetup(container: HTMLElement): void {
        const setup = container.createDiv({ cls: 'ert-timeline-repair-setup' });

        const patternRow = setup.createDiv({
            cls: 'ert-timeline-repair-pattern-grid',
            attr: { role: 'radiogroup' }
        });
        setAccessibleLabel(patternRow, t('timelineScaffoldModal.spacing.name'));
        for (const preset of Object.values(SCAFFOLD_PATTERNS)) {
            const isActive = preset.id === this.pattern;
            const option = patternRow.createDiv({
                cls: 'ert-timeline-repair-pattern-option',
                attr: { role: 'radio', tabindex: '0', 'aria-checked': isActive ? 'true' : 'false' }
            });
            option.toggleClass('ert-is-active', isActive);
            option.createDiv({ text: preset.label, cls: 'ert-timeline-repair-pattern-label' });
            option.createDiv({ text: preset.description, cls: 'ert-timeline-repair-pattern-desc' });

            const select = () => {
                if (preset.id === this.pattern) return;
                void this.rebuildWith(() => { this.pattern = preset.id; });
            };
            option.addEventListener('click', select);
            option.addEventListener('keydown', (e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    select();
                }
            });
        }

        // With a dated scene in the book, new dates continue from it and no
        // start date is needed, so none is shown.
        if (this.datedCount > 0) return;

        const startRow = setup.createDiv({ cls: 'ert-timeline-repair-start-row' });
        startRow.createSpan({ cls: 'ert-timeline-repair-start-label', text: t('timelineScaffoldModal.start.name') });
        const dateInput = startRow.createEl('input', { type: 'date', cls: 'ert-timeline-repair-date-input ert-input' });
        setAccessibleLabel(dateInput, t('timelineScaffoldModal.start.dateLabel'));
        dateInput.value = `${String(this.anchorWhen.getFullYear()).padStart(4, '0')}-${String(this.anchorWhen.getMonth() + 1).padStart(2, '0')}-${String(this.anchorWhen.getDate()).padStart(2, '0')}`;
        const timeInput = startRow.createEl('input', { type: 'time', cls: 'ert-timeline-repair-time-input ert-input' });
        setAccessibleLabel(timeInput, t('timelineScaffoldModal.start.timeLabel'));
        timeInput.value = `${String(this.anchorWhen.getHours()).padStart(2, '0')}:${String(this.anchorWhen.getMinutes()).padStart(2, '0')}`;

        const onChange = () => {
            const [year, month, day] = dateInput.value.split('-').map(Number);
            const [hour, minute] = timeInput.value.split(':').map(Number);
            // createLocalDate keeps a year below 100 as typed: `new Date(44, …)` is 1944.
            const typed = createLocalDate(year, month - 1, day, hour, minute);
            // A half-typed date or time is not a start date yet.
            if (!typed) return;
            void this.rebuildWith(() => { this.anchorWhen = typed; });
        };
        dateInput.addEventListener('change', onChange);
        timeInput.addEventListener('change', onChange);
    }

    private renderToolbar(container: HTMLElement): void {
        const session = this.session;
        if (!session) return;
        const toolbar = container.createDiv({ cls: 'ert-timeline-repair-filter-row' });

        this.needsReviewPillEl = toolbar.createDiv({
            cls: 'ert-timeline-repair-filter-pill',
            attr: { role: 'button', tabindex: '0' }
        });
        setTooltip(this.needsReviewPillEl, t('timelineScaffoldModal.list.needsReviewHelp'));
        const toggleFilter = () => {
            this.filterNeedsReview = !this.filterNeedsReview;
            this.renderSceneList();
            this.refreshChrome();
        };
        this.needsReviewPillEl.addEventListener('click', toggleFilter);
        this.needsReviewPillEl.addEventListener('keydown', (e) => {
            if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                toggleFilter();
            }
        });

        const rippleContainer = toolbar.createDiv({ cls: 'ert-timeline-repair-ripple-toggle' });
        rippleContainer.createSpan({ text: t('timelineScaffoldModal.list.ripple') });
        const rippleHelp = rippleContainer.createSpan({ cls: 'ert-timeline-repair-ripple-help' });
        setIcon(rippleHelp, 'help-circle');
        setTooltip(rippleHelp, t('timelineScaffoldModal.list.rippleHelp'));
        new ToggleComponent(rippleContainer)
            .setValue(session.rippleEnabled)
            .onChange(() => {
                if (this.session) this.session = toggleRippleMode(this.session);
            });

        const historyGroup = toolbar.createDiv({ cls: 'ert-timeline-repair-history-group' });
        this.undoBtnEl = historyGroup.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-history-btn' });
        setIcon(this.undoBtnEl, 'undo-2');
        setTooltip(this.undoBtnEl, t('timelineScaffoldModal.list.undoTooltip'));
        this.undoBtnEl.addEventListener('click', () => this.handleUndo());
        this.redoBtnEl = historyGroup.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-history-btn' });
        setIcon(this.redoBtnEl, 'redo-2');
        setTooltip(this.redoBtnEl, t('timelineScaffoldModal.list.redoTooltip'));
        this.redoBtnEl.addEventListener('click', () => this.handleRedo());
    }

    /** Everything outside the list that follows the session: counts, Apply, undo and redo. */
    private refreshChrome(): void {
        if (!this.session) return;
        const changedCount = getChangedCount(this.session);
        const reviewCount = getNeedsReviewCount(this.session);

        if (this.needsReviewPillEl) {
            this.needsReviewPillEl.setText(t('timelineScaffoldModal.list.filterNeedsReview', { count: reviewCount }));
            this.needsReviewPillEl.toggleClass('ert-has-warnings', reviewCount > 0);
            this.needsReviewPillEl.toggleClass('ert-is-active', this.filterNeedsReview);
            this.needsReviewPillEl.toggleClass('ert-is-hidden', reviewCount === 0 && !this.filterNeedsReview);
        }
        this.applyBtn
            ?.setButtonText(changedCount > 0
                ? t('timelineScaffoldModal.footer.applyButtonCount', { dates: tCount('date', changedCount) })
                : t('timelineScaffoldModal.footer.applyButton'))
            .setDisabled(changedCount === 0);
        if (this.undoBtnEl) this.undoBtnEl.disabled = !canUndo(this.session);
        if (this.redoBtnEl) this.redoBtnEl.disabled = !canRedo(this.session);
    }

    private renderSceneList(): void {
        if (!this.sceneListEl || !this.session) return;
        this.sceneListEl.empty();

        const entries = this.filterNeedsReview
            ? this.session.entries.filter(entry => entry.needsReview)
            : this.session.entries;

        if (entries.length === 0) {
            this.sceneListEl.createDiv({
                cls: 'ert-timeline-repair-empty',
                text: this.scenes.length === 0
                    ? t('timelineScaffoldModal.list.noScenes')
                    : t('timelineScaffoldModal.list.emptyFilter')
            });
            return;
        }

        // Rows stay in book order, so a row never moves while it is edited.
        for (const entry of entries) {
            this.renderSceneRow(entry);
        }

        // The highlights fire once per edit.
        this.lastEditedIndex = undefined;
        this.lastRippledIndices = new Set();
    }

    /** The one word that says what Apply does to this scene, if anything. */
    private rowChip(entry: RepairSceneEntry): { label: string; className: string } | null {
        if (entry.needsReview) return { label: t('timelineScaffoldModal.list.chipNeedsReview'), className: 'needs-review' };
        if (entry.isFlashback && !entry.isChanged) {
            return { label: entry.flashbackLabel ?? t('timelineScaffoldModal.list.chipFlashback'), className: 'flashback' }; // SAFE: a flashback is always given its label where it is detected
        }
        if (keepsUnreadableWhen(entry)) {
            // A date on a clock that can't be read (a Time zone that names no zone, or another world) is placed nowhere, not unreadable.
            const label = entry.scene.timeZoneProblem ? t('timelineScaffoldModal.list.chipCantPlace') : t('timelineScaffoldModal.list.chipCantRead');
            return { label, className: 'cant-read' };
        }
        if (entry.originalWhen === null && !entry.whenUnreadable) return { label: t('timelineScaffoldModal.list.chipNew'), className: 'new' };
        if (!entry.isChanged) return null;
        return entry.source === 'manual'
            ? { label: t('timelineScaffoldModal.list.chipEdited'), className: 'edited' }
            : { label: t('timelineScaffoldModal.list.chipShifted'), className: 'shifted' };
    }

    private renderSceneRow(entry: RepairSceneEntry): void {
        if (!this.sceneListEl) return;

        const index = entry.manuscriptIndex;
        // The review places scenes on the home clock; each row shows its scene's own
        // clock, the When that Apply writes (10:15 PM for a scene in Rome, not 3:15 PM).
        const readsOn = entry.scene.readsOn;
        const effectiveWhen = homeDateToSceneWhen(getEffectiveWhen(entry), readsOn);
        const currentBucket = detectTimeBucket(effectiveWhen);
        const awayPlace = readsOn?.away ? zoneCity(readsOn.zone) : '';
        const inPlace = awayPlace ? ` · ${t('timelineScaffoldModal.list.inPlace', { place: awayPlace })}` : '';
        // A day with no clock time shows as a day: no "12:00", no "Noon".
        const dateOnly = keepsDateOnly(entry);

        const card = this.sceneListEl.createDiv({ cls: 'ert-timeline-repair-scene-card' });
        card.dataset.scaffoldSceneIndex = String(index);
        card.setAttribute('tabindex', '0'); // the row's buttons appear on hover, and on focus for the keyboard
        card.toggleClass('ert-needs-review', entry.needsReview);
        card.toggleClass('ert-is-unchanged', !entry.isChanged);
        card.toggleClass('ert-is-just-edited', this.lastEditedIndex === index);
        card.toggleClass('ert-is-rippled', this.lastRippledIndices.has(index));

        const whenArea = card.createDiv({ cls: 'ert-timeline-repair-when-area' });
        const titleRow = whenArea.createDiv({ cls: 'ert-timeline-repair-line1' });
        titleRow.createSpan({
            text: entry.scene.title || t('timelineScaffoldModal.list.untitled'),
            cls: 'ert-timeline-repair-scene-title'
        });
        const chip = this.rowChip(entry);
        if (chip) {
            titleRow.createSpan({
                cls: `ert-timeline-repair-compliance-chip ert-compliance-${chip.className}`,
                text: chip.label
            });
        }

        const proposedLine = whenArea.createDiv({ cls: 'ert-timeline-repair-proposed-when' });
        if (keepsUnreadableWhen(entry)) {
            // The author's own text, kept as written. The arrows and times of
            // day below set a date for the scene in its place.
            proposedLine.createSpan({ text: entry.originalWhenRaw ?? '', cls: 'ert-timeline-repair-proposed-date' }); // SAFE: an unreadable When always has its raw text
            proposedLine.createSpan({
                text: ` · ${entry.scene.timeZoneProblem
                    ? t('timelineScaffoldModal.list.zoneProblemLabel', { reason: zoneProblemMessage(entry.scene.timeZoneProblem) })
                    : t('timelineScaffoldModal.list.cantReadLabel')}`,
                cls: 'ert-timeline-repair-proposed-bucket'
            });
        } else {
            const proposedDisplay = dateOnly ? formatWhenDate(effectiveWhen) : formatWhenForYaml(effectiveWhen);
            proposedLine.createSpan({ text: proposedDisplay, cls: 'ert-timeline-repair-proposed-date' });
            proposedLine.createSpan({
                text: ` · ${dateOnly ? describeWeekday(effectiveWhen) : describeWhenLabel(effectiveWhen, currentBucket)}${inPlace}`,
                cls: 'ert-timeline-repair-proposed-bucket'
            });
        }

        // The When the scene has now, under the one Apply would write.
        if (entry.whenUnreadable && entry.isChanged) {
            whenArea.createDiv({
                cls: 'ert-timeline-repair-original-when',
                text: t('timelineScaffoldModal.list.wasText', { text: entry.originalWhenRaw ?? '' }) // SAFE: an unreadable When always has its raw text
            });
        } else if (entry.originalWhen && entry.isChanged) {
            const originalDateOnly = wasWrittenDateOnly(entry);
            const original = homeDateToSceneWhen(entry.originalWhen, readsOn);
            const originalDisplay = originalDateOnly ? formatWhenDate(original) : formatWhenForYaml(original);
            const originalLabel = originalDateOnly
                ? describeWeekday(original)
                : describeWhenLabel(original, detectTimeBucket(original));
            whenArea.createDiv({
                cls: 'ert-timeline-repair-original-when',
                text: t('timelineScaffoldModal.list.was', { date: originalDisplay, label: originalLabel })
            });
        }

        // A scene on a clock that can't be read has no clock to write a date on: its row only says why.
        if (entry.scene.timeZoneProblem) return;

        const controls = card.createDiv({ cls: 'ert-timeline-repair-controls' });
        const iconButton = (icon: string, label: string, onClick: (evt: MouseEvent) => void): HTMLButtonElement => {
            const button = controls.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-row-btn' });
            button.dataset.scaffoldControl = icon;
            setIcon(button, icon);
            setTooltip(button, label);
            button.addEventListener('click', (evt) => {
                evt.stopPropagation();
                onClick(evt);
            });
            return button;
        };

        iconButton('chevron-left', t('timelineScaffoldModal.list.dayBack'), () => this.applyEdit(index, session => shiftSceneDays(session, index, -1)));
        for (const bucket of TIME_OF_DAY_ICONS) {
            const button = iconButton(bucket.icon, TIME_BUCKET_LABELS[bucket.id], () =>
                this.applyEdit(index, session => setSceneTimeBucket(session, index, TIME_BUCKET_HOURS[bucket.id])));
            button.toggleClass('ert-is-active', !dateOnly && !keepsUnreadableWhen(entry) && bucket.id === currentBucket);
        }
        iconButton('chevron-right', t('timelineScaffoldModal.list.dayForward'), () => this.applyEdit(index, session => shiftSceneDays(session, index, 1)));
        iconButton('history', t('timelineScaffoldModal.list.historyTooltip'), (evt) => {
            void this.openSceneHistoryMenu(evt, entry).catch((error: unknown) => {
                console.error('[TimelineScaffold] Could not read the scene date history:', error);
            });
        });
    }

    // ========================================================================
    // Edits
    // ========================================================================

    /** Run one edit on the session, then show it: the edited row and any rows Ripple moved. */
    private applyEdit(index: number, edit: (session: SessionDiffModel) => SessionDiffModel): void {
        if (!this.session) return;
        const before = this.session;
        try {
            this.session = edit(before);
        } catch (error) {
            // A scene on a world that has left Planetary time can't be moved by its own days: nothing moves.
            new Notice(error instanceof Error ? error.message : String(error));
            return;
        }
        if (this.session === before) return;

        const operation = this.session.undoStack[this.session.undoStack.length - 1];
        this.lastEditedIndex = index;
        this.lastRippledIndices = new Set(operation.rippled.map(change => change.sceneIndex));
        this.refreshAfterSessionChange(index);
    }

    private handleUndo(): boolean {
        if (!this.session || !canUndo(this.session)) return false;
        this.session = undo(this.session);
        this.refreshAfterSessionChange();
        return true;
    }

    private handleRedo(): boolean {
        if (!this.session || !canRedo(this.session)) return false;
        this.session = redo(this.session);
        this.refreshAfterSessionChange();
        return true;
    }

    /** Keep the focused row or button reachable when the list is rebuilt. */
    private refreshAfterSessionChange(editedIndex?: number): void {
        const list = this.sceneListEl;
        const active = list?.ownerDocument.activeElement?.closest<HTMLElement>('[data-scaffold-scene-index]');
        const focusedRow = active && list?.contains(active) ? active : null;
        const index = focusedRow?.dataset.scaffoldSceneIndex ?? editedIndex?.toString();
        const control = focusedRow
            ? list?.ownerDocument.activeElement?.closest<HTMLElement>('[data-scaffold-control]')?.dataset.scaffoldControl
            : undefined;
        const scrollTop = list?.scrollTop ?? 0;
        this.renderSceneList();
        this.refreshChrome();
        if (list) list.scrollTop = scrollTop;
        if (index === undefined || !list) return;

        const row = list.querySelector<HTMLElement>(`[data-scaffold-scene-index="${index}"]`);
        const button = control ? row?.querySelector<HTMLElement>(`[data-scaffold-control="${control}"]`) : null;
        // A row that no longer needs review can leave the filtered list.
        (button ?? row ?? this.needsReviewPillEl)?.focus({ preventScroll: true });
    }

    /**
     * Menu of this scene's past date changes, newest first. Picking one puts
     * back the date the scene had before that change: into the review, so it
     * is written with the next Apply.
     */
    private async openSceneHistoryMenu(evt: MouseEvent, entry: RepairSceneEntry): Promise<void> {
        const records = await readWhenHistory(this.app, entry.file.path, 10);
        const menu = new Menu();

        if (records.length === 0) {
            menu.addItem(item => item
                .setTitle(t('timelineScaffoldModal.list.historyEmpty'))
                .setDisabled(true));
        }

        for (const record of records) {
            const stamp = new Date(record.ts).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit'
            });
            // A past When is on the scene's own clock; the review holds the home clock.
            const earlierLocal = record.prev ? parseWhenField(record.prev) : null;
            const earlier = earlierLocal ? sceneWhenToHomeDate(earlierLocal, entry.scene.readsOn) : null;
            menu.addItem(item => {
                item.setTitle(t('timelineScaffoldModal.list.historyItem', {
                    stamp,
                    prev: record.prev ?? '—', // SAFE: change-log display — the em dash marks "no previous value" in the before column
                    next: record.next
                }));
                if (earlier && record.prev) {
                    // A day-only entry puts back a day, not that day at noon.
                    const earlierDateOnly = !whenTextHasClock(record.prev);
                    item.setIcon('undo-2');
                    item.onClick(() => this.applyEdit(entry.manuscriptIndex, session => editSceneWhen(session, entry.manuscriptIndex, earlier, earlierDateOnly)));
                } else {
                    item.setDisabled(true);
                }
            });
        }
        menu.showAtMouseEvent(evt);
    }

    // ========================================================================
    // Apply
    // ========================================================================

    private async applyChanges(): Promise<void> {
        if (!this.session) return;

        // One list of updates feeds both the snapshot and the write, so the
        // snapshot records exactly the values that are about to be written.
        let updates: FrontmatterUpdate[];
        try {
            updates = prepareUpdates(this.session);
        } catch (error) {
            // A When on another world's calendar that can't be written there: nothing is written.
            new Notice(error instanceof Error ? error.message : String(error));
            return;
        }
        if (updates.length === 0) return;

        const confirmed = await this.confirm({
            title: t('timelineScaffoldModal.apply.confirmTitle'),
            body: t('timelineScaffoldModal.apply.confirmBody', { scenes: tCount('scene', updates.length) }),
            confirmLabel: t('timelineScaffoldModal.apply.confirmButton', { dates: tCount('date', updates.length) })
        });
        if (!confirmed) return;

        // Capture the restore point BEFORE writing. If it cannot be saved,
        // nothing is written: the snapshot is what makes a bulk write safe.
        const mappings = getActiveFrontmatterMappings(this.plugin.settings);
        try {
            const snapshot = await buildSnapshotFromFiles(
                this.app,
                updates.map(update => ({ file: update.file, appliedWhen: formatUpdateWhen(update) })),
                'scaffold',
                { patternPreset: this.pattern },
                mappings
            );
            await saveTimelineSnapshot(this.app, snapshot);
        } catch (error) {
            new Notice(t('timelineScaffoldModal.apply.snapshotFailedNotice', {
                message: error instanceof Error ? error.message : String(error)
            }));
            return;
        }

        const result = await writeFrontmatterUpdates(this.app, updates, { mappings });
        if (result.conflicts.length > 0) {
            new Notice(t('timelineScaffoldModal.apply.conflictNotice', {
                names: result.conflicts.map(file => file.basename).join(', ')
            }), 0);
        }
        if (result.failed > 0) {
            new Notice(t('timelineScaffoldModal.apply.partialNotice', { dates: tCount('date', result.success), failed: result.failed }), 0);
        } else if (result.success > 0) {
            new Notice(t('timelineScaffoldModal.apply.successNotice', { dates: tCount('date', result.success) }));
        }
        if (result.success > 0) this.discardDateAuditScan();
        this.close();
    }

    // ========================================================================
    // Restore
    // ========================================================================

    /** Every restore point, newest first: an author several applies deep can go back to any of them. */
    private async openRestoreMenu(evt: MouseEvent): Promise<void> {
        const metas = await listTimelineSnapshots(this.app);
        const menu = new Menu();
        for (const meta of metas.slice(0, 10)) {
            const tool = meta.snapshot.tool === 'audit'
                ? t('timelineScaffoldModal.restore.toolAudit')
                : t('timelineScaffoldModal.restore.toolScaffold');
            menu.addItem(item => item
                .setTitle(t('timelineScaffoldModal.restore.menuItem', {
                    label: meta.snapshot.displayLabel,
                    scenes: tCount('scene', meta.snapshot.entries.length),
                    tool
                }))
                .setIcon('history')
                .onClick(() => { void this.handleRestoreSnapshot(meta); }));
        }
        menu.showAtMouseEvent(evt);
    }

    private async handleRestoreSnapshot(meta: SnapshotMeta): Promise<void> {
        // Restore rewrites scene notes, so it asks first like Apply does.
        const confirmed = await this.confirm({
            title: t('timelineScaffoldModal.restore.confirmTitle'),
            body: t('timelineScaffoldModal.restore.confirmBody', {
                scenes: tCount('scene', meta.snapshot.entries.length),
                label: meta.snapshot.displayLabel
            }),
            confirmLabel: t('timelineScaffoldModal.restore.confirmButton')
        });
        if (!confirmed) return;

        try {
            const result = await restoreTimelineSnapshot(this.app, meta, await readWhenChangeLog(this.app), getActiveFrontmatterMappings(this.plugin.settings));
            const sceneNames = (paths: string[]): string =>
                paths.map(path => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')).join(', ');
            if (result.changedSincePaths.length > 0) {
                new Notice(t('timelineScaffoldModal.restore.changedSinceNotice', {
                    names: sceneNames(result.changedSincePaths)
                }), 0);
            }
            if (result.unverifiedPaths.length > 0) {
                new Notice(t('timelineScaffoldModal.restore.unverifiedNotice', {
                    names: sceneNames(result.unverifiedPaths)
                }), 0);
            }
            if (result.noFrontmatterPaths.length > 0) {
                new Notice(t('timelineScaffoldModal.restore.noFrontmatterNotice', {
                    names: sceneNames(result.noFrontmatterPaths)
                }), 0);
            }
            new Notice(result.failed > 0
                ? t('timelineScaffoldModal.restore.partialNotice', { scenes: tCount('scene', result.restored), failed: result.failed })
                : t('timelineScaffoldModal.restore.successNotice', { restored: result.restored, scenes: tCount('scene', result.total) }));
            if (result.restored > 0) this.discardDateAuditScan();
            this.close();
        } catch (error) {
            new Notice(t('timelineScaffoldModal.restore.failedNotice', { error: error instanceof Error ? error.message : String(error) }));
        }
    }

    /**
     * A Timeline Date Audit AI scan of this book read the dates as they were.
     * Once this dialog changes them, its suggestions no longer describe the book.
     */
    private discardDateAuditScan(): void {
        this.plugin.getTimelineAuditAiService().invalidateBook(buildTimelineAuditAiContextKey(this.plugin));
    }

    /** Every question this modal asks. Closing the dialog any other way answers no. */
    private confirm(options: { title: string; body: string; confirmLabel: string }): Promise<boolean> {
        return confirmWithErtModal(this.app, {
            title: options.title,
            message: options.body,
            confirmText: options.confirmLabel,
            cancelText: t('timelineScaffoldModal.footer.cancelButton')
        });
    }
}

export default TimelineScaffoldModal;
