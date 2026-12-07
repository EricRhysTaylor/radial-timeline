import { describe, expect, it, vi } from 'vitest';
import { InquiryView } from './InquiryView';
import type { InquiryResult } from './types';
import type { InquiryRunProgressEvent, InquiryRunTrace } from './runner/types';
import type { InquiryTimingHistory } from '../types/settings';
import { DisposableRegistry } from '../core/disposable';
import { FIRST_RUN_PASS_MS } from './services/inquiryTimingPrediction';
import { PROGRESS_AT_ESTIMATE, PROGRESS_CEILING } from '../utils/simulatedProgress';

type TimingView = {
    recordInquiryTimingSample(result: Partial<InquiryResult>, trace?: Partial<InquiryRunTrace>): Promise<void>;
    predictNextRunDuration(): { durationMs: number; source: string };
    getRunningBackboneProgressRatio(elapsedMs: number): number;
    buildRunningStatusNote(questionText: string): string;
    currentRunProgress: InquiryRunProgressEvent | null;
    currentRunEstimatedMaxMs: number;
};

const engine = { provider: 'ollama', modelId: 'qwen3-4b' };
const onQwen = { aiProvider: 'ollama', aiModelRequested: 'qwen3-4b' } as const;

function timingView(saveSettings = vi.fn().mockResolvedValue(undefined), expectedPassCount = 1) {
    const settings: { inquiryTimingHistory?: InquiryTimingHistory } = {};
    const current = { ...engine };
    // SAFE: exercise real timing and progress methods without the Obsidian/SVG shell.
    const view = Object.assign(Object.create(InquiryView.prototype), {
        plugin: { settings, saveSettings },
        settingsAccessor: { getTimingHistory: () => settings.inquiryTimingHistory },
        buildReadinessUiState: () => ({ expectedPassCount }),
        getResolvedEngine: () => current,
        describeRunEvidenceMode: () => 'full scenes',
        currentRunEstimatedMaxMs: 100_000,
        currentRunProgress: null
    }) as TimingView;
    return { view, settings, saveSettings, engine: current };
}

