import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { AiActivity } from '../ai/activity/aiActivity';
import { RuntimeProcessingModal, type RuntimeProcessResult } from './RuntimeProcessingModal';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('RuntimeProcessingModal progress chrome', () => {
    const sourcePath = resolve(process.cwd(), 'src/modals/RuntimeProcessingModal.ts');

    function getMethodSource(methodName: string, nextMethodName: string): string {
        const source = readFileSync(sourcePath, 'utf8');
        const start = source.indexOf(methodName);
        const end = source.indexOf(nextMethodName, start + methodName.length);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeGreaterThan(start);
        return source.slice(start, end);
    }

    it('only renders the AI prompt/context details panel for AI estimation runs', () => {
        const showProgressView = getMethodSource('private showProgressView', 'public updateProgress');
        const modeGate = showProgressView.indexOf("if (this.selectedMode === 'ai') {");
        const aiDetails = showProgressView.indexOf("createEl('details', { cls: 'ert-ai-advanced-details' })");

        expect(modeGate).toBeGreaterThanOrEqual(0);
        expect(aiDetails).toBeGreaterThan(modeGate);
    });

    it('clears any stale AI context before starting a new runtime estimation run', () => {
        const startProcessing = getMethodSource('private async startProcessing', 'private showProgressView');

        expect(startProcessing).toContain('this.aiAdvancedContext = null;');
        expect(startProcessing.indexOf('this.aiAdvancedContext = null;')).toBeLessThan(startProcessing.indexOf('this.showProgressView();'));
    });

    it('includes Todo scenes in the default status filter', () => {
        const source = readFileSync(sourcePath, 'utf8');
        expect(source).toMatch(/statusFilters: RuntimeStatusFilters = \{\s*includeTodo: true,\s*includeWorking: true,\s*includeComplete: true\s*\}/);
    });
});

describe('Runtime AI on the AI activity record', () => {
    /** A window with its views stubbed out, running `during` as its work. */
    function runtimeRun(mode: 'ai' | 'local', during: (modal: RuntimeProcessingModal) => Promise<RuntimeProcessResult | void>) {
        const activity = new AiActivity();
        const plugin = { aiActivity: activity } as unknown as RadialTimelinePlugin; // SAFE: the window reads only the record here
        const modal: RuntimeProcessingModal = new RuntimeProcessingModal({} as App, plugin, async () => 12, () => during(modal));
        const inner = modal as unknown as { // SAFE: reach the private run method and stub the views
            selectedMode: string; showProgressView(): void; showCompletionSummary(): void; startProcessing(): Promise<void>;
        };
        inner.selectedMode = mode;
        inner.showProgressView = vi.fn();
        inner.showCompletionSummary = vi.fn();
        return { activity, start: () => inner.startProcessing() };
    }

    it('shows the scene being sent out of the total, and leaves the record when it finishes', async () => {
        const seen: Array<[string, number, number | null, boolean, boolean]> = [];
        const { activity, start } = runtimeRun('ai', async (modal) => {
            modal.setTotalCount(12);
            modal.startScene(3);
            seen.push(...activity.running().map((job): [string, number, number | null, boolean, boolean] =>
                [job.name, job.current, job.total, job.canStop, job.canOpenWindow]));
        });
        await start();
        expect(seen).toEqual([['Runtime AI', 3, 12, true, true]]);
        expect(activity.running()).toEqual([]);
        expect(activity.last()).toMatchObject({ name: 'Runtime AI', outcome: 'finished' });
    });

    it('Stop from the panel stops the run: the window says aborted and the record says stopped', async () => {
        let aborted = false;
        const { activity, start } = runtimeRun('ai', async (modal) => {
            modal.setTotalCount(12);
            modal.startScene(3);
            activity.requestStop(activity.running()[0].id);
            expect(activity.running()[0].stopping).toBe(true);
            aborted = modal.isAborted();
        });
        await start();
        expect(aborted).toBe(true);
        expect(activity.last()?.outcome).toBe('stopped');
        expect(activity.unseen()).toBeNull();
    });

    it('a run that stopped itself keeps its reason on the record', async () => {
        const reason = 'Stopped: the AI key was rejected. No more scenes were sent.';
        const { activity, start } = runtimeRun('ai', async (modal) => {
            modal.setTotalCount(12);
            return { message: reason, stoppedItself: reason };
        });
        await start();
        expect(activity.unseen()).toMatchObject({ name: 'Runtime AI', outcome: 'stoppedItself', message: reason });
    });

    it('a run that throws ends as failed', async () => {
        const { activity, start } = runtimeRun('ai', async (modal) => {
            modal.setTotalCount(12);
            throw new Error('no network');
        });
        await start();
        expect(activity.running()).toEqual([]);
        expect(activity.last()?.outcome).toBe('failed');
    });

    it('a local estimate sends nothing to an AI and never shows', async () => {
        let during = -1;
        const { activity, start } = runtimeRun('local', async (modal) => {
            modal.setTotalCount(12);
            modal.startScene(3);
            during = activity.running().length;
        });
        await start();
        expect(during).toBe(0);
        expect(activity.last()).toBeNull();
    });
});
