import { describe, expect, it, vi } from 'vitest';
import { InquiryView } from './InquiryView';
import { AiActivity } from '../ai/activity/aiActivity';

/**
 * Stop during an Omnibus run. An author clicks Stop run while a question's
 * request is open: the request is closed (shouldAbort), nothing is saved for
 * that question, earlier answers stay saved, and a resume asks the rest.
 */

const QUESTIONS = [
    { id: 'setup-1', zone: 'setup', label: 'Opening promise' },
    { id: 'pressure-1', zone: 'pressure', label: 'Midpoint turn' },
    { id: 'payoff-1', zone: 'payoff', label: 'Ending payoff' }
];

const answer = (questionId: string) => ({ questionId, aiStatus: 'success', findings: [] });
const cancelled = (questionId: string) => ({ questionId, aiStatus: 'rejected', findings: [{ kind: 'error' }] });

function omnibusModal() {
    let stop = false;
    return {
        requestStop: () => { stop = true; },
        isAbortRequested: () => stop,
        updateProgress: vi.fn(),
        setAiAdvancedContext: vi.fn(),
        notePassResult: vi.fn(),
        noteRunningCost: vi.fn(),
        noteQuestionCompleted: vi.fn(),
        showResult: vi.fn(),
        showStopping: vi.fn()
    };
}

function omnibusView(modal: ReturnType<typeof omnibusModal>, runner: Record<string, unknown>) {
    const persistOmnibusResult = vi.fn(async (options: { question: { id: string }; result: unknown }) => ({
        briefPath: `Briefs/${options.question.id}.md`, session: { key: options.question.id }, normalized: options.result
    }));
    const saveOmnibusProgress = vi.fn();
    const clearOmnibusProgress = vi.fn();
    const activity = new AiActivity();
    const view = Object.assign(Object.create(InquiryView.prototype), {
        plugin: { settings: { aiSettings: { provider: 'anthropic' } }, aiActivity: activity },
        settingsAccessor: { getOmnibusProgress: () => null },
        state: { scope: 'book', mode: 'flow', activeBookId: 'book-1', isRunning: false },
        activeOmnibusModal: modal,
        omnibusAbortRequested: false,
        omnibusRunActive: true,
        runner,
        getScopeLabel: () => 'Pride and Prejudice',
        getScopeKey: () => 'book-1',
        getActiveTargetSceneIds: () => [],
        getSelectionMode: () => 'discover',
        beginRunTiming: vi.fn(),
        predictNextRunDuration: () => ({ durationMs: 60_000 }),
        setApiStatus: vi.fn(),
        refreshUI: vi.fn(),
        buildCorpusManifest: () => ({ entries: [{ class: 'scene', sceneId: 'scn-1', path: 'Book/1 Scene.md' }], fingerprint: 'fp', cacheReuseFingerprint: 'fp' }),
        isContextRequiredForQuestions: () => false,
        resolveQuestionPromptForRun: (question: { label: string }) => question.label,
        resolveQuestionPromptFormForRun: () => 'standard',
        getEvidenceRules: () => ({}),
        areInquiryProviderCitationsEnabled: () => false,
        getEffectiveReuseAdvancedContext: () => null,
        buildErrorFallback: (question: { id: string }) => cancelled(question.id),
        buildFallbackTrace: async () => ({ notes: [] }),
        cloneTrace: (trace: unknown) => trace,
        persistOmnibusResult,
        saveOmnibusIndexNote: async () => 'Briefs/Index.md',
        getOmnibusQuestions: () => QUESTIONS,
        clearOmnibusProgress,
        saveOmnibusProgress,
        buildCorpusSettingsFingerprint: () => 'settings-fp',
        finishOmnibusRun: vi.fn()
    }) as { // SAFE: real Omnibus run methods with only their data, provider and file seams supplied; no SVG shell in Node.
        runOmnibusSequential(questions: unknown[], choice: unknown, createIndex: boolean, total?: number): Promise<void>;
        runOmnibusCombined(questions: unknown[], choice: unknown, createIndex: boolean, total?: number): Promise<void>;
        handleRunningPreviewCancelClick(): Promise<void>;
        omnibusAbortRequested: boolean;
        state: { isRunning: boolean };
        promptCancelInquiryRun: unknown;
        notifyInteraction: unknown;
    };
    return { view, activity, persistOmnibusResult, saveOmnibusProgress, clearOmnibusProgress };
}

const CHOICE = { provider: 'anthropic', modelId: 'claude-opus-5-5', modelLabel: 'Claude Opus 5.5', useOmnibus: false };

