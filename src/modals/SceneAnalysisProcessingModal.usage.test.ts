import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { SceneAnalysisProcessingModal } from './SceneAnalysisProcessingModal';
import type { PulseUsageReport } from '../sceneAnalysis/usage';
import { AiActivity } from '../ai/activity/aiActivity';

/** Minimal Obsidian element surface for rendering the real completion section. */
class Element {
    children: Element[] = [];
    parentElement: Element | null = null;
    constructor(public text = '', public cls = '', public tag = 'div') {}
    createDiv(options: { cls?: string; text?: string }) { return this.createEl('div', options); }
    createEl(tag: string, options: { cls?: string; text?: string } = {}) {
        const child = new Element(options.text, options.cls, tag);
        child.parentElement = this;
        this.children.push(child);
        return child;
    }
    querySelectorAll(selector: string): Element[] {
        return this.children.flatMap(child => [
            ...(child.cls.split(' ').includes(selector.slice(1)) ? [child] : []),
            ...child.querySelectorAll(selector)
        ]);
    }
    remove() {
        if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this);
    }
    insertBefore(child: Element, anchor: Element) {
        child.remove();
        child.parentElement = this;
        this.children.splice(this.children.indexOf(anchor), 0, child);
    }
    allText(): string { return [this.text, ...this.children.map(child => child.allText())].join('\n'); }
}
const known: PulseUsageReport = {
    provider: 'anthropic', model: 'claude-opus-5-5', costUSD: 0.077, partial: false,
    cache: 'hit', cacheDetail: 'HIT — 500 input tokens reused'
};
function setup(subplot?: string, task: 'pulse' | 'synopsis' = 'pulse') {
    const plugin = { settings: {} } as unknown as RadialTimelinePlugin;
    const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 2, vi.fn(), false, subplot, false, task);
    const root = new Element();
    const prompt = root.createEl('details', { text: 'AI prompt' });
    const promptPre = prompt.createEl('pre', { text: 'Final prompt' });
    modal.contentEl = root as unknown as HTMLElement;
    const renderable = modal as unknown as { renderPulseUsage(): void; aiAdvancedDetailsEl: HTMLElement; aiAdvancedPreEl: HTMLElement };
    renderable.aiAdvancedDetailsEl = prompt as unknown as HTMLElement;
    renderable.aiAdvancedPreEl = promptPre as unknown as HTMLElement;
    return { modal, root, prompt, promptPre, render: () => renderable.renderPulseUsage() };
}
describe.each([undefined, 'Romance'])('Pulse completion usage renderer (subplot=%s)', subplot => {
    it('keeps only the batch total in view and puts cache and per-scene data inside AI prompt & context', () => {
        const { modal, root, prompt, promptPre, render } = setup(subplot);
        modal.recordPulseUsage('32 Darcy Calls', known);
        modal.recordPulseUsage('33 Fitzwilliam', { ...known, provider: 'openai', model: 'another-model', costUSD: 0.081 });
        render(); render();
        expect(root.querySelectorAll('.ert-pulse-summary-tip')).toHaveLength(1);
        expect(root.querySelectorAll('.ert-pulse-usage-detail')).toHaveLength(1);
        const headline = root.children[0];
        expect(headline.cls).toContain('ert-pulse-summary-tip');
        expect(headline.allText()).toContain('Batch usage cost: $0.158');
        expect(headline.allText()).not.toContain('hits');
        expect(root.children[1]).toBe(prompt);
        const detail = prompt.children[0];
        expect(detail.cls).toContain('ert-pulse-usage-detail');
        expect(prompt.children[1]).toBe(promptPre);
        expect(detail.allText()).toContain('2 hits');
        expect(detail.allText()).toContain('AI requests in this batch: 2.');
        expect(detail.allText()).toContain('32 Darcy Calls · anthropic / claude-opus-5-5 · $0.077');
        expect(detail.allText()).toContain('33 Fitzwilliam · openai / another-model · $0.081');
        expect(detail.allText()).toContain('HIT — 500 input tokens reused');
    });
    it('shows a partial known subtotal and unavailable rows; a new modal has no previous batch usage', () => {
        const { modal, root, render } = setup(subplot);
        modal.recordPulseUsage('32', known);
        modal.recordPulseUsage('33', { ...known, costUSD: null, partial: true, cache: 'unavailable', cacheDetail: 'Unavailable' });
        render();
        expect(root.allText()).toContain('Known batch usage cost (partial): $0.077');
        expect(root.allText()).toContain('Incomplete cost data');
        expect(root.allText()).toContain('Resume starts a new batch');
        const next = setup(subplot);
        next.render();
        expect(next.root.querySelectorAll('.ert-pulse-usage')).toHaveLength(0);
    });
});
describe('Pulse completion note about logs', () => {
    function finished(state: { logs: number; stopped: boolean }) {
        const plugin = { settings: { logApiInteractions: true } } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
        const controller = new AbortController();
        if (state.stopped) controller.abort();
        const inner = modal as unknown as { logAttempts: number; abortController: AbortController; getLogNoteText(): string | null };
        inner.logAttempts = state.logs;
        inner.abortController = controller;
        return inner.getLogNoteText();
    }
    it('says nothing when the run was stopped on its only request', () => {
        expect(finished({ logs: 0, stopped: true })).toBeNull();
    });
    it('says no request went out when none did', () => {
        expect(finished({ logs: 0, stopped: false })).toContain('no AI request reached the server');
    });
    it('names the log folder when a stopped run saved logs', () => {
        expect(finished({ logs: 1, stopped: true })).toContain('Logs saved to');
    });
});
describe('Resume after a stopped run started from the mode choice', () => {
    /** A window whose run was started with `mode`, with its views stubbed out. */
    function stoppedRun(
        mode: 'unprocessed' | 'synopsis-missing', task: 'pulse' | 'synopsis',
        during?: (modal: SceneAnalysisProcessingModal) => void | Promise<void>
    ) {
        const run = vi.fn(async () => { await during?.(modal); });
        const activity = new AiActivity();
        const plugin = {
            settings: { synopsisTargetWords: 150, synopsisWeakThreshold: 60 },
            aiActivity: activity
        } as unknown as RadialTimelinePlugin;
        const modal: SceneAnalysisProcessingModal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 2, run, true, undefined, false, task);
        const inner = modal as unknown as {
            selectedMode: string; showProgressView(): void; showCompletionSummary(): void;
            startProcessing(isResuming?: boolean): Promise<void>;
        };
        inner.selectedMode = mode;
        inner.showProgressView = vi.fn();
        inner.showCompletionSummary = vi.fn();
        return { run, activity, resume: () => inner.startProcessing(true), start: () => inner.startProcessing() };
    }
    it('reruns the stopped run\'s own mode, as a resume', async () => {
        const { run, resume } = stoppedRun('unprocessed', 'pulse');
        await resume();
        expect(run).toHaveBeenCalledWith('unprocessed', undefined, undefined, true);
    });
    it('keeps a Summary run\'s word settings', async () => {
        const { run, resume } = stoppedRun('synopsis-missing', 'synopsis');
        await resume();
        expect(run).toHaveBeenCalledWith('synopsis-missing', 60, 150, true);
    });
    it('a run started with Start processing is not a resume', async () => {
        const { run, start } = stoppedRun('unprocessed', 'pulse');
        await start();
        expect(run).toHaveBeenCalledWith('unprocessed', undefined, undefined, false);
    });
    it('is on the AI activity record while it runs, by scene, and off it when it ends', async () => {
        const seen: Array<[string, number, number | null]> = [];
        const { activity, start } = stoppedRun('synopsis-missing', 'synopsis', (modal) => {
            modal.startSceneAnimation(200, 2, 12, 'Scene 3');
            seen.push(...activity.running().map((job): [string, number, number | null] => [job.name, job.current, job.total]));
            // The record counts this run's calls and no other feature's.
            activity.noteCallSent('SummaryRefresh', modal.activityJobId);
            activity.noteCallSent('PulseAnalysis', modal.activityJobId);
            expect(activity.running()[0].callsSent).toBe(1);
        });
        await start();
        expect(seen).toEqual([['Summary refresh', 3, 12]]);
        expect(activity.running()).toEqual([]);
        expect(activity.last()).toMatchObject({ name: 'Summary refresh', outcome: 'finished' });
    });
    it('a Pulse run is named Pulse, and a run that stopped itself keeps its reason', async () => {
        const reason = 'Stopped: the AI key was rejected. No more scenes were sent.';
        const { activity, start } = stoppedRun('unprocessed', 'pulse', (modal) => {
            expect(activity.running()[0].name).toBe('Pulse');
            modal.noteStoppedItself({ reason: 'auth', message: reason });
        });
        await start();
        expect(activity.last()).toMatchObject({ name: 'Pulse', outcome: 'stoppedItself', message: reason, reason: 'auth' });
        expect(activity.unseen()?.message).toBe(reason);
    });
    it('a run that throws ends on the record as failed', async () => {
        const { activity, start } = stoppedRun('unprocessed', 'pulse', () => { throw new Error('no network'); });
        await start();
        expect(activity.running()).toEqual([]);
        expect(activity.last()?.outcome).toBe('failed');
    });
});
it('does not add Pulse usage chrome to Summary refresh', () => {
    const { modal, root, render } = setup(undefined, 'synopsis');
    modal.recordPulseUsage('32', known);
    render();
    expect(root.querySelectorAll('.ert-pulse-usage')).toHaveLength(0);
});


