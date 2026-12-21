/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Audit AI Service
 */

import type RadialTimelinePlugin from '../main';
import { describeBatchStop } from '../ai/runtime/batchGuard';
import { runAuditPipeline } from '../timelineAudit/AuditPipeline';
import { t } from '../i18n';
import type {
    TimelineAuditAiScope,
    TimelineAuditAiScopeMode,
    TimelineAuditCallbacks,
    TimelineAuditPipelineConfig,
    TimelineAuditResult
} from '../timelineAudit/types';

export const TIMELINE_AUDIT_AI_STATE_EVENT = 'timeline-audit-ai-state';

export type TimelineAuditAiJobStatus = 'not_started' | 'running' | 'completed' | 'failed';

export interface TimelineAuditAiJobState {
    status: TimelineAuditAiJobStatus;
    contextKey: string | null;
    scopeKey: string | null;
    scope: TimelineAuditAiScope | null;
    startedAt: number | null;
    completedAt: number | null;
    progressCurrent: number;
    progressTotal: number;
    currentSceneName: string | null;
    scopeMode: TimelineAuditAiScopeMode;
    scopeLabel: string;
    requestedSceneCount: number;
    checkedSceneCount: number;
    suggestionCount: number;
    failedSceneCount: number;
    message: string;
    error: string | null;
    result: TimelineAuditResult | null;
}

export type TimelineAuditAiRunner = (
    plugin: RadialTimelinePlugin,
    config: TimelineAuditPipelineConfig,
    callbacks?: TimelineAuditCallbacks
) => Promise<TimelineAuditResult>;

export function createTimelineAuditAiJobState(
    overrides: Partial<TimelineAuditAiJobState> = {}
): TimelineAuditAiJobState {
    return {
        status: 'not_started',
        contextKey: null,
        scopeKey: null,
        scope: null,
        startedAt: null,
        completedAt: null,
        progressCurrent: 0,
        progressTotal: 0,
        currentSceneName: null,
        scopeMode: 'manuscript',
        scopeLabel: '',
        requestedSceneCount: 0,
        checkedSceneCount: 0,
        suggestionCount: 0,
        failedSceneCount: 0,
        message: '',
        error: null,
        result: null,
        ...overrides
    };
}

/** Identifies the book an AI scan read, so its result is never shown for another book. */
export function buildTimelineAuditAiContextKey(
    plugin: Pick<RadialTimelinePlugin, 'settings' | 'getActiveBook'>
): string {
    const book = plugin.getActiveBook();
    const scope = book?.sourceFolder?.trim() || plugin.settings.sourcePath || ''; // SAFE: blank scope is the canonical entire-vault identity
    const bookId = plugin.settings.activeBookId || ''; // SAFE: blank book id identifies legacy single-book settings
    return JSON.stringify({ bookId, scope });
}

export function freezeTimelineAuditAiScope(aiScope: TimelineAuditAiScope): TimelineAuditAiScope {
    return {
        ...aiScope,
        paths: aiScope.paths ? [...aiScope.paths] : undefined
    };
}

/** Identifies one scan: the book and the exact scenes read. */
export function buildTimelineAuditAiScopeKey(
    plugin: Pick<RadialTimelinePlugin, 'settings' | 'getActiveBook'>,
    aiScope: TimelineAuditAiScope = { mode: 'manuscript' }
): string {
    const contextKey = buildTimelineAuditAiContextKey(plugin);
    const paths = aiScope.paths?.slice().sort() ?? []; // SAFE: manuscript scope intentionally has no explicit path list
    return JSON.stringify({ contextKey, aiScope: { mode: aiScope.mode, paths } });
}

export class TimelineAuditAiService {
    private state = createTimelineAuditAiJobState();
    private abortController: AbortController | null = null;

    constructor(
        private readonly plugin: RadialTimelinePlugin,
        private readonly runner: TimelineAuditAiRunner = runAuditPipeline
    ) {}

    getState(scopeKey: string): TimelineAuditAiJobState {
        if (this.state.scopeKey !== scopeKey) {
            return createTimelineAuditAiJobState();
        }
        return { ...this.state };
    }

    getLatestState(): TimelineAuditAiJobState {
        return {
            ...this.state,
            scope: this.state.scope ? freezeTimelineAuditAiScope(this.state.scope) : null
        };
    }

    invalidate(scopeKey: string): void {
        if (this.state.scopeKey !== scopeKey || this.state.status === 'running') {
            return;
        }

        this.state = createTimelineAuditAiJobState();
        this.emit();
    }

    /**
     * Drop this book's finished scan after another tool changed its dates:
     * the scan read the dates as they were. A running scan is left alone.
     */
    invalidateBook(contextKey: string): void {
        if (this.state.contextKey !== contextKey || !this.state.scopeKey) return;
        this.invalidate(this.state.scopeKey);
    }

    /**
     * Stop the running scan. The scene being read finishes or is abandoned by
     * the provider, no further scenes are sent, and nothing from the stopped
     * scan is kept. A scan that is not running is left as it is.
     */
    cancel(scopeKey: string): void {
        if (this.state.scopeKey !== scopeKey || this.state.status !== 'running') {
            return;
        }

        this.abortController?.abort();
        this.state = createTimelineAuditAiJobState();
        this.emit();
    }