describe('Stopping an Omnibus run', () => {
    it.each([
        [{ aiStatus: 'auth' }, 'auth', 1],
        [{ aiStatus: 'rejected', aiReason: 'quota_exceeded' }, 'quota_exceeded', 1],
        [{ aiStatus: 'rejected', aiReason: 'spend_cap' }, 'spend_cap', 1],
        [{ aiStatus: 'timeout' }, 'repeated_failures', 3]
    ] as const)('stops sequential questions on %j and keeps failed questions resumable', async (failure, reason, attempts) => {
        const modal = omnibusModal();
        const runWithTrace = vi.fn(async (input: { questionId: string }) => ({
            result: { ...cancelled(input.questionId), ...failure }, trace: { notes: [] }
        }));
        const { view, activity, saveOmnibusProgress } = omnibusView(modal, { runWithTrace });
        const questions = [...QUESTIONS, { id: 'extra', label: 'Later', zone: 'setup' }];
        await view.runOmnibusSequential(questions, CHOICE, false, questions.length);
        expect(runWithTrace).toHaveBeenCalledTimes(attempts);
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: [] }));
        expect(modal.noteQuestionCompleted).not.toHaveBeenCalled();
        expect(activity.unseen()).toMatchObject({ outcome: 'stoppedItself', reason });
    });

    it('counts a combined refusal once and leaves all questions resumable', async () => {
        const modal = omnibusModal();
        const runOmnibusWithTrace = vi.fn(async () => ({
            results: QUESTIONS.map(q => ({ ...cancelled(q.id), aiReason: 'spend_cap' })), trace: { notes: [] }
        }));
        const { view, activity, saveOmnibusProgress } = omnibusView(modal, { runOmnibusWithTrace });
        await view.runOmnibusCombined(QUESTIONS, { ...CHOICE, useOmnibus: true }, false);
        expect(runOmnibusWithTrace).toHaveBeenCalledOnce();
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: [] }));
        expect(activity.unseen()).toMatchObject({ outcome: 'stoppedItself', reason: 'spend_cap' });
    });

    it('resets the failure streak after a good answer and only resumes unanswered questions', async () => {
        const modal = omnibusModal();
        const questions = Array.from({ length: 7 }, (_, index) => ({ ...QUESTIONS[0], id: String(index) }));
        const runWithTrace = vi.fn(async ({ questionId }: { questionId: string }) => ({
            result: questionId === '2' ? answer(questionId) : cancelled(questionId), trace: { notes: [] }
        }));
        const { view, activity, saveOmnibusProgress } = omnibusView(modal, { runWithTrace });
        await view.runOmnibusSequential(questions, CHOICE, false);
        expect(runWithTrace).toHaveBeenCalledTimes(6);
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: ['2'] }));
        expect(activity.unseen()?.reason).toBe('repeated_failures');
    });

    it('keeps all combined questions resumable after declining extra calls and charges the cut-off once', async () => {
        const modal = omnibusModal();
        const runOmnibusWithTrace = vi.fn(async (_input: unknown, options: { confirmChunkedRun(details: { passCount: number }): Promise<boolean> }) => {
            expect(await options.confirmChunkedRun({ passCount: 3 })).toBe(false);
            return { results: QUESTIONS.map(q => cancelled(q.id)), trace: { notes: [], usage: { inputTokens: 100, outputTokens: 12 } } };
        });
        const { view, persistOmnibusResult, saveOmnibusProgress, clearOmnibusProgress } = omnibusView(modal, { runOmnibusWithTrace });
        Object.assign(view, { confirmChunkedRun: vi.fn().mockResolvedValue(false) });
        await view.runOmnibusCombined(QUESTIONS, { ...CHOICE, provider: 'google', useOmnibus: true }, true);
        expect(modal.noteRunningCost).toHaveBeenCalledTimes(1);
        expect(persistOmnibusResult).not.toHaveBeenCalled();
        expect(clearOmnibusProgress).not.toHaveBeenCalled();
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: [] }));
    });

    it('stops after a declined split and leaves the cut-off question resumable', async () => {
        const modal = omnibusModal();
        const runWithTrace = vi.fn(async (input: { questionId: string }, options: {
            confirmChunkedRun(details: { passCount: number }): Promise<boolean>;
        }) => {
            const declined = input.questionId === 'pressure-1' && !await options.confirmChunkedRun({ passCount: 3 });
            return { result: declined ? cancelled(input.questionId) : answer(input.questionId),
                trace: { notes: [], usage: { inputTokens: 100, outputTokens: 12 } } };
        });
        const { view, persistOmnibusResult, saveOmnibusProgress } = omnibusView(modal, { runWithTrace });
        Object.assign(view, { confirmChunkedRun: vi.fn().mockResolvedValue(false) });
        await view.runOmnibusSequential(QUESTIONS, CHOICE, true, 3);
        expect(runWithTrace).toHaveBeenCalledTimes(2);
        expect(modal.noteRunningCost).toHaveBeenCalledTimes(2);
        expect(persistOmnibusResult).toHaveBeenCalledTimes(1);
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: ['setup-1'] }));
        expect(modal.showResult).toHaveBeenCalledWith(1, 3, true, undefined);
    });

    it('closes the open request and saves nothing for the question it was asking', async () => {
        const modal = omnibusModal();
        const seenShouldAbort: Array<() => boolean> = [];
        const runWithTrace = vi.fn(async (input: { questionId: string }, options?: { shouldAbort?: () => boolean }) => {
            if (options?.shouldAbort) seenShouldAbort.push(options.shouldAbort);
            if (input.questionId === 'pressure-1') {
                // The author clicks Stop run while question 2 is out; the
                // request is closed and comes back without an answer.
                modal.requestStop();
                return { result: cancelled(input.questionId), trace: { notes: [] } };
            }
            return { result: answer(input.questionId), trace: { notes: [], usage: { inputTokens: 170_000, outputTokens: 900, cacheCreationInputTokens: 169_000 } } };
        });
        const { view, persistOmnibusResult, saveOmnibusProgress, clearOmnibusProgress } = omnibusView(modal, { runWithTrace });

        await view.runOmnibusSequential(QUESTIONS, CHOICE, true, 3);

        expect(runWithTrace).toHaveBeenCalledTimes(2);
        expect(seenShouldAbort).toHaveLength(2);
        expect(seenShouldAbort[1]()).toBe(true);
        expect(persistOmnibusResult).toHaveBeenCalledTimes(1);
        expect(persistOmnibusResult.mock.calls[0][0].question.id).toBe('setup-1');
        expect(clearOmnibusProgress).not.toHaveBeenCalled();
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: ['setup-1'] }));
        expect(modal.showResult).toHaveBeenCalledWith(1, 3, true, undefined);
    });

    it('saves an answer that arrived whole just before Stop, then asks nothing more', async () => {
        const modal = omnibusModal();
        const runWithTrace = vi.fn(async (input: { questionId: string }) => {
            modal.requestStop();
            return { result: answer(input.questionId), trace: { notes: [] } };
        });
        const { view, persistOmnibusResult } = omnibusView(modal, { runWithTrace });

        await view.runOmnibusSequential(QUESTIONS, CHOICE, false, 3);

        expect(runWithTrace).toHaveBeenCalledTimes(1);
        expect(persistOmnibusResult).toHaveBeenCalledTimes(1);
        expect(modal.showResult).toHaveBeenCalledWith(1, 3, true, undefined);
    });

    it('stops the combined Gemini request and saves none of its empty answers', async () => {
        const modal = omnibusModal();
        let shouldAbort: (() => boolean) | undefined;
        const runOmnibusWithTrace = vi.fn(async (_input: unknown, options?: { shouldAbort?: () => boolean }) => {
            shouldAbort = options?.shouldAbort;
            modal.requestStop();
            return { results: QUESTIONS.map(question => cancelled(question.id)), trace: { notes: [] } };
        });
        const { view, persistOmnibusResult, saveOmnibusProgress } = omnibusView(modal, { runOmnibusWithTrace });

        await view.runOmnibusCombined(QUESTIONS, { ...CHOICE, provider: 'google', useOmnibus: true }, true, 3);

        expect(runOmnibusWithTrace).toHaveBeenCalledTimes(1);
        expect(shouldAbort?.()).toBe(true);
        expect(persistOmnibusResult).not.toHaveBeenCalled();
        expect(saveOmnibusProgress).toHaveBeenCalledWith(expect.objectContaining({ completedQuestionIds: [] }));
        expect(modal.showResult).toHaveBeenCalledWith(0, 3, true);
    });

    it('lets the Inquiry view stop a run whose Omnibus window was closed', async () => {
        const modal = omnibusModal();
        const { view } = omnibusView(modal, {});
        view.state.isRunning = true;
        view.promptCancelInquiryRun = vi.fn(async () => true);
        view.notifyInteraction = vi.fn();

        await view.handleRunningPreviewCancelClick();

        expect(view.omnibusAbortRequested).toBe(true);
        expect(modal.showStopping).toHaveBeenCalled();
        expect(view.notifyInteraction).toHaveBeenCalledWith(expect.stringContaining('Stopping Omnibus'));
    });

    it('is on the AI activity record while it runs, says it is stopping once Stop is clicked, and ends as stopped', async () => {
        const modal = omnibusModal();
        const during: Array<[string, boolean, boolean, boolean]> = [];
        const record: { activity?: AiActivity } = {};
        const runWithTrace = vi.fn(async (input: { questionId: string }) => {
            during.push(...(record.activity?.running() ?? []).map((job): [string, boolean, boolean, boolean] =>
                [job.name, job.stopping, job.canStop, job.canOpenWindow]));
            modal.requestStop();
            return { result: cancelled(input.questionId), trace: { notes: [] } };
        });
        const { view, activity } = omnibusView(modal, { runWithTrace });
        record.activity = activity;

        await view.runOmnibusSequential(QUESTIONS, CHOICE, false, 3);

        // One job for the whole run, with Stop and Open window, and no count:
        // its passes start over with each question.
        expect(during).toEqual([['Inquiry', false, true, true]]);
        expect(activity.running().map(job => [job.stopping, job.total])).toEqual([[true, null]]);

        // The end of the run, as the real view does it.
        Object.assign(view, { updateBriefingButtonState: vi.fn(), refreshBriefingPanel: vi.fn() });
        const finish = (InquiryView.prototype as unknown as { // SAFE: the private end-of-run method, run on the same fixture
            finishOmnibusRun(this: unknown, session: null, result: null): void;
        }).finishOmnibusRun;
        finish.call(view, null, null);
        expect(view.state.isRunning).toBe(false);
        expect(activity.running()).toEqual([]);
        expect(activity.last()).toMatchObject({ name: 'Inquiry', outcome: 'stopped' });
    });

    it('a single question the author cancels leaves the record at once, as stopped', () => {
        const modal = omnibusModal();
        const { view, activity } = omnibusView(modal, {});
        const inner = view as unknown as { // SAFE: the private run switch and cancel, on the same fixture
            setRunning(running: boolean): void; requestActiveInquiryCancellation(): void; updateRunProgress(progress: unknown): void;
            activeInquiryRunToken: number; cancelledInquiryRunTokens: Set<number>; omnibusRunActive: boolean;
        };
        Object.assign(view, {
            omnibusRunActive: false, activeInquiryRunToken: 7, cancelledInquiryRunTokens: new Set<number>(),
            unlockPromptPreview: vi.fn(), notifyInteraction: vi.fn(),
            perfCounters: { progressUpdateCalls: 0 }, shouldApplyRunningProgressUpdates: () => false
        });
        inner.setRunning(true);
        // A question split into passes is counted by pass.
        inner.updateRunProgress({ currentPass: 2, totalPasses: 3 });
        expect(activity.running().map(job => [job.name, job.unit, job.current, job.total])).toEqual([['Inquiry', 'pass', 2, 3]]);

        inner.requestActiveInquiryCancellation();
        expect(view.state.isRunning).toBe(false);
        expect(activity.running()).toEqual([]);
        expect(activity.last()?.outcome).toBe('stopped');
    });

    it('opens the Omnibus window for a Local LLM, which has no price list', () => {
        // Before: the cost estimate threw "Missing provider pricing for
        // ollama:llama3", and the command did nothing at all.
        const view = Object.assign(Object.create(InquiryView.prototype), {
            plugin: {
                getInquiryEstimateService: () => ({
                    getSnapshot: () => ({ estimate: { estimatedInputTokens: 40000, maxOutputTokens: 8000, estimationMethod: 'heuristic_chars' } })
                })
            }
        });
        const plan = () => view.buildOmnibusCostRangePlan(3, { choice: { provider: 'ollama', modelId: 'llama3', useOmnibus: false } }, false);
        expect(plan).not.toThrow();
        expect(plan()).toBeUndefined();
    });

    it('offers to stop a running Omnibus when the command runs again', async () => {
        // The window held the run's Stop button. Closed, the author runs
        // Inquiry omnibus again and is asked whether to stop the run.
        const modal = omnibusModal();
        const { view } = omnibusView(modal, {});
        view.state.isRunning = true;
        view.omnibusRunActive = true;
        view.isInquiryReadOnly = () => false;
        view.promptCancelInquiryRun = vi.fn(async () => true);
        view.notifyInteraction = vi.fn();
        view.promptOmnibusPlan = vi.fn();

        await view.runOmnibusPass();

        expect(view.promptOmnibusPlan).not.toHaveBeenCalled();
        expect(view.promptCancelInquiryRun).toHaveBeenCalledWith(expect.objectContaining({ title: 'Stop Omnibus run?' }), false);
        expect(view.omnibusAbortRequested).toBe(true);
        expect(modal.showStopping).toHaveBeenCalled();
    });
});
