import { describe, expect, it, vi } from 'vitest';
import { InquiryView } from './InquiryView';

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
    const view = Object.assign(Object.create(InquiryView.prototype), {
        plugin: { settings: { aiSettings: { provider: 'anthropic' } } },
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
    return { view, persistOmnibusResult, saveOmnibusProgress, clearOmnibusProgress };
}

const CHOICE = { provider: 'anthropic', modelId: 'claude-opus-5-5', modelLabel: 'Claude Opus 5.5', useOmnibus: false };

describe('Stopping an Omnibus run', () => {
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
