/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 * 
 * Gossamer AI Processing Modal
 * Tracks progress of Gemini momentum analysis with manuscript details and status updates
 */
import { previewRun, showRunPreview, type PreviewPlan } from '../ai/cost/runPreview';
import { App, ButtonComponent, Notice, TFile, setIcon } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import { confirmWithErtModal } from './ErtConfirmModal';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { DEFAULT_GOSSAMER_SIGNAL, GOSSAMER_SIGNAL_METADATA } from '../types/gossamerSignals';
import { aiSetupProblem, checkAiAction } from '../ui/aiSetup';
import { getModelDisplayName } from '../utils/modelResolver';
import { SimulatedProgress } from '../utils/simulatedProgress';
import type { AIRunAdvancedContext } from '../ai/types';
import type { AiJobHandle } from '../ai/activity/aiActivity';
import {
    type GossamerCacheWindow,
    formatGossamerCacheClock,
    formatGossamerCacheCostHint,
    isGossamerCacheWindowOpen
} from '../gossamer/cacheWindow';
import { describeTokenEstimateMethod } from '../ai/tokens/inputTokenEstimate';
import { redactSensitiveValue } from '../ai/credentials/redactSensitive';
import { getCanonicalAiSettings, resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import { getActiveBookTitle } from '../utils/books';
import { formatTokenShorthand, type TokenEstimate } from '../ai/estimates';
import { createModalBar } from '../ui/modalBar';

export interface ManuscriptInfo {
    totalScenes: number;
    totalWords: number;
    estimatedTokens: TokenEstimate;
    previewPlan?: PreviewPlan;
    beatCount: number;
    beatSystem: string; // Beat system name (e.g., "Save The Cat", "Custom")
    evidenceMode?: string;
    hasIterativeContext?: boolean; // Always false - previous scores not sent to avoid anchoring bias
}

export interface AnalysisOptions {
    requestScores: boolean;
}

/**
 * Modal for confirming and showing progress of Gossamer AI momentum analysis
 */
/**
 * What a confirmed Stop does. The confirm question can stay open while the
 * answer comes back; once it has, stopping would throw away paid scores, so
 * the run goes on and the author is told.
 */
export function resolveGossamerStop(state: { confirmed: boolean; processing: boolean; answerArrived: boolean }): 'stop' | 'too-late' | 'ignore' {
    if (!state.confirmed || !state.processing) return 'ignore';
    return state.answerArrived ? 'too-late' : 'stop';
}

export class GossamerProcessingModal extends ErtModal {
    private readonly plugin: RadialTimelinePlugin;
    private readonly onConfirm: (options: AnalysisOptions) => Promise<void>;

    public isProcessing: boolean = false;
    /** This run's entry in the AI activity record, from the moment its call starts. */
    private aiJob: AiJobHandle | null = null;
    get activityJobId(): number | undefined { return this.aiJob?.id; }
    public analysisOptions: AnalysisOptions = {
        requestScores: true
    };

    // UI elements
    private forecast?: HTMLElement;
    private previewIdentity?: string;
    private confirmationView?: HTMLElement;
    private manuscriptInfoEl?: HTMLElement;
    private priorReadingEl?: HTMLElement;
    private statusTextEl?: HTMLElement;
    private apiStatusEl?: HTMLElement;
    private progressBarEl?: HTMLElement;
    private errorListEl?: HTMLElement;
    private closeButtonEl?: ButtonComponent;
    private stopButtonEl?: ButtonComponent;
    private stopRequested = false;
    /** The AI's answer came back; from here a Stop would only discard paid scores. */
    private answerArrived = false;
    /** The model that answered, once known; the header names it. */
    private runModelName?: string;
    private aiAdvancedPreEl?: HTMLElement;
    private aiAdvancedContext: AIRunAdvancedContext | null = null;
    private errorMessageEl?: HTMLElement;
    private errorMessages: string[] = [];

    // Processing state
    private manuscriptInfo?: ManuscriptInfo;
    private currentStatus: string = t('gossamer.processingModal.statusInitializing');
    private apiCallStartTime?: number;
    private lastElapsedSeconds?: string;
    private timerInterval?: number;
    private progressSimulator?: SimulatedProgress;

    // Exact-request cache proof supplied by the command; never inherited vault-wide.
    private cacheWindow: GossamerCacheWindow | null = null;
    private cacheTimerEl?: HTMLElement;
    private cacheTimerInterval?: number;

    constructor(
        app: App,
        plugin: RadialTimelinePlugin,
        onConfirm: (options: AnalysisOptions) => Promise<void>
    ) {
        super(app);
        this.plugin = plugin;
        this.onConfirm = onConfirm;
    }

    onOpen(): void {
        const { titleEl } = this;
        titleEl.setText('');
        this.applyShell({ shellClasses: ['ert-modal--gossamer-processing'], containerClasses: ['ert-gossamer-processing-modal'] });

        // Show confirmation view first
        this.showConfirmationView();
    }

    private signalLabel(): string {
        const signal = this.plugin.gossamerSelectedSignal ?? DEFAULT_GOSSAMER_SIGNAL;
        return GOSSAMER_SIGNAL_METADATA[signal].label.toLowerCase();
    }

    private badgeText(modelName?: string): string {
        const signalLabelLower = this.signalLabel();
        const bookTitle = getActiveBookTitle(this.plugin.settings);
        const parts = [t('gossamer.processingModal.badge', { signal: signalLabelLower }), bookTitle, modelName].filter(Boolean);
        return parts.join(' · ');
    }

    private renderProcessingHero(parent: HTMLElement, subtitle: string, modelName?: string): void {
        const hero = createModalBar(parent, 'ert-modal-header');
        const caption = modelName ? this.badgeText(modelName) : getActiveBookTitle(this.plugin.settings);
        if (caption) hero.createSpan({ text: caption, cls: 'ert-modal-badge' });
        hero.createDiv({ text: t('gossamer.processingModal.title', { signal: this.signalLabel() }), cls: 'ert-modal-title' });
        parent.createDiv({ text: subtitle, cls: 'ert-modal-subtitle' });
    }

    onClose(): void {
        // Clear timer if active
        if (this.timerInterval !== undefined) {
            window.clearInterval(this.timerInterval);
            this.timerInterval = undefined;
        }
        this.clearCacheTimerInterval();
        if (this.progressSimulator) {
            this.progressSimulator.stop();
        }
        // Allow closing while processing - it continues in background
    }

    /**
     * Override close() to allow minimizing while processing continues
     */
    close(): void {
        if (this.isProcessing) {
            new Notice(t('gossamer.processingModal.backgroundContinues'));
        }
        super.close();
    }

    private getActiveModelDisplayName(): string {
        const aiSettings = getCanonicalAiSettings(this.plugin);
        const selection = resolveConfiguredSelection(aiSettings, { feature: 'Gossamer' });
        return selection ? getModelDisplayName(selection.model.id) : t('gossamer.processingModal.modelDisabled');
    }

    private showConfirmationView(): void {
        const { contentEl } = this;
        contentEl.empty();

        this.renderProcessingHero(contentEl, t('ui.runPreview.score'));

        this.confirmationView = contentEl;

        const card = contentEl.createDiv({ cls: 'ert-glass-card' });

        // Info section (no extra spacing class)
        const infoEl = card.createDiv();

        // Beat system info (will be updated when manuscript info is set)
        const beatSystemEl = infoEl.createDiv({ cls: 'ert-gossamer-proc-beat-system-info' });
        beatSystemEl.setText(t('gossamer.processingModal.gatheringDetails'));

        // Manuscript info section (will be populated by caller)
        const infoSection = card.createDiv({ cls: 'ert-gossamer-proc-info-section' });
        infoSection.createEl('h3', { text: t('gossamer.processingModal.manuscriptInfoHeading'), cls: 'ert-section-title' });
        this.manuscriptInfoEl = infoSection.createDiv({ cls: 'ert-gossamer-proc-manuscript-info' });
        this.manuscriptInfoEl.setText(t('gossamer.processingModal.gatheringDetails'));

        // Repeat-reading note (filled by setPriorReading): this signal was
        // already scored on the same unchanged input this session.
        this.priorReadingEl = card.createDiv({ cls: 'ert-gossamer-proc-repeat-note ert-hidden' });

        // Cache-window alert: persists across modal close/reopen and signal
        // switches as long as the prior run's window is still open.
        this.mountCacheTimer(card);

        this.forecast = card.createDiv();
        const setup = card.createDiv();

        // Action buttons
        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });

        new ButtonComponent(buttonRow)
            .setButtonText(t('gossamer.processingModal.cancelButton'))
            .onClick(() => this.close());

        const begin = new ButtonComponent(buttonRow)
            .setButtonText(t('gossamer.processingModal.beginButton'))
            .setCta()
            .onClick(async () => {
                begin.setDisabled(true);
                const problem = await aiSetupProblem(this.plugin, 'Gossamer');
                if (!begin.buttonEl.isConnected) return;
                if (problem || !this.previewIdentity || this.previewIdentity !== previewRun(this.plugin, 'Gossamer')?.identity) {
                    checkAiAction(this.plugin, 'Gossamer', setup, begin, () => {
                        if (this.manuscriptInfo) this.setManuscriptInfo(this.manuscriptInfo);
                    });
                    if (this.manuscriptInfo) this.setManuscriptInfo(this.manuscriptInfo);
                    new Notice(t('ui.runPreview.changed'));
                    return;
                }
                await this.startProcessing();
            });
        checkAiAction(this.plugin, 'Gossamer', setup, begin, () => {
            if (this.manuscriptInfo) this.setManuscriptInfo(this.manuscriptInfo);
        });
    }

    private async startProcessing(): Promise<void> {
        this.isProcessing = true;
        this.showProcessingView();

        try {
            await this.onConfirm(this.analysisOptions);
        } catch (error) {
            console.error('[Gossamer AI] Processing error:', error);
            this.aiJob?.end('failed');
            this.aiJob = null;
        }
    }

    private showProcessingView(): void {
        const { contentEl } = this;
        contentEl.empty();

        const modelName = this.getActiveModelDisplayName();
        // Keep the same stable description used in the confirmation view.
        // Swapping to "Analyzing manuscript..." was redundant with the
        // status row below ("Sending manuscript to AI for ... analysis"),
        // and the description is the right place for what-the-feature-does,
        // not for the current step.
        const signal = this.plugin.gossamerSelectedSignal ?? DEFAULT_GOSSAMER_SIGNAL;
        const signalLabelLower = GOSSAMER_SIGNAL_METADATA[signal].label.toLowerCase();
        this.renderProcessingHero(
            contentEl,
            t('gossamer.processingModal.confirmSubtitle', { signal: signalLabelLower }),
            modelName
        );

        const bodyEl = contentEl.createDiv({ cls: 'ert-pulse-progress-body' });
        const progressCard = bodyEl.createDiv({ cls: 'ert-pulse-progress-card ert-glass-card' });

        // Manuscript info section (reusing existing styles but inside the card)
        const infoSection = progressCard.createDiv({ cls: 'ert-gossamer-proc-info-section' });
        infoSection.createEl('h3', { text: t('gossamer.processingModal.manuscriptInfoHeading'), cls: 'ert-section-title' });
        this.manuscriptInfoEl = infoSection.createDiv({ cls: 'ert-gossamer-proc-manuscript-info' });
        this.manuscriptInfoEl.setText(t('gossamer.processingModal.assemblingManuscript'));

        // Progress bar container
        const progressContainer = progressCard.createDiv({ cls: 'ert-pulse-progress-container' });
        const progressBg = progressContainer.createDiv({ cls: 'ert-pulse-progress-bg' });
        this.progressBarEl = progressBg.createDiv({ cls: 'ert-pulse-progress-bar' });
        this.progressBarEl.setCssProps({ '--progress-width': '0%' });

        // Status section
        const statusSection = progressCard.createDiv({ cls: 'ert-gossamer-proc-status-section' });
        statusSection.createEl('h3', { text: t('gossamer.processingModal.statusHeading'), cls: 'ert-section-title' });
        this.statusTextEl = statusSection.createDiv({ cls: 'ert-gossamer-proc-status-text' });
        this.statusTextEl.setText(this.currentStatus);

        this.apiStatusEl = statusSection.createDiv({ cls: 'ert-gossamer-proc-api-status' });
        this.apiStatusEl.setText(t('gossamer.processingModal.waitingToSend'));

        // Cache-window row: shows a live countdown whenever a window is open
        // (this run's, or a still-warm one from a prior run).
        this.mountCacheTimer(statusSection);

        const advancedDetails = progressCard.createEl('details', { cls: 'ert-ai-advanced-details' });
        advancedDetails.createEl('summary', { text: t('gossamer.processingModal.advancedHeading') });
        this.aiAdvancedPreEl = advancedDetails.createEl('pre', { cls: 'ert-ai-advanced-pre' });
        this.renderAiAdvancedContext();

        // Error section
        this.errorListEl = bodyEl.createDiv({ cls: 'ert-pulse-error-list ert-glass-card ert-hidden' });

        // Stop (while the run is going) and Close (disabled while processing)
        const buttonContainer = contentEl.createDiv({ cls: 'ert-modal-actions' });
        this.stopButtonEl = new ButtonComponent(buttonContainer)
            .setButtonText(t('gossamer.processingModal.stopButton'))
            .setDestructive()
            .onClick(() => { void this.requestStop(); });
        this.closeButtonEl = new ButtonComponent(buttonContainer)
            .setButtonText(t('gossamer.processingModal.closeButton'))
            .setDisabled(true)
            .onClick(() => this.close());
    }

    /** True once the author confirmed Stop; the run checks it before and after the AI call. */
    public isStopRequested(): boolean {
        return this.stopRequested;
    }

    /**
     * Stop asks first. Before the send, nothing is spent. During the request
     * the transport checks every half second and cuts the connection; the
     * provider may still charge for what it already read. An answer that
     * arrived before the cut is not saved, and its cost is logged.
     */
    private async requestStop(): Promise<void> {
        if (this.stopRequested || !this.isProcessing) return;
        const confirmed = await confirmWithErtModal(this.app, {
            title: t('gossamer.processingModal.stopTitle'),
            message: t('gossamer.processingModal.stopMessage'),
            confirmText: t('gossamer.processingModal.stopButton'),
            cancelText: t('gossamer.processingModal.keepRunning')
        });
        const outcome = resolveGossamerStop({ confirmed, processing: this.isProcessing, answerArrived: this.answerArrived });
        if (outcome === 'ignore') return;
        if (outcome === 'too-late') {
            // The answer came back while the question was open: it is
            // already paid for and its scores are being saved. Keep them.
            new Notice(t('gossamer.processingModal.stopTooLate'));
            return;
        }
        this.stopRequested = true;
        this.aiJob?.markStopping();
        this.stopButtonEl?.setDisabled(true);
        this.setStatus(t('gossamer.processingModal.stopping'));
    }

    /** Name the model that answered in the window's header once the run returns. */
    public setRunModel(modelId: string | undefined): void {
        if (!modelId) return;
        this.runModelName = getModelDisplayName(modelId);
        const badge = this.contentEl.querySelector<HTMLElement>('.ert-modal-badge');
        badge?.setText(this.badgeText(this.runModelName));
    }

    public setAiAdvancedContext(context: AIRunAdvancedContext | null): void {
        this.aiAdvancedContext = context;
        this.renderAiAdvancedContext();
    }

    private renderAiAdvancedContext(): void {
        if (!this.aiAdvancedPreEl) return;
        if (!this.aiAdvancedContext) {
            this.aiAdvancedPreEl.setText(t('gossamer.processingModal.waitingFirstRequest'));
            return;
        }
        const ctx = this.aiAdvancedContext;
        const availabilityValue = ctx.availabilityStatus === 'visible'
            ? t('gossamer.processingModal.advAvailabilityVisible')
            : ctx.availabilityStatus === 'not_visible'
                ? t('gossamer.processingModal.advAvailabilityNotVisible')
                : t('gossamer.processingModal.advAvailabilityUnknown');
        const tokenLine = typeof ctx.totalInputTokens === 'number' && Number.isFinite(ctx.totalInputTokens)
            ? t('gossamer.processingModal.advTokenEstimate', {
                count: Math.max(0, Math.floor(ctx.totalInputTokens)).toLocaleString(),
                method: describeTokenEstimateMethod(ctx.tokenEstimateMethod ?? 'heuristic_chars')
            })
            : t('gossamer.processingModal.advTokenEstimateUnavailable');
        const lines = [
            t('gossamer.processingModal.advRoleTemplate', { value: ctx.roleTemplateName }),
            t('gossamer.processingModal.advResolvedModel', { provider: ctx.provider, alias: ctx.modelAlias, label: ctx.modelLabel }),
            t('gossamer.processingModal.advModelSelectionReason', { value: redactSensitiveValue(ctx.modelSelectionReason) }),
            t('gossamer.processingModal.advAvailability', { value: availabilityValue }),
            t('gossamer.processingModal.advAppliedCaps', { input: ctx.maxInputTokens, output: ctx.maxOutputTokens }),
            tokenLine,
            t('gossamer.processingModal.advPackaging'),
            t('gossamer.processingModal.advEvidence', { value: this.manuscriptInfo?.evidenceMode || t('gossamer.processingModal.evidenceDefault') }),
            '',
            t('gossamer.processingModal.advFinalPromptLabel'),
            redactSensitiveValue(ctx.finalPrompt || t('gossamer.processingModal.advFinalPromptNone'))
        ];
        if (typeof ctx.executionPassCount === 'number' && ctx.executionPassCount > 1) {
            lines.splice(6, 0, t('gossamer.processingModal.advPassCount', { value: ctx.executionPassCount }));
        }
        if (ctx.multiPassTriggerReason) {
            lines.splice(7, 0, t('gossamer.processingModal.advMultiPassTrigger', { value: redactSensitiveValue(ctx.multiPassTriggerReason) }));
        }
        this.aiAdvancedPreEl.setText(lines.join('\n'));
    }

    /**
     * Update manuscript assembly information
     */
    public setManuscriptInfo(info: ManuscriptInfo): void {
        this.manuscriptInfo = info;
        if (this.forecast && info.previewPlan) {
            const preview = previewRun(this.plugin, 'Gossamer', info.previewPlan);
            this.previewIdentity = preview?.identity;
            showRunPreview(this.forecast, [preview]);
        }

        if (this.manuscriptInfoEl) {
            this.manuscriptInfoEl.empty();

            // Stats Grid
            const stats = this.manuscriptInfoEl.createDiv({ cls: 'ert-gossamer-proc-stats' });

            const createStat = (label: string, value: string) => {
                const item = stats.createDiv({ cls: 'ert-gossamer-proc-stat-item' });
                item.createDiv({ cls: 'ert-gossamer-proc-stat-label', text: label });
                item.createDiv({ cls: 'ert-gossamer-proc-stat-value', text: value });
            };

            createStat(t('gossamer.processingModal.statScenes'), info.totalScenes.toLocaleString());
            createStat(t('gossamer.processingModal.statWords'), info.totalWords.toLocaleString());
            createStat(t('gossamer.processingModal.statCorpusTokens'), formatTokenShorthand(info.estimatedTokens));
            createStat(t('gossamer.processingModal.statBeats'), info.beatCount.toString());
            createStat(t('gossamer.processingModal.statEvidence'), info.evidenceMode || t('gossamer.processingModal.evidenceDefault'));

            // Note: Previous scores are not sent to AI to avoid anchoring bias.
            // Each analysis is fresh based on manuscript content only.
        }

        // Update the beat system info in confirmation view if it exists
        const beatSystemInfoEl = this.confirmationView?.querySelector('.ert-gossamer-proc-beat-system-info');
        if (beatSystemInfoEl) {
            beatSystemInfoEl.setText(t('gossamer.processingModal.beatSystemLine', { name: info.beatSystem }));
        }
        this.renderAiAdvancedContext();
    }

    /**
     * Tell the author this signal was already scored on the same unchanged
     * input this session (`scoredAt`), so running it again adds another
     * reading rather than replacing one. Null hides the note.
     */
    public setPriorReading(scoredAt: number | null): void {
        const el = this.priorReadingEl;
        if (!el) return;
        el.empty();
        if (scoredAt === null) {
            el.addClass('ert-hidden');
            return;
        }
        const signal = this.plugin.gossamerSelectedSignal ?? DEFAULT_GOSSAMER_SIGNAL;
        el.setText(t('gossamer.processingModal.repeatReading', {
            signal: GOSSAMER_SIGNAL_METADATA[signal].label,
            time: new Date(scoredAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        }));
        el.removeClass('ert-hidden');
    }

    /**
     * Update current status message
     */
    public setStatus(status: string): void {
        this.currentStatus = status;

        if (this.statusTextEl) {
            this.statusTextEl.setText(status);
        }
    }

    /**
     * Mark API call as started; the bar is timed for `estimateMs` (see gossamer/runTiming).
     */
    public apiCallStarted(estimateMs: number): void {
        if (this.timerInterval !== undefined) window.clearInterval(this.timerInterval);
        this.timerInterval = undefined;
        this.lastElapsedSeconds = undefined;
        this.apiCallStartTime = Date.now();
        // One call, so the status bar shows the run without a count. This
        // window cannot be reopened on a run in progress, so the panel offers Stop only.
        this.aiJob ??= this.plugin.aiActivity.begin({
            name: t('ui.aiActivity.jobNames.gossamer'),
            features: ['Gossamer'],
            stop: () => { void this.requestStop(); }
        });

        if (this.apiStatusEl) {
            this.apiStatusEl.empty();
            this.updateTimer();

            // SAFE: Modal doesn't have registerInterval; manually cleaned up in onClose()
            this.timerInterval = window.setInterval(() => {
                this.updateTimer();
            }, 1000);
        }

        // Animate progress bar to indicate activity.
        if (this.progressBarEl) {
            this.progressBarEl.addClass('ert-gossamer-progress-active');
        }

        this.getProgressSimulator().start(estimateMs);
    }

    /**
     * Update elapsed time display
     */
    private updateTimer(): void {
        if (!this.apiStatusEl || !this.apiCallStartTime) return;

        const elapsed = Math.floor((Date.now() - this.apiCallStartTime) / 1000);
        const minutes = Math.floor(elapsed / 60);
        const seconds = elapsed % 60;
        const timeStr = minutes > 0
            ? `${minutes}:${seconds.toString().padStart(2, '0')}`
            : t('ui.gossamerProcessingModal.elapsedSeconds', { seconds });

        // Show elapsed time only. The previous "running longer than
        // expected (est. ~Ns)" framing read as anxious/lame UX — the
        // progress bar already conveys "still working." Skip the
        // estimate-comparison commentary entirely.
        const message = t('gossamer.processingModal.timerElapsed', { time: timeStr });
        this.apiStatusEl.setText(message);
    }

    /**
     * Mark API call as successful
     */
    public apiCallSuccess(): void {
        // The answer is in and is being saved: nothing left to stop.
        this.answerArrived = true;
        this.stopButtonEl?.buttonEl.addClass('ert-hidden');
        // Clear timer
        if (this.timerInterval !== undefined) {
            window.clearInterval(this.timerInterval);
            this.timerInterval = undefined;
        }

        const elapsedMs = this.apiCallStartTime ? Date.now() - this.apiCallStartTime : undefined;
        this.lastElapsedSeconds = elapsedMs !== undefined ? (elapsedMs / 1000).toFixed(1) : undefined;

        // Every response updates the shared estimate for the next signal.
        if (elapsedMs !== undefined && elapsedMs > 0) {
            void this.persistLastRunDuration(elapsedMs);
        }

        // Elapsed is now rolled into the combined success line in completeProcessing;
        // clear the separate "Response received" row so there's only one end-state line.
        if (this.apiStatusEl) {
            this.apiStatusEl.empty();
        }

        // Completion status is set after validation and saving.
    }

    private async persistLastRunDuration(elapsedMs: number): Promise<void> {
        if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return;
        this.plugin.settings.gossamerLastRunTiming = {
            schemaVersion: 2,
            durationMs: elapsedMs
        };
        await this.plugin.saveSettings().catch(error => {
            console.warn('[Gossamer] Could not save the latest timing observation.', error);
        });
    }

    /**
     * Surface the provider-cache window armed by this run so the author knows
     * how long they have to score the remaining signals on the cached
     * manuscript. Drives a live MM:SS countdown that self-hides on expiry.
     */
    public setCacheWindow(next: GossamerCacheWindow | null): void {
        this.cacheWindow = next;
        this.renderCacheTimer();
        this.ensureCacheTimerTick();
    }

    /**
     * Create (or re-bind) the cache-timer element under `parent` and paint it
     * from the current window. Called by both the confirmation and processing
     * views so the alert is present whenever a window is open.
     */
    private mountCacheTimer(parent: HTMLElement): void {
        this.cacheTimerEl = parent.createDiv({ cls: 'ert-gossamer-proc-cache-timer ert-hidden' });
        this.renderCacheTimer();
        this.ensureCacheTimerTick();
    }

    private ensureCacheTimerTick(): void {
        if (this.cacheTimerInterval) return;
        if (!isGossamerCacheWindowOpen(this.cacheWindow, Date.now())) return;
        // SAFE: Modal has no registerInterval; cleared in onClose() and on expiry.
        this.cacheTimerInterval = window.setInterval(() => this.renderCacheTimer(), 1000);
    }

    private clearCacheTimerInterval(): void {
        if (this.cacheTimerInterval) {
            window.clearInterval(this.cacheTimerInterval);
            this.cacheTimerInterval = undefined;
        }
    }

    private renderCacheTimer(): void {
        const el = this.cacheTimerEl;
        if (!el) return;
        const window_ = this.cacheWindow;
        const clock = formatGossamerCacheClock(window_, Date.now());
        if (!clock) {
            el.empty();
            el.addClass('ert-hidden');
            this.clearCacheTimerInterval();
            return;
        }
        const costHint = formatGossamerCacheCostHint(window_);
        el.removeClass('ert-hidden');
        el.setText(costHint
            ? t('ui.gossamerProcessingModal.cacheConfirmedWithCost', { clock, costHint })
            : t('ui.gossamerProcessingModal.cacheConfirmed', { clock }));
    }

    /**
     * Mark API call as failed with error
     */
    public apiCallError(error: string): void {
        // Clear timer
        if (this.timerInterval !== undefined) {
            window.clearInterval(this.timerInterval);
            this.timerInterval = undefined;
        }

        if (this.apiStatusEl) {
            this.apiStatusEl.empty();
            this.apiStatusEl.setText(t('gossamer.processingModal.apiFailed'));
        }

        // Reset progress bar
        if (this.progressSimulator) {
            this.progressSimulator.fail();
        }
        if (this.progressBarEl) {
            this.progressBarEl.removeClass('ert-gossamer-progress-active');
            this.progressBarEl.addClass('ert-progress-complete');
            // SAFE: inline style used for CSS custom property (--progress-width) to enable smooth progress animation
            this.progressBarEl.setCssProps({ '--progress-width': '0%' });
        }

        this.addError(error);
    }

    /**
     * Add error message to error section (using Scene Analysis styling)
     */
    public addError(message: string): void {
        if (!this.errorListEl) return;

        this.ensureErrorSummary();
        this.errorMessages.push(message.trim());
        this.renderErrorParagraph();
    }

    /**
     * Say why the run ended. A step that already showed this reason, such as a
     * refused or failed AI call, is not repeated.
     */
    public addRunFailure(error: string): void {
        if (this.errorMessages.includes(error.trim())) return;
        this.addError(t('gossamer.notices.processingFailed', { error }));
    }

    /**
     * Append a clickable link to the run's log file inside the error zone so
     * the user can open it with one click, copy the full payload, and send it
     * along with a bug report. Only shown when an error has already been
     * reported (the section is otherwise hidden).
     */
    public addErrorLogLink(file: TFile): void {
        if (!this.errorListEl) return;

        this.ensureErrorSummary();

        const linkRow = this.errorListEl.createDiv({ cls: 'ert-gossamer-proc-error-log-link' });
        linkRow.createSpan({ text: t('gossamer.processingModal.errorLogLinkLabel') });
        const link = linkRow.createEl('a', {
            cls: 'ert-gossamer-proc-error-log-link-target',
            text: file.path,
            href: '#'
        });
        link.addEventListener('click', (evt) => {
            evt.preventDefault();
            void this.plugin.app.workspace.openLinkText(file.path, '', 'tab');
        });
    }

    private ensureErrorSummary(): void {
        if (!this.errorListEl) return;
        if (this.errorListEl.hasClass('ert-hidden')) {
            this.errorListEl.removeClass('ert-hidden');
        }
        if (this.errorMessageEl) return;

        const summary = this.errorListEl.createDiv({ cls: 'ert-gossamer-proc-error-summary' });
        const icon = summary.createDiv({ cls: 'ert-gossamer-proc-error-icon' });
        setIcon(icon, 'alert-triangle');
        this.errorMessageEl = summary.createEl('p', { cls: 'ert-gossamer-proc-error-copy' });
        this.renderErrorParagraph();
    }

    private renderErrorParagraph(): void {
        if (!this.errorMessageEl) return;
        const text = this.errorMessages
            .map((message) => message.replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .join(' ');
        this.errorMessageEl.setText(text || t('gossamer.processingModal.errorsHeader'));
    }

    /**
     * Mark processing as complete
     */
    public completeProcessing(success: boolean, message: string): void {
        if (this.timerInterval !== undefined) window.clearInterval(this.timerInterval);
        this.timerInterval = undefined;
        this.isProcessing = false;
        this.aiJob?.end(success ? 'finished' : this.stopRequested ? 'stopped' : 'failed');
        this.aiJob = null;

        if (this.statusTextEl) {
            this.statusTextEl.setText(success && this.lastElapsedSeconds
                ? t('ui.gossamerProcessingModal.statusWithElapsed', { seconds: this.lastElapsedSeconds, message })
                : message);
        }

        // Modal subtitle stays as the original setup description for the
        // whole run — the run status is surfaced by statusTextEl below.
        // Mirroring it on the subtitle was redundant.

        // Complete the progress bar and pause animation
        if (this.progressSimulator) {
            if (success) {
                this.progressSimulator.complete();
            } else {
                this.progressSimulator.fail();
            }
        }
        if (this.progressBarEl) {
            this.progressBarEl.removeClass('ert-gossamer-progress-active');
            this.progressBarEl.addClass('ert-progress-complete');
            if (success) {
                // SAFE: inline style used for CSS custom property (--progress-width) to enable smooth progress animation
                this.progressBarEl.setCssProps({ '--progress-width': '100%' });
            }
        }

        this.stopButtonEl?.buttonEl.addClass('ert-hidden');
        if (this.closeButtonEl) {
            this.closeButtonEl.setDisabled(false);
            if (success) {
                this.closeButtonEl.setCta();
            }
        }
    }

    /**
     * Show rate limit notification
     */
    public showRateLimitWarning(retryAfter?: number): void {
        const message = retryAfter
            ? t('gossamer.processingModal.rateLimitWithRetry', { seconds: retryAfter })
            : t('gossamer.processingModal.rateLimit');

        this.addError(message);

        if (this.apiStatusEl) {
            this.apiStatusEl.setText(t('gossamer.processingModal.rateLimited'));
        }
    }

    /**
     * Ensure we have a simulator instance and wire it to the bar element.
     */
    private getProgressSimulator(): SimulatedProgress {
        if (!this.progressSimulator) {
            this.progressSimulator = new SimulatedProgress((percent: number) => {
                this.updateProgressWidth(percent);
            });
        }
        return this.progressSimulator;
    }

    private updateProgressWidth(percent: number): void {
        if (this.progressBarEl) {
            // SAFE: inline style used for CSS custom property (--progress-width) to enable smooth progress animation
            this.progressBarEl.style.setProperty('--progress-width', `${percent}%`);
        }
    }

}

export default GossamerProcessingModal;
