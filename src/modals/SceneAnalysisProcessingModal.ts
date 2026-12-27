/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 * 
 * AI Scene Analysis Processing Modal
 * This processes scenes for LLM analysis, not story beats (timeline slices)
 */
import { previewRun, sceneCalls, showRunPreview } from '../ai/cost/runPreview';
import { App, Modal, ButtonComponent, Notice, setIcon, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { resolvePulseContentLogsRoot } from '../ai/log';
import { formatExactUsdCost } from '../ai/cost/estimateCorpusCost';
import { summarizePulseUsage, type PulseUsageReport } from '../sceneAnalysis/usage';
import type { PassageChoice } from '../sceneAnalysis/passageModels';
import { passagePicker } from '../sceneAnalysis/passagePicker';
import { PassageBatch, pulsePermission, reservePulseRun } from '../sceneAnalysis/pulseRunGuard';
import { featureRequiredCapabilities } from '../ai/runtime/featureCapabilities';
import { getModelDisplayName } from '../utils/modelResolver';
import type { LlmTimingStats } from '../types/settings';
import { getSynopsisGenerationWordLimit } from '../utils/synopsisLimits';
import type { AIRunAdvancedContext } from '../ai/types';
import type { AiJobHandle, AiJobOutcome } from '../ai/activity/aiActivity';
import type { BatchStop } from '../ai/runtime/batchGuard';
import { redactSensitiveValue } from '../ai/credentials/redactSensitive';
import { CANONICAL_PROVIDER_LABELS, getCanonicalAiSettings, resolveConfiguredProvider, resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import { getLocalLlmSettings, LOCAL_LLM_BACKEND_LABELS } from '../ai/localLlm/settings';
import { getActiveBookTitle } from '../utils/books';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import type { PulseGrade } from '../utils/sceneHelpers';
import { t, tCount } from '../i18n';
import { createModalBar } from '../ui/modalBar';

/** The work a mode choice starts. isResuming: Resume after a stop, so skip what the stopped run finished. */
export type ProcessingRun = (mode: ProcessingMode, weakThreshold?: number, targetWords?: number, isResuming?: boolean) => Promise<void>;

export type ProcessingMode ='open' | 'flagged' | 'unprocessed' | 'force-all' | 'synopsis-flagged' | 'synopsis-missing-weak' | 'synopsis-missing' | 'synopsis-all';

export type SceneQueueItem = {
    id: string;
    label: string;
    detail?: string;
};

/**
 * An issue's first line names the scene ("Fatal error while processing scene
 * 15: …/15 Epilogue.md"); anything after the first line break says what went
 * wrong. Split there so each part can be shown on its own, words unchanged.
 */
export function splitIssueMessage(message: string): { title: string; detail: string | null } {
    const breakAt = message.indexOf('\n');
    if (breakAt < 0) return { title: message, detail: null };
    const title = message.slice(0, breakAt).trim();
    const detail = message.slice(breakAt + 1).trim();
    if (!title) return { title: detail, detail: null };
    return { title, detail: detail || null };
}

/** Writes an issue into `item`: the scene line, then what went wrong beneath it. */
export function renderIssueText(item: HTMLElement, message: string): void {
    const { title, detail } = splitIssueMessage(message);
    item.createDiv({ cls: 'ert-pulse-issue-title', text: title });
    if (detail) item.createDiv({ cls: 'ert-pulse-issue-detail', text: detail });
}

/**
 * Simple confirmation modal that matches the generic modal system
 */
class ConfirmationModal extends Modal {
    private readonly message: string;
    private readonly onConfirm: () => void;
    private readonly onDismiss?: () => void;
    private confirmed = false;

    constructor(app: App, message: string, onConfirm: () => void, onDismiss?: () => void) {
        super(app);
        this.message = message;
        this.onConfirm = onConfirm;
        this.onDismiss = onDismiss;
    }

    onClose(): void {
        if (!this.confirmed) this.onDismiss?.();
    }

    onOpen(): void {
        const { contentEl, titleEl, modalEl } = this;
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--scene-analysis-confirm');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');

        // Header
        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('sceneAnalysis.confirm.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('sceneAnalysis.confirm.title') });

        // Message card
        const card = contentEl.createDiv({ cls: 'ert-panel ert-panel--glass' });
        card.createDiv({ text: this.message });

        // Actions
        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });

        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.confirm.cancelButton'))
            .onClick(() => this.close());

        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.confirm.continueButton'))
            .setCta()
            .onClick(() => {
                this.confirmed = true;
                this.close();
                this.onConfirm();
            });
    }
}

/**
 * Modal for confirming and showing progress of scene analysis processing
 */
export class SceneAnalysisProcessingModal extends Modal {
    private readonly plugin: RadialTimelinePlugin;
    private readonly onConfirm: ProcessingRun;
    private readonly getSceneCount: (mode: ProcessingMode, weakThreshold?: number, sizes?: number[], replacements?: string[]) => Promise<number | string[]>;
    /** A run started from the mode choice: Resume reruns it in this window with the same choice. */
    private readonly resumable: boolean;
    private readonly subplotName?: string; // Optional subplot name for resume (subplot processing only)
    private readonly isEntireSubplot?: boolean; // Track if this is "entire subplot" vs "flagged scenes"
    private readonly taskType: 'pulse' | 'synopsis';

    private readonly completedInRun = new Set<string>();
    private readonly summaryWrittenInRun = new Set<string>();
    private readonly pulseUsage: { scene: string; report: PulseUsageReport }[] = [];
    private runBookId: string | undefined;
    private runSourcePath: string | undefined;

    private processedResults: Map<string, string> = new Map(); // Staged Summary results for apply/discard flow.
    private processedSynopsisResults: Map<string, string> = new Map(); // Optional staged Synopsis writes (legacy key).
    private hasPendingSynopsisResults: boolean = false; // Whether staged results are available to apply.

    // Shortcuts start locally. The confirmation dialog can add AI for this run and its resumes.
    public passageBatch = new PassageBatch();
    public passageLookup?: { model: 'script' } | { model: Exclude<PassageChoice, 'script'>; config: string };

    private estimatedMinutes(count: number): number {
        const extraCall = this.passageLookup && this.passageLookup.model !== 'script';
        return Math.ceil(count * (extraCall ? 0.2 : 0.1));
    }

    private selectedMode: ProcessingMode = 'flagged';
    public isProcessing: boolean = false;
    private pendingStart?: symbol;
    private confirmation?: ConfirmationModal;
    private approvedCount?: number;
    private approvedScenes?: Set<string>;
    private previewSizes = new Map<string, number>();
    private runAiConfig?: string;
    private abortController: AbortController | null = null;
    /** This run's entry in the AI activity record, while it is going. */
    private aiJob: AiJobHandle | null = null;
    get activityJobId(): number | undefined { return this.aiJob?.id; }
    private stoppedItself: BatchStop | null = null;
    // Summary-refresh controls
    private synopsisTargetWords: number = 200;
    private synopsisWeakThreshold: number = 75;

    // Progress tracking
    private progressBarEl?: HTMLElement;
    private progressTextEl?: HTMLElement;
    private statusTextEl?: HTMLElement;
    private heroStatusEl?: HTMLElement;
    private errorListEl?: HTMLElement;
    private abortButtonEl?: ButtonComponent;
    private actionButtonContainer?: HTMLElement;
    private queueTrackEl?: HTMLElement;
    private queueNoteEl?: HTMLElement;
    private resultEl?: HTMLElement;
    private latestResult?: SceneQueueItem;
    private selectedResult?: SceneQueueItem;
    private triplet?: [string, string, string];
    private queueItems = new Map<string, HTMLElement>();
    /** The mode cards on the confirmation view: the checked one carries `is-checked`. */
    private modeOptions: { option: HTMLElement; radio: HTMLInputElement }[] = [];
    private queueData: SceneQueueItem[] = [];
    private queueActiveId?: string;
    private queueStatus = new Map<string, { status: 'success' | 'error'; grade?: PulseGrade; improvement?: string }>();
    private aiAdvancedContext: AIRunAdvancedContext | null = null;
    private aiAdvancedPreEl?: HTMLElement;
    private aiAdvancedDetailsEl?: HTMLElement;

    // Statistics
    private processedCount: number = 0;
    private totalCount: number = 0;
    private errorCount: number = 0;
    private warningCount: number = 0;
    private readonly passageFailures: string[] = [];
    private passageLinkCount = 0;
    private pendingRafId: number | null = null;
    private errorMessages: { message: string; hint?: string }[] = [];
    private warningMessages: string[] = [];
    private logAttempts: number = 0;
    private progressSnapshotText: string = '';
    private statusSnapshotText: string = '';

    constructor(
        app: App,
        plugin: RadialTimelinePlugin,
        getSceneCount: (mode: ProcessingMode, weakThreshold?: number, sizes?: number[], replacements?: string[]) => Promise<number | string[]>,
        onConfirm: ProcessingRun,
        resumable: boolean = false,
        subplotName?: string,
        isEntireSubplot?: boolean,
        taskType: 'pulse' | 'synopsis' = 'pulse'
    ) {
        super(app);
        this.plugin = plugin;
        this.getSceneCount = getSceneCount;
        this.onConfirm = onConfirm;
        this.resumable = resumable;
        this.subplotName = subplotName;
        this.isEntireSubplot = isEntireSubplot;
        this.taskType = taskType;
        if (taskType === 'pulse') this.passageLookup = { model: 'script' };

        // Summary-refresh settings are persisted on plugin settings (legacy key names retained for compatibility).
        this.synopsisTargetWords = plugin.settings.synopsisTargetWords ?? 200;
        this.synopsisWeakThreshold = plugin.settings.synopsisWeakThreshold ?? 75;
    }

    onOpen(): void {
        const { contentEl, titleEl, modalEl } = this;
        // Use generic modal base + scene analysis specific styling
        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--scene-analysis-processing');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');
        contentEl.addClass('ert-scene-analysis-modal');
        titleEl.setText('');

