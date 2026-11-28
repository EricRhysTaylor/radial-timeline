import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Repair Wizard Modal
 * Two-phase modal: configuration wizard + review/edit UI for rapid human correction.
 */

import { App, Modal, Menu, ButtonComponent, Notice, debounce, setIcon, ToggleComponent } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { EventRef, TFile, WorkspaceLeaf } from 'obsidian';
import type { TimelineItem } from '../types';
import { t, tCount } from '../i18n';
import {
    type RepairPipelineConfig,
    type RepairPipelineResult,
    type SessionDiffModel,
    type ModalPhase,
    type PatternPresetId,
    type RepairSceneEntry,
    type TimeBucket,
    SCAFFOLD_PATTERNS,
    TIME_BUCKET_HOURS,
    TIME_BUCKET_LABELS,
    describeWeekday,
    describeWhenLabel,
    getEffectiveWhen,
    keepsDateOnly,
    wasWrittenDateOnly
} from '../timelineRepair/types';
import { flagTemporalIssues } from '../timelineRepair/temporalFlags';
import { runRepairPipeline } from '../timelineRepair/RepairPipeline';
import { buildSharedSceneNoteFileMap, loadScopedSceneNotes, mapSharedSceneNotesToTimelineItems } from '../timeline/sharedSceneNotes';
import {
    createSession,
    editSceneWhen,
    shiftSceneDays,
    shiftSceneHours,
    setSceneTimeBucket,
    toggleRippleMode,
    toggleRippleIncludeAnchored,
    undo,
    redo,
    canUndo,
    canRedo,
    getChangedCount,
    getNeedsReviewCount
} from '../timelineRepair/sessionDiff';
import { readWhenHistory, readWhenChangeLog, clearWhenChangeLog } from '../timelineRepair/whenChangeLog';
import { detectTimeBucket } from '../timelineRepair/patternSync';
import { prepareUpdates, writeFrontmatterUpdates, formatUpdateWhen, getChangeSummary } from '../timelineRepair/frontmatterWriter';
import {
    buildSnapshotFromFiles,
    saveTimelineSnapshot,
    getLatestTimelineSnapshot,
    listTimelineSnapshots,
    restoreTimelineSnapshot,
    type SnapshotMeta
} from '../timelineRepair/timelineSnapshot';
import { buildScaffoldPreview } from '../timelineRepair/scaffoldPreview';
import { createLocalDate, formatWhenDate, formatWhenForYaml, parseWhenField } from '../utils/date';
import { renderWithYamlTokens } from '../utils/yamlTokenRender';
import { TimelineAuditModal } from './TimelineAuditModal';

// ============================================================================
// Modal Class
// ============================================================================

export class TimelineScaffoldModal extends Modal {
    private readonly plugin: RadialTimelinePlugin;

    // State
    private phase: ModalPhase = 'config';
    private config: RepairPipelineConfig | null = null;
    private result: RepairPipelineResult | null = null;
    private session: SessionDiffModel | null = null;
    private abortController: AbortController | null = null;

    // Scene data
    private scenes: TimelineItem[] = [];
    private files: Map<string, TFile> = new Map();

    // UI references
    private sceneListEl?: HTMLElement;
    private summaryBarEl?: HTMLElement;
    private needsReviewPillEl?: HTMLElement;
    /**
     * Manuscript index of the scene the user just edited, if any. Reset after
     * the next render. The matching row gets a one-shot pulse animation and is
     * scrolled into view so the author doesn't lose track of it after edits.
     */
    private lastEditedSceneIndex?: number;
    /**
     * Manuscript indices of scenes that were shifted by Ripple cascade in the
     * most recent edit (excludes the directly-edited row). These get a quieter
     * pulse so the author can see the cascade in action. Reset after render.
     */
    private lastRippledIndices?: Set<number>;
    /**
     * Manuscript indices of scenes whose effective When matches another
     * scene's effective When. Computed at render time from the current
     * session, so edit-induced duplicates are caught live.
     */
    private duplicateWhenIndices: Set<number> = new Set();
    /**
     * Frozen chronological order (scene paths) used to render the list. Edits
     * keep this snapshot stable so rows don't jump mid-click. The snapshot is
     * cleared on filter/mode changes and on a debounced timer after the last
     * edit, at which point the next render re-sorts to the new chronology.
     */
    private chronoOrderSnapshot?: string[];
    private pendingResortEditIndex?: number;
    private readonly resortAfterEdits = debounce(() => {
        this.chronoOrderSnapshot = undefined;
        this.lastEditedSceneIndex = this.pendingResortEditIndex;
        this.pendingResortEditIndex = undefined;
        this.renderSceneList();
    }, 500, true);

    // Review filters
    private filterNeedsReview = false;
    private filterKeywordDerived = false;

    // Open-note awareness (passive highlighting only)
    private openNotePaths: Set<string> = new Set();
    private workspaceEventRefs: EventRef[] = [];

    // Audit handoff: paths the author has marked for "send to Audit".
    // Auto-included on session build (Needs Review or Cue-adjusted), then
    // user-toggleable per row. Lives in the Scaffold modal only — never
    // written to YAML, never persisted between sessions.
    private auditIncluded: Set<string> = new Set();
    private auditFooterEl?: HTMLElement;

    // Undo/redo buttons in the review filter row.
    private undoBtnEl?: HTMLButtonElement;
    private redoBtnEl?: HTMLButtonElement;

    // Apply, in the review footer. Enabled while the session holds a change.
    private applyBtn?: ButtonComponent;

    /**
     * Handoff from Timeline Audit: open straight into the review phase with
     * Ripple on, focused on this scene, so a "+4 days" nudge cascades. Unset
     * for normal command-palette opens.
     */
    private focusScenePath?: string;

    constructor(app: App, plugin: RadialTimelinePlugin, options: { focusScenePath?: string } = {}) {
        super(app);
        this.plugin = plugin;
        this.focusScenePath = options.focusScenePath;
    }

    private getDefaultAnchorWhen(): { date: Date; source: 'authored' | 'fallback' } {
        const firstScene = this.scenes[0];
        if (firstScene) {
            if (firstScene.when instanceof Date && !isNaN(firstScene.when.getTime())) {
                return { date: new Date(firstScene.when), source: 'authored' };
            }
            const rawWhen = firstScene.rawFrontmatter?.When;
            if (typeof rawWhen === 'string') {
                const parsed = parseWhenField(rawWhen);
                if (parsed) return { date: parsed, source: 'authored' };
            }
        }

        const fallback = new Date();
        fallback.setHours(8, 0, 0, 0);
        return { date: fallback, source: 'fallback' };
    }

    private parseAnchorWhenFromInputs(dateValue: string, timeValue: string, fallback: Date): Date {
        const [year, month, day] = dateValue.split('-').map(Number);
        const hasValidDate = Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day);
        const [hour, minute] = timeValue.trim() ? timeValue.split(':').map(Number) : [0, 0];
        const safeHour = Number.isFinite(hour) ? hour : 0;
        const safeMinute = Number.isFinite(minute) ? minute : 0;

        // createLocalDate keeps a year below 100 as written: `new Date(44, …)` is 1944.
        const typed = hasValidDate ? createLocalDate(year, month - 1, day, safeHour, safeMinute) : null;
        if (typed) return typed;