    async start(
        scopeKey: string,
        config: { aiScope: TimelineAuditAiScope; aiScopeLabel: string; openWindow?: () => void }
    ): Promise<void> {
        if (this.state.status === 'running') {
            return;
        }

        const frozenScope = freezeTimelineAuditAiScope(config.aiScope);
        const contextKey = buildTimelineAuditAiContextKey(this.plugin);
        // This run's own controller. A stopped run keeps unwinding after a
        // new one may have started, so it must never read the field again:
        // it would see the new run's controller and report over it.
        const controller = new AbortController();
        this.abortController = controller;
        const startedAt = Date.now();
        this.state = createTimelineAuditAiJobState({
            status: 'running',
            contextKey,
            scopeKey,
            scope: frozenScope,
            startedAt,
            scopeMode: frozenScope.mode,
            scopeLabel: config.aiScopeLabel,
            message: t('ui.timelineAuditAiService.preparing')
        });
        const job = this.plugin.aiActivity.begin({
            name: t('ui.aiActivity.jobNames.dateAudit'),
            features: ['TimelineAuditAI'],
            stop: () => this.cancel(scopeKey),
            openWindow: config.openWindow
        });
        // A replacement scan can start before the old provider reply arrives.
        controller.signal.addEventListener('abort', () => job.end('stopped'), { once: true });
        const isStale = () => !this.plugin.settings.enableAiSceneAnalysis
            || buildTimelineAuditAiContextKey(this.plugin) !== contextKey;
        try {
            this.emit();
            const result = await this.runner(this.plugin, {
                runAiInference: true,
                aiScope: frozenScope
            }, {
                activityJobId: job.id,
                abortSignal: controller.signal,
                isStale,
                onStageChange: (stage) => {
                    if (controller.signal.aborted) return;
                    if (stage === 'deterministic') {
                        this.state = { ...this.state, message: t('ui.timelineAuditAiService.refreshingAudit') };
                    } else if (stage === 'ai') {
                        this.state = { ...this.state, message: t('timelineAuditModal.aiCard.actionRunning') };
                    } else if (stage === 'complete') {
                        this.state = { ...this.state, message: t('timelineAuditModal.aiStatus.complete') };
                    }
                    this.emit();
                },
                onAiQueue: (total) => {
                    if (controller.signal.aborted) return;
                    job.setProgress(0, total);
                    this.state = {
                        ...this.state,
                        requestedSceneCount: total,
                        progressTotal: total
                    };
                    this.emit();
                },
                onAiProgress: (current, total, sceneName) => {
                    if (controller.signal.aborted) return;
                    job.setProgress(current, total);
                    this.state = {
                        ...this.state,
                        message: t('timelineAuditModal.aiCard.actionRunning'),
                        progressCurrent: current,
                        progressTotal: total,
                        currentSceneName: sceneName
                    };
                    this.emit();
                }
            });

            if (controller.signal.aborted) {
                return;
            }

            if (isStale()) {
                this.cancel(scopeKey);
                return;
            }
            const aiRunSummary = result.aiRunSummary;
            if (!aiRunSummary) {
                throw new Error(t('ui.timelineAuditAiService.noRunSummary'));
            }

            const reason = aiRunSummary.stopReason;
            const message = reason === 'repeated_failures' ? t('timelineAuditModal.aiStatus.repeatedFailures')
                : reason ? describeBatchStop(reason) : t('timelineAuditModal.aiStatus.complete');
            if (reason) job.end('stoppedItself', message, reason);
            else job.end(aiRunSummary.failed && !aiRunSummary.checked ? 'failed' : 'finished');
            this.state = createTimelineAuditAiJobState({
                status: 'completed',
                contextKey,
                scopeKey,
                scope: frozenScope,
                startedAt,
                completedAt: Date.now(),
                progressCurrent: this.state.progressCurrent,
                progressTotal: this.state.progressTotal,
                currentSceneName: this.state.currentSceneName,
                scopeMode: frozenScope.mode,
                scopeLabel: config.aiScopeLabel,
                requestedSceneCount: aiRunSummary.requested,
                checkedSceneCount: aiRunSummary.checked,
                suggestionCount: aiRunSummary.suggestions,
                failedSceneCount: aiRunSummary.failed,
                message,
                result
            });
            this.emit();
        } catch (error) {
            if (controller.signal.aborted) {
                return;
            }

            job.end('failed');
            this.state = createTimelineAuditAiJobState({
                status: 'failed',
                contextKey,
                scopeKey,
                scope: frozenScope,
                startedAt,
                completedAt: Date.now(),
                scopeMode: frozenScope.mode,
                scopeLabel: config.aiScopeLabel,
                message: t('timelineAuditModal.aiStatus.failed'),
                error: error instanceof Error ? error.message : String(error)
            });
            this.emit();
        } finally {
            if (this.abortController === controller) this.abortController = null;
        }
    }

    private emit(): void {
        this.plugin.dispatch(TIMELINE_AUDIT_AI_STATE_EVENT, { ...this.state });
    }
}
