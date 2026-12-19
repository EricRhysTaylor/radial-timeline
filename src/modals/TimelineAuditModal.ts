import { previewRun, sceneCalls, showRunPreview } from '../ai/cost/runPreview';
import { CANONICAL_PROVIDER_LABELS, resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import { checkAiAction } from '../ui/aiSetup';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Date Audit
 * Lists the scenes whose dates need a look. Without AI that is three certain
 * things (AuditPipeline.ts). The optional AI scan reads each scene's text and
 * may suggest a date, which the author accepts one scene at a time.
 */

import { App, ButtonComponent, Modal, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { formatWhenDate, formatWhenForYaml } from '../utils/date';
import { t, tCount } from '../i18n';
import { renderWithYamlTokens } from '../utils/yamlTokenRender';
import { buildAuditApplyPlan } from '../timelineAudit/apply';
import { captureAcceptedSuggestions, restoreAcceptedSuggestions, type AcceptedSuggestion } from '../timelineAudit/reviewDecisions';
import { formatUpdateWhen, writeFrontmatterUpdates } from '../timelineRepair/frontmatterWriter';
import { getActiveFrontmatterMappings } from '../utils/frontmatter';
import { buildSnapshotFromFiles, saveTimelineSnapshot } from '../timelineRepair/timelineSnapshot';
import { runAuditPipeline } from '../timelineAudit/AuditPipeline';
import { formatAuditStatusLabel, getAuditFindingReason, needsALook } from '../timelineAudit/presentation';
import {
    TIMELINE_AUDIT_AI_STATE_EVENT,
    buildTimelineAuditAiContextKey,
    buildTimelineAuditAiScopeKey,
    createTimelineAuditAiJobState,
    type TimelineAuditAiJobState
} from '../services/TimelineAuditAiService';
import type {
    TimelineAuditAiScope,
    TimelineAuditAiScopeMode,
    TimelineAuditAiTimelineRole,
    TimelineAuditEvidenceSource,
    TimelineAuditFinding,
    TimelineAuditResult
} from '../timelineAudit/types';
import { confirmWithErtModal } from './ErtConfirmModal';
import { ERT_CLASSES } from '../ui/classes';
import { openOrRevealFile } from '../utils/fileUtils';
import { createModalBar } from '../ui/modalBar';

type FindingFilter = 'needs_look' | 'suggestions' | 'all';

export class TimelineAuditModal extends Modal {
    private readonly plugin: RadialTimelinePlugin;

    /** The audit without AI, run when the dialog opens. */
    private result: TimelineAuditResult | null = null;
    private running = false;
    private applying = false;
    private filter: FindingFilter = 'needs_look';
    private abortController: AbortController | null = null;
    private unsubscribeAiState: (() => void) | null = null;

    private aiState: TimelineAuditAiJobState = createTimelineAuditAiJobState();
    /** The scan this dialog started or found already there, by the key the AI service knows it by. */
    private aiScopeKey: string | null = null;
    /** The author's choice of scenes for the next scan; null until they choose. */
    private aiScopeChoice: TimelineAuditAiScopeMode | null = null;
    /** This dialog's copy of a finished AI scan, which holds the author's choices. */
    private aiReview: { source: TimelineAuditResult; result: TimelineAuditResult } | null = null;
    /** Dates the author accepted before a scan started (see reviewDecisions.ts). */
    private acceptedBeforeAi = new Map<string, AcceptedSuggestion>();

    private expandedFindingPath: string | null = null;
    private readonly findingRowEls = new Map<string, HTMLElement>();

    constructor(app: App, plugin: RadialTimelinePlugin) {
        super(app);
        this.plugin = plugin;
    }

    async onOpen(): Promise<void> {
        const { contentEl, titleEl, modalEl } = this;
        titleEl.setText('');
        modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-timeline-audit-modal-shell');
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-timeline-audit-modal');

        this.unsubscribeAiState = this.plugin.subscribe<TimelineAuditAiJobState>(
            TIMELINE_AUDIT_AI_STATE_EVENT,
            () => {
                const wasCompleted = this.aiState.status === 'completed';
                this.syncAiState();
                const scan = this.aiState.status === 'completed' && !wasCompleted && this.aiState.result ? this.getDisplayedResult() : null;
                if (scan) {
                    restoreAcceptedSuggestions(scan.findings, this.acceptedBeforeAi);
                    this.expandedFindingPath = null;
                }
                if (!this.running) this.render();
            }
        );

        await this.runAudit();
    }

    onClose(): void {
        this.abortController?.abort();
        this.unsubscribeAiState?.();
        this.unsubscribeAiState = null;
    }

    // ========================================================================
    // Audit and AI scan state
    // ========================================================================

    /**
     * Read the AI scan's state from the service. With no scan of its own, the
     * dialog adopts the service's latest scan when it read this book, so a
     * scan started before the dialog was closed and reopened is still shown.
     */
    private syncAiState(): void {
        const service = this.plugin.getTimelineAuditAiService();
        if (!this.aiScopeKey) {
            const latest = service.getLatestState();
            if (latest.scopeKey && latest.contextKey === buildTimelineAuditAiContextKey(this.plugin)) {
                this.aiScopeKey = latest.scopeKey;
            }
        }
        this.aiState = this.aiScopeKey ? service.getState(this.aiScopeKey) : createTimelineAuditAiJobState();
    }

    /**
     * What is on screen: the AI scan's result once one has finished, otherwise
     * the audit without AI. The dialog reviews its own copy of the scan's
     * findings, so the dates accepted here end with the dialog, as they do for
     * the audit without AI. The service keeps the scan as it came back.
     */
    private getDisplayedResult(): TimelineAuditResult | null {
        const scan = this.aiState.status === 'completed' ? this.aiState.result : null;
        if (!scan) return this.result;
        if (this.aiReview?.source !== scan) {
            this.aiReview = { source: scan, result: { ...scan, findings: scan.findings.map(finding => ({ ...finding })) } };
        }
        return this.aiReview.result;
    }

    private async runAudit(options: { discardAiScan?: boolean } = {}): Promise<void> {
        if (options.discardAiScan && this.aiScopeKey) {
            this.plugin.getTimelineAuditAiService().invalidate(this.aiScopeKey);
            this.aiScopeKey = null;
        }

        this.running = true;
        this.abortController?.abort();
        const controller = new AbortController();
        this.abortController = controller;
        this.render();

        try {
            this.result = await runAuditPipeline(this.plugin, { runAiInference: false }, { abortSignal: controller.signal });
        } catch (error) {
            if (!controller.signal.aborted) {
                new Notice(t('timelineAuditModal.notices.auditFailed', { message: error instanceof Error ? error.message : String(error) }));
            }
        } finally {
            this.running = false;
            this.expandedFindingPath = null;
            this.syncAiState();
            this.render();
        }
    }

    private getFlaggedPaths(): string[] {
        return (this.getDisplayedResult()?.findings ?? []).filter(needsALook).map(finding => finding.path); // SAFE: no result on screen means no flagged scenes
    }

    /** The scenes the next scan reads: the author's choice, or the flagged scenes when there are any. */
    private getAiScopeMode(): TimelineAuditAiScopeMode {
        if (this.aiScopeChoice) return this.aiScopeChoice;
        return this.getFlaggedPaths().length > 0 ? 'flagged' : 'manuscript';
    }

    private buildAiScope(): TimelineAuditAiScope {
        return this.getAiScopeMode() === 'flagged'
            ? { mode: 'flagged', paths: this.getFlaggedPaths() }
            : { mode: 'manuscript' };
    }

    private getAiScopeCount(scope: TimelineAuditAiScope): number {
        if (scope.mode === 'flagged') return scope.paths?.length ?? 0; // SAFE: a flagged scope always carries its paths
        return this.getDisplayedResult()?.stats.totalScenes ?? 0; // SAFE: no result on screen means no scenes
    }

    private getAiScopeLabel(scope: TimelineAuditAiScope): string {
        const scenes = tCount('scene', this.getAiScopeCount(scope));
        return scope.mode === 'flagged'
            ? t('timelineAuditModal.aiScope.flaggedSummary', { scenes })
            : t('timelineAuditModal.aiScope.manuscriptSummary', { scenes });
    }

    private startAiScan(): void {
        if (!this.plugin.settings.enableAiSceneAnalysis) {
            new Notice(t('notices.aiTurnedOff'));
            return;
        }
        const service = this.plugin.getTimelineAuditAiService();
        if (service.getLatestState().status === 'running') {
            new Notice(t('timelineAuditModal.notices.aiScanAlreadyRunning'));
            return;
        }

        const scope = this.buildAiScope();
        this.acceptedBeforeAi = captureAcceptedSuggestions(this.getDisplayedResult()?.findings ?? []); // SAFE: no result on screen means nothing was accepted
        this.aiScopeKey = buildTimelineAuditAiScopeKey(this.plugin, scope);
        void service.start(this.aiScopeKey, { aiScope: scope, aiScopeLabel: this.getAiScopeLabel(scope) });
        this.syncAiState();
        this.render();
    }

    /** Stop the running AI scan. The audit on screen stays as it was before the scan. */
    private stopAiScan(): void {
        if (!this.aiScopeKey) return;
        this.plugin.getTimelineAuditAiService().cancel(this.aiScopeKey);
        this.aiScopeKey = null;
        this.aiState = createTimelineAuditAiJobState();
        this.render();
    }

    // ========================================================================
    // Rendering
    // ========================================================================

    private render(): void {
        const { contentEl } = this;
        const scrollTop = contentEl.scrollTop;
        contentEl.empty();

        const header = createModalBar(contentEl, 'ert-modal-header');
        const badgeRow = header.createDiv({ cls: 'ert-modal-badge-row' });
        badgeRow.createSpan({ cls: 'ert-modal-badge', text: this.plugin.getActiveBookTitle() });
        const aiPill = badgeRow.createSpan({ cls: `${ERT_CLASSES.BADGE_PILL} ${ERT_CLASSES.BADGE_PILL_PRO} ert-timeline-tool-pill` });
        setIcon(aiPill.createSpan({ cls: ERT_CLASSES.BADGE_PILL_ICON }), 'sparkles');
        aiPill.createSpan({ cls: ERT_CLASSES.BADGE_PILL_TEXT, text: t('timelineAuditModal.header.aiPill') });
        header.createDiv({ cls: 'ert-modal-title', text: t('timelineAuditModal.header.title') });

        if (this.running) {
            contentEl.createDiv({ cls: 'ert-timeline-audit-loading', text: t('timelineAuditModal.loading.title') });
            return;
        }

        const displayed = this.getDisplayedResult();
        if (!displayed) {
            contentEl.createDiv({ cls: 'ert-timeline-audit-loading', text: t('timelineAuditModal.empty.noResults') });
            this.renderFooter(contentEl, null);
            return;
        }

        contentEl.createDiv({ cls: 'ert-modal-subtitle', text: this.describeResult(displayed) });

        this.renderAiScan(contentEl);

        const filterRow = contentEl.createDiv({ cls: 'ert-timeline-audit-filter-row' });
        const flaggedCount = displayed.findings.filter(needsALook).length;
        const suggestionCount = displayed.findings.filter(finding => finding.suggestedWhen).length;
        this.createFilterPill(filterRow, t('timelineAuditModal.filters.needsLook', { count: flaggedCount }), 'needs_look');
        if (suggestionCount > 0) {
            this.createFilterPill(filterRow, t('timelineAuditModal.filters.suggestions', { count: suggestionCount }), 'suggestions');
        }
        this.createFilterPill(filterRow, t('timelineAuditModal.filters.all', { count: displayed.findings.length }), 'all');

        const findings = this.getFilteredFindings(displayed);
        const list = contentEl.createDiv({ cls: 'ert-timeline-audit-findings' });
        this.findingRowEls.clear();
        if (findings.length === 0) {
            list.createDiv({
                cls: 'ert-timeline-audit-empty',
                text: this.filter === 'needs_look'
                    ? t('timelineAuditModal.empty.noProblems', { scenes: tCount('scene', displayed.stats.totalScenes) })
                    : t('timelineAuditModal.empty.noFindings')
            });
        }
        for (const finding of findings) {
            this.renderFindingRow(list, finding);
        }

        this.renderFooter(contentEl, displayed);
        contentEl.scrollTop = scrollTop;
    }

    /** The audit in one sentence: how many scenes, how many need a look, how many have no date. */
    private describeResult(result: TimelineAuditResult): string {
        const flaggedCount = result.findings.filter(needsALook).length;
        const parts = [
            tCount('scene', result.stats.totalScenes),
            flaggedCount > 0
                ? tCount('sceneNeedingLook', flaggedCount)
                : t('timelineAuditModal.summary.noProblems')
        ];
        if (result.stats.missingWhen > 0) {
            parts.push(t('timelineAuditModal.summary.undated', { count: result.stats.missingWhen }));
        }
        return `${parts.join(' · ')}.`;
    }

    /**
     * The optional AI scan, as one card: what it does, where it stands, which
     * scenes it reads, and Run or Stop.
     */
    private renderAiScan(container: HTMLElement): void {
        const card = container.createDiv({ cls: 'ert-panel ert-panel--glass ert-timeline-audit-ai-card' });
        const status = this.aiState.status;
        const running = status === 'running';

        const text = card.createDiv({ cls: 'ert-timeline-audit-ai-text' });
        text.createDiv({ cls: 'ert-timeline-audit-ai-title', text: t('timelineAuditModal.aiCard.title') });
        text.createDiv({ cls: 'ert-timeline-audit-ai-status', text: this.describeAiScan() });

        const controls = card.createDiv({ cls: 'ert-timeline-audit-ai-controls' });
        if (running) {
            new ButtonComponent(controls)
                .setButtonText(t('timelineAuditModal.aiCard.actionStop'))
                .setDestructive()
                .onClick(() => this.stopAiScan());
        } else {
            const flaggedCount = this.getFlaggedPaths().length;
            const totalCount = this.getDisplayedResult()?.stats.totalScenes ?? 0; // SAFE: the card is drawn only with a result on screen
            const mode = this.getAiScopeMode();
            const choices: Array<{ mode: TimelineAuditAiScopeMode; label: string; disabled: boolean }> = [
                { mode: 'flagged', label: t('timelineAuditModal.aiScope.flagged', { count: flaggedCount }), disabled: flaggedCount === 0 },
                { mode: 'manuscript', label: t('timelineAuditModal.aiScope.manuscript', { count: totalCount }), disabled: false }
            ];
            const choiceRow = controls.createDiv({ cls: 'ert-timeline-audit-ai-scope-choices', attr: { role: 'radiogroup' } });
            for (const choice of choices) {
                const button = choiceRow.createEl('button', {
                    cls: 'ert-timeline-audit-ai-scope-choice',
                    text: choice.label,
                    attr: { type: 'button', role: 'radio', 'aria-checked': mode === choice.mode ? 'true' : 'false' }
                });
                button.toggleClass('ert-is-active', mode === choice.mode);
                button.disabled = choice.disabled;
                button.addEventListener('click', () => {
                    this.aiScopeChoice = choice.mode;
                    this.render();
                });
            }
            const forecast = text.createDiv();
            const findings = this.getDisplayedResult()?.findings ?? [];
            // Each request includes the scene, its neighbors' summaries and the dated outline.
            const outlineChars = findings.reduce((n, f) => n + f.title.length + 46, 0);
            const sizes = findings.filter(f => mode === 'manuscript' || needsALook(f))
                .map(f => (f.file.stat?.size ?? Number.NaN) + outlineChars);
            let identity: string | undefined;
            const refreshPreview = () => {
                const preview = previewRun(this.plugin, 'TimelineAuditAI', sceneCalls('TimelineAuditAI', sizes));
                identity = preview?.identity;
                showRunPreview(forecast, sizes.length ? [preview] : []);
            };
            refreshPreview();
            const scan = new ButtonComponent(controls)
                .setButtonText(status === 'completed'
                    ? t('timelineAuditModal.aiCard.actionReRun')
                    : t('timelineAuditModal.aiCard.actionStart'))
                .setCta()
                .onClick(() => {
                    if (identity !== previewRun(this.plugin, 'TimelineAuditAI')?.identity) {
                        this.render();
                        new Notice(t('ui.runPreview.changed'));
                        return;
                    }
                    this.startAiScan();
                });
            checkAiAction(this.plugin, 'TimelineAuditAI', text.createDiv(), scan, () => {
                refreshPreview();
                text.querySelector<HTMLElement>('.ert-timeline-audit-ai-status')?.setText(this.describeAiScan());
            });
        }

        if (running) {
            const progressWrap = card.createDiv({ cls: 'ert-timeline-audit-ai-progress' });
            const progressBar = progressWrap.createDiv({ cls: 'ert-timeline-audit-ai-progress-bar' });
            const hasProgress = this.aiState.progressTotal > 0 && this.aiState.progressCurrent > 0;
            progressBar.style.width = hasProgress // SAFE: inline style used for lightweight AI progress width in modal UI
                ? `${Math.max(8, Math.round((this.aiState.progressCurrent / this.aiState.progressTotal) * 100))}%`
                : '22%';
            progressBar.toggleClass('ert-is-indeterminate', !hasProgress);
        }
    }

    /** One line on the AI scan: what it would do, how far it is, or how it ended. */
    private describeAiScan(): string {
        const state = this.aiState;
        switch (state.status) {
            case 'running':
                if (state.progressTotal === 0) return state.message;
                return t('timelineAuditModal.aiStatus.progress', {
                    current: state.progressCurrent,
                    total: state.progressTotal,
                    scene: state.currentSceneName ?? '' // SAFE: a scan names its scene from the first one it reads
                });
            case 'completed':
                return t('timelineAuditModal.aiStatus.completed', {
                    checked: state.checkedSceneCount,
                    scenes: tCount('scene', state.requestedSceneCount),
                    suggestions: state.suggestionCount,
                    failed: state.failedSceneCount
                });
            case 'failed':
                return t('timelineAuditModal.aiStatus.failedWith', { error: state.error ?? '' }); // SAFE: a failed scan always records its error
            case 'not_started':
                return t('timelineAuditModal.aiCard.description', { provider: this.getActiveAiProviderLabel() });
        }
    }

    private getActiveAiProviderLabel(): string {
        const settings = this.plugin.settings.aiSettings;
        const selection = settings && resolveConfiguredSelection(settings, { feature: 'TimelineAuditAI' });
        if (selection?.provider === 'ollama') return t('timelineAuditModal.aiScope.providerLocal');
        if (selection) return `${CANONICAL_PROVIDER_LABELS[selection.provider]} (${selection.model.label})`;
        return t('timelineAuditModal.aiScope.providerConfigured');
    }

    private createFilterPill(container: HTMLElement, label: string, value: FindingFilter): void {
        const pill = container.createEl('button', {
            cls: 'ert-timeline-audit-filter-pill',
            text: label,
            attr: { type: 'button', 'aria-pressed': this.filter === value ? 'true' : 'false' }
        });
        pill.toggleClass('ert-is-active', this.filter === value);
        pill.addEventListener('click', () => {
            this.filter = value;
            this.expandedFindingPath = null;
            this.contentEl.scrollTop = 0;
            this.render();
        });
    }

    private getFilteredFindings(result: TimelineAuditResult): TimelineAuditFinding[] {
        switch (this.filter) {
            case 'needs_look': return result.findings.filter(needsALook);
            case 'suggestions': return result.findings.filter(finding => finding.suggestedWhen);
            case 'all': return result.findings;
        }
    }

    /** True when a scene has anything to show under its row. */
    private hasDetail(finding: TimelineAuditFinding): boolean {
        return finding.issues.length > 0
            || finding.evidence.length > 0
            || finding.suggestedWhen !== null
            || finding.aiChecked === true;
    }

    private toggleFindingExpansion(path: string): void {
        this.expandedFindingPath = this.expandedFindingPath === path ? null : path;
        // Opening a row closes the one that was open. If that one sat above,
        // the list shortens and the clicked row would slide away from the
        // pointer. Hold it where it was.
        const before = this.findingRowEls.get(path)?.getBoundingClientRect().top;
        this.render();
        const after = this.findingRowEls.get(path)?.getBoundingClientRect().top;
        if (before !== undefined && after !== undefined) {
            this.contentEl.scrollTop += after - before;
        }
    }

    private renderFindingRow(container: HTMLElement, finding: TimelineAuditFinding): void {
        const expanded = finding.path === this.expandedFindingPath;
        const expandable = this.hasDetail(finding);

        const shell = container.createDiv({ cls: `ert-timeline-audit-finding-shell ert-timeline-audit-finding-shell--${finding.status}` });
        shell.toggleClass('ert-is-expanded', expanded);
        this.findingRowEls.set(finding.path, shell);

        const row = shell.createDiv({ cls: 'ert-timeline-audit-row' });
        if (expandable) {
            row.addClass('ert-is-expandable');
            row.setAttribute('role', 'button');
            row.setAttribute('tabindex', '0');
            row.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            row.addEventListener('click', () => this.toggleFindingExpansion(finding.path));
            row.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.toggleFindingExpansion(finding.path);
                }
            });
        }

        const left = row.createDiv({ cls: 'ert-timeline-audit-row-left' });
        left.createDiv({ cls: 'ert-timeline-audit-row-title', text: finding.title });
        const reason = getAuditFindingReason(finding);
        renderWithYamlTokens(
            left.createDiv({ cls: 'ert-timeline-audit-row-reason' }),
            reason ?? this.describeWhen(finding) // SAFE: a scene with nothing found shows its date instead
        );

        const right = row.createDiv({ cls: 'ert-timeline-audit-row-right' });
        // An accepted date shows on its row, so the author can see what Apply
        // will write without opening each scene.
        if (finding.reviewAction === 'apply' && finding.suggestedWhen) {
            right.createSpan({
                cls: 'ert-timeline-audit-row-accepted-badge',
                text: t('timelineAuditModal.detail.acceptedBadge', { when: this.formatSuggestion(finding) })
            });
        }
        if (finding.aiChecked) {
            right.createSpan({ cls: 'ert-timeline-audit-row-ai-badge', text: t('timelineAuditModal.detail.aiCheckedBadge') });
        }
        right.createSpan({
            cls: `ert-timeline-audit-row-status ert-timeline-audit-row-status--${finding.status}`,
            text: formatAuditStatusLabel(finding.status)
        });
        if (expandable) {
            const chevron = right.createSpan({ cls: 'ert-timeline-audit-row-chevron' });
            setIcon(chevron, expanded ? 'chevron-down' : 'chevron-right');
        }

        if (expanded) {
            this.renderFindingDetail(shell.createDiv({ cls: 'ert-timeline-audit-detail' }), finding);
        }
    }

    /** Under an open row: everything found, the words it was found in, and the suggested date. */
    private renderFindingDetail(detail: HTMLElement, finding: TimelineAuditFinding): void {
        const lines = [
            // The row shows the first reason. One found without AI names the
            // scene's date; the AI's reason is its own words, so the date is
            // given here.
            ...(finding.issues[0]?.detectionSource === 'ai' ? [this.describeWhen(finding)] : []),
            ...finding.issues.slice(1).map(issue => issue.summary)
        ];
        if (finding.aiTimelineRole) {
            lines.push(t('timelineAuditModal.detail.aiTimelineRole', { role: this.formatAiTimelineRole(finding.aiTimelineRole) }));
        }
        if (finding.aiTimelinePosition) {
            lines.push(t('timelineAuditModal.detail.aiTimelinePosition', { position: finding.aiTimelinePosition }));
        }
        for (const line of lines) {
            renderWithYamlTokens(detail.createDiv({ cls: 'ert-timeline-audit-detail-line' }), line);
        }

        for (const evidence of finding.evidence.slice(0, 4)) {
            const quote = detail.createDiv({ cls: 'ert-timeline-audit-quote' });
            quote.createDiv({ cls: 'ert-timeline-audit-quote-source', text: this.formatEvidenceSource(evidence.source) });
            quote.createDiv({ cls: 'ert-timeline-audit-quote-text', text: evidence.snippet });
        }

        const actions = detail.createDiv({ cls: 'ert-timeline-audit-detail-actions' });
        if (finding.suggestedWhen && finding.suggestedProvenance) {
            const accepted = finding.reviewAction === 'apply';
            actions.createSpan({
                cls: 'ert-timeline-audit-suggestion',
                text: t('timelineAuditModal.detail.suggestedWhen', { when: this.formatSuggestion(finding) })
            });
            const acceptButton = new ButtonComponent(actions)
                .setButtonText(accepted
                    ? t('timelineAuditModal.detail.usingButton')
                    : t('timelineAuditModal.detail.useButton'))
                .setDisabled(this.applying)
                .onClick(() => {
                    finding.reviewAction = accepted ? 'keep' : 'apply';
                    this.render();
                });
            if (accepted) acceptButton.setCta();
        }
        new ButtonComponent(actions)
            .setButtonText(t('timelineAuditModal.detail.openSceneButton'))
            .onClick(() => {
                void this.openScene(finding).catch((error: unknown) => {
                    console.error('[TimelineAudit] Could not open the scene:', error);
                });
            });
    }

    private renderFooter(container: HTMLElement, displayed: TimelineAuditResult | null): void {
        // The footer stays at the bottom of the dialog while the list scrolls,
        // so Apply is one click away from any scene.
        const footer = container.createDiv({ cls: 'ert-timeline-audit-footer' });
        renderWithYamlTokens(
            footer.createDiv({ cls: 'ert-timeline-tool-snapshot-note' }),
            t('timelineAuditModal.actions.snapshotNote')
        );

        const actionRow = footer.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(actionRow)
            .setButtonText(t('timelineAuditModal.actions.reRunAudit'))
            .onClick(() => { void this.runAudit({ discardAiScan: true }); });

        new ButtonComponent(actionRow)
            .setButtonText(t('timelineAuditModal.actions.close'))
            .onClick(() => this.close());

        const acceptedCount = displayed ? buildAuditApplyPlan(displayed.findings).whenUpdates.length : 0;
        new ButtonComponent(actionRow)
            .setButtonText(acceptedCount > 0
                ? t('timelineAuditModal.actions.applyAcceptedCount', { dates: tCount('acceptedDate', acceptedCount) })
                : t('timelineAuditModal.actions.applyAccepted'))
            .setCta()
            .setDisabled(acceptedCount === 0 || this.applying)
            .onClick(() => { void this.applyAccepted(); });
    }

    // ========================================================================
    // Text
    // ========================================================================

    /** The scene's date as its note has it. */
    private describeWhen(finding: TimelineAuditFinding): string {
        if (finding.whenParseIssue === 'missing_when') return t('timelineAuditModal.detail.whenMissing');
        return t('timelineAuditModal.detail.whenCurrent', { when: String(finding.currentWhenRaw) });
    }

    private formatSuggestion(finding: TimelineAuditFinding): string {
        if (!finding.suggestedWhen) throw new Error('formatSuggestion needs a finding with a suggested date.');
        return finding.suggestedDateOnly ? formatWhenDate(finding.suggestedWhen) : formatWhenForYaml(finding.suggestedWhen);
    }

    private formatEvidenceSource(source: TimelineAuditEvidenceSource): string {
        switch (source) {
            case 'summary': return t('timelineAuditModal.evidenceSource.summary');
            case 'synopsis': return t('timelineAuditModal.evidenceSource.synopsis');
            case 'body': return t('timelineAuditModal.evidenceSource.body');
            case 'ai': return t('timelineAuditModal.evidenceSource.ai');
        }
    }

    private formatAiTimelineRole(role: TimelineAuditAiTimelineRole): string {
        switch (role) {
            case 'mainline': return t('timelineAuditModal.timelineRole.mainline');
            case 'flashback': return t('timelineAuditModal.timelineRole.flashback');
            case 'flash_forward': return t('timelineAuditModal.timelineRole.flashForward');
            case 'parallel': return t('timelineAuditModal.timelineRole.parallel');
            case 'unclear': return t('timelineAuditModal.timelineRole.unclear');
        }
    }

    // ========================================================================
    // Actions
    // ========================================================================

    /**
     * Open the scene's note in a new tab. The note opens behind this dialog,
     * so the dialog closes; with accepted dates not yet applied, it asks first.
     */
    private async openScene(finding: TimelineAuditFinding): Promise<void> {
        const displayed = this.getDisplayedResult();
        const acceptedCount = displayed ? buildAuditApplyPlan(displayed.findings).whenUpdates.length : 0;
        if (acceptedCount > 0) {
            const leave = await confirmWithErtModal(this.app, {
                title: t('timelineAuditModal.leave.title'),
                message: t('timelineAuditModal.leave.body', { dates: tCount('acceptedDate', acceptedCount) }),
                confirmText: t('timelineAuditModal.leave.confirmButton'),
                cancelText: t('timelineAuditModal.leave.cancelButton')
            });
            if (!leave) return;
        }
        this.close();
        await openOrRevealFile(this.app, finding.file, true);
    }

    private async applyAccepted(): Promise<void> {
        const displayed = this.getDisplayedResult();
        if (!displayed || this.applying) return;
        const { whenUpdates } = buildAuditApplyPlan(displayed.findings);
        if (whenUpdates.length === 0) return;

        this.applying = true;
        try {
            this.render();
            // Snapshot and write the same plan, even if an AI scan finishes during Apply.
            const mappings = getActiveFrontmatterMappings(this.plugin.settings);
            try {
                const snapshot = await buildSnapshotFromFiles(
                    this.app,
                    whenUpdates.map(update => ({ file: update.file, appliedWhen: formatUpdateWhen(update) })),
                    'audit',
                    undefined,
                    mappings
                );
                await saveTimelineSnapshot(this.app, snapshot);
            } catch (error) {
                new Notice(t('timelineAuditModal.notices.snapshotFailed', {
                    message: error instanceof Error ? error.message : String(error)
                }));
                return;
            }

            const applied = await writeFrontmatterUpdates(this.app, whenUpdates, { logTool: 'audit', mappings });
            if (applied.conflicts.length > 0) {
                new Notice(t('timelineAuditModal.notices.applyConflict', {
                    names: applied.conflicts.map(file => file.basename).join(', ')
                }), 0);
            }
            if (applied.failed > 0) {
                new Notice(t('timelineAuditModal.notices.applyPartial', { dates: tCount('date', applied.success), failed: applied.failed }), 0);
            } else if (applied.success > 0) {
                new Notice(t('timelineAuditModal.notices.applySuccess', { dates: tCount('date', applied.success) }));
            }

            // The scan read the dates as they were; it no longer describes the book.
            if (this.aiScopeKey) this.plugin.getTimelineAuditAiService().invalidate(this.aiScopeKey);
            this.close();
        } finally {
            this.applying = false;
            if (this.containerEl.isConnected) this.render();
        }
    }
}

export default TimelineAuditModal;