        // If we're already processing (reopening), show progress view
        if (this.isProcessing) {
            this.showProgressView();
        } else {
            this.showConfirmationView();
        }
    }

    onClose(): void {
        // Closing before dispatch cancels the pending start. A running job can still be minimized.
        this.pendingStart = undefined;
        this.confirmation?.close();
        this.confirmation = undefined;
        if (this.pendingRafId !== null) {
            window.cancelAnimationFrame(this.pendingRafId);
            this.pendingRafId = null;
        }
    }

    /**
     * Override close() to allow minimizing while processing continues
     */
    close(): void {
        if (this.isProcessing) {
            new Notice(t('sceneAnalysis.processingModal.backgroundProcessing'));
        }
        super.close();
    }

    private ensureModalShell(): void {
        if (this.modalEl && !this.modalEl.classList.contains('ert-modal-shell')) {
            this.modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--scene-analysis-processing');
        }
        this.contentEl.classList.add('ert-modal-container', 'ert-stack');
        this.contentEl.classList.add('ert-scene-analysis-modal');
    }

    private getProcessingTitle(): string {
        if (this.taskType === 'synopsis') {
            return t('sceneAnalysis.processingModal.titleSummaryRefresh');
        }
        if (this.subplotName) {
            return this.isEntireSubplot
                ? t('sceneAnalysis.processingModal.titleProcessingEntireSubplot', { name: this.subplotName })
                : t('sceneAnalysis.processingModal.titleProcessingSubplot', { name: this.subplotName });
        }
        return t('sceneAnalysis.processingModal.titleScenePulse');
    }

    private getModeLabel(mode: ProcessingMode): string {
        switch (mode) {
            case 'open': return t('sceneAnalysis.processingModal.modeOptions.openTitle');
            case 'unprocessed': return t('sceneAnalysis.processingModal.modeUnprocessed');
            case 'force-all': return t('sceneAnalysis.processingModal.modeForceAll');
            case 'flagged': return t('sceneAnalysis.processingModal.modeFlagged');
            case 'synopsis-flagged': return t('sceneAnalysis.processingModal.modeSynopsisFlagged');
            case 'synopsis-missing-weak': return t('sceneAnalysis.processingModal.modeSynopsisMissingWeak');
            case 'synopsis-missing': return t('sceneAnalysis.processingModal.modeSynopsisMissing');
            case 'synopsis-all': return t('sceneAnalysis.processingModal.modeSynopsisAll');
            default: return mode;
        }
    }

    private renderProcessingHero(
        parent: HTMLElement,
        options?: { trackStatus?: boolean; subtitle?: string }
    ): HTMLElement {
        // Use flat header style matching Book Designer (no border/background on header)
        const hero = createModalBar(parent, 'ert-modal-header');
        const modelLabel = options?.trackStatus ? this.getActiveModelDisplayName() : undefined;
        const bookTitle = getActiveBookTitle(this.plugin.settings);
        const badgeLabel = this.taskType === 'synopsis'
            ? t('sceneAnalysis.processingModal.badgeAiSummary')
            : t('sceneAnalysis.processingModal.badgeAiPulseRun');
        const parts = (options?.trackStatus ? [badgeLabel, bookTitle, modelLabel] : [bookTitle]).filter(Boolean);
        const badgeText = parts.join(' · ');
        hero.createSpan({ text: badgeText, cls: 'ert-scene-analysis-badge' });
        hero.createDiv({ text: this.getProcessingTitle(), cls: 'ert-modal-title' });
        const subtitleText = options?.subtitle ?? (this.taskType === 'synopsis'
            ? t('sceneAnalysis.processingModal.subtitleSynopsis')
            : t('sceneAnalysis.processingModal.scope'));
        const subtitleEl = parent.createDiv({ cls: 'ert-modal-subtitle' });
        subtitleEl.setText(subtitleText);
        if (options?.trackStatus) {
            this.heroStatusEl = subtitleEl;
        } else {
            this.heroStatusEl = undefined;
        }
        return hero;
    }

    public setProcessingQueue(queue: SceneQueueItem[]): void {
        if (this.isProcessing) {
            // The processor reads the vault again after confirmation. Never expand the
            // approved batch or pick up newly flagged work on Resume.
            const ids = new Set(queue.map(item => item.id));
            if (ids.size !== queue.length || (this.approvedCount !== undefined && queue.length > this.approvedCount)
                || (this.approvedScenes && queue.some(item => !this.approvedScenes?.has(item.id) || this.completedSceneInRun(item.id)))) {
                throw new Error(t('sceneAnalysis.processingModal.scopeChanged'));
            }
            this.approvedScenes ??= ids;
        }
        this.queueData = queue.slice();
        this.queueStatus.clear();
        this.latestResult = this.selectedResult = undefined;
        this.triplet = undefined;
        this.queueActiveId = undefined;
        this.totalCount = queue.length;
        if (this.isProcessing && this.progressTextEl && queue.length > 0 && this.processedCount === 0) {
            this.progressSnapshotText = t('sceneAnalysis.processingModal.progress.sceneProgress', { current: 0, total: queue.length, percentage: 0 });
            this.progressTextEl.setText(this.progressSnapshotText);
        }
        this.renderQueueItems();
    }

    private renderQueueItems(): void {
        const track = this.queueTrackEl;
        if (!track) return;
        track.empty();
        this.queueItems.clear();
        if (!this.queueData.length) {
            track.createSpan({ cls: 'ert-pulse-ruler-empty', text: t('sceneAnalysis.processingModal.queue.empty') });
            return;
        }

        for (const item of this.queueData) {
            const entry = track.createDiv({ cls: 'ert-pulse-ruler-item' });
            const label = item.label.trim();
            const number = /^#?\d+(?:\.\d+)?$/.test(label) ? label : '—';
            entry.createSpan({ cls: 'ert-pulse-ruler-value', text: number });
            this.queueItems.set(item.id, entry);
            this.paintResult(item);
        }
        this.updateQueueHighlight(this.queueActiveId);
        this.renderResult();
    }

    private updateQueueHighlight(id?: string): void {
        const previous = this.queueItems.get(this.queueActiveId ?? '');
        previous?.removeClass('ert-is-active');
        previous?.removeAttribute('aria-current');
        previous?.querySelector('.ert-pulse-scanning')?.remove();
        this.queueActiveId = id;
        const entry = this.queueItems.get(id ?? '');
        if (!entry || !id || this.queueStatus.has(id)) return;
        entry.addClass('ert-is-active');
        entry.setAttr('aria-current', 'step');
        setIcon(entry.createSpan({ cls: 'ert-pulse-scanning', attr: { 'aria-hidden': 'true' } }), 'activity');
        this.followScene(entry);
    }

    private followScene(entry: HTMLElement, explicit = false): void {
        const track = this.queueTrackEl;
        if (!track || this.selectedResult || (!explicit && track.contains(track.ownerDocument.activeElement))) return;
        const top = entry.offsetTop;
        if (top >= track.scrollTop && top + entry.offsetHeight <= track.scrollTop + track.clientHeight) return;
        track.scrollTo({ top: top - (track.clientHeight - entry.offsetHeight) / 2,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }

    /** complete: false when the scene still has work left in this run (a Summary saved, its Synopsis pending). */
    public markQueueStatus(queueId: string, status: 'success' | 'error', grade?: PulseGrade, improvement?: string, complete = true): void {
        if (!queueId) return;
        if (status === 'success' && complete) this.completedInRun.add(queueId);
        const item = this.queueData.find(scene => scene.id === queueId);
        if (!item) return;
        if (this.queueActiveId === queueId) this.updateQueueHighlight();
        const graded = status === 'success' && this.taskType === 'pulse' ? grade : undefined;
        this.queueStatus.set(queueId, graded ? { status, grade: graded, improvement } : { status });
        this.paintResult(item);
        if (graded) {
            this.latestResult = item;
            if (!this.selectedResult) this.renderResult();
        }
    }

    private sceneTitle(item: SceneQueueItem): string {
        return [item.label, item.detail !== item.label ? item.detail : ''].filter(Boolean).join(' ');
    }

    private paintResult(item: SceneQueueItem): void {
        const entry = this.queueItems.get(item.id);
        if (!entry) return;
        const result = this.queueStatus.get(item.id);
        const title = this.sceneTitle(item);
        const failed = result?.status === 'error';
        const state = failed ? t('sceneAnalysis.processingModal.queue.failed')
            : result?.grade ?? (result ? t('sceneAnalysis.processingModal.queue.updated') : '');
        setTooltip(entry, [title, state].filter(Boolean).join(' · '));
        if (!result) return;

        entry.querySelector('.ert-pulse-mark')?.remove();
        // The tile's outline follows its grade button's pressed state (a class, not :has()).
        entry.toggleClass('ert-is-pressed', !!result.grade && this.selectedResult === item);
        if (result.grade) {
            const button = entry.createEl('button', {
                cls: 'ert-pulse-mark ert-pulse-symbol', text: result.grade,
                attr: { type: 'button', 'data-symbol': result.grade,
                    'aria-pressed': String(this.selectedResult === item) }
            });
            setAccessibleLabel(button, title + ' · ' + result.grade);
            button.addEventListener('click', () => this.selectResult(this.selectedResult === item ? undefined : item));
        } else {
            const mark = entry.createSpan({ cls: 'ert-pulse-mark', attr: { 'aria-hidden': 'true' } });
            mark.addClass(failed ? 'ert-status-error' : 'ert-status-success');
            setIcon(mark, failed ? 'circle-x' : 'check');
        }
    }

    public completedSceneInRun(path: string): boolean {
        return this.completedInRun.has(path);
    }

    public wroteSummaryInRun(path: string): boolean {
        return this.summaryWrittenInRun.has(path);
    }

    public markSummarySaved(path: string, needsSynopsis: boolean): void {
        this.summaryWrittenInRun.add(path);
        this.markQueueStatus(path, 'success', undefined, undefined, !needsSynopsis);
    }

    /** A scene's grade button pressed or not, and its tile's outline with it. */
    private setResultPressed(item: SceneQueueItem | undefined, pressed: boolean): void {
        const entry = this.queueItems.get(item?.id ?? '');
        const button = entry?.querySelector<HTMLElement>('.ert-pulse-symbol');
        if (!entry || !button) return;
        button.setAttr('aria-pressed', String(pressed));
        entry.toggleClass('ert-is-pressed', pressed);
    }

    private selectResult(item?: SceneQueueItem): void {
        this.setResultPressed(this.selectedResult, false);
        this.selectedResult = item;
        this.setResultPressed(item, true);
        this.renderResult();
        if (!item) {
            const active = this.queueItems.get(this.queueActiveId ?? this.latestResult?.id ?? '');
            if (active) this.followScene(active, true);
        }
    }

    private renderResult(): void {
        const panel = this.resultEl;
        const item = this.selectedResult ?? this.latestResult;
        if (!panel) return;
        panel.empty();
        if (!item) return;
        const result = this.queueStatus.get(item.id);
        if (!result?.grade) return;
        panel.createSpan({ cls: 'ert-pulse-symbol', text: result.grade, attr: { 'data-symbol': result.grade } });
        const copy = panel.createDiv({ cls: 'ert-pulse-result-copy' });
        copy.createEl('strong', { text: this.sceneTitle(item) });
        if (result.improvement) copy.createDiv({ text: result.improvement });
        if (this.selectedResult) {
            panel.createEl('button', { text: t('sceneAnalysis.processingModal.queue.latest') })
                .addEventListener('click', () => this.selectResult());
        }
    }

    private setTripletNote(prevNum: string, currentNum: string, nextNum: string): void {
        if (!this.queueNoteEl) return;
        this.queueNoteEl.empty();
        this.queueNoteEl.removeClass('ert-pulse-ruler-note--tally');

        const boundaryLabel = this.subplotName
            ? t('sceneAnalysis.processingModal.queue.boundarySubplot')
            : t('sceneAnalysis.processingModal.queue.boundaryManuscript');
        const chips = [
            { label: t('sceneAnalysis.processingModal.queue.previousLabel'), value: prevNum, fallback: t('sceneAnalysis.processingModal.queue.startOfBoundary', { boundary: boundaryLabel }) },
            { label: t('sceneAnalysis.processingModal.queue.currentLabel'), value: currentNum, fallback: t('sceneAnalysis.processingModal.queue.unnumberedScene') },
            { label: t('sceneAnalysis.processingModal.queue.nextLabel'), value: nextNum, fallback: t('sceneAnalysis.processingModal.queue.endOfBoundary', { boundary: boundaryLabel }) }
        ];

        for (const [index, chip] of chips.entries()) {
            const chipEl = this.queueNoteEl.createSpan({ cls: 'ert-pulse-ruler-chip' });
            const pages = chipEl.createSpan({ cls: 'ert-pulse-pages', attr: { 'aria-hidden': 'true' } });
            for (let i = 0; i < 3; i++) pages.createSpan().toggleClass('is-active', i === index);
            chipEl.createSpan({ cls: 'ert-pulse-ruler-chip-label', text: chip.label });
            chipEl.createSpan({ cls: 'ert-pulse-ruler-chip-value', text: this.formatTripletValue(chip.value, chip.fallback) });
        }
    }

    private formatTripletValue(value: string, fallback: string): string {
        const normalized = value?.trim();
        if (!normalized || normalized === 'N/A') {
            return fallback;
        }
        return normalized.startsWith('#') ? normalized : `#${normalized}`;
    }

    private findQueueIdForScene(value: string): string | undefined {
        if (!value) return undefined;
        const cleaned = value.replace(/^#/, '').trim();
        const found = this.queueData.find(item => item.label.replace(/^#/, '').trim() === cleaned);
        return found?.id;
    }

    private showConfirmationView(): void {
        const { contentEl, titleEl } = this;
        contentEl.empty();
        this.ensureModalShell();
        titleEl.setText('');

        getCanonicalAiSettings(this.plugin);
        this.renderProcessingHero(contentEl);

        // Summary-refresh controls (plus optional legacy Synopsis update).
        if (this.taskType === 'synopsis') {
            const controlsCard = contentEl.createDiv({ cls: 'ert-glass-card ert-synopsis-controls' });

            // Target Summary Length - Two column layout
            const targetControl = controlsCard.createDiv({ cls: 'ert-synopsis-control ert-synopsis-control--row' });
            const targetInfo = targetControl.createDiv({ cls: 'ert-synopsis-control-info' });
            targetInfo.createEl('label', { text: t('sceneAnalysis.processingModal.controls.targetLengthLabel'), cls: 'ert-synopsis-control-label' });
            targetInfo.createDiv({
                text: t('sceneAnalysis.processingModal.controls.targetLengthHelp'),
                cls: 'ert-synopsis-control-help'
            });
            const targetInput = targetControl.createEl('input', {
                type: 'number',
                cls: 'ert-synopsis-control-input',
                attr: { min: '75', max: '500', step: '25' }
            });
            targetInput.value = String(this.synopsisTargetWords);

            const saveTargetValue = () => {
                const val = parseInt(targetInput.value, 10);
                if (!isNaN(val) && val >= 75 && val <= 500) {
                    if (val === this.synopsisTargetWords) return;
                    this.synopsisTargetWords = val;
                    this.plugin.settings.synopsisTargetWords = val;
                    void updateCount();
                    void this.plugin.saveSettings();
                    this.checkThresholdWarning(warningEl);
                }
            };

            targetInput.addEventListener('input', () => {
                if (targetInput.validity.valid && targetInput.value) saveTargetValue();
            });
            targetInput.addEventListener('change', saveTargetValue);
            targetInput.addEventListener('blur', saveTargetValue);
            targetInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    saveTargetValue();
                    targetInput.blur();
                }
            });

            // Horizontal rule separator
            controlsCard.createEl('hr', { cls: 'ert-synopsis-control-divider' });

            // Weak Summary Threshold - Two column layout
            const thresholdControl = controlsCard.createDiv({ cls: 'ert-synopsis-control ert-synopsis-control--row' });
            const thresholdInfo = thresholdControl.createDiv({ cls: 'ert-synopsis-control-info' });
            thresholdInfo.createEl('label', { text: t('sceneAnalysis.processingModal.controls.weakThresholdLabel'), cls: 'ert-synopsis-control-label' });
            thresholdInfo.createDiv({
                text: t('sceneAnalysis.processingModal.controls.weakThresholdHelp'),
                cls: 'ert-synopsis-control-help'
            });
            const thresholdInput = thresholdControl.createEl('input', {
                type: 'number',
                cls: 'ert-synopsis-control-input',
                attr: { min: '10', max: '300', step: '5' }
            });
            thresholdInput.value = String(this.synopsisWeakThreshold);

            const saveThresholdValue = () => {
                const val = parseInt(thresholdInput.value, 10);
                if (!isNaN(val) && val >= 10 && val <= 300) {
                    if (val === this.synopsisWeakThreshold) return;
                    this.synopsisWeakThreshold = val;
                    this.plugin.settings.synopsisWeakThreshold = val;
                    void this.plugin.saveSettings();
                    void updateCount(); // Re-calculate scene counts with new threshold
                    this.checkThresholdWarning(warningEl);
                }
            };

            thresholdInput.addEventListener('input', () => {
                if (thresholdInput.validity.valid && thresholdInput.value) saveThresholdValue();
            });
            thresholdInput.addEventListener('change', saveThresholdValue);
            thresholdInput.addEventListener('blur', saveThresholdValue);
            thresholdInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    saveThresholdValue();
                    thresholdInput.blur();
                }
            });

            // Warning for target < threshold
            const warningEl = controlsCard.createDiv({ cls: 'ert-synopsis-threshold-warning' });
            this.checkThresholdWarning(warningEl);

            // Horizontal rule separator
            controlsCard.createEl('hr', { cls: 'ert-synopsis-control-divider' });

            // Optional write-through to the legacy Synopsis key.
            const synopsisControl = controlsCard.createDiv({ cls: 'ert-synopsis-control ert-synopsis-control--row' });
            let synopsisWordLimit = getSynopsisGenerationWordLimit(this.plugin.settings);
            const synopsisCheckboxId = `ert-synopsis-update-toggle-${Date.now()}`;
            const synopsisInfo = synopsisControl.createDiv({ cls: 'ert-synopsis-control-info' });
            synopsisInfo.createEl('label', {
                text: t('sceneAnalysis.processingModal.controls.alsoUpdateSynopsis'),
                cls: 'ert-synopsis-control-label',
                attr: { for: synopsisCheckboxId }
            });
            const synopsisHelp = synopsisInfo.createDiv({ cls: 'ert-synopsis-control-help' });
            const renderSynopsisHelp = () => {
                synopsisHelp.setText(t('sceneAnalysis.processingModal.controls.alsoUpdateSynopsisHelp', { words: synopsisWordLimit }));
            };
            renderSynopsisHelp();

            const synopsisControls = synopsisControl.createDiv({ cls: 'ert-synopsis-control-right' });
            const synopsisCheckbox = synopsisControls.createEl('input', {
                type: 'checkbox',
                cls: 'ert-synopsis-control-checkbox',
                attr: { id: synopsisCheckboxId }
            });
            synopsisCheckbox.checked = this.plugin.settings.alsoUpdateSynopsis ?? false;
            const synopsisLengthInput = synopsisControls.createEl('input', {
                type: 'number',
                cls: 'ert-synopsis-control-input',
                attr: { min: '10', max: '300', step: '5' }
            });
            synopsisLengthInput.value = String(synopsisWordLimit);

            const saveSynopsisWordLimit = () => {
                const val = parseInt(synopsisLengthInput.value, 10);
                if (!Number.isFinite(val) || val < 10 || val > 300) {
                    new Notice(t('sceneAnalysis.processingModal.controls.synopsisLengthInvalid'));
                    synopsisLengthInput.value = String(getSynopsisGenerationWordLimit(this.plugin.settings));
                    return;
                }
                if (val === synopsisWordLimit) return;
                synopsisWordLimit = Math.round(val);
                this.plugin.settings.synopsisGenerationMaxWords = synopsisWordLimit;
                void updateCount();
                void this.plugin.saveSettings();
                renderSynopsisHelp();
            };

            synopsisLengthInput.addEventListener('input', () => {
                if (synopsisLengthInput.validity.valid && synopsisLengthInput.value) saveSynopsisWordLimit();
            });
            synopsisLengthInput.addEventListener('change', saveSynopsisWordLimit);
            synopsisLengthInput.addEventListener('blur', saveSynopsisWordLimit);
            synopsisLengthInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    saveSynopsisWordLimit();
                    synopsisLengthInput.blur();
                }
            });

            synopsisCheckbox.addEventListener('change', () => {
                this.plugin.settings.alsoUpdateSynopsis = synopsisCheckbox.checked;
                void updateCount();
                void this.plugin.saveSettings();
            });
        }

        // Mode selection
        const modesSection = contentEl.createDiv({ cls: 'ert-pulse-modes' });
        this.modeOptions = [];

        if (this.taskType === 'synopsis') {
            this.createModeOption(
                modesSection,
                'synopsis-flagged',
                t('sceneAnalysis.processingModal.modeOptions.synopsisFlaggedTitle'),
                t('sceneAnalysis.processingModal.modeOptions.synopsisFlaggedDesc'),
                false
            );
            this.createModeOption(
                modesSection,
                'synopsis-missing',
                t('sceneAnalysis.processingModal.modeOptions.synopsisMissingTitle'),
                t('sceneAnalysis.processingModal.modeOptions.synopsisMissingDesc'),
                false
            );
            this.createModeOption(
                modesSection,
                'synopsis-missing-weak',
                t('sceneAnalysis.processingModal.modeOptions.synopsisMissingWeakTitle'),
                t('sceneAnalysis.processingModal.modeOptions.synopsisMissingWeakDesc', { threshold: this.synopsisWeakThreshold }),
                true
            );
            this.createModeOption(
                modesSection,
                'synopsis-all',
                t('sceneAnalysis.processingModal.modeOptions.synopsisAllTitle'),
                t('sceneAnalysis.processingModal.modeOptions.synopsisAllDesc'),
                false
            );
        } else if (!this.subplotName) {
            // Pulse Modes
            this.createModeOption(
                modesSection,
                'open',
                t('sceneAnalysis.processingModal.modeOptions.openTitle'),
                t('sceneAnalysis.processingModal.modeOptions.openDesc'),
                false
            );
            this.createModeOption(
                modesSection,
                'flagged',
                t('sceneAnalysis.processingModal.modeOptions.flaggedTitle'),
                t('sceneAnalysis.processingModal.modeOptions.flaggedDesc'),
                true
            );
            this.createModeOption(
                modesSection,
                'unprocessed',
                t('sceneAnalysis.processingModal.modeOptions.unprocessedTitle'),
                t('sceneAnalysis.processingModal.modeOptions.unprocessedDesc'),
                false
            );
            this.createModeOption(
                modesSection,
                'force-all',
                t('sceneAnalysis.processingModal.modeOptions.forceAllTitle'),
                t('sceneAnalysis.processingModal.modeOptions.forceAllDesc'),
                false
            );
        }

        // Scene count display
        const countSection = contentEl.createDiv({ cls: 'ert-pulse-count ert-glass-card' });
        const countEl = countSection.createDiv({ cls: 'ert-pulse-count-number' });

        const forecast = countSection.createDiv();
        const picker = this.taskType === 'pulse'
            ? this.addPassageChoice(countSection, () => { void updateCount(); }) : undefined;
        // Show loading state initially
        countEl.setText(t('sceneAnalysis.processingModal.count.calculating'));

        const context = JSON.stringify(this.plugin.settings.aiSettings);
        const book = this.plugin.settings.activeBookId;
        const source = this.plugin.settings.sourcePath;
        let displayed: number | string[] | undefined;
        let revision = 0;
        const updateCount = async () => {
            const request = ++revision;
            displayed = undefined;
            forecast.empty();
            picker?.linker.empty();
            startButton.setDisabled(true);
            countEl.empty();
            countEl.setText(t('sceneAnalysis.processingModal.count.calculating'));

            try {
                const sizes: number[] = [];
                const replacements: string[] = [];
                const scope = await this.getSceneCount(
                    this.selectedMode,
                    this.taskType === 'synopsis' ? this.synopsisWeakThreshold : undefined, sizes, replacements
                );
                if (request !== revision) return;
                displayed = scope;
                const count = typeof scope === 'number' ? scope : scope.length;
                this.previewSizes.clear();
                if (Array.isArray(scope)) scope.forEach((path, i) => this.previewSizes.set(path, sizes[i]));
                startButton.setDisabled(false);
                // ~6 seconds per scene (1.5s delay + 3-5s API call) = 0.1 minutes
                const estimatedMinutes = this.estimatedMinutes(count);
                countEl.empty();

                const scopeText = countEl.createDiv({ cls: 'ert-pulse-count-text' });
                scopeText.createSpan({ text: tCount('scene', count) });
                if (count) {
                    const time = estimatedMinutes === 1 ? t('sceneAnalysis.processingModal.count.oneMinute')
                        : t('sceneAnalysis.processingModal.count.estimatedTimeValue', { minutes: estimatedMinutes });
                    scopeText.createSpan({ text: '· ' + time, cls: 'ert-pulse-label' });
                    if (this.taskType === 'synopsis' && this.plugin.settings.alsoUpdateSynopsis) {
                        scopeText.createSpan({ text: '· ' + t('ui.runPreview.synopsis'), cls: 'ert-pulse-label' });
                    }
                    if (this.taskType === 'synopsis' && replacements.length) {
                        countEl.createDiv({ cls: 'ert-section-desc', text: t('ui.runPreview.replaces', {
                            scenes: tCount('scene', replacements.length)
                        }) });
                    }
                    this.previewScope(forecast, sizes, sizes, picker ? { linker: picker.linker, total: countEl } : undefined);
                }

                if (count > 50) {
                    const warning = countEl.createDiv({ cls: 'ert-pulse-warning' });
                    warning.setText(t('sceneAnalysis.processingModal.count.largeBatchWarning'));
                }
            } catch (error) {
                if (request !== revision) return;
                countEl.empty();
                countEl.setText(t('sceneAnalysis.processingModal.count.errorCalculating', { error: error instanceof Error ? error.message : String(error) }));
            }
        };

        // Update count when mode changes
        // Modal classes don't have registerDomEvent, use addEventListener
        modesSection.querySelectorAll('input[type="radio"]').forEach(radio => {
            radio.addEventListener('change', () => { void updateCount(); });
        });

        // Action buttons
        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });

        // Only show purge button for pulse mode (not synopsis), safely separated left
        if (this.taskType !== 'synopsis' && !this.subplotName) {
            const purgeBtn = new ButtonComponent(buttonRow)
                .setButtonText(t('sceneAnalysis.processingModal.buttons.purge'))
                .onClick(async () => {
                    try {
                        // Dynamic import to avoid circular dependency
                        const { purgeBeatsByManuscriptOrder } = await import('../SceneAnalysisCommands');

                        // Close this modal before showing purge confirmation
                        this.close();

                        // Execute purge (it has its own confirmation dialog)
                        await purgeBeatsByManuscriptOrder(this.plugin, this.plugin.app.vault);
                    } catch (error) {
                        new Notice(t('sceneAnalysis.processingModal.errorPrefix', { error: error instanceof Error ? error.message : String(error) }));
                    }
                });
            purgeBtn.buttonEl.addClass('ert-modal-settings-btn', 'ert-btn--destructive');
        }

        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.processingModal.buttons.cancel'))
            .onClick(() => this.close());

        const startButton = new ButtonComponent(buttonRow)
            .setButtonText(t(this.taskType === 'pulse'
                ? 'sceneAnalysis.processingModal.buttons.runPulse'
                : 'sceneAnalysis.processingModal.buttons.refreshSummaries'))
            .setCta()
            .setDisabled(true)
            .onClick(() => {
                if (displayed === undefined) return;
                if (context !== JSON.stringify(this.plugin.settings.aiSettings) || book !== this.plugin.settings.activeBookId ||
                    source !== this.plugin.settings.sourcePath) {
                    new Notice(t('sceneAnalysis.processingModal.scopeChanged'));
                    if (book === this.plugin.settings.activeBookId && source === this.plugin.settings.sourcePath) {
                        this.showConfirmationView();
                    }
                    return;
                }
                picker?.keepSelection();
                return this.requestStart(displayed);
            });
        this.pendingRafId = window.requestAnimationFrame(() => { void updateCount(); });
    }

    private previewScope(el: HTMLElement, sizes: number[], summaries = sizes,
        slots?: { linker: HTMLElement; total: HTMLElement }): void {
        const rows = [previewRun(this.plugin, this.analysisFeature, modelId => {
            const calls = sceneCalls(this.analysisFeature, this.taskType === 'synopsis' ? summaries : sizes,
                this.synopsisTargetWords, modelId);
            if (this.taskType === 'synopsis' && this.plugin.settings.alsoUpdateSynopsis) {
                // The second call reads the new Summary.
                calls.push(...sceneCalls('SummaryRefresh', sizes.map(() => this.synopsisTargetWords * 6),
                    getSynopsisGenerationWordLimit(this.plugin.settings), modelId, true));
            }
            return calls;
        })];
        const choice = this.passageLookup?.model;
        if (choice && choice !== 'script') {
            rows.push(previewRun(this.plugin, 'PassageLookup', id => sceneCalls('PassageLookup', sizes, 0, id), choice));
        }
        showRunPreview(el, rows, slots);
    }

    private runConfiguration(): string {
        const { aiSettings, alsoUpdateSynopsis, synopsisGenerationMaxWords } = this.plugin.settings;
        return JSON.stringify([aiSettings, alsoUpdateSynopsis, synopsisGenerationMaxWords]);
    }

    private async requestStart(displayed: number | string[]): Promise<void> {
        if (this.pendingStart || this.isProcessing) return;
        const token = Symbol();
        this.pendingStart = token;
        const permission = pulsePermission(this.plugin);
        const snapshot = () => JSON.stringify([
            this.plugin.settings.activeBookId, this.plugin.settings.sourcePath, this.plugin.settings.enableAiSceneAnalysis,
            this.runConfiguration(), this.selectedMode, this.passageLookup?.model,
            this.synopsisWeakThreshold, this.synopsisTargetWords
        ]);
        const selection = snapshot();
        const release = () => {
            if (this.pendingStart !== token) return;
            this.pendingStart = undefined;
            this.confirmation = undefined;
        };
        const current = () => {
            if (this.pendingStart !== token) return false;
            if (!permission.aborted && selection === snapshot()) return true;
            release();
            new Notice(t('sceneAnalysis.processingModal.scopeChanged'));
            return false;
        };
        try {
            const scope = await this.getSceneCount(this.selectedMode,
                this.taskType === 'synopsis' ? this.synopsisWeakThreshold : undefined);
            if (!current()) return;
            if (JSON.stringify(scope) !== JSON.stringify(displayed)) {
                release();
                new Notice(t('sceneAnalysis.processingModal.scopeChanged'));
                this.showConfirmationView();
                return;
            }
            const count = typeof scope === 'number' ? scope : scope.length;
            if (!Number.isSafeInteger(count) || count <= 0) {
                release();
                new Notice(t('sceneAnalysis.processingModal.noScenesSelected'));
                return;
            }
            const start = () => {
                if (!current()) return;
                release();
                return this.startProcessing(false, scope);
            };
            if (count > 50 || this.selectedMode === 'force-all' || this.selectedMode === 'unprocessed') {
                this.confirmation = new ConfirmationModal(
                    this.app,
                    t('sceneAnalysis.processingModal.confirmLargeBatch', { count, minutes: this.estimatedMinutes(count) }),
                    () => { void start(); },
                    release
                );
                this.confirmation.open();
                return;
            }
            await start();
        } catch (error) {
            if (this.pendingStart !== token) return;
            release();
            new Notice(t('sceneAnalysis.processingModal.errorPrefix', { error: error instanceof Error ? error.message : String(error) }));
        }
    }

    /**
     * Check if target word count is less than weak threshold and show warning
     */
    private checkThresholdWarning(warningEl: HTMLElement): void {
        if (this.synopsisTargetWords < this.synopsisWeakThreshold) {
            warningEl.textContent = t('sceneAnalysis.processingModal.controls.thresholdWarning', { target: this.synopsisTargetWords, threshold: this.synopsisWeakThreshold });
            warningEl.classList.add('is-visible');
        } else {
            warningEl.classList.remove('is-visible');
        }
    }

    private createModeOption(
        container: HTMLElement,
        mode: ProcessingMode,
        title: string,
        description: string,
        isDefault: boolean
    ): HTMLInputElement {
        const optionEl = container.createEl('label', { cls: 'ert-pulse-mode-option' });

        const radioEl = optionEl.createEl('input', {
            type: 'radio',
            attr: { name: 'processing-mode', value: mode }
        });
        radioEl.checked = isDefault;
        if (isDefault) this.selectedMode = mode;
        this.modeOptions.push({ option: optionEl, radio: radioEl });
        // Classes, not :has(), mark the checked card and the keyboard-focused one (Obsidian's scanner flags :has).
        optionEl.toggleClass('is-checked', isDefault);

        // Modal classes don't have registerDomEvent, use addEventListener
        radioEl.addEventListener('change', () => {
            if (radioEl.checked) {
                this.selectedMode = mode;
            }
            // Only the newly checked radio fires change: repaint every card in the group.
            for (const { option, radio } of this.modeOptions) option.toggleClass('is-checked', radio.checked);
        });
        // A card focused by the mouse starts matching :focus-visible once a key is used.
        const syncFocusRing = () => optionEl.toggleClass('is-focus-visible', radioEl.matches(':focus-visible'));
        radioEl.addEventListener('focus', syncFocusRing);
        radioEl.addEventListener('keyup', syncFocusRing);
        radioEl.addEventListener('blur', () => optionEl.removeClass('is-focus-visible'));

        const labelContainer = optionEl.createSpan({ cls: 'ert-pulse-mode-label' });
        const titleEl = labelContainer.createSpan({ cls: 'ert-pulse-mode-title' });
        titleEl.setText(title);

        const descEl = labelContainer.createSpan({ cls: 'ert-pulse-mode-desc' });
        descEl.setText(description);

        return radioEl;
    }

    private addPassageChoice(parent: HTMLElement, onChange: () => void) {
        const row = parent.createEl('label', { cls: 'ert-run-line' });
        row.createSpan({ cls: 'ert-run-label', text: t('ui.runPreview.links') });
        const help = parent.createDiv({ cls: 'ert-pulse-mode-desc' });
        const config = JSON.stringify(getCanonicalAiSettings(this.plugin));
        let initialized = false;
        const picker = passagePicker(row, this.plugin, () => !this.isProcessing, (model, local) => {
            this.passageLookup = model === 'script' ? { model } : { model, config };
            help.hidden = local || model === 'script';
            const preview = help.hidden ? null : previewRun(this.plugin, 'PassageLookup', [], model);
            help.setText(preview ? t('ui.runPreview.cloudLinks', { provider: CANONICAL_PROVIDER_LABELS[preview.provider] }) : '');
            if (initialized) onChange();
        });
        setAccessibleLabel(picker.select, t('sceneAnalysis.links.method'));
        const linker = row.createDiv({ cls: 'ert-run-link' });
        picker.apply();
        initialized = true;
        void picker.load(false).then(keys => {
            if (keys?.unavailable) {
                help.hidden = false;
                help.setText(t('sceneAnalysis.links.unavailable'));
            }
        });
        return { ...picker, linker };
    }

    public recordPassageResult(scene: string, linkCount: number | undefined, usedTextFallback = false): void {
        if (linkCount === undefined) this.passageFailures.push(t('sceneAnalysis.processingModal.progress.linksFailed', { scene }));
        else if (usedTextFallback) this.passageFailures.push(t('sceneAnalysis.processingModal.progress.linksFallback', { scene, count: linkCount }));
        this.passageLinkCount += linkCount ?? 0;
    }

    public showPassageProgress(scene: string): void {
        this.statusSnapshotText = t('sceneAnalysis.processingModal.progress.linking', { scene });
        this.statusTextEl?.setText(this.statusSnapshotText);
    }

    private async startProcessing(isResuming = false, scope?: number | string[]): Promise<void> {
        if (this.isProcessing || (isResuming && this.bookChangedSinceRunStart())) return;
        const config = this.runConfiguration();
        if (this.plugin.settings.enableAiSceneAnalysis === false ||
            (isResuming && this.runAiConfig !== undefined && this.runAiConfig !== config)) {
            new Notice(t('sceneAnalysis.processingModal.scopeChanged'));
            return;
        }
        const release = reservePulseRun(this.plugin);
        if (!release) {
            new Notice(t('sceneAnalysis.processingModal.alreadyRunning'));
            return;
        }
        this.isProcessing = true;
        this.abortController = new AbortController();
        if (!isResuming) {
            this.passageBatch = new PassageBatch();
            this.approvedCount = typeof scope === 'number' ? scope : scope?.length;
            this.approvedScenes = Array.isArray(scope) ? new Set(scope) : undefined;
            this.runAiConfig = config;
            this.runBookId = this.plugin.settings.activeBookId;
            this.runSourcePath = this.plugin.settings.sourcePath;
            this.completedInRun.clear();
            this.passageFailures.length = 0;
            this.passageLinkCount = 0;
            this.summaryWrittenInRun.clear();
        }
        // Progress and usage start fresh. Saved results belong to this run across stops.
        this.processedCount = 0;
        this.totalCount = 0;
        this.queueData = [];
        this.queueActiveId = undefined;
        this.queueStatus.clear();
        this.latestResult = this.selectedResult = undefined;
        this.triplet = undefined;
        this.aiAdvancedContext = null;
        this.errorCount = 0;
        this.warningCount = 0;
        this.errorMessages = [];
        this.warningMessages = [];
        this.processedResults = new Map();
        this.processedSynopsisResults = new Map();
        this.hasPendingSynopsisResults = false;
        this.logAttempts = 0;
        this.pulseUsage.length = 0;
        this.progressSnapshotText = t('sceneAnalysis.processingModal.progress.initializing');
        this.statusSnapshotText = '';

        // Notify plugin that processing has started
        this.plugin.activeBeatsModal = this;
        this.stoppedItself = null;
        let outcome: AiJobOutcome = 'finished';

        try {
            // Inside the try, so a failure here still releases the run.
            const synopsis = this.taskType === 'synopsis';
            this.aiJob = this.plugin.aiActivity.begin({
                name: t(synopsis ? 'ui.aiActivity.jobNames.summary' : 'ui.aiActivity.jobNames.pulse'),
                features: synopsis ? ['SummaryRefresh'] : ['PulseAnalysis', 'Pulse'],
                unit: 'scene',
                stop: () => this.abortProcessing(),
                openWindow: () => this.open()
            });
            this.showProgressView();
            await this.onConfirm(
                this.selectedMode,
                this.taskType === 'synopsis' ? this.synopsisWeakThreshold : undefined,
                this.taskType === 'synopsis' ? this.synopsisTargetWords : undefined,
                isResuming
            );

            // Show appropriate summary even if the last/only scene finished after an abort request
            if (this.isAborted()) {
                outcome = 'stopped';
                this.hasPendingSynopsisResults = false;
                this.showCompletionSummary(t('sceneAnalysis.processingModal.completion.aborted'));
            } else {
                this.showCompletionSummary(this.resolveCompletionStatusMessage());
            }
        } catch (error) {
            outcome = this.abortController.signal.aborted ? 'stopped' : 'failed';
            if (!this.abortController.signal.aborted) {
                this.addError(t('sceneAnalysis.processingModal.completion.fatalError', { error: error instanceof Error ? error.message : String(error) }));
                this.showCompletionSummary(t('sceneAnalysis.processingModal.completion.stoppedDueToError'));
            } else {
                this.showCompletionSummary(t('sceneAnalysis.processingModal.completion.aborted'));
            }
        } finally {
            this.isProcessing = false;
            this.abortController = null;
            release();
            this.plugin.activeBeatsModal = null;
            this.endAiJob(outcome);
        }
    }

    /** Ends the run's entry. A run that stopped itself says so, whatever else ended it. */
    private endAiJob(outcome: AiJobOutcome): void {
        const stop = this.stoppedItself;
        if (stop) this.aiJob?.end('stoppedItself', stop.message, stop.reason);
        else this.aiJob?.end(outcome);
        this.aiJob = null;
    }

    private showProgressView(): void {
        const { contentEl, titleEl } = this;
        contentEl.empty();
        this.ensureModalShell();
        titleEl.setText('');
        this.renderProcessingHero(contentEl, {
            trackStatus: true,
            subtitle: this.subplotName ? '' : this.getModeLabel(this.selectedMode)
        });

        const bodyEl = contentEl.createDiv({ cls: 'ert-pulse-progress-body' });
        const progressCard = bodyEl.createDiv({ cls: 'ert-pulse-progress-card ert-glass-card' });

        const line = progressCard.createDiv({ cls: 'ert-pulse-run-line', attr: { role: 'status' } });
        this.statusTextEl = line.createDiv({ cls: 'ert-pulse-status-text', text: this.statusSnapshotText });
        this.progressTextEl = line.createDiv({ cls: 'ert-pulse-progress-text', text: this.progressSnapshotText });
        const progressBg = progressCard.createDiv({ cls: 'ert-pulse-progress-bg' });
        this.progressBarEl = progressBg.createDiv({ cls: 'ert-pulse-progress-bar' });
        this.paintProgress();
        this.queueNoteEl = progressCard.createDiv({ cls: 'ert-pulse-ruler-note' });
        if (this.triplet) this.setTripletNote(...this.triplet);
        this.queueTrackEl = progressCard.createDiv({
            cls: 'ert-pulse-ruler-track mod-styled-scrollbar',
            attr: { role: 'group' }
        });
        setAccessibleLabel(this.queueTrackEl, t('sceneAnalysis.processingModal.queue.title'));
        this.resultEl = progressCard.createDiv({ cls: 'ert-pulse-result', attr: { role: 'status' } });
        this.renderQueueItems();

        const advancedDetails = progressCard.createEl('details', { cls: 'ert-ai-advanced-details' });
        this.aiAdvancedDetailsEl = advancedDetails;
        advancedDetails.createEl('summary', { text: t('sceneAnalysis.processingModal.aiAdvanced.summary') });
        this.aiAdvancedPreEl = advancedDetails.createEl('pre', { cls: 'ert-ai-advanced-pre' });
        this.renderAiAdvancedContext();

        this.errorListEl = bodyEl.createDiv({ cls: 'ert-pulse-error-list ert-glass-card ert-hidden' });
        if (this.errorMessages.length > 0 || this.warningMessages.length > 0) {
            this.errorListEl.removeClass('ert-hidden');
            for (const { message, hint } of this.errorMessages) {
                const errorItem = this.errorListEl.createDiv({ cls: 'ert-pulse-error-item' });
                renderIssueText(errorItem, message);
                if (hint) {
                    errorItem.createDiv({ cls: 'ert-pulse-error-hint', text: t('sceneAnalysis.processingModal.completion.possibleFix', { hint }) });
                }
            }
            for (const warning of this.warningMessages) {
                const warningItem = this.errorListEl.createDiv({ cls: 'ert-pulse-error-item ert-pulse-warning-item' });
                renderIssueText(warningItem, warning);
            }
        }

        this.actionButtonContainer = contentEl.createDiv({ cls: 'ert-modal-actions' });
        this.abortButtonEl = new ButtonComponent(this.actionButtonContainer)
            .setButtonText(t('sceneAnalysis.processingModal.buttons.abort'))
            .setDestructive()
            .onClick(() => this.abortProcessing());
    }

    private abortProcessing(): void {
        if (!this.abortController) return;

        const confirmModal = new ConfirmationModal(
            this.app,
            t('sceneAnalysis.processingModal.abort.confirmMessage'),
            () => {
                this.abortController?.abort();
                this.aiJob?.markStopping();
                this.statusSnapshotText = t('sceneAnalysis.processingModal.abort.aborting');
                this.statusTextEl?.setText(t('sceneAnalysis.processingModal.abort.aborting'));
                this.abortButtonEl?.setDisabled(true);
                new Notice(t('sceneAnalysis.processingModal.abort.noticeAbortedByUser'));
            }
        );
        confirmModal.open();
    }

    public setSynopsisPreview(oldSynopsis: string, newSynopsis: string): void {
        if (!this.heroStatusEl || newSynopsis === t('sceneAnalysis.processingModal.synopsisPreview.generating')) return;

        // Use the hero status area for the preview - single line with inline label
        this.heroStatusEl.empty();
        const previewLine = this.heroStatusEl.createDiv({ cls: 'ert-synopsis-preview-line' });

        // "Previous Summary:" label inline
        previewLine.createSpan({ cls: 'ert-synopsis-preview-label', text: t('sceneAnalysis.processingModal.synopsisPreview.previousLabel') });

        previewLine.createSpan({ cls: 'ert-synopsis-preview-old',
            text: oldSynopsis || t('sceneAnalysis.processingModal.synopsisPreview.noSummary') });
    }

    /**
     * Store Summary (and optional legacy Synopsis) results for the apply phase.
     * Called from Summary refresh processing when generation completes.
     * The modal will show Apply/Discard in the completion summary.
     */
    public setSynopsisResults(summaryResults: Map<string, string>, synopsisResults?: Map<string, string>): void {
        this.processedResults = summaryResults;
        this.processedSynopsisResults = synopsisResults ?? new Map<string, string>();
        this.hasPendingSynopsisResults = summaryResults.size > 0;
    }

    /**
     * @deprecated Use setSynopsisResults instead - this clears the scene queue which disrupts UX
     */
    public showApplyConfirmation(results: Map<string, string>): void {
        this.processedResults = results;
        const { contentEl, titleEl } = this;
        contentEl.empty();
        this.ensureModalShell();
        titleEl.setText('');

        this.renderProcessingHero(contentEl, {
            subtitle: t('sceneAnalysis.processingModal.apply.review')
        });

        const card = contentEl.createDiv({ cls: 'ert-glass-card ert-apply-card' });
        card.createDiv({
            cls: 'ert-apply-message',
            text: t('sceneAnalysis.processingModal.apply.messageSummary', { count: results.size })
        });

        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });

        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.processingModal.buttons.discard'))
            .onClick(() => this.close());

        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.processingModal.buttons.applyChanges', { count: results.size }))
            .setCta()
            .onClick(async () => {
                await this.applyChanges();
                this.close();
            });
    }

    private async applyChanges(): Promise<void> {
        const { processedResults, processedSynopsisResults } = this;
        if (processedResults.size === 0) return;

        const hasSynopsis = processedSynopsisResults.size > 0;
        const note = new Notice(
            hasSynopsis
                ? t('sceneAnalysis.processingModal.apply.applyingUpdatesSynopsis', { count: processedResults.size })
                : t('sceneAnalysis.processingModal.apply.applyingUpdates', { count: processedResults.size }),
            0
        );
        let updated = 0;

        try {
            // Get current model ID for timestamp
            const aiSettings = getCanonicalAiSettings(this.plugin);
            const modelId = resolveConfiguredSelection(aiSettings, {
                feature: this.analysisFeature
            })?.model.id || 'Unknown Model';

            const now = new Date();
            const isoNow = now.toISOString();
            const timestamp = now.toLocaleString(undefined, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true
            } as Intl.DateTimeFormatOptions);

            // Ensure aiUpdateTimestamps map exists
            if (!this.plugin.settings.aiUpdateTimestamps) {
                this.plugin.settings.aiUpdateTimestamps = {};
            }

            for (const [path, newSummary] of processedResults.entries()) {
                const file = this.plugin.app.vault.getAbstractFileByPath(path);
                if (file && file instanceof TFile) {
                    await this.plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
                        // Write Summary (primary artifact)
                        fm['Summary'] = newSummary;

                        // Write legacy Synopsis only when the optional pass produced a value.
                        const newSynopsis = processedSynopsisResults.get(path);
                        if (newSynopsis) {
                            fm['Synopsis'] = newSynopsis;
                        }

                        // Normalize update markers onto Summary Update while preserving legacy-key compatibility.
                        const summaryUpdateKeys = ['Summary Update', 'SummaryUpdate', 'summaryupdate'];
                        const legacyKeys = ['Synopsis Update', 'SynopsisUpdate', 'synopsisupdate'];

                        let updatedFlag = false;

                        // Try Summary Update keys first
                        for (const key of summaryUpdateKeys) {
                            if (key in fm) {
                                fm[key] = `${timestamp} by ${modelId}`;
                                updatedFlag = true;
                                break;
                            }
                        }

                        // Fall back to legacy Synopsis Update markers, then migrate to Summary Update.
                        if (!updatedFlag) {
                            for (const key of legacyKeys) {
                                if (key in fm) {
                                    delete fm[key];
                                    fm['Summary Update'] = `${timestamp} by ${modelId}`;
                                    updatedFlag = true;
                                    break;
                                }
                            }
                        }

                        // Create new flag if none existed
                        if (!updatedFlag) {
                            fm['Summary Update'] = `${timestamp} by ${modelId}`;
                        }
                    });

                    // Track internal AI update timestamps
                    const sceneTimestamps = this.plugin.settings.aiUpdateTimestamps[path] ?? {};
                    sceneTimestamps.summaryUpdated = isoNow;
                    if (processedSynopsisResults.has(path)) {
                        sceneTimestamps.synopsisUpdated = isoNow;
                    }
                    this.plugin.settings.aiUpdateTimestamps[path] = sceneTimestamps;

                    updated++;
                }
            }
            new Notice(t('sceneAnalysis.processingModal.apply.successUpdated', { count: updated }));

            // Save settings (includes internal timestamps)
            await this.plugin.saveSettings();

        } catch (e) {
            console.error(e);
            new Notice(t('sceneAnalysis.processingModal.apply.applyError'));
        } finally {
            note.hide();
        }
    }

    public updateProgress(current: number, total: number, _sceneName: string): void {
        if (!this.isProcessing) return;

        // Track statistics
        this.processedCount = current;
        this.totalCount = total;

        const percentage = total > 0 ? Math.round((current / total) * 100) : 0;

        this.paintProgress();

        if (this.progressTextEl) {
            this.progressSnapshotText = t('sceneAnalysis.processingModal.progress.sceneProgress', { current, total, percentage });
            this.progressTextEl.setText(this.progressSnapshotText);
        }
    }

    private paintProgress(): void {
        const percent = this.totalCount ? this.processedCount / this.totalCount * 100 : 0;
        this.progressBarEl?.setCssProps({ '--progress-width': percent + '%' });
    }

    /**
     * Estimate how long the LLM call will take based on historical calibration data.
     * Uses actual average call times, NOT content length (API time doesn't scale with scene runtime).
     * Default is 10 seconds - reasonable for most models. Calibrates from actual samples.
     */
    private estimateDuration(_tripletMetric: number): number {
        const stats = this.plugin.settings.pulseTimingStats;

        // Use average of recent actual call times if we have valid samples
        if (stats?.recentSamples && stats.recentSamples.length > 0) {
            const avgCallTime = stats.recentSamples.reduce((a, b) => a + b, 0) / stats.recentSamples.length;
            // Sanity check: if avg < 1 second, these are legacy ratio-based samples - ignore them
            // Real API calls take at least 2-3 seconds even for the fastest models
            if (avgCallTime >= 1) {
                return avgCallTime;
            }
        }

        // Default: 10 seconds per call (reasonable for most API providers)
        return 10;
    }

    // The tile animates while waiting. Only confirmed updates move the progress bar.
    public startSceneAnimation(tripletMetric: number, sceneIndex: number, total: number, sceneName: string): void {
        this.aiJob?.setProgress(sceneIndex + 1, total);
        if (this.taskType === 'synopsis') {
            this.updateQueueHighlight(this.queueData[sceneIndex]?.id);
            this.heroStatusEl?.setText(this.getModeLabel(this.selectedMode));
        }
        this.statusSnapshotText = t('sceneAnalysis.processingModal.progress.processingSceneEstimate', {
            sceneName, seconds: Math.ceil(this.estimateDuration(tripletMetric))
        });
        this.statusTextEl?.setText(this.statusSnapshotText);
    }

    /**
     * Record actual processing time and update calibration data for future estimates.
     * Stores raw call times (not ratios) since API time doesn't correlate with content length.
     */
    public recordProcessingTime(_tripletMetric: number, actualSeconds: number): void {

        // Only calibrate if we have a meaningful time
        if (actualSeconds <= 0) return;

        // Update running average of actual call times (keep last 10 samples)
        const stats: LlmTimingStats = this.plugin.settings.pulseTimingStats ?? {
            averageTokenPerSec: 0,
            lastJobTokenCount: 0,
            lastJobDurationMs: 0,
            sampleSize: 0,
            recentSamples: [],
            sampleCount: 0
        };

        // Store actual call time directly (not a ratio)
        stats.recentSamples.push(actualSeconds);
        if (stats.recentSamples.length > 10) {
            stats.recentSamples.shift();
        }

        stats.sampleCount++;

        this.plugin.settings.pulseTimingStats = stats;
        // Save in background (don't await to avoid blocking)
        void this.plugin.saveSettings();
    }

    public addError(message: string): void {
        if (!this.errorListEl) return;

        // Track error count
        this.errorCount++;
        const normalizedMessage = message?.trim() || t('sceneAnalysis.processingModal.unknownError');
        const hint = this.deriveErrorHint(normalizedMessage);
        this.errorMessages.push({ message: normalizedMessage, hint: hint ?? undefined });

        // Show error list if it was hidden
        if (this.errorListEl.hasClass('ert-hidden')) {
            this.errorListEl.removeClass('ert-hidden');
            const header = this.errorListEl.createDiv({ cls: 'ert-pulse-error-header' });
            header.setText(this.isProcessing
                ? t('sceneAnalysis.processingModal.completion.issuesContinue')
                : t('sceneAnalysis.processingModal.completion.issuesAfter'));
        }

        const errorItem = this.errorListEl.createDiv({ cls: 'ert-pulse-error-item' });
        renderIssueText(errorItem, normalizedMessage);
        if (hint) {
            errorItem.createDiv({ cls: 'ert-pulse-error-hint', text: hint });
        }
    }

    public setTripletInfo(prevNum: string, currentNum: string, nextNum: string, queueId?: string, _sceneLabel?: string): void {
        this.triplet = [prevNum, currentNum, nextNum];
        this.setTripletNote(...this.triplet);
        this.updateQueueHighlight(queueId ?? this.findQueueIdForScene(currentNum));
    }

    public recordPulseUsage(scene: string, report: PulseUsageReport): void {
        this.pulseUsage.push({ scene, report });
    }

    private renderPulseUsage(): void {
        this.contentEl.querySelectorAll('.ert-pulse-usage').forEach(el => el.remove());
        if (this.taskType !== 'pulse' || !this.pulseUsage.length) return;
        const advancedDetails = this.aiAdvancedDetailsEl;
        const advancedPre = this.aiAdvancedPreEl;
        if (!advancedDetails?.parentElement || !advancedPre) return;
        const summary = summarizePulseUsage(this.pulseUsage.map(entry => entry.report));
        const cost = summary.costUSD === null
            ? t('sceneAnalysis.processingModal.usage.unavailable')
            : formatExactUsdCost(summary.costUSD);

        // Only the batch total stays in view; the provider detail lives under
        // "AI prompt & context" with the rest of the request internals.
        const card = this.contentEl.createDiv({ cls: 'ert-pulse-usage ert-pulse-summary-tip' });
        card.createDiv({ text: t(summary.partial
            ? 'sceneAnalysis.processingModal.usage.partialCost'
            : 'sceneAnalysis.processingModal.usage.totalCost', { cost }) });
        advancedDetails.parentElement.insertBefore(card, advancedDetails);

        const detail = advancedDetails.createDiv({ cls: 'ert-pulse-usage ert-pulse-usage-detail' });
        detail.createDiv({ text: t('sceneAnalysis.processingModal.usage.cacheSummary', {
            hits: summary.hits, created: summary.created, none: summary.none,
            unavailable: summary.unavailable, local: summary.local
        }) });
        detail.createDiv({ text: t('sceneAnalysis.processingModal.usage.scope', { count: summary.count }) });
        if (summary.partial) detail.createDiv({ text: t('sceneAnalysis.processingModal.usage.partialNote') });
        const scenes = detail.createEl('details');
        scenes.createEl('summary', { text: t('sceneAnalysis.processingModal.usage.details') });
        this.pulseUsage.forEach(({ scene, report }) => {
            const rowCost = report.costUSD === null
                ? t('sceneAnalysis.processingModal.usage.unavailable')
                : formatExactUsdCost(report.costUSD);
            scenes.createDiv({ text: t('sceneAnalysis.processingModal.usage.scene', {
                scene,
                model: report.model ?? t('sceneAnalysis.processingModal.usage.unavailable'),
                provider: report.provider ?? t('sceneAnalysis.processingModal.usage.unavailable'),
                cost: rowCost,
                cache: report.cacheDetail
            }) });
            if (report.partial) scenes.createDiv({ text: t('sceneAnalysis.processingModal.usage.partialNote') });
        });
        advancedDetails.insertBefore(detail, advancedPre);
    }

    public setAiAdvancedContext(context: AIRunAdvancedContext | null): void {
        this.aiAdvancedContext = context;
        this.renderAiAdvancedContext();
    }

    private renderAiAdvancedContext(): void {
        if (!this.aiAdvancedPreEl) return;
        if (!this.aiAdvancedContext) {
            this.aiAdvancedPreEl.setText(t('sceneAnalysis.processingModal.aiAdvanced.waiting'));
            return;
        }
        const ctx = this.aiAdvancedContext;
        const availabilityStatus = ctx.availabilityStatus === 'visible'
            ? t('sceneAnalysis.processingModal.aiAdvanced.availabilityVisible')
            : ctx.availabilityStatus === 'not_visible'
                ? t('sceneAnalysis.processingModal.aiAdvanced.availabilityNotVisible')
                : t('sceneAnalysis.processingModal.aiAdvanced.availabilityUnknown');
        const lines = [
            t('sceneAnalysis.processingModal.aiAdvanced.roleTemplate', { name: ctx.roleTemplateName }),
            t('sceneAnalysis.processingModal.aiAdvanced.resolvedModel', { provider: ctx.provider, alias: ctx.modelAlias, label: ctx.modelLabel }),
            t('sceneAnalysis.processingModal.aiAdvanced.modelSelectionReason', { reason: redactSensitiveValue(ctx.modelSelectionReason) }),
            t('sceneAnalysis.processingModal.aiAdvanced.availabilityLabel', { status: availabilityStatus }),
            t('sceneAnalysis.processingModal.aiAdvanced.appliedCaps', { input: ctx.maxInputTokens, output: ctx.maxOutputTokens }),
            typeof ctx.totalInputTokens === 'number'
                ? t('sceneAnalysis.processingModal.aiAdvanced.estimatedInput', { tokens: Math.round(ctx.totalInputTokens).toLocaleString() })
                : '',
            t('sceneAnalysis.processingModal.aiAdvanced.packagingAuto'),
            '',
            t('sceneAnalysis.processingModal.aiAdvanced.finalPrompt'),
            redactSensitiveValue(ctx.finalPrompt || t('sceneAnalysis.processingModal.aiAdvanced.none'))
        ];
        if (typeof ctx.executionPassCount === 'number' && ctx.executionPassCount > 1) {
            lines.splice(6, 0, t('sceneAnalysis.processingModal.aiAdvanced.passCount', { count: ctx.executionPassCount }));
        }
        if (ctx.multiPassTriggerReason) {
            lines.splice(7, 0, t('sceneAnalysis.processingModal.aiAdvanced.multiPassTrigger', { reason: redactSensitiveValue(ctx.multiPassTriggerReason) }));
        }
        this.aiAdvancedPreEl.setText(lines.join('\n'));
    }

    public addWarning(message: string): void {
        if (!this.errorListEl) return;

        // Track warning count (doesn't affect success count)
        this.warningCount++;
        const normalizedMessage = message?.trim() || t('sceneAnalysis.processingModal.warningEncountered');
        this.warningMessages.push(normalizedMessage);

        // Show error list if it was hidden
        if (this.errorListEl.hasClass('ert-hidden')) {
            this.errorListEl.removeClass('ert-hidden');
            const header = this.errorListEl.createDiv({ cls: 'ert-pulse-error-header' });
            header.setText(this.isProcessing
                ? t('sceneAnalysis.processingModal.completion.issuesContinue')
                : t('sceneAnalysis.processingModal.completion.issuesAfter'));
        }

        const warningItem = this.errorListEl.createDiv({ cls: 'ert-pulse-error-item ert-pulse-warning-item' });
        renderIssueText(warningItem, normalizedMessage);
    }

    /**
     * The hero line for a run that reached its end without aborting or throwing.
     * "Completed successfully" is only true when nothing failed; a run where
     * every scene errored is a failure, and a mixed run is a partial — the
     * header must not contradict the "N failed" count directly beneath it.
     */
    private bookChangedSinceRunStart(): boolean {
        if (this.runBookId === undefined && this.runSourcePath === undefined) return false;
        return this.plugin.settings.activeBookId !== this.runBookId
            || this.plugin.settings.sourcePath !== this.runSourcePath;
    }

    private resolveCompletionStatusMessage(): string {
        const remainingScenes = this.queueData.filter(item => !this.completedSceneInRun(item.id)).length;
        if (this.errorCount === 0 && this.warningCount === 0 && remainingScenes === 0) {
            if (this.passageLookup) return t('sceneAnalysis.processingModal.completion.pulseSaved');
            return t('sceneAnalysis.processingModal.completion.successMessage');
        }
        return this.processedCount > 0 || this.errorCount === 0
            ? t('sceneAnalysis.processingModal.completion.partialMessage')
            : t('sceneAnalysis.processingModal.completion.failedMessage');
    }

    private showCompletionSummary(statusMessage: string): void {
        const { contentEl, titleEl } = this;
        titleEl.setText('');
        this.updateQueueHighlight();
        this.queueNoteEl?.empty();
        // The tallies sit left-aligned with wider gaps (a class, not :has()).
        this.queueNoteEl?.toggleClass('ert-pulse-ruler-note--tally', !!this.latestResult);
        if (this.queueNoteEl && this.latestResult) {
            const counts = { A: 0, B: 0, C: 0 };
            for (const { grade } of this.queueStatus.values()) {
                if (grade) counts[grade]++;
            }
            for (const [grade, count] of Object.entries(counts)) {
                const tally = this.queueNoteEl.createSpan({ cls: 'ert-pulse-tally' });
                tally.createSpan({ cls: 'ert-pulse-symbol', text: grade, attr: { 'data-symbol': grade } });
                tally.createSpan({ text: String(count) });
            }
        }

        const successCount = Math.max(0, this.processedCount);
        const hasErrors = this.errorCount > 0;
        const hasWarnings = this.warningCount > 0;
        const hasIssues = hasErrors || hasWarnings || this.passageFailures.length > 0;
        const remainingScenes = this.queueData.filter(item => !this.completedSceneInRun(item.id)).length;

        if (this.progressBarEl) {
            this.paintProgress();
            this.progressBarEl.removeClass('ert-progress-complete', 'ert-progress-error');
            if (hasErrors) {
                this.progressBarEl.addClass('ert-progress-error');
            } else if (!hasWarnings && remainingScenes === 0) {
                this.progressBarEl.addClass('ert-progress-complete');
            }
        }

        const progressSummary = this.totalCount > 0
            ? t('sceneAnalysis.processingModal.progress.progressSummary', { success: successCount, total: this.totalCount })
            : (successCount === 1
                ? t('sceneAnalysis.processingModal.progress.progressSummarySingle', { count: successCount })
                : t('sceneAnalysis.processingModal.progress.progressSummaryPlural', { count: successCount }));
        if (this.progressTextEl) {
            this.progressSnapshotText = progressSummary;
            this.progressTextEl.setText(this.progressSnapshotText);
        }

        const statusParts: string[] = [];
        if (this.passageLookup) statusParts.push(t('sceneAnalysis.processingModal.progress.linkCount', { count: this.passageLinkCount }));
        if (hasErrors) statusParts.push(t('sceneAnalysis.processingModal.progress.failedCount', { count: this.errorCount }));
        if (hasWarnings) statusParts.push(t('sceneAnalysis.processingModal.progress.skippedCount', { count: this.warningCount }));

        if (this.statusTextEl) {
            const statusText = statusParts.join(' | ');
            this.statusSnapshotText = statusText;
            this.statusTextEl.setText(this.statusSnapshotText);
            this.statusTextEl.removeClass('ert-error-text', 'ert-warning-text');
            if (statusText && hasIssues) {
                if (hasErrors && successCount === 0) {
                    this.statusTextEl.addClass('ert-error-text');
                } else {
                    this.statusTextEl.addClass('ert-warning-text');
                }
            }
        }

        if (this.heroStatusEl) {
            this.heroStatusEl.setText(statusMessage);
        }

        if (this.errorListEl) {
            this.errorListEl.addClass('ert-hidden');
            this.errorListEl.empty();
        }

        contentEl.querySelectorAll('.ert-pulse-summary').forEach(el => el.remove());
        if (hasIssues) {
            const summaryContainer = contentEl.createDiv({ cls: 'ert-pulse-summary ert-glass-card' });
            this.actionButtonContainer?.before(summaryContainer);
            summaryContainer.createEl('h3', { text: t('sceneAnalysis.processingModal.completion.processingDetailsHeading'), cls: 'ert-pulse-summary-title' });
            const summaryStats = summaryContainer.createDiv({ cls: 'ert-pulse-summary-stats' });
            if (hasErrors) {
                const errorRow = summaryStats.createDiv({ cls: 'ert-pulse-summary-row ert-pulse-summary-error' });
                setIcon(errorRow.createSpan({ cls: 'ert-pulse-summary-icon' }), 'alert-circle');
                errorRow.createSpan({ text: t('sceneAnalysis.processingModal.completion.errorsCount', { count: this.errorCount }) });
            }
            if (hasWarnings) {
                const warningRow = summaryStats.createDiv({ cls: 'ert-pulse-summary-row ert-pulse-summary-warning' });
                setIcon(warningRow.createSpan({ cls: 'ert-pulse-summary-icon' }), 'alert-triangle');
                warningRow.createSpan({ text: t('sceneAnalysis.processingModal.completion.warningsCount', { count: this.warningCount }) });
            }

            for (const message of this.passageFailures) {
                const item = summaryContainer.createDiv({ cls: 'ert-pulse-summary-item ert-pulse-summary-item-warning' });
                renderIssueText(item, message);
            }
            if (hasErrors && this.errorMessages.length > 0) {
                const errorDetails = summaryContainer.createDiv({ cls: 'ert-pulse-summary-list' });
                this.errorMessages.forEach(({ message, hint }) => {
                    const item = errorDetails.createDiv({ cls: 'ert-pulse-summary-item ert-pulse-summary-item-error' });
                    renderIssueText(item, message);
                    if (hint) {
                        item.createDiv({ cls: 'ert-pulse-summary-hint', text: t('sceneAnalysis.processingModal.completion.possibleFix', { hint }) });
                    }
                });
            }

            if (hasWarnings && this.warningMessages.length > 0) {
                const warningDetails = summaryContainer.createDiv({ cls: 'ert-pulse-summary-list' });
                this.warningMessages.forEach((warning) => {
                    const item = warningDetails.createDiv({ cls: 'ert-pulse-summary-item ert-pulse-summary-item-warning' });
                    renderIssueText(item, warning);
                });
            }
        }

        contentEl.querySelectorAll('.ert-pulse-summary-tip').forEach(el => el.remove());

        const noteText = this.getLogNoteText();
        if (noteText) {
            const logNoteEl = createDiv({ cls: 'ert-pulse-summary-tip' });
            logNoteEl.setText(noteText);
            // Place the note inside the progress card, between the queue and the AI Prompt expander.
            if (this.aiAdvancedDetailsEl?.parentElement) {
                this.aiAdvancedDetailsEl.parentElement.insertBefore(logNoteEl, this.aiAdvancedDetailsEl);
            } else {
                contentEl.appendChild(logNoteEl);
            }
        }

        this.renderPulseUsage();

        if (this.actionButtonContainer) {
            this.actionButtonContainer.empty();

            // Summary-refresh mode with staged results: show Apply/Discard actions.
            if (this.taskType === 'synopsis' && this.hasPendingSynopsisResults && this.processedResults.size > 0) {
                // Render apply confirmation card above the action row.
                contentEl.querySelectorAll('.ert-synopsis-apply-card').forEach(el => el.remove());
                const applyCard = contentEl.createDiv({ cls: 'ert-glass-card ert-synopsis-apply-card' });
                const hasSynopsisToo = this.processedSynopsisResults.size > 0;
                applyCard.createDiv({
                    cls: 'ert-apply-message',
                    text: hasSynopsisToo
                        ? t('sceneAnalysis.processingModal.apply.messageSummaryAndSynopsis', { count: this.processedResults.size })
                        : t('sceneAnalysis.processingModal.apply.messageSummary', { count: this.processedResults.size })
                });

                // Insert the card before the action buttons
                this.actionButtonContainer.before(applyCard);

                // Update hero subtitle to indicate review phase
                if (this.heroStatusEl) {
                    this.heroStatusEl.setText(t('sceneAnalysis.processingModal.apply.review'));
                }

                new ButtonComponent(this.actionButtonContainer)
                    .setButtonText(t('sceneAnalysis.processingModal.buttons.applyChanges', { count: this.processedResults.size }))
                    .setCta()
                    .onClick(async () => {
                        await this.applyChanges();
                        this.close();
                    });

                new ButtonComponent(this.actionButtonContainer)
                    .setButtonText(t('sceneAnalysis.processingModal.buttons.discard'))
                    .onClick(() => this.close());
            } else {
                // Standard completion: Resume and/or Close buttons
                if (remainingScenes > 0 && this.resumable && !this.bookChangedSinceRunStart()) {
                    const pending = this.queueData.filter(item => !this.completedSceneInRun(item.id));
                    if (this.previewSizes.size && this.runAiConfig === this.runConfiguration()) {
                        const resume = contentEl.createDiv();
                        const size = (item: SceneQueueItem) => this.previewSizes.get(item.id) ?? Number.NaN;
                        this.previewScope(resume, pending.map(size),
                            pending.filter(item => !this.wroteSummaryInRun(item.id)).map(size));
                        this.actionButtonContainer.before(resume);
                    }
                    new ButtonComponent(this.actionButtonContainer)
                        .setButtonText(t('sceneAnalysis.processingModal.buttons.resume', { remaining: remainingScenes }))
                        .setCta()
                        .onClick(() => {
                            void this.startProcessing(true);
                        });
                }

                new ButtonComponent(this.actionButtonContainer)
                    .setButtonText(t('sceneAnalysis.processingModal.buttons.close'))
                    .onClick(() => this.close());
            }
        }
    }

    public isAborted(): boolean {
        // Latch lost permission so a later settings change cannot restart a stopped batch.
        if (this.isProcessing && (this.plugin.activeBeatsModal !== this || this.plugin.settings.enableAiSceneAnalysis === false
            || this.bookChangedSinceRunStart() || (this.runAiConfig !== undefined && this.runAiConfig !== this.runConfiguration()))) {
            this.abortController?.abort();
        }
        return (this.abortController?.signal.aborted ?? false) || this.bookChangedSinceRunStart();
    }

    /** The run stopped itself (a rejected key, a spending cap, repeated failures): the status bar keeps the reason. */
    public noteStoppedItself(stop: BatchStop): void {
        this.stoppedItself = stop;
    }

    public getAbortSignal(): AbortSignal | null {
        return this.abortController?.signal ?? null;
    }

    public noteLogAttempt(): void {
        this.logAttempts++;
    }

    /**
     * The completion note about Pulse logs, or null for none. Only Pulse writes
     * detailed logs here. A run stopped before any log was saved gets no note:
     * a request did go out, so "no request" would be wrong, and nothing was saved.
     */
    private getLogNoteText(): string | null {
        if (!this.plugin.settings.logApiInteractions || this.taskType === 'synopsis') return null;
        if (this.logAttempts > 0) {
            return t('sceneAnalysis.processingModal.completion.logsSaved', { path: resolvePulseContentLogsRoot() });
        }
        if (this.isAborted()) return null;
        return t('sceneAnalysis.processingModal.completion.logsNoRequest');
    }

    /**
     * Programmatically abort processing (e.g., due to rate limiting)
     * Unlike abortProcessing(), this doesn't show a confirmation dialog
     */
    public abort(): void {
        if (!this.abortController) return;

        this.abortController.abort();
        this.aiJob?.markStopping();
        this.statusSnapshotText = t('sceneAnalysis.processingModal.abort.stoppedDueToError');
        this.statusTextEl?.setText(t('sceneAnalysis.processingModal.abort.stoppedDueToError'));
        this.abortButtonEl?.setDisabled(true);
    }

    private get analysisFeature(): 'SummaryRefresh' | 'PulseAnalysis' {
        return this.taskType === 'synopsis' ? 'SummaryRefresh' : 'PulseAnalysis';
    }

    private getActiveModelDisplayName(): string {
        const aiSettings = getCanonicalAiSettings(this.plugin);
        const feature = this.analysisFeature;
        try {
            const selection = resolveConfiguredSelection(aiSettings, {
                feature, requiredCapabilities: featureRequiredCapabilities(feature)
            });
            if (selection) return getModelDisplayName(selection.model.id);
        } catch {
            // An incompatible pinned model must not be shown as the one that will run.
        }
        return t('sceneAnalysis.processingModal.usage.unavailable');
    }

    private deriveErrorHint(message: string): string | null {
        const normalized = message.toLowerCase();

        if (normalized.includes('temperature') && normalized.includes('default (1)')) {
            return t('sceneAnalysis.processingModal.errorHints.temperatureDefault');
        }

        if (normalized.includes('model') && normalized.includes('not found')) {
            return t('sceneAnalysis.processingModal.errorHints.modelNotFound');
        }

        if (normalized.includes('ollama server not responding') || normalized.includes('could not find ollama')) {
            const backend = LOCAL_LLM_BACKEND_LABELS[getLocalLlmSettings(getCanonicalAiSettings(this.plugin)).backend];
            return t('sceneAnalysis.processingModal.errorHints.ollamaNotResponding', { backend });
        }

        if (normalized.includes('connection refused') || normalized.includes('timed out')) {
            const provider = resolveConfiguredProvider(getCanonicalAiSettings(this.plugin), this.analysisFeature);
            return provider === 'ollama'
                ? t('sceneAnalysis.processingModal.errorHints.connectionRefused')
                : t('sceneAnalysis.processingModal.errorHints.cloudConnection');
        }

        if (normalized.includes('schema') && normalized.includes('json')) {
            return t('sceneAnalysis.processingModal.errorHints.schemaJson');
        }

        if (normalized.includes('context too long') || normalized.includes('context window') || normalized.includes('too many tokens')) {
            return t('sceneAnalysis.processingModal.errorHints.contextTooLong');
        }

        return null;
    }
}

export default SceneAnalysisProcessingModal;