describe('Inquiry timing observation lifecycle', () => {
    it('replaces history on every answered question, regardless of provider or model', async () => {
        const { view, settings, saveSettings } = timingView();
        // SAFE: older vaults hold obsolete keyed, input-scaled entries.
        settings.inquiryTimingHistory = { 'anthropic::claude-sonnet-4-6::full': { lastDurationMs: 74_719 } } as unknown as InquiryTimingHistory;
        for (const [aiProvider, aiModelRequested, roundTripMs] of [
            ['anthropic', 'first', 68_075], ['openai', 'second', 45_370]
        ] as const) {
            await view.recordInquiryTimingSample({ aiStatus: 'success', aiProvider, aiModelRequested, roundTripMs }, {});
            expect(Object.keys(settings.inquiryTimingHistory!)).toEqual(['latest']);
            expect(settings.inquiryTimingHistory?.latest).toMatchObject({ schemaVersion: 3, passDurationMs: roundTripMs, modelKey: `${aiProvider}::${aiModelRequested}` });
        }
        expect(saveSettings).toHaveBeenCalledTimes(2);
    });

    it('records the time of one pass for multi-pass questions', async () => {
        const { view, settings } = timingView();
        await view.recordInquiryTimingSample({ ...onQwen, aiStatus: 'success', roundTripMs: 180_000 }, { executionPassCount: 3 });
        expect(settings.inquiryTimingHistory?.latest?.passDurationMs).toBe(60_000);
    });

    it('records recovered answers but keeps the observation through failed and simulated runs', async () => {
        const { view, settings, saveSettings } = timingView();
        await view.recordInquiryTimingSample({ ...onQwen, aiStatus: 'degraded', roundTripMs: 84_930 }, {});
        const previous = settings.inquiryTimingHistory;
        await view.recordInquiryTimingSample({ aiStatus: 'rejected', roundTripMs: 500 }, {});
        await view.recordInquiryTimingSample({ aiStatus: 'timeout', roundTripMs: 500 }, {});
        await view.recordInquiryTimingSample({ aiStatus: 'success', aiReason: 'simulated', roundTripMs: 500 }, {});
        await view.recordInquiryTimingSample({ aiStatus: 'success', aiReason: 'stub', roundTripMs: 500 }, {});
        await view.recordInquiryTimingSample({ aiStatus: 'success' }, {});
        // A time that names no model could never be used, so it doesn't replace one that can.
        await view.recordInquiryTimingSample({ aiStatus: 'success', roundTripMs: 500 }, {});
        expect(settings.inquiryTimingHistory).toBe(previous);
        expect(previous?.latest?.passDurationMs).toBe(84_930);
        expect(saveSettings).toHaveBeenCalledTimes(1);
    });

    it('handles persistence failures without rejecting a completed answer', async () => {
        const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { view, settings } = timingView(vi.fn().mockRejectedValue(new Error('disk unavailable')));
            await expect(view.recordInquiryTimingSample({ ...onQwen, aiStatus: 'success', roundTripMs: 160_000 }, {})).resolves.toBeUndefined();
            expect(settings.inquiryTimingHistory?.latest?.passDurationMs).toBe(160_000);
            expect(warning).toHaveBeenCalled();
        } finally {
            warning.mockRestore();
        }
    });

    it('times the next question from the last one and the passes the corpus needs', async () => {
        const { view } = timingView(undefined, 2);
        expect(view.predictNextRunDuration()).toEqual({ durationMs: FIRST_RUN_PASS_MS * 2, source: 'first_run_default' });
        await view.recordInquiryTimingSample({ ...onQwen, aiStatus: 'success', roundTripMs: 45_370 }, {});
        expect(view.predictNextRunDuration()).toEqual({ durationMs: 90_740, source: 'latest_run' });
    });

    it('starts a question on another model from the first-run time, not the last model\'s', async () => {
        // A 2-second stand-in run followed by Qwen3-4B on llama.cpp showed
        // about 30 seconds while each Local pass took about 2 minutes.
        const { view, engine: current } = timingView();
        await view.recordInquiryTimingSample({ aiStatus: 'success', aiProvider: 'ollama', aiModelRequested: 'stand-in', roundTripMs: 2_000 }, {});
        expect(view.predictNextRunDuration()).toEqual({ durationMs: FIRST_RUN_PASS_MS, source: 'first_run_default' });
        current.modelId = 'stand-in';
        expect(view.predictNextRunDuration()).toEqual({ durationMs: 4_000, source: 'latest_run' });
    });

    it('updates the running note when the estimate changes during a run', () => {
        const { view } = timingView();
        view.currentRunEstimatedMaxMs = 30_000;
        const before = view.buildRunningStatusNote('What drives the plot?');
        // After the first pass, reconcileRunningEstimate raises the estimate.
        view.currentRunEstimatedMaxMs = 240_000;
        const after = view.buildRunningStatusNote('What drives the plot?');
        expect(after).not.toBe(before);
    });

    it('keeps the bar short of full until the response arrives', () => {
        const { view } = timingView();
        expect(view.getRunningBackboneProgressRatio(50_000)).toBeCloseTo(PROGRESS_AT_ESTIMATE / 2, 6);
        expect(view.getRunningBackboneProgressRatio(100_000)).toBeCloseTo(PROGRESS_AT_ESTIMATE, 6);
        expect(view.getRunningBackboneProgressRatio(300_000)).toBeLessThan(PROGRESS_CEILING);
        view.currentRunProgress = { phase: 'finalizing', currentPass: 1, totalPasses: 1 };
        expect(view.getRunningBackboneProgressRatio(50_000)).toBe(1);
    });

    it('jumps ahead to completed passes when a multi-pass run outpaces its budget', () => {
        const { view } = timingView();
        view.currentRunProgress = { phase: 'chunk', currentPass: 3, totalPasses: 4 };
        expect(view.getRunningBackboneProgressRatio(1_000)).toBe(0.5);
    });

    it('releases minimap animations when closing the view without cancelling the background run', async () => {
        const minimap = { stopRunningAnimations: vi.fn(), cancelFadeOut: vi.fn() };
        // SAFE: real close/cleanup registration; no workspace or rendered SVG required.
        const view = Object.assign(Object.create(InquiryView.prototype), {
            state: { isRunning: true },
            viewDisposables: new DisposableRegistry(),
            sessionStore: { flush: vi.fn().mockResolvedValue(undefined) },
            minimap,
            contentEl: { empty: vi.fn() }
        }) as { registerViewTimerCleanups(): void; onClose(): Promise<void>; state: { isRunning: boolean } };
        view.registerViewTimerCleanups();
        await view.onClose();
        expect(minimap.stopRunningAnimations).toHaveBeenCalledOnce();
        expect(minimap.cancelFadeOut).toHaveBeenCalledOnce();
        expect(view.state.isRunning).toBe(true);
    });
});