        const fallbackDate = new Date(fallback);
        fallbackDate.setHours(safeHour, safeMinute, 0, 0);
        return fallbackDate;
    }

    async onOpen(): Promise<void> {
        const { contentEl, modalEl, titleEl } = this;
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-timeline-repair-modal-shell');        }

        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-timeline-repair-modal');

        // Load scene data
        await this.loadSceneData();

        if (this.focusScenePath) {
            // Audit handoff: skip config, go straight to review on defaults.
            // Preserve mode means nothing is rewritten by the pipeline itself.
            const anchor = this.getDefaultAnchorWhen();
            this.config = {
                anchorWhen: anchor.date,
                anchorSceneIndex: 0,
                patternPreset: 'beats2',
                useTextCues: true,
                preserveAuthoredDates: true
            };
            await this.runAnalysis();
        } else {
            this.showConfigPhase();
        }

        // Set up keyboard navigation
        this.setupKeyboardNavigation();
    }

    onClose(): void {
        this.abortController?.abort();
        this.unregisterOpenNoteListeners();
        this.resortAfterEdits.cancel();
    }

    private async loadSceneData(): Promise<void> {
        const sceneNotes = await loadScopedSceneNotes(this.plugin);
        this.scenes = mapSharedSceneNotesToTimelineItems(sceneNotes);
        this.files = buildSharedSceneNoteFileMap(sceneNotes);
    }

    private normalizeCueSearchText(value: string): string {
        return value
            .replace(/[\u2018\u2019]/g, '\'')
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/\s+/g, ' ')
            .trim();
    }

    private findCueRange(content: string, cueText: string): { start: number; end: number } | null {
        const attempts = [
            cueText,
            this.normalizeCueSearchText(cueText)
        ].filter((value, index, items) => value.length > 0 && items.indexOf(value) === index);

        for (const attempt of attempts) {
            const exactIndex = content.indexOf(attempt);
            if (exactIndex >= 0) {
                return { start: exactIndex, end: exactIndex + attempt.length };
            }

            const lowerContent = content.toLowerCase();
            const lowerAttempt = attempt.toLowerCase();
            const lowerIndex = lowerContent.indexOf(lowerAttempt);
            if (lowerIndex >= 0) {
                return { start: lowerIndex, end: lowerIndex + attempt.length };
            }
        }

        const normalizedContent = this.normalizeCueSearchText(content);
        const normalizedCue = this.normalizeCueSearchText(cueText);
        if (!normalizedCue) return null;

        const normalizedIndex = normalizedContent.toLowerCase().indexOf(normalizedCue.toLowerCase());
        if (normalizedIndex < 0) return null;

        const prefix = normalizedContent.slice(0, normalizedIndex);
        const rawPrefixMatch = content.match(new RegExp(`^[\\s\\S]{0,${prefix.length * 2}}`));
        const rawStart = rawPrefixMatch ? rawPrefixMatch[0].length : normalizedIndex;
        return {
            start: rawStart,
            end: Math.min(content.length, rawStart + cueText.length)
        };
    }

    private async openCueInFreshTab(file: TFile, cueText: string): Promise<void> {
        const leaf = this.app.workspace.getLeaf('tab');
        await leaf.openFile(file, { active: true });
        void this.app.workspace.revealLeaf(leaf);

        const attemptSelection = (): boolean => {
            const view = leaf.view;
            if (!view || !('editor' in view)) return false;
            const editor = (view as { editor?: { getValue(): string; offsetToPos(offset: number): unknown; setSelection(from: unknown, to: unknown): void; scrollIntoView(range: { from: unknown; to: unknown }, center?: boolean): void; }; }).editor;
            if (!editor) return false;

            const content = editor.getValue();
            const range = this.findCueRange(content, cueText);
            if (!range) return false;

            const from = editor.offsetToPos(range.start);
            const to = editor.offsetToPos(range.end);
            editor.setSelection(from, to);
            editor.scrollIntoView({ from, to }, true);
            return true;
        };

        if (attemptSelection()) return;

        window.setTimeout(() => {
            attemptSelection();
        }, 50);
    }

    private buildConfigBadgeText(): string {
        const scenesWithWhen = this.scenes.filter(s => s.when instanceof Date).length;
        return t('ui.timelineScaffoldModal.configBadge', { scenes: tCount('scene', this.scenes.length), dated: scenesWithWhen });
    }

    // ========================================================================
    // Configuration Phase
    // ========================================================================

    private showConfigPhase(): void {
        this.phase = 'config';
        this.contentEl.empty();
        this.unregisterOpenNoteListeners();
        this.sceneListEl = undefined;
        this.needsReviewPillEl = undefined;
        this.auditFooterEl = undefined;
        this.applyBtn = undefined;
        this.auditIncluded.clear();
        this.chronoOrderSnapshot = undefined;
        this.resortAfterEdits.cancel();
        this.pendingResortEditIndex = undefined;

        // Header
        const header = this.contentEl.createDiv({ cls: 'ert-modal-header' });
        const badgeRow = header.createDiv({ cls: 'ert-modal-badge-row' });
        badgeRow.createSpan({ cls: 'ert-modal-badge', text: this.buildConfigBadgeText() });
        badgeRow.createSpan({ cls: 'ert-timeline-tool-pill', text: t('timelineScaffoldModal.config.noAiPill') });
        header.createDiv({ cls: 'ert-modal-title', text: t('timelineScaffoldModal.config.title') });
        const subtitleEl = header.createDiv({ cls: 'ert-modal-subtitle' });
        renderWithYamlTokens(subtitleEl, t('timelineScaffoldModal.config.subtitle'));

        // Express card — populated at the end of this method, once the anchor
        // and pattern inputs it reads from exist.
        const expressCard = this.contentEl.createDiv({ cls: 'ert-glass-card ert-timeline-repair-express-card' });

        // Setup configuration
        const setupCard = this.contentEl.createDiv({ cls: 'ert-glass-card ert-timeline-repair-setup-card' });
        const setupGrid = setupCard.createDiv({ cls: 'ert-timeline-repair-setup-grid' });
        const leftCol = setupGrid.createDiv({ cls: 'ert-timeline-repair-config-column' });
        const rightCol = setupGrid.createDiv({ cls: 'ert-timeline-repair-config-column' });

        const defaultAnchor = this.getDefaultAnchorWhen();
        const defaultAnchorWhen = defaultAnchor.date;

        const anchorSection = leftCol.createDiv({ cls: 'ert-timeline-repair-config-block' });
        const anchorHeader = anchorSection.createDiv({ cls: 'ert-timeline-repair-block-header' });
        anchorHeader.createEl('h5', { text: t('timelineScaffoldModal.anchor.name'), cls: 'ert-timeline-repair-block-title' });

        const anchorPill = anchorHeader.createSpan({
            cls: 'ert-timeline-repair-compliance-chip ert-timeline-repair-anchor-pill'
        });
        anchorPill.addClass(`ert-compliance-${defaultAnchor.source === 'authored' ? 'authored' : 'pattern-based'}`);
        anchorPill.setText(
            defaultAnchor.source === 'authored'
                ? t('timelineScaffoldModal.anchor.pillAuthored')
                : t('timelineScaffoldModal.anchor.pillFallback')
        );

        // Once any scene has a date, the scaffold fills around those dates and
        // this one is used only with Overwrite author dates. Say so here.
        const datedCount = this.scenes.filter(s => s.when instanceof Date).length;
        anchorSection.createDiv({
            cls: 'ert-timeline-repair-section-desc',
            text: datedCount > 0 ? t('timelineScaffoldModal.anchor.descDated') : t('timelineScaffoldModal.anchor.desc')
        });

        const anchorRow = anchorSection.createDiv({ cls: 'ert-timeline-repair-anchor-row' });

        // Date input
        const dateInputContainer = anchorRow.createDiv({ cls: 'ert-timeline-repair-input-group' });
        dateInputContainer.createEl('label', { text: t('timelineScaffoldModal.anchor.dateLabel'), cls: 'ert-timeline-repair-label' });
        const dateInput = dateInputContainer.createEl('input', {
            type: 'date',
            cls: 'ert-timeline-repair-date-input ert-input ert-input--full'
        });
        dateInput.value = `${defaultAnchorWhen.getFullYear()}-${String(defaultAnchorWhen.getMonth() + 1).padStart(2, '0')}-${String(defaultAnchorWhen.getDate()).padStart(2, '0')}`;

        // Time input
        const timeInputContainer = anchorRow.createDiv({ cls: 'ert-timeline-repair-input-group' });
        timeInputContainer.createEl('label', { text: t('timelineScaffoldModal.anchor.timeLabel'), cls: 'ert-timeline-repair-label' });
        const timeInput = timeInputContainer.createEl('input', {
            type: 'time',
            cls: 'ert-timeline-repair-time-input ert-input ert-input--full'
        });
        timeInput.value = `${String(defaultAnchorWhen.getHours()).padStart(2, '0')}:${String(defaultAnchorWhen.getMinutes()).padStart(2, '0')}`;

        let selectedPattern: PatternPresetId = 'beats2';

        const previewSection = leftCol.createDiv({ cls: 'ert-timeline-repair-config-block ert-timeline-repair-preview-section' });
        previewSection.createDiv({ cls: 'ert-timeline-repair-block-header' })
            .createEl('h5', { text: t('timelineScaffoldModal.preview.name'), cls: 'ert-timeline-repair-block-title' });
        const previewPanel = previewSection.createDiv({ cls: 'ert-timeline-repair-preview-panel' });
        const previewStart = previewPanel.createDiv({ cls: 'ert-timeline-repair-preview-start' });
        const previewStrip = previewPanel.createDiv({ cls: 'ert-timeline-repair-preview-strip' });
        const previewHelper = previewSection.createDiv({ cls: 'ert-timeline-repair-preview-helper' });

        const updateScaffoldPreview = (): void => {
            const anchorWhen = this.parseAnchorWhenFromInputs(dateInput.value, timeInput.value, defaultAnchorWhen);
            const preview = buildScaffoldPreview(selectedPattern, anchorWhen, this.scenes.length, 4, datedCount);
            previewStart.textContent = preview.startLabel;
            previewHelper.textContent = preview.helperLabel;
            previewStrip.empty();

            preview.steps.forEach((step, index) => {
                const stepEl = previewStrip.createDiv({ cls: 'ert-timeline-repair-preview-step' });
                stepEl.createDiv({ cls: 'ert-timeline-repair-preview-scene', text: step.sceneLabel });
                stepEl.createDiv({ cls: 'ert-timeline-repair-preview-label', text: step.spacingLabel });

                if (index < preview.steps.length - 1) {
                    previewStrip.createSpan({ cls: 'ert-timeline-repair-preview-arrow', text: '→' });
                }
            });
        };

        dateInput.addEventListener('input', updateScaffoldPreview);
        timeInput.addEventListener('input', updateScaffoldPreview);

        // Pattern selection
        const patternSection = rightCol.createDiv({ cls: 'ert-timeline-repair-config-block' });
        patternSection.createDiv({ cls: 'ert-timeline-repair-block-header' })
            .createEl('h5', { text: t('timelineScaffoldModal.pattern.name'), cls: 'ert-timeline-repair-block-title' });
        patternSection.createDiv({
            cls: 'ert-timeline-repair-section-desc',
            text: t('timelineScaffoldModal.pattern.desc')
        });

        const patternRow = patternSection.createDiv({ cls: 'ert-timeline-repair-pattern-grid' });

        for (const preset of Object.values(SCAFFOLD_PATTERNS)) {
            const isActive = preset.id === selectedPattern;
            const option = patternRow.createDiv({
                cls: 'ert-timeline-repair-pattern-option',
                attr: {
                    role: 'radio',
                    tabindex: '0',
                    'aria-checked': isActive ? 'true' : 'false'
                }
            });
            option.createSpan({ cls: 'ert-timeline-repair-pattern-radio' });
            option.toggleClass('ert-is-active', isActive);

            const optionText = option.createDiv({ cls: 'ert-timeline-repair-pattern-text' });
            optionText.createDiv({ text: preset.label, cls: 'ert-timeline-repair-pattern-label' });
            optionText.createDiv({ text: preset.description, cls: 'ert-timeline-repair-pattern-desc' });

            const select = () => {
                patternRow.querySelectorAll('.ert-timeline-repair-pattern-option').forEach(p => {
                    const isThis = p === option;
                    p.toggleClass('ert-is-active', isThis);
                    p.setAttribute('aria-checked', isThis ? 'true' : 'false');
                });
                selectedPattern = preset.id;
                updateScaffoldPreview();
            };

            option.addEventListener('click', select);
            option.addEventListener('keydown', (e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    select();
                }
            });
        }

        updateScaffoldPreview();

        const optionsSection = rightCol.createDiv({ cls: 'ert-timeline-repair-config-block' });

        const baseRow = optionsSection.createDiv({ cls: 'ert-timeline-repair-option-row ert-is-static' });
        const baseText = baseRow.createDiv({ cls: 'ert-timeline-repair-level-text' });
        baseText.createDiv({ cls: 'ert-timeline-repair-level-title', text: t('timelineScaffoldModal.refinements.baseScaffoldTitle') });
        renderWithYamlTokens(
            baseText.createDiv({ cls: 'ert-timeline-repair-level-desc' }),
            t('timelineScaffoldModal.refinements.baseScaffoldDesc')
        );

        // Action buttons
        const buttonRow = this.contentEl.createDiv({ cls: 'ert-modal-actions' });

        const restoreBtn = new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.config.restoreButton'))
            .setDisabled(true)
            .onClick((evt) => { void this.openRestoreMenu(evt); });
        restoreBtn.buttonEl.addClass('ert-timeline-repair-restore-btn');

        void getLatestTimelineSnapshot(this.app).then(meta => {
            if (meta) {
                restoreBtn.setDisabled(false);
                setTooltip(restoreBtn.buttonEl, t('timelineScaffoldModal.config.restoreTooltip', {
                    label: meta.snapshot.displayLabel
                }));
            } else {
                setTooltip(restoreBtn.buttonEl, t('timelineScaffoldModal.config.restoreEmptyTooltip'));
            }
        });

        const resetBtn = new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.reset.button'))
            .onClick(() => { void this.handleResetMetadata(); });
        resetBtn.buttonEl.addClass('ert-timeline-repair-reset-btn');
        setTooltip(resetBtn.buttonEl, t('timelineScaffoldModal.reset.tooltip'));

        new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.config.previewButton'))
            .setCta()
            .onClick(async () => {
                const anchorWhen = this.parseAnchorWhenFromInputs(dateInput.value, timeInput.value, defaultAnchorWhen);

                this.config = {
                    anchorWhen,
                    anchorSceneIndex: 0,
                    patternPreset: selectedPattern,
                    useTextCues: true,
                    preserveAuthoredDates: true
                };

                await this.runAnalysis();
            });

        new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.config.cancelButton'))
            .onClick(() => this.close());

        this.renderExpressCard(expressCard, () => ({
            anchorWhen: this.parseAnchorWhenFromInputs(dateInput.value, timeInput.value, defaultAnchorWhen),
            anchorSceneIndex: 0,
            patternPreset: selectedPattern,
            useTextCues: true,
            preserveAuthoredDates: true
        }));
    }

    /**
     * Express path: one click fills every missing When (existing dates are
     * never touched) and applies immediately — no review phase. When the
     * timeline is already fully dated there is nothing to fill, so the card
     * steers to Timeline Audit instead.
     */
    private renderExpressCard(card: HTMLElement, buildConfig: () => RepairPipelineConfig): void {
        const missingCount = this.scenes.filter(s => !(s.when instanceof Date)).length;

        const text = card.createDiv({ cls: 'ert-timeline-repair-level-text' });
        text.createDiv({ cls: 'ert-timeline-repair-level-title', text: t('timelineScaffoldModal.express.title') });

        if (missingCount === 0) {
            text.createDiv({
                cls: 'ert-timeline-repair-level-desc',
                text: `${t('timelineScaffoldModal.express.fullyDated', { count: this.scenes.length })} ${t('timelineScaffoldModal.express.fullyDatedHint')}`
            });
            new ButtonComponent(card)
                .setButtonText(t('timelineScaffoldModal.express.openAuditButton'))
                .onClick(() => {
                    this.close();
                    new TimelineAuditModal(this.app, this.plugin, {}).open();
                });
            return;
        }

        renderWithYamlTokens(
            text.createDiv({ cls: 'ert-timeline-repair-level-desc' }),
            t('timelineScaffoldModal.express.desc')
        );

        const expressBtn = new ButtonComponent(card)
            .setButtonText(t('timelineScaffoldModal.express.button'))
            .setCta()
            .onClick(async () => {
                expressBtn.setDisabled(true);
                try {
                    await this.expressScaffoldAndApply(buildConfig());
                } finally {
                    expressBtn.setDisabled(false);
                }
            });
    }

    private async expressScaffoldAndApply(config: RepairPipelineConfig): Promise<void> {
        this.config = config;
        try {
            this.result = await runRepairPipeline(this.scenes, this.files, this.plugin, config);
            this.session = createSession(this.result);
        } catch (error) {
            new Notice(t('ui.timelineScaffoldModal.scaffoldFailedNotice', { error: error instanceof Error ? error.message : String(error) }));
            return;
        }

        const summary = getChangeSummary(this.session);
        if (summary.totalChanges === 0) {
            new Notice(t('timelineScaffoldModal.apply.noChangesNotice'));
            return;
        }

        const written = await this.persistSessionChanges();
        if (written === null) return;
        if (written.failed === 0 && written.success > 0) {
            new Notice(t('timelineScaffoldModal.express.successNotice', { count: written.success }));
        }
        // Express skips the review page, so it names the dates that page
        // would have flagged: each falls before the scene ahead of it.
        const backward = this.session.entries.filter(entry => entry.isChanged && entry.hasBackwardTime);
        if (written.success > 0 && backward.length > 0) {
            new Notice(t('timelineScaffoldModal.express.reviewNotice', {
                names: backward.map(entry => entry.file.basename).join(', ')
            }), 0);
        }
        this.close();
    }

    // ========================================================================
    // Analysis Phase
    // ========================================================================

    private async handleOverwriteToggle(replaceExisting: boolean): Promise<void> {
        if (!this.config) return;
        this.config = { ...this.config, preserveAuthoredDates: !replaceExisting };

        // Keep every date set in this review so the toggle does not discard
        // them: the author's own edits, and the scenes a Ripple moved with them.
        const reviewEdits = new Map<string, { when: Date; manual: boolean }>();
        const previousRipple = this.session?.rippleEnabled ?? false;
        if (this.session) {
            for (const entry of this.session.entries) {
                if (entry.editedWhen) {
                    reviewEdits.set(entry.file.path, { when: new Date(entry.editedWhen), manual: entry.source === 'manual' });
                }
            }
        }

        try {
            this.result = await runRepairPipeline(
                this.scenes,
                this.files,
                this.plugin,
                this.config
            );
            this.session = createSession(this.result);
            if (this.session) {
                this.session.rippleEnabled = previousRipple;
                if (reviewEdits.size > 0) {
                    for (const entry of this.session.entries) {
                        const edit = reviewEdits.get(entry.file.path);
                        if (!edit) continue;
                        entry.editedWhen = edit.when;
                        if (edit.manual) entry.source = 'manual';
                        entry.isChanged = entry.originalWhen === null ||
                            edit.when.getTime() !== entry.originalWhen.getTime();
                    }
                    flagTemporalIssues(this.session.entries, getEffectiveWhen);
                    this.session.hasUnsavedChanges = this.session.entries.some(e => e.isChanged);
                }
            }
            this.seedAuditIncluded();
            this.chronoOrderSnapshot = undefined; // fresh chrono after rebuild
            this.renderSceneList();
            this.updateSummaryBar();
            this.updateHistoryButtons(); // the rebuilt session starts with an empty undo stack
            this.updateAuditFooter();
        } catch (error) {
            new Notice(t('ui.timelineScaffoldModal.rescaffoldFailedNotice', { error: error instanceof Error ? error.message : String(error) }));
        }
    }

    private async runAnalysis(): Promise<void> {
        this.phase = 'analyzing';
        this.contentEl.empty();
        this.abortController = new AbortController();

        // Header
        const header = this.contentEl.createDiv({ cls: 'ert-modal-header' });
        header.createSpan({ cls: 'ert-modal-badge', text: t('timelineScaffoldModal.analyzing.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('timelineScaffoldModal.analyzing.title') });
        const statusEl = header.createDiv({ cls: 'ert-modal-subtitle', text: t('timelineScaffoldModal.analyzing.statusApplying') });

        // Progress card
        const progressCard = this.contentEl.createDiv({ cls: 'ert-glass-card' });
        const progressContainer = progressCard.createDiv({ cls: 'ert-pulse-progress-container' });
        const progressBg = progressContainer.createDiv({ cls: 'ert-pulse-progress-bg' });
        const progressBar = progressBg.createDiv({ cls: 'ert-pulse-progress-bar' });
        progressBar.setCssProps({ '--progress-width': '0%' });

        const progressText = progressCard.createDiv({ cls: 'ert-pulse-progress-text' });
        progressText.setText(t('timelineScaffoldModal.analyzing.preparing'));

        // Abort button
        const buttonRow = this.contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.analyzing.abortButton'))
            .setDestructive()
            .onClick(() => {
                this.abortController?.abort();
                new Notice(t('timelineScaffoldModal.analyzing.abortedNotice'));
                this.showConfigPhase();
            });

        try {
            // Run pipeline
            this.result = await runRepairPipeline(
                this.scenes,
                this.files,
                this.plugin,
                this.config!,
                {
                    onPhaseChange: (phase) => {
                        switch (phase) {
                            case 'pattern':
                                statusEl.setText(t('timelineScaffoldModal.analyzing.phasePattern'));
                                progressBar.setCssProps({ '--progress-width': '30%' });
                                break;
                            case 'cues':
                                statusEl.setText(t('timelineScaffoldModal.analyzing.phaseCues'));
                                progressBar.setCssProps({ '--progress-width': '70%' });
                                break;
                            case 'complete':
                                statusEl.setText(t('timelineScaffoldModal.analyzing.phaseComplete'));
                                progressBar.setCssProps({ '--progress-width': '100%' });
                                break;
                        }
                    },
                    abortSignal: this.abortController.signal
                }
            );

            // Create session from results
            this.session = createSession(this.result);
            if (this.focusScenePath) {
                this.session.rippleEnabled = true;
            }
            this.seedAuditIncluded();

            // Show review phase
            this.showReviewPhase();

        } catch (error) {
            if (!this.abortController.signal.aborted) {
                new Notice(t('ui.timelineScaffoldModal.scaffoldFailedNotice', { error: error instanceof Error ? error.message : String(error) }));
                this.showConfigPhase();
            }
        }
    }

    // ========================================================================
    // Review Phase
    // ========================================================================

    private showReviewPhase(): void {
        this.phase = 'review';
        this.contentEl.empty();

        if (!this.session || !this.result) {
            this.showConfigPhase();
            return;
        }

        // Header
        const header = this.contentEl.createDiv({ cls: 'ert-modal-header' });

        // Badge row: Quick Scaffold + status counts
        const badgeRow = header.createDiv({ cls: 'ert-timeline-repair-badge-row' });
        this.summaryBarEl = badgeRow.createSpan({ cls: 'ert-modal-badge ert-timeline-repair-review-badge' });
        this.updateSummaryBar();

        header.createDiv({ cls: 'ert-modal-title', text: t('timelineScaffoldModal.review.title') });
        header.createDiv({
            cls: 'ert-modal-subtitle',
            text: t('timelineScaffoldModal.review.subtitle')
        });

        // Filter toggles
        const filterRow = this.contentEl.createDiv({ cls: 'ert-timeline-repair-filter-row' });

        this.needsReviewPillEl = this.createFilterPill(filterRow, t('timelineScaffoldModal.review.filterNeedsReview'), this.filterNeedsReview, (val) => {
            this.filterNeedsReview = val;
            this.chronoOrderSnapshot = undefined; // recompute chrono with the filtered set
            this.renderSceneList();
        });

        if (this.result.cueRefined > 0) {
            this.createFilterPill(filterRow, t('timelineScaffoldModal.review.filterTextCues'), this.filterKeywordDerived, (val) => {
                this.filterKeywordDerived = val;
                this.chronoOrderSnapshot = undefined;
                this.renderSceneList();
            });
        }

        // Overwrite author dates toggle (re-runs analysis)
        const overwriteContainer = filterRow.createDiv({ cls: 'ert-timeline-repair-overwrite-toggle' });
        overwriteContainer.createSpan({ text: t('timelineScaffoldModal.review.overwriteAuthorDates') });

        const overwriteHelp = overwriteContainer.createSpan({ cls: 'ert-timeline-repair-overwrite-help' });
        setIcon(overwriteHelp, 'help-circle');
        setTooltip(overwriteHelp, t('timelineScaffoldModal.review.overwriteAuthorDatesHelp'));

        const overwriteToggle = new ToggleComponent(overwriteContainer);
        overwriteToggle.setValue(this.config ? !this.config.preserveAuthoredDates : false);
        overwriteToggle.onChange((val) => {
            void this.handleOverwriteToggle(val);
        });

        // Ripple mode toggle
        const rippleContainer = filterRow.createDiv({ cls: 'ert-timeline-repair-ripple-toggle' });
        rippleContainer.createSpan({ text: t('timelineScaffoldModal.review.rippleMode') });

        const rippleHelp = rippleContainer.createSpan({ cls: 'ert-timeline-repair-ripple-help' });
        setIcon(rippleHelp, 'help-circle');
        setTooltip(rippleHelp, t('timelineScaffoldModal.review.rippleModeHelp'));

        // Anchored-dates override — only meaningful while ripple is on.
        // Count = authored dates a cascade would otherwise hold in place
        // (flashbacks are excluded: they stay pinned under every mode).
        const anchoredCount = this.session.entries.filter(e =>
            e.source === 'authored' && !e.stampedWhenSource && !e.isFlashback
        ).length;
        const anchoredContainer = filterRow.createDiv({ cls: 'ert-timeline-repair-ripple-anchored' });
        anchoredContainer.toggleClass('ert-is-hidden', !this.session.rippleEnabled);
        anchoredContainer.createSpan({ text: t('timelineScaffoldModal.review.rippleAnchoredToggle', { count: anchoredCount }) });

        const anchoredHelp = anchoredContainer.createSpan({ cls: 'ert-timeline-repair-ripple-help' });
        setIcon(anchoredHelp, 'help-circle');
        setTooltip(anchoredHelp, t('timelineScaffoldModal.review.rippleAnchoredHelp', { count: anchoredCount }));

        const anchoredToggle = new ToggleComponent(anchoredContainer);
        anchoredToggle.setValue(this.session.rippleIncludeAnchored);
        anchoredToggle.onChange(() => {
            if (this.session) {
                this.session = toggleRippleIncludeAnchored(this.session);
            }
        });

        const rippleToggle = new ToggleComponent(rippleContainer);
        rippleToggle.setValue(this.session.rippleEnabled);
        rippleToggle.onChange(() => {
            if (this.session) {
                this.session = toggleRippleMode(this.session);
                anchoredContainer.toggleClass('ert-is-hidden', !this.session.rippleEnabled);
                this.updateSummaryBar();
            }
        });

        // Undo/redo — the session model has carried a full undo stack all
        // along; these are its first UI surface. Mod+Z / Mod+Shift+Z too.
        const historyGroup = filterRow.createDiv({ cls: 'ert-timeline-repair-history-group' });
        this.undoBtnEl = historyGroup.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-history-btn' });
        setIcon(this.undoBtnEl, 'undo-2');
        setTooltip(this.undoBtnEl, t('timelineScaffoldModal.review.undoTooltip'));
        this.undoBtnEl.addEventListener('click', () => this.handleUndo());
        this.redoBtnEl = historyGroup.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-history-btn' });
        setIcon(this.redoBtnEl, 'redo-2');
        setTooltip(this.redoBtnEl, t('timelineScaffoldModal.review.redoTooltip'));
        this.redoBtnEl.addEventListener('click', () => this.handleRedo());
        this.updateHistoryButtons();

        // Scene list container
        this.sceneListEl = this.contentEl.createDiv({ cls: 'ert-timeline-repair-scene-list' });
        this.openNotePaths = this.collectOpenNotePaths();
        this.renderSceneList();
        this.registerOpenNoteListeners();

        renderWithYamlTokens(
            this.contentEl.createDiv({ cls: 'ert-timeline-tool-snapshot-note' }),
            t('timelineScaffoldModal.review.snapshotAssurance')
        );

        // Action buttons. DOM order: audit-open first (pinned left via CSS),
        // then Back / Apply pinned right.
        const buttonRow = this.contentEl.createDiv({ cls: 'ert-modal-actions' });
        this.auditFooterEl = buttonRow;

        const auditOpenBtn = new ButtonComponent(buttonRow)
            .setButtonText(this.auditIncluded.size === 0
                ? t('timelineScaffoldModal.review.openAuditButtonAll')
                : t('timelineScaffoldModal.review.openAuditButton', { count: this.auditIncluded.size }))
            .onClick(() => { void this.openFocusedAudit(); });
        auditOpenBtn.buttonEl.addClass('ert-timeline-repair-audit-open-btn');

        new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.review.backButton'))
            .onClick(() => this.showConfigPhase());

        this.applyBtn = new ButtonComponent(buttonRow)
            .setButtonText(t('timelineScaffoldModal.review.applyButton'))
            .setCta()
            .setDisabled(getChangedCount(this.session) === 0)
            .onClick(() => this.applyChanges());

        this.updateAuditFooter();

        // Audit handoff: land focused on the scene the finding flagged.
        if (this.focusScenePath) {
            const path = this.focusScenePath;
            this.focusScenePath = undefined; // one-shot — Back to config behaves normally after this
            window.requestAnimationFrame(() => {
                const card = this.sceneListEl?.querySelector<HTMLElement>(`[data-ert-path="${CSS.escape(path)}"]`);
                if (card) {
                    card.focus();
                    card.scrollIntoView({ block: 'center' });
                }
            });
        }
    }

    private updateSummaryBar(): void {
        if (!this.summaryBarEl || !this.session) return;

        const changedCount = getChangedCount(this.session);
        const reviewCount = getNeedsReviewCount(this.session);
        // Scaffold-stamped dates are preserved but machine-made — the AUTHORED
        // count only claims dates the author actually owns.
        const authoredCount = this.session.entries.filter(e => e.source === 'authored' && !e.stampedWhenSource).length;
        const parts: string[] = [
            t('timelineScaffoldModal.review.badge').toUpperCase(),
            t('timelineScaffoldModal.review.summaryChanged', { count: changedCount }).toUpperCase()
        ];
        if (authoredCount > 0) {
            parts.push(t('timelineScaffoldModal.review.summaryAuthored', { count: authoredCount }).toUpperCase());
        }
        if (reviewCount > 0) {
            parts.push(t('timelineScaffoldModal.review.summaryNeedReview', { count: reviewCount }).toUpperCase());
        }
        this.summaryBarEl.setText(parts.join(' • '));
        this.needsReviewPillEl?.toggleClass('ert-has-warnings', reviewCount > 0);
        // Every edit, undo and rebuild passes through here, so Apply follows
        // the same count the badge shows.
        this.applyBtn?.setDisabled(changedCount === 0);
    }

    private createFilterPill(
        container: HTMLElement,
        label: string,
        active: boolean,
        onChange: (value: boolean) => void
    ): HTMLElement {
        const pill = container.createDiv({ cls: 'ert-timeline-repair-filter-pill' });
        if (active) pill.addClass('ert-is-active');
        pill.setText(label);

        pill.addEventListener('click', () => {
            const newActive = !pill.hasClass('ert-is-active');
            pill.toggleClass('ert-is-active', newActive);
            onChange(newActive);
        });
        return pill;
    }

    private registerOpenNoteListeners(): void {
        this.unregisterOpenNoteListeners();
        const handler = () => this.refreshOpenNoteHighlights();
        this.workspaceEventRefs.push(this.app.workspace.on('active-leaf-change', handler));
        this.workspaceEventRefs.push(this.app.workspace.on('layout-change', handler));
    }

    private unregisterOpenNoteListeners(): void {
        for (const ref of this.workspaceEventRefs) {
            this.app.workspace.offref(ref);
        }
        this.workspaceEventRefs = [];
    }

    private seedAuditIncluded(): void {
        this.auditIncluded.clear();
        if (!this.session) return;
        for (const entry of this.session.entries) {
            if (this.shouldAutoIncludeForAudit(entry)) {
                this.auditIncluded.add(entry.file.path);
            }
        }
    }

    private shouldAutoIncludeForAudit(entry: RepairSceneEntry): boolean {
        if (entry.needsReview) return true;
        if (entry.source === 'keyword' || entry.source === 'ai') return true;
        return false;
    }

    private updateAuditFooter(): void {
        if (!this.auditFooterEl) return;
        const count = this.auditIncluded.size;
        this.auditFooterEl.toggleClass('ert-is-empty', count === 0);
        const btn = this.auditFooterEl.querySelector<HTMLButtonElement>('.ert-timeline-repair-audit-open-btn');
        if (btn) {
            btn.disabled = false;
            btn.setText(count === 0
                ? t('timelineScaffoldModal.review.openAuditButtonAll')
                : t('timelineScaffoldModal.review.openAuditButton', { count }));
        }
    }

    private async openFocusedAudit(): Promise<void> {
        if (!await this.confirmLeaveReview()) return;
        const focused = this.auditIncluded.size > 0 ? new Set(this.auditIncluded) : undefined;
        this.close();
        new TimelineAuditModal(this.app, this.plugin, focused ? { focusedPaths: focused } : {}).open();
    }

    private collectOpenNotePaths(): Set<string> {
        const paths = new Set<string>();
        this.app.workspace.iterateAllLeaves((leaf: WorkspaceLeaf) => {
            const view = leaf.view as { file?: TFile } | undefined;
            const file = view?.file;
            if (file && typeof file.path === 'string') {
                paths.add(file.path);
            }
        });
        return paths;
    }

    private refreshOpenNoteHighlights(): void {
        if (!this.sceneListEl) return;
        this.openNotePaths = this.collectOpenNotePaths();
        const cards = this.sceneListEl.querySelectorAll<HTMLElement>('[data-ert-path]');
        cards.forEach(card => {
            const path = card.getAttribute('data-ert-path');
            const isOpen = path !== null && this.openNotePaths.has(path);
            card.toggleClass('ert-is-open-note', isOpen);

            const existingBadge = card.querySelector<HTMLElement>('.ert-timeline-repair-open-badge');
            if (isOpen && !existingBadge) {
                const titleEl = card.querySelector<HTMLElement>('.ert-timeline-repair-scene-title');
                if (titleEl?.parentElement) {
                    const badge = titleEl.parentElement.createSpan({ cls: 'ert-timeline-repair-open-badge' });
                    titleEl.parentElement.insertBefore(badge, titleEl.nextSibling);
                    setIcon(badge, 'file-text');
                    setTooltip(badge, t('timelineScaffoldModal.review.openInWorkspace'));
                }
            } else if (!isOpen && existingBadge) {
                existingBadge.remove();
            }
        });
    }

    private renderSceneList(): void {
        if (!this.sceneListEl || !this.session) return;

        // A row with keyboard focus keeps it across the rebuild, so `]` can be
        // pressed again and j/k carry on from the same scene.
        const focusedPath = this.getFocusedCard()?.getAttribute('data-ert-path');

        this.sceneListEl.empty();

        // Detect scenes whose effective When timestamp collides with another
        // scene. Computed live (not stored on entries) so any edit-induced
        // duplicate flags up immediately on the next render.
        this.duplicateWhenIndices = new Set();
        const tsMap = new Map<number, number[]>();
        for (const e of this.session.entries) {
            // Two scenes on the same day, neither with a clock time, do not
            // share "an exact date and time": the noon they parse to is not real.
            if (keepsDateOnly(e)) continue;
            const t = getEffectiveWhen(e).getTime();
            const list = tsMap.get(t);
            if (list) list.push(e.manuscriptIndex);
            else tsMap.set(t, [e.manuscriptIndex]);
        }
        for (const indices of tsMap.values()) {
            if (indices.length > 1) {
                for (const i of indices) this.duplicateWhenIndices.add(i);
            }
        }

        // Compute or reuse chronological order. We freeze the order across
        // edit re-renders so individual rows don't jump while the author is
        // clicking. The snapshot clears on filter/mode change or after a
        // debounced timer (see scheduleResort).
        if (!this.chronoOrderSnapshot) {
            const sorted = this.session.entries.slice().sort((a, b) => {
                const dt = getEffectiveWhen(a).getTime() - getEffectiveWhen(b).getTime();
                return dt !== 0 ? dt : a.manuscriptIndex - b.manuscriptIndex;
            });
            this.chronoOrderSnapshot = sorted.map(e => e.file.path);
        }
        const orderIndex = new Map<string, number>();
        for (let i = 0; i < this.chronoOrderSnapshot.length; i++) {
            orderIndex.set(this.chronoOrderSnapshot[i], i);
        }

        // Filter entries
        let entries = this.session.entries;

        if (this.filterNeedsReview) {
            entries = entries.filter(e => e.needsReview);
        }
        if (this.filterKeywordDerived) {
            entries = entries.filter(e => e.source === 'keyword');
        }

        if (entries.length === 0) {
            this.sceneListEl.createDiv({
                cls: 'ert-timeline-repair-empty',
                text: t('timelineScaffoldModal.review.emptyFilter')
            });
            return;
        }

        // Apply the frozen chronological order.
        entries = entries.slice().sort((a, b) =>
            (orderIndex.get(a.file.path) ?? Number.MAX_SAFE_INTEGER) -
            (orderIndex.get(b.file.path) ?? Number.MAX_SAFE_INTEGER)
        );

        // Render scene cards. chronoPosition is the row's 1-based position in
        // the displayed chronological order — distinct from manuscriptIndex
        // (story order) which drives the N pill.
        for (let i = 0; i < entries.length; i++) {
            this.renderSceneCard(entries[i], i + 1);
        }

        if (focusedPath) {
            this.sceneListEl
                .querySelector<HTMLElement>(`[data-ert-path="${CSS.escape(focusedPath)}"]`)
                ?.focus({ preventScroll: true });
        }

        // Clear the just-edited and rippled markers so they only fire once
        // per edit. The CSS animation runs on freshly-mounted cards; clearing
        // here ensures unrelated re-renders (filter toggles, snapshots)
        // don't re-flash a stale edit.
        this.lastEditedSceneIndex = undefined;
        this.lastRippledIndices = undefined;
    }

    private renderSceneCard(entry: RepairSceneEntry, chronoPosition: number): void {
        if (!this.sceneListEl || !this.session) return;

        const idx = entry.manuscriptIndex;
        const effectiveWhen = getEffectiveWhen(entry);
        const currentBucket = detectTimeBucket(effectiveWhen);
        // A day with no clock time shows as a day: no "12:00", no "Noon".
        const dateOnly = keepsDateOnly(entry);

        const card = this.sceneListEl.createDiv({ cls: 'ert-timeline-repair-scene-card' });
        card.setAttribute('data-ert-path', entry.file.path);
        card.setAttribute('tabindex', '0'); // j/k navigation focuses cards; hover-hidden controls reappear on focus
        if (entry.needsReview) card.addClass('ert-needs-review');
        if (entry.hasBackwardTime) card.addClass('ert-has-backward-time');
        if (this.duplicateWhenIndices.has(idx)) card.addClass('ert-has-duplicate-when');
        if (entry.source === 'authored') card.addClass('ert-is-authored');
        if (this.openNotePaths.has(entry.file.path)) {
            card.addClass('ert-is-open-note');
        }
        if (this.auditIncluded.has(entry.file.path)) {
            card.addClass('ert-is-audit-selected');
        }
        if (this.lastRippledIndices?.has(idx)) {
            card.addClass('ert-is-rippled');
        }

        if (this.lastEditedSceneIndex === idx) {
            card.addClass('ert-is-just-edited');
            // Only scroll if the card is fully OFF-screen. `block: 'nearest'`
            // alone scrolls partially-visible rows to the bottom, which feels
            // like a snap. Author can always rely on the pulse to find the row
            // when it IS visible.
            const list = this.sceneListEl;
            if (list) {
                window.requestAnimationFrame(() => {
                    const cardRect = card.getBoundingClientRect();
                    const listRect = list.getBoundingClientRect();
                    const isPartiallyVisible =
                        cardRect.bottom > listRect.top && cardRect.top < listRect.bottom;
                    if (!isPartiallyVisible) {
                        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                });
            }
        }

        // Two-line content area
        const contentArea = card.createDiv({ cls: 'ert-timeline-repair-card-content' });

        // LINE 1: identity + signal
        const line1 = contentArea.createDiv({ cls: 'ert-timeline-repair-line1' });

        const chronoNumber = line1.createSpan({
            text: `#${chronoPosition}`,
            cls: 'ert-timeline-repair-scene-number'
        });
        setTooltip(chronoNumber, t('timelineScaffoldModal.review.chronoPosition', { count: chronoPosition }));
        line1.createSpan({
            text: entry.scene.title || t('timelineScaffoldModal.review.untitled'),
            cls: 'ert-timeline-repair-scene-title'
        });

        const narrativePill = line1.createSpan({
            cls: 'ert-timeline-repair-narrative-pill',
            text: t('ui.timelineScaffoldModal.narrativePill', { number: idx + 1 })
        });
        setTooltip(narrativePill, t('timelineScaffoldModal.review.narrativePlacement', { count: idx + 1 }));

        // Status / warning icons — clustered together after the title pills
        // so the row reads: identity → state icons → evidence (cue chips).
        // The open-note marker is a state, not a warning, but it groups with
        // the others as part of the icon cluster.
        if (this.openNotePaths.has(entry.file.path)) {
            const openBadge = line1.createSpan({ cls: 'ert-timeline-repair-open-badge' });
            setIcon(openBadge, 'file-text');
            setTooltip(openBadge, t('timelineScaffoldModal.review.openInWorkspace'));
        }
        if (entry.originalWhen === null && entry.source !== 'authored') {
            const missingBadge = line1.createSpan({ cls: 'ert-timeline-repair-missing-badge' });
            setIcon(missingBadge, 'calendar-off');
            setTooltip(missingBadge, t('timelineScaffoldModal.review.warningMissingWhen'));
        }
        if (entry.hasBackwardTime) {
            const warningBadge = line1.createSpan({ cls: 'ert-timeline-repair-warning-badge' });
            setIcon(warningBadge, 'alert-triangle');
            setTooltip(warningBadge, t('timelineScaffoldModal.review.warningBackwardTime'));
        }
        if (entry.hasLargeGap) {
            const gapBadge = line1.createSpan({ cls: 'ert-timeline-repair-gap-badge' });
            setIcon(gapBadge, 'clock');
            setTooltip(gapBadge, t('timelineScaffoldModal.review.warningLargeGap'));
        }
        if (this.duplicateWhenIndices.has(idx)) {
            const dupBadge = line1.createSpan({ cls: 'ert-timeline-repair-duplicate-badge' });
            setIcon(dupBadge, 'copy');
            setTooltip(dupBadge, t('timelineScaffoldModal.review.warningDuplicateWhen'));
        }

        // Pattern compliance chip — sits at the right edge of line 1.
        const compliance = this.getComplianceState(entry);
        const complianceChip = line1.createSpan({
            cls: 'ert-timeline-repair-compliance-chip'
        });
        complianceChip.addClass(`ert-compliance-${compliance.className}`);
        complianceChip.setText(compliance.label);

        // Cue chips: editorial evidence, last in the row so the icon cluster
        // and compliance chip stay visually adjacent regardless of cue count.
        if (entry.cues?.length) {
            for (const cue of entry.cues) {
                const cueChip = line1.createEl('a', { cls: 'ert-timeline-repair-cue-chip' });
                cueChip.setText(`"${cue.match}"`);
                setAccessibleLabel(cueChip, t('ui.timelineScaffoldModal.cueChipAria', { match: cue.match }));
                cueChip.addEventListener('click', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    // Opening the note closes the review, so ask first when
                    // the review holds changes that are not applied yet.
                    void this.confirmLeaveReview().then(leave => {
                        if (!leave) return;
                        void this.openCueInFreshTab(entry.file, cue.match);
                        this.close();
                    });
                });
            }
        }

        // LINE 2: timeline + actions
        const line2 = contentArea.createDiv({ cls: 'ert-timeline-repair-line2' });

        // Left: proposed + comparison
        const whenArea = line2.createDiv({ cls: 'ert-timeline-repair-when-area' });

        // Proposed When (primary, prominent)
        const proposedLine = whenArea.createDiv({ cls: 'ert-timeline-repair-proposed-when' });
        const proposedDisplay = dateOnly ? formatWhenDate(effectiveWhen) : formatWhenForYaml(effectiveWhen);
        proposedLine.createSpan({
            text: proposedDisplay,
            cls: 'ert-timeline-repair-proposed-date'
        });
        proposedLine.createSpan({
            text: ` · ${dateOnly ? describeWeekday(effectiveWhen) : describeWhenLabel(effectiveWhen, currentBucket)}`,
            cls: 'ert-timeline-repair-proposed-bucket'
        });

        // The date the scene has now, under the new one. Shown for every
        // changed row, including a scaffolded date a Ripple has moved.
        if (entry.originalWhen && entry.isChanged) {
            const originalDateOnly = wasWrittenDateOnly(entry);
            const originalDisplay = originalDateOnly ? formatWhenDate(entry.originalWhen) : formatWhenForYaml(entry.originalWhen);
            const originalLabel = originalDateOnly
                ? describeWeekday(entry.originalWhen)
                : describeWhenLabel(entry.originalWhen, detectTimeBucket(entry.originalWhen));

            if (originalDisplay !== proposedDisplay) {
                const comparisonLine = whenArea.createDiv({ cls: 'ert-timeline-repair-original-when' });
                comparisonLine.setText(t('ui.timelineScaffoldModal.originalWhen', { date: originalDisplay, label: originalLabel }));
            }
        }

        // Right: controls
        const controlsArea = line2.createDiv({ cls: 'ert-timeline-repair-controls' });

        const buildShiftBtn = (parent: HTMLElement, icon: string, tooltipKey: string, onClick: () => void): HTMLElement => {
            const btn = parent.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-shift-btn' });
            setIcon(btn, icon);
            setTooltip(btn, t(tooltipKey));
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                onClick();
            });
            return btn;
        };

        // Controls read as three clusters — [step back] [time-of-day] [step
        // forward] — plus the audit toggle, instead of nine loose icons.
        const stepBackGroup = controlsArea.createDiv({ cls: 'ert-timeline-repair-step-group' });
        buildShiftBtn(stepBackGroup, 'chevrons-left', 'timelineScaffoldModal.review.shiftDayBack', () => this.handleDayShift(idx, -1));
        buildShiftBtn(stepBackGroup, 'chevron-left', 'timelineScaffoldModal.review.shiftHourBack', () => this.handleHourShift(idx, -1));

        // Time bucket pills — icon-only, Lucide sunrise/sun/sunset/moon.
        // ert-iconBtn opts out of the generic .ert-ui.ert-scope--modal button
        // rule (min-height + horizontal padding) so the 22×22 squares hold.
        const bucketRow = controlsArea.createDiv({ cls: 'ert-timeline-repair-bucket-controls' });

        const buckets: { id: TimeBucket; icon: string }[] = [
            { id: 'morning', icon: 'sunrise' },
            { id: 'afternoon', icon: 'sun' },
            { id: 'evening', icon: 'sunset' },
            { id: 'night', icon: 'moon' }
        ];
        for (const bucket of buckets) {
            const pill = bucketRow.createEl('button', {
                cls: 'ert-iconBtn ert-timeline-repair-bucket-pill'
            });
            setIcon(pill, bucket.icon);
            setAccessibleLabel(pill, TIME_BUCKET_LABELS[bucket.id]);

            if (!dateOnly && bucket.id === currentBucket) {
                pill.addClass('ert-is-active');
            }

            pill.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handleTimeBucketChange(idx, TIME_BUCKET_HOURS[bucket.id]);
            });
        }

        const stepFwdGroup = controlsArea.createDiv({ cls: 'ert-timeline-repair-step-group' });
        buildShiftBtn(stepFwdGroup, 'chevron-right', 'timelineScaffoldModal.review.shiftHourForward', () => this.handleHourShift(idx, 1));
        buildShiftBtn(stepFwdGroup, 'chevrons-right', 'timelineScaffoldModal.review.shiftDayForward', () => this.handleDayShift(idx, 1));

        // Audit handoff toggle (subtle, single icon).
        // ert-iconBtn opts out of the generic .ert-ui.ert-scope--modal button
        // rule which would otherwise apply min-height + horizontal padding
        // and crush the icon out of view.
        const auditBtn = controlsArea.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-audit-toggle' });
        setIcon(auditBtn, 'search');
        const isIncluded = this.auditIncluded.has(entry.file.path);
        if (isIncluded) auditBtn.addClass('ert-is-active');
        setTooltip(auditBtn, isIncluded
            ? t('timelineScaffoldModal.review.auditToggleOn')
            : t('timelineScaffoldModal.review.auditToggleOff'));
        auditBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const path = entry.file.path;
            if (this.auditIncluded.has(path)) {
                this.auditIncluded.delete(path);
                auditBtn.removeClass('ert-is-active');
                card.removeClass('ert-is-audit-selected');
                setTooltip(auditBtn, t('timelineScaffoldModal.review.auditToggleOff'));
            } else {
                this.auditIncluded.add(path);
                auditBtn.addClass('ert-is-active');
                card.addClass('ert-is-audit-selected');
                setTooltip(auditBtn, t('timelineScaffoldModal.review.auditToggleOn'));
            }
            this.updateAuditFooter();
        });

        // Per-scene date history — every applied When change, restorable.
        const historyBtn = controlsArea.createEl('button', { cls: 'ert-iconBtn ert-timeline-repair-row-history' });
        setIcon(historyBtn, 'history');
        setTooltip(historyBtn, t('timelineScaffoldModal.review.historyTooltip'));
        historyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            void this.openSceneHistoryMenu(e, entry);
        });
    }

    /**
     * Menu of this scene's applied When changes (newest first). Clicking an
     * entry restores the value the scene had BEFORE that change — into the
     * session, not the file, so it lands with the next Apply.
     */
    private async openSceneHistoryMenu(evt: MouseEvent, entry: RepairSceneEntry): Promise<void> {
        const records = await readWhenHistory(this.app, entry.file.path, 10);
        const menu = new Menu();

        if (records.length === 0) {
            menu.addItem(item => item
                .setTitle(t('timelineScaffoldModal.review.historyEmpty'))
                .setDisabled(true));
        }

        for (const record of records) {
            const stamp = new Date(record.ts).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit'
            });
            const restorable = record.prev ? parseWhenField(record.prev) : null;
            menu.addItem(item => {
                item.setTitle(t('timelineScaffoldModal.review.historyItem', {
                    stamp,
                    prev: record.prev ?? '—', // SAFE: change-log display — the em dash marks "no previous value" in the before column
                    next: record.next,
                    tool: record.tool
                }));
                if (restorable) {
                    item.setIcon('undo-2');
                    item.onClick(() => this.restoreSceneWhen(entry.manuscriptIndex, restorable));
                } else {
                    item.setDisabled(true);
                }
            });
        }
        menu.showAtMouseEvent(evt);
    }

    /** Session-level restore of a historical value; obeys the ripple toggle like any edit. */
    private restoreSceneWhen(sceneIndex: number, when: Date): void {
        if (!this.session) return;
        this.session = editSceneWhen(this.session, sceneIndex, when);
        this.lastEditedSceneIndex = sceneIndex;
        this.captureRippledIndices(sceneIndex);
        this.scheduleResort(sceneIndex);
        this.renderSceneList();
        this.updateSummaryBar();
        this.updateHistoryButtons();
    }

    private getComplianceState(entry: RepairSceneEntry): { label: string; className: string } {
        if (entry.isFlashback) {
            return { label: entry.flashbackLabel ?? t('ui.timelineScaffoldModal.complianceFlashback'), className: 'flashback' };
        }
        if (entry.needsReview) return { label: t('ui.timelineScaffoldModal.complianceNeedsReview'), className: 'needs-review' };
        if (entry.source === 'authored') {
            // A date stamped by a previous scaffold apply is machine-made and
            // still ripple-shiftable — labeling it "authored" would tell the
            // author they've anchored everything when they haven't.
            if (entry.stampedWhenSource) return { label: t('ui.timelineScaffoldModal.complianceScaffolded'), className: 'scaffolded' };
            return { label: t('timelineScaffoldModal.anchor.pillAuthored'), className: 'authored' };
        }
        if (entry.source === 'keyword' || entry.source === 'ai') return { label: t('ui.timelineScaffoldModal.complianceCueAdjusted'), className: 'cue-adjusted' };
        // A date the author set in this review is theirs, not the pattern's.
        if (entry.source === 'manual') return { label: t('ui.timelineScaffoldModal.complianceEdited'), className: 'edited' };
        return { label: t('ui.timelineScaffoldModal.compliancePatternBased'), className: 'pattern-based' };
    }

    private captureRippledIndices(sceneIndex: number): void {
        if (!this.session) return;
        const lastOp = this.session.undoStack[this.session.undoStack.length - 1];
        if (lastOp?.type === 'ripple' && lastOp.changes?.length) {
            this.lastRippledIndices = new Set(
                lastOp.changes
                    .map(c => c.sceneIndex)
                    .filter(i => i !== sceneIndex)
            );
        } else {
            this.lastRippledIndices = undefined;
        }
    }

    /**
     * Schedule a re-sort of the chronological order ~500ms after the last
     * edit. While the timer is pending, edits keep the row stable in its
     * current visual position (the chronoOrderSnapshot is preserved). When
     * the timer fires, the snapshot clears and the next render re-sorts; the
     * pending edit index is restored so the row pulses at its NEW position.
     */
    private scheduleResort(sceneIndex: number): void {
        this.pendingResortEditIndex = sceneIndex;
        this.resortAfterEdits();
    }

    private handleDayShift(sceneIndex: number, days: number): void {
        if (!this.session) return;
        this.session = shiftSceneDays(this.session, sceneIndex, days);
        this.lastEditedSceneIndex = sceneIndex;
        this.captureRippledIndices(sceneIndex);
        this.scheduleResort(sceneIndex);
        this.renderSceneList();
        this.updateSummaryBar();
        this.updateHistoryButtons();
    }

    private handleHourShift(sceneIndex: number, hours: number): void {
        if (!this.session) return;
        this.session = shiftSceneHours(this.session, sceneIndex, hours);
        this.lastEditedSceneIndex = sceneIndex;
        this.captureRippledIndices(sceneIndex);
        this.scheduleResort(sceneIndex);
        this.renderSceneList();
        this.updateSummaryBar();
        this.updateHistoryButtons();
    }

    private handleTimeBucketChange(sceneIndex: number, hour: number): void {
        if (!this.session) return;
        this.session = setSceneTimeBucket(this.session, sceneIndex, hour);
        this.lastEditedSceneIndex = sceneIndex;
        this.captureRippledIndices(sceneIndex);
        this.scheduleResort(sceneIndex);
        this.renderSceneList();
        this.updateSummaryBar();
        this.updateHistoryButtons();
    }

    // ========================================================================
    // Keyboard Navigation
    // ========================================================================

    private setupKeyboardNavigation(): void {
        this.scope.register([], 'j', () => this.navigateScene(1));
        this.scope.register([], 'k', () => this.navigateScene(-1));
        this.scope.register([], '[', () => this.shiftFocusedScene(-1));
        this.scope.register([], ']', () => this.shiftFocusedScene(1));
        this.scope.register([], 'n', () => this.navigateNextNeedsReview());
        this.scope.register(['Mod'], 'z', () => this.handleUndo());
        this.scope.register(['Mod', 'Shift'], 'z', () => this.handleRedo());
    }

    private handleUndo(): boolean {
        if (this.phase !== 'review' || !this.session || !canUndo(this.session)) return false;
        this.session = undo(this.session);
        this.chronoOrderSnapshot = undefined;
        this.renderSceneList();
        this.updateSummaryBar();
        this.updateHistoryButtons();
        return true;
    }

    private handleRedo(): boolean {
        if (this.phase !== 'review' || !this.session || !canRedo(this.session)) return false;
        this.session = redo(this.session);
        this.chronoOrderSnapshot = undefined;
        this.renderSceneList();
        this.updateSummaryBar();
        this.updateHistoryButtons();
        return true;
    }

    private updateHistoryButtons(): void {
        if (!this.session) return;
        if (this.undoBtnEl) this.undoBtnEl.disabled = !canUndo(this.session);
        if (this.redoBtnEl) this.redoBtnEl.disabled = !canRedo(this.session);
    }

    /** Focus the next needs-review card after the currently focused one, wrapping. */
    private navigateNextNeedsReview(): boolean {
        if (this.phase !== 'review' || !this.sceneListEl) return false;

        const flagged = Array.from(this.sceneListEl.querySelectorAll<HTMLElement>('.ert-timeline-repair-scene-card.ert-needs-review'));
        if (flagged.length === 0) return false;

        const all = Array.from(this.sceneListEl.querySelectorAll<HTMLElement>('.ert-timeline-repair-scene-card'));
        const focused = this.sceneListEl.querySelector<HTMLElement>('.ert-timeline-repair-scene-card:focus');
        const focusedPos = focused ? all.indexOf(focused) : -1;

        const target = flagged.find(c => all.indexOf(c) > focusedPos) ?? flagged[0];
        target.focus();
        target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return true;
    }

    private navigateScene(delta: number): boolean {
        if (this.phase !== 'review' || !this.sceneListEl) return false;

        const cards = this.sceneListEl.querySelectorAll('.ert-timeline-repair-scene-card');
        if (cards.length === 0) return false;

        const focused = this.sceneListEl.querySelector('.ert-timeline-repair-scene-card:focus');
        let currentIdx = focused ? Array.from(cards).indexOf(focused) : -1;

        const newIdx = Math.max(0, Math.min(cards.length - 1, currentIdx + delta));
        (cards[newIdx] as HTMLElement).focus();

        return true;
    }

    /** The scene row that holds keyboard focus itself (not a button inside it). */
    private getFocusedCard(): HTMLElement | null {
        return this.sceneListEl?.querySelector<HTMLElement>('.ert-timeline-repair-scene-card:focus') ?? null; // SAFE: no list on screen means no focused row
    }

    private shiftFocusedScene(days: number): boolean {
        if (this.phase !== 'review' || !this.session) return false;

        // The row names its scene by path. Rows are listed in date order, so
        // a row's position says nothing about which scene it is.
        const path = this.getFocusedCard()?.getAttribute('data-ert-path');
        if (!path) return false;

        const entry = this.session.entries.find(e => e.file.path === path);
        if (!entry) return false;

        this.handleDayShift(entry.manuscriptIndex, days);
        return true;
    }

    // ========================================================================
    // Apply Changes
    // ========================================================================

    private async applyChanges(): Promise<void> {
        if (!this.session || !this.config) return;

        const summary = getChangeSummary(this.session);

        if (summary.totalChanges === 0) {
            new Notice(t('timelineScaffoldModal.apply.noChangesNotice'));
            return;
        }

        // Confirm
        const confirmed = await this.showConfirmDialog(summary.totalChanges);
        if (!confirmed) return;

        const written = await this.persistSessionChanges();
        if (written === null) return;
        if (written.failed === 0 && written.success > 0) {
            new Notice(t('timelineScaffoldModal.apply.successWithSnapshotNotice', { count: written.success }));
        }
        this.close();
    }

    /**
     * Snapshot then write the session's changes. Shared by the review-phase
     * Apply and the express path. Returns the write result, or null when the
     * write was aborted (snapshot failure) or threw. Partial-failure notices
     * are raised here; full-success notices are the caller's, since the two
     * paths phrase success differently.
     */
    private async persistSessionChanges(): Promise<{ success: number; failed: number } | null> {
        if (!this.session || !this.config) return null;

        // One list of updates feeds both the snapshot and the write, so the
        // snapshot records exactly the values that are about to be written.
        const updates = prepareUpdates(this.session);

        // Capture restore-point BEFORE writing. If snapshot fails, abort —
        // the author is about to do a mass overwrite and the restore point
        // is the cheap insurance that makes that decision safe.
        try {
            const snapshot = await buildSnapshotFromFiles(
                this.app,
                updates.map(update => ({ file: update.file, appliedWhen: formatUpdateWhen(update) })),
                'scaffold',
                {
                    patternPreset: this.config.patternPreset,
                    preserveAuthoredDates: this.config.preserveAuthoredDates,
                    useTextCues: this.config.useTextCues
                }
            );
            await saveTimelineSnapshot(this.app, snapshot);
        } catch (error) {
            new Notice(t('timelineScaffoldModal.apply.snapshotFailedNotice', {
                message: error instanceof Error ? error.message : String(error)
            }));
            return null;
        }

        try {
            const result = await writeFrontmatterUpdates(this.app, updates);
            if (result.failed > 0) {
                new Notice(t('timelineScaffoldModal.apply.partialNotice', { success: result.success, failed: result.failed }));
            }
            if (result.conflicts.length > 0) {
                new Notice(t('timelineScaffoldModal.apply.conflictNotice', {
                    names: result.conflicts.map(file => file.basename).join(', ')
                }), 0);
            }
            return result;
        } catch (error) {
            new Notice(t('ui.timelineScaffoldModal.applyFailedNotice', { error: error instanceof Error ? error.message : String(error) }));
            return null;
        }
    }

    /**
     * The general reset — the catch-22 escape hatch. Clears the plugin's
     * private date-tracking record (the When change log), so every date
     * reads as author-owned: no scaffold stamps for Ripple, empty per-scene
     * history. Scene files are never touched.
     */
    private async handleResetMetadata(): Promise<void> {
        const confirmed = await this.showResetConfirmDialog();
        if (!confirmed) return;

        try {
            await clearWhenChangeLog(this.app);
        } catch (error) {
            new Notice(t('ui.timelineScaffoldModal.resetFailedNotice', { error: error instanceof Error ? error.message : String(error) }));
            return;
        }
        new Notice(t('timelineScaffoldModal.reset.successNotice'));
    }

    private showResetConfirmDialog(): Promise<boolean> {
        return this.confirm({
            title: t('timelineScaffoldModal.reset.title'),
            body: t('timelineScaffoldModal.reset.body', { count: this.scenes.length }),
            note: t('timelineScaffoldModal.reset.note'),
            confirmLabel: t('timelineScaffoldModal.reset.confirmButton')
        });
    }

    /**
     * One confirmation dialog for every question this modal asks. Closing it
     * any other way (Escape, the X) answers no.
     */
    private confirm(options: { title: string; body: string; note?: string; confirmLabel: string; cancelLabel?: string }): Promise<boolean> {
        return new Promise((resolve) => {
            const modal = new Modal(this.app);
            let confirmed = false;
            modal.titleEl.setText(options.title);

            renderWithYamlTokens(modal.contentEl.createDiv(), options.body);
            if (options.note) {
                modal.contentEl.createDiv({ text: options.note, cls: 'ert-timeline-repair-confirm-warning' });
            }

            const buttonRow = modal.contentEl.createDiv({ cls: 'ert-modal-actions' });
            new ButtonComponent(buttonRow)
                .setButtonText(options.confirmLabel)
                .setCta()
                .onClick(() => {
                    confirmed = true;
                    modal.close();
                });
            new ButtonComponent(buttonRow)
                .setButtonText(options.cancelLabel ?? t('timelineScaffoldModal.confirm.cancelButton')) // SAFE: every question but "leave the review" is answered with Cancel
                .onClick(() => modal.close());

            modal.onClose = () => resolve(confirmed);
            modal.open();
        });
    }

    /**
     * Ask before an action that closes the review while it holds date changes
     * that have not been applied. With none, there is nothing to lose.
     */
    private async confirmLeaveReview(): Promise<boolean> {
        const count = this.session ? getChangedCount(this.session) : 0;
        if (count === 0) return true;
        return this.confirm({
            title: t('timelineScaffoldModal.review.leaveTitle'),
            body: t('timelineScaffoldModal.review.leaveBody', { count }),
            confirmLabel: t('timelineScaffoldModal.review.leaveButton'),
            cancelLabel: t('timelineScaffoldModal.review.stayButton')
        });
    }

    /**
     * List every restore point (newest first), not just the latest — an
     * author several applies deep can roll back to any of them.
     */
    private async openRestoreMenu(evt: MouseEvent): Promise<void> {
        const metas = await listTimelineSnapshots(this.app);
        if (metas.length === 0) {
            new Notice(t('timelineScaffoldModal.restore.noSnapshotNotice'));
            return;
        }
        const menu = new Menu();
        for (const meta of metas.slice(0, 10)) {
            const tool = meta.snapshot.tool === 'audit'
                ? t('timelineScaffoldModal.restore.toolAudit')
                : t('timelineScaffoldModal.restore.toolScaffold');
            menu.addItem(item => item
                .setTitle(t('timelineScaffoldModal.restore.menuItem', {
                    label: meta.snapshot.displayLabel,
                    count: meta.snapshot.entries.length,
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
                count: meta.snapshot.entries.length,
                label: meta.snapshot.displayLabel
            }),
            confirmLabel: t('timelineScaffoldModal.restore.confirmButton')
        });
        if (!confirmed) return;

        try {
            const result = await restoreTimelineSnapshot(this.app, meta, await readWhenChangeLog(this.app));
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
            if (result.failed > 0) {
                new Notice(t('timelineScaffoldModal.restore.partialNotice', {
                    restored: result.restored,
                    failed: result.failed,
                    label: result.snapshotLabel
                }));
            } else if (result.restored < result.total) {
                new Notice(t('timelineScaffoldModal.restore.partialOfTotalNotice', {
                    restored: result.restored,
                    total: result.total,
                    label: result.snapshotLabel
                }));
            } else {
                new Notice(t('timelineScaffoldModal.restore.successNotice', {
                    restored: result.restored,
                    label: result.snapshotLabel
                }));
            }
            if (result.noFrontmatterPaths.length > 0) {
                new Notice(t('timelineScaffoldModal.restore.noFrontmatterNotice', {
                    count: result.noFrontmatterPaths.length,
                    paths: result.noFrontmatterPaths.join(', ')
                }), 0);
            }
            this.close();
        } catch (error) {
            new Notice(t('ui.timelineScaffoldModal.restoreFailedNotice', { error: error instanceof Error ? error.message : String(error) }));
        }
    }

    private showConfirmDialog(changeCount: number): Promise<boolean> {
        return this.confirm({
            title: t('timelineScaffoldModal.confirm.title'),
            body: t('timelineScaffoldModal.confirm.description', { count: changeCount }),
            note: t('timelineScaffoldModal.confirm.warning'),
            confirmLabel: t('timelineScaffoldModal.confirm.applyButton')
        });
    }
}

export default TimelineScaffoldModal;