describe('Scene progress across interrupted runs', () => {
    it('keeps the actual triplet active after a failed scene, even when the success count is behind', () => {
        const { modal } = setup();
        modal.setProcessingQueue([
            { id: 'a', label: '1' }, { id: 'b', label: '4' }, { id: 'c', label: '7' }
        ]);
        modal.markQueueStatus('a', 'error');
        modal.setTripletInfo('3', '4', '5', 'b');
        modal.startSceneAnimation(100, 0, 3, '4 The ball');
        expect(modal).toMatchObject({ queueActiveId: 'b', triplet: ['3', '4', '5'] });
        modal.markQueueStatus('b', 'success', 'B', 'Clarify the stakes.');
        expect(modal).toMatchObject({ queueActiveId: undefined, latestResult: { id: 'b' } });
        modal.setProcessingQueue([{ id: 'a', label: '1' }]);
        expect(modal).toMatchObject({ latestResult: undefined, triplet: undefined, queueStatus: new Map() });
    });

    it('leaves the bar at the saved fraction on a partial finish', () => {
        const { modal } = setup();
        const setCssProps = vi.fn();
        Object.assign(modal, {
            totalCount: 4, processedCount: 1, titleEl: { setText: vi.fn() },
            progressBarEl: { setCssProps, removeClass: vi.fn(), addClass: vi.fn() }
        });
        (modal as unknown as { showCompletionSummary(status: string): void }).showCompletionSummary('Stopped');
        expect(setCssProps).toHaveBeenLastCalledWith({ '--progress-width': '25%' });
    });
});
