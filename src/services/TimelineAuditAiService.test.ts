import { describe, expect, it, vi } from 'vitest';
import { AiActivity } from '../ai/activity/aiActivity';
import type RadialTimelinePlugin from '../main';
import {
    TimelineAuditAiService,
    buildTimelineAuditAiContextKey,
    buildTimelineAuditAiScopeKey,
    TIMELINE_AUDIT_AI_STATE_EVENT,
    type TimelineAuditAiJobState,
    type TimelineAuditAiRunner
} from './TimelineAuditAiService';
import type { TimelineAuditAiScope, TimelineAuditResult } from '../timelineAudit/types';

function makePlugin(bookId = 'book-1') {
    const dispatched: TimelineAuditAiJobState[] = [];
    const plugin = {
        aiActivity: new AiActivity(),
        settings: { enableAiSceneAnalysis: true,
            activeBookId: bookId,
            sourcePath: 'Books/Novel'
        },
        getActiveBook: () => ({ sourceFolder: 'Books/Novel' }),
        dispatch: (type: string, detail: TimelineAuditAiJobState) => {
            if (type === TIMELINE_AUDIT_AI_STATE_EVENT) {
                dispatched.push(detail);
            }
        }
    } as unknown as RadialTimelinePlugin;

    return { plugin, dispatched };
}

function makeAiResult(): TimelineAuditResult {
    return {
        findings: [],
        stats: { totalScenes: 5, aligned: 4, warnings: 0, contradictions: 1, missingWhen: 0 },
        aiRunSummary: { scopeMode: 'flagged', requested: 5, checked: 4, suggestions: 2, failed: 1 }
    };
}

const WHOLE_BOOK = { aiScope: { mode: 'manuscript' } as TimelineAuditAiScope, aiScopeLabel: 'Whole book' };

describe('TimelineAuditAiService', () => {
    it('shows a scan as running at once, then keeps its result under the scan’s own key', async () => {
        const { plugin, dispatched } = makePlugin();
        const result = makeAiResult();
        const runner = vi.fn<TimelineAuditAiRunner>(async (_plugin, _config, callbacks) => {
            callbacks?.onStageChange?.('ai');
            callbacks?.onAiQueue?.(5);
            callbacks?.onAiProgress?.(2, 5, 'Scene Two');
            return result;
        });

        const service = new TimelineAuditAiService(plugin, runner);
        const aiScope: TimelineAuditAiScope = { mode: 'flagged', paths: ['Story/1.md', 'Story/2.md'] };
        const scopeKey = buildTimelineAuditAiScopeKey(plugin, aiScope);
        const promise = service.start(scopeKey, { aiScope, aiScopeLabel: '2 scenes that need a look' });
        // The caller's list changing afterwards does not change the scan.
        aiScope.paths?.push('Story/3.md');

        expect(service.getState(scopeKey).status).toBe('running');
        await promise;

        expect(runner.mock.calls[0][1]).toEqual({
            runAiInference: true,
            aiScope: { mode: 'flagged', paths: ['Story/1.md', 'Story/2.md'] }
        });
        const state = service.getState(scopeKey);
        expect(state).toMatchObject({
            status: 'completed',
            progressCurrent: 2,
            progressTotal: 5,
            currentSceneName: 'Scene Two',
            scopeMode: 'flagged',
            scopeLabel: '2 scenes that need a look',
            requestedSceneCount: 5,
            checkedSceneCount: 4,
            suggestionCount: 2,
            failedSceneCount: 1,
            contextKey: buildTimelineAuditAiContextKey(plugin)
        });
        expect(state.scope?.paths).toEqual(['Story/1.md', 'Story/2.md']);
        expect(state.result).toBe(result);
        expect(dispatched.some((entry) => entry.status === 'running')).toBe(true);
        expect(dispatched.some((entry) => entry.status === 'completed')).toBe(true);
    });

    it('keys a scan to its book and to the exact scenes it read', () => {
        const { plugin } = makePlugin();
        const wholeBook = buildTimelineAuditAiScopeKey(plugin, { mode: 'manuscript' });
        const flagged = buildTimelineAuditAiScopeKey(plugin, { mode: 'flagged', paths: ['Story/4.md', 'Story/2.md'] });
        const sameScenes = buildTimelineAuditAiScopeKey(plugin, { mode: 'flagged', paths: ['Story/2.md', 'Story/4.md'] });
        const fewerScenes = buildTimelineAuditAiScopeKey(plugin, { mode: 'flagged', paths: ['Story/2.md'] });

        expect(buildTimelineAuditAiScopeKey(plugin)).toBe(wholeBook);
        expect(flagged).not.toBe(wholeBook);
        expect(sameScenes).toBe(flagged);
        expect(fewerScenes).not.toBe(flagged);
        expect(buildTimelineAuditAiScopeKey(makePlugin('book-2').plugin, { mode: 'manuscript' })).not.toBe(wholeBook);
        expect(buildTimelineAuditAiContextKey(makePlugin('book-2').plugin)).not.toBe(buildTimelineAuditAiContextKey(plugin));
    });

    it('shows a scan’s state only under its own key', async () => {
        const { plugin } = makePlugin();
        const service = new TimelineAuditAiService(plugin, async () => makeAiResult());
        const scopeKey = buildTimelineAuditAiScopeKey(plugin);
        const otherKey = buildTimelineAuditAiScopeKey(plugin, { mode: 'flagged', paths: ['Story/1.md'] });

        await service.start(scopeKey, WHOLE_BOOK);

        expect(service.getState(scopeKey).status).toBe('completed');
        expect(service.getState(otherKey).status).toBe('not_started');
        expect(service.getState(otherKey).result).toBeNull();
        expect(service.getLatestState().scopeKey).toBe(scopeKey);
    });

    it('tracks the sending scan and lets the panel stop it without cancelling its replacement', async () => {
        const { plugin } = makePlugin();
        const activity = plugin.aiActivity;
        const finish: Array<(result: TimelineAuditResult) => void> = [];
        const runner = vi.fn<TimelineAuditAiRunner>((_, _config, callbacks) => {
            callbacks?.onAiQueue?.(5);
            callbacks?.onAiProgress?.(2, 5, 'The crossing');
            return new Promise(resolve => finish.push(resolve));
        });
        const service = new TimelineAuditAiService(plugin, runner);
        const key = buildTimelineAuditAiScopeKey(plugin);
        const first = service.start(key, WHOLE_BOOK);
        const [job] = activity.running();
        expect(job).toMatchObject({ name: 'Date audit', current: 2, total: 5, canStop: true });
        expect(runner.mock.calls[0][2]?.activityJobId).toBe(job.id);
        const sent = activity.noteCallSent('TimelineAuditAI', job.id);
        activity.requestStop(job.id);
        expect(runner.mock.calls[0][2]?.abortSignal?.aborted).toBe(true);
        expect(activity.last()?.outcome).toBe('stopped');
        const next = service.start(key, WHOLE_BOOK);
        activity.noteCallFinished(sent, { kind: 'priced', costUSD: 0.02 });
        expect(activity.last()?.spend.pricedCalls).toBe(1);
        expect(activity.today().pricedCalls).toBe(1);
        finish[0](makeAiResult());
        await first;
        expect(activity.running()).toHaveLength(1);
        expect(activity.running()[0].spend.pricedCalls).toBe(0);
        const stopped = makeAiResult();
        stopped.aiRunSummary!.stopReason = 'spend_cap';
        finish[1](stopped);
        await next;
        expect(activity.running()).toEqual([]);
        expect(activity.unseen()).toMatchObject({ outcome: 'stoppedItself', reason: 'spend_cap' });
        expect(service.getState(key).message).toContain('spending limit');
        expect(service.getState(key).result).toBe(stopped);
    });

    it('runs one scan at a time', async () => {
        const { plugin } = makePlugin();
        let finishFirst: ((result: TimelineAuditResult) => void) | undefined;
        const runner = vi.fn<TimelineAuditAiRunner>(() => new Promise<TimelineAuditResult>((resolve) => {
            finishFirst = resolve;
        }));
        const service = new TimelineAuditAiService(plugin, runner);
        const firstScope: TimelineAuditAiScope = { mode: 'flagged', paths: ['Story/1.md'] };
        const secondScope: TimelineAuditAiScope = { mode: 'flagged', paths: ['Story/2.md'] };
        const firstKey = buildTimelineAuditAiScopeKey(plugin, firstScope);
        const secondKey = buildTimelineAuditAiScopeKey(plugin, secondScope);

        const firstRun = service.start(firstKey, { aiScope: firstScope, aiScopeLabel: 'Scene 1' });
        await service.start(secondKey, { aiScope: secondScope, aiScopeLabel: 'Scene 2' });

        expect(runner).toHaveBeenCalledTimes(1);
        expect(service.getState(firstKey).status).toBe('running');
        expect(service.getState(secondKey).status).toBe('not_started');

        finishFirst?.(makeAiResult());
        await firstRun;
    });

    it('drops a finished scan when asked, and leaves a running one alone', async () => {
        const { plugin } = makePlugin();
        const finish: Array<(result: TimelineAuditResult) => void> = [];
        const service = new TimelineAuditAiService(plugin, () => new Promise(resolve => finish.push(resolve)));
        const scopeKey = buildTimelineAuditAiScopeKey(plugin);

        const run = service.start(scopeKey, WHOLE_BOOK);
        service.invalidate(scopeKey);
        expect(service.getState(scopeKey).status).toBe('running');

        finish[0](makeAiResult());
        await run;
        expect(service.getState(scopeKey).status).toBe('completed');

        service.invalidate(scopeKey);
        expect(service.getState(scopeKey).status).toBe('not_started');
    });

    it('drops a book’s finished scan when another tool changes its dates, and only that book’s', async () => {
        const { plugin } = makePlugin();
        const service = new TimelineAuditAiService(plugin, async () => makeAiResult());
        const scopeKey = buildTimelineAuditAiScopeKey(plugin, { mode: 'flagged', paths: ['Story/1.md'] });
        await service.start(scopeKey, { aiScope: { mode: 'flagged', paths: ['Story/1.md'] }, aiScopeLabel: 'Scene 1' });

        service.invalidateBook(buildTimelineAuditAiContextKey(makePlugin('book-2').plugin));
        expect(service.getState(scopeKey).status).toBe('completed');

        service.invalidateBook(buildTimelineAuditAiContextKey(plugin));
        expect(service.getState(scopeKey).status).toBe('not_started');
    });

    it('records why a scan failed', async () => {
        const { plugin } = makePlugin();
        const scopeKey = buildTimelineAuditAiScopeKey(plugin);

        const failing = new TimelineAuditAiService(plugin, async () => { throw new Error('No model is set.'); });
        await failing.start(scopeKey, WHOLE_BOOK);
        expect(failing.getState(scopeKey)).toMatchObject({ status: 'failed', error: 'No model is set.', result: null });

        // A result with no scan summary means the scan did not run.
        const empty = new TimelineAuditAiService(plugin, async () => ({ ...makeAiResult(), aiRunSummary: undefined }));
        await empty.start(scopeKey, WHOLE_BOOK);
        expect(empty.getState(scopeKey).status).toBe('failed');
    });

    it('stops a running scan, keeps nothing from it, and lets a new one start cleanly', async () => {
        const { plugin } = makePlugin();
        const signals: AbortSignal[] = [];
        const finish: Array<(result: TimelineAuditResult) => void> = [];
        const callbacksSeen: Array<Parameters<TimelineAuditAiRunner>[2]> = [];
        const runner: TimelineAuditAiRunner = (_plugin, _config, callbacks) => {
            if (callbacks?.abortSignal) signals.push(callbacks.abortSignal);
            callbacksSeen.push(callbacks);
            return new Promise(resolve => finish.push(resolve));
        };
        const service = new TimelineAuditAiService(plugin, runner);
        const scopeKey = buildTimelineAuditAiScopeKey(plugin);

        const first = service.start(scopeKey, WHOLE_BOOK);
        expect(service.getState(scopeKey).status).toBe('running');

        service.cancel(scopeKey);
        expect(signals[0].aborted).toBe(true);
        expect(service.getState(scopeKey).status).toBe('not_started');

        // A second scan starts while the stopped one is still unwinding.
        const second = service.start(scopeKey, WHOLE_BOOK);
        expect(service.getState(scopeKey).status).toBe('running');

        // The stopped run reports late and then returns: none of it lands.
        callbacksSeen[0]?.onAiProgress?.(9, 9, 'Stale scene');
        finish[0](makeAiResult());
        await first;
        expect(service.getState(scopeKey).status).toBe('running');
        expect(service.getState(scopeKey).currentSceneName).toBeNull();
        expect(signals[1].aborted).toBe(false);

        finish[1](makeAiResult());
        await second;
        expect(service.getState(scopeKey).status).toBe('completed');
    });
});
