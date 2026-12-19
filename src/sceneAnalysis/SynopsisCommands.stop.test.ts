/*
 * Summary refresh stops itself when every remaining scene would fail the same way.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile, type Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { SceneAnalysisProcessingModal } from '../modals/SceneAnalysisProcessingModal';

const { send, notices } = vi.hoisted(() => ({ send: vi.fn(), notices: [] as string[] }));
vi.mock('./summaryRefresh', async importOriginal => ({
    ...await importOriginal<typeof import('./summaryRefresh')>(),
    resolveSummaryRefreshScope: () => ({ files: [{}], scopeSummary: 'Fixture book' }),
    persistSummaryForScene: vi.fn(),
    sendSummaryRefreshRequest: send
}));
vi.mock('./data', async importOriginal => ({
    ...await importOriginal<typeof import('./data')>(),
    getAllSceneData: async () => Array.from({ length: 6 }, (_, i) => ({
        file: new TFile(`Book/Scene ${i + 1}.md`), frontmatter: { Title: `Scene ${i + 1}` },
        body: 'Ada crossed the harbour.', sceneNumber: i + 1
    })),
    assertSceneSourcesUnchanged: async () => vi.fn(),
    compareScenesByOrder: () => 0
}));
vi.mock('../ai/runtime/batchGuard', async importOriginal => {
    const original = await importOriginal<typeof import('../ai/runtime/batchGuard')>();
    return {
        ...original,
        announceBatchStop: (reason: Parameters<typeof original.describeBatchStop>[0]) => {
            const message = original.describeBatchStop(reason);
            notices.push(message);
            return message;
        }
    };
});

import { runSynopsisBatch } from './SynopsisCommands';
import { AiCallFailedError, describeBatchStop } from '../ai/runtime/batchGuard';
import { persistSummaryForScene } from './summaryRefresh';

function modal() {
    return {
        isAborted: () => false,
        addError: vi.fn(),
        noteStoppedItself: vi.fn(),
        addWarning: vi.fn(),
        markQueueStatus: vi.fn(),
        markSummarySaved: vi.fn(),
        setAiAdvancedContext: vi.fn(),
        wroteSummaryInRun: () => false,
        completedSceneInRun: () => false
    };
}
const plugin = { settings: { alsoUpdateSynopsis: false } } as unknown as RadialTimelinePlugin; // SAFE: the settings the batch reads

describe('Summary refresh stops itself', () => {
    beforeEach(() => { send.mockReset(); notices.length = 0; });

    it('stops at a spending cap and says so in the window', async () => {
        send.mockRejectedValue(new AiCallFailedError('Spending cap reached.', { aiStatus: 'rejected', aiReason: 'spend_cap' }));
        const window = modal();
        await runSynopsisBatch(plugin, {} as Vault, 'synopsis-all', window as unknown as SceneAnalysisProcessingModal); // SAFE: the modal seams the loop calls
        expect(send).toHaveBeenCalledTimes(1);
        expect(notices).toEqual([describeBatchStop('spend_cap')]);
        expect(window.addError).toHaveBeenLastCalledWith(describeBatchStop('spend_cap'));
        // The status bar icon keeps the same reason until it has been looked at.
        expect(window.noteStoppedItself).toHaveBeenCalledWith({ reason: 'spend_cap', message: describeBatchStop('spend_cap') });
    });

    it('a spending cap on the Synopsis call stops the run too', async () => {
        const withSynopsis = { settings: { alsoUpdateSynopsis: true } } as unknown as RadialTimelinePlugin; // SAFE: the settings the batch reads
        send.mockResolvedValueOnce({ reply: '{"summary":"Ada crosses the harbour at dawn and finds the ferry gone."}', attribution: 'Test model', advancedContext: null })
            .mockRejectedValueOnce(new AiCallFailedError('Spending cap reached.', { aiStatus: 'rejected', aiReason: 'spend_cap' }));
        const window = modal();
        await runSynopsisBatch(withSynopsis, {} as Vault, 'synopsis-all', window as unknown as SceneAnalysisProcessingModal); // SAFE: the modal seams the loop calls
        // Scene 1's Summary call, then its Synopsis call. Scene 2 is never sent.
        expect(send).toHaveBeenCalledTimes(2);
        expect(window.markSummarySaved).toHaveBeenCalledTimes(1);
        expect(window.markSummarySaved).toHaveBeenCalledWith(expect.any(String), true);
        expect(window.addError).toHaveBeenCalledExactlyOnceWith(describeBatchStop('spend_cap'));
        expect(notices).toEqual([describeBatchStop('spend_cap')]);
        expect(window.noteStoppedItself).toHaveBeenCalledExactlyOnceWith({ reason: 'spend_cap', message: describeBatchStop('spend_cap') });
    });

    it('stops optional synopses after three timeouts but still saves all six summaries', async () => {
        const withSynopsis = { settings: { alsoUpdateSynopsis: true } } as unknown as RadialTimelinePlugin; // SAFE: batch settings
        const window = modal();
        send.mockImplementation(async (_plugin, request) => {
            if (request.task === 'SceneSynopsis') throw new AiCallFailedError('Timed out.', { aiStatus: 'timeout' });
            return { reply: '{"summary":"Ada crosses the harbour at dawn and finds the ferry gone."}', attribution: 'Test model' };
        });
        await runSynopsisBatch(withSynopsis, {} as Vault, 'synopsis-all', window as unknown as SceneAnalysisProcessingModal); // SAFE: batch UI stub
        expect(send.mock.calls.filter(([, request]) => request.task === 'SceneSynopsis')).toHaveLength(3);
        expect(window.markSummarySaved).toHaveBeenCalledTimes(6);
        expect(window.addError).not.toHaveBeenCalled();
    });

    it('keeps the Summary just paid for when Stop lands during the Synopsis call', async () => {
        const withSynopsis = { settings: { alsoUpdateSynopsis: true } } as unknown as RadialTimelinePlugin; // SAFE: the settings the batch reads
        const persist = vi.mocked(persistSummaryForScene);
        persist.mockClear();
        let stopped = false;
        send.mockImplementation(async (_plugin, request) => {
            if (request.task === 'SceneSynopsis') {
                stopped = true;
                throw new Error('aborted');
            }
            return { reply: '{"summary":"Ada crosses the harbour at dawn and finds the ferry gone."}', attribution: 'Test model' };
        });
        const window = { ...modal(), isAborted: () => stopped };
        await runSynopsisBatch(withSynopsis, {} as Vault, 'synopsis-all', window as unknown as SceneAnalysisProcessingModal); // SAFE: batch UI stub
        // Scene 1's Summary call, then its Synopsis call. Scene 2 is never sent.
        expect(send).toHaveBeenCalledTimes(2);
        expect(persist).toHaveBeenCalledExactlyOnceWith(withSynopsis, 'Book/Scene 1.md',
            { summary: 'Ada crosses the harbour at dawn and finds the ferry gone.', synopsis: undefined }, 'Test model', expect.anything());
        // Resume asks only for the Synopsis: the Summary is marked saved with its Synopsis still due.
        expect(window.markSummarySaved).toHaveBeenCalledExactlyOnceWith('Book/Scene 1.md', true);
        expect(window.addWarning).not.toHaveBeenCalled();
        expect(window.addError).not.toHaveBeenCalled();
        expect(window.markQueueStatus).not.toHaveBeenCalled();
    });

    it('stops after three failures in a row', async () => {
        send.mockRejectedValue(new AiCallFailedError('Timed out.', { aiStatus: 'timeout' }));
        await runSynopsisBatch(plugin, {} as Vault, 'synopsis-all', modal() as unknown as SceneAnalysisProcessingModal); // SAFE: the modal seams the loop calls
        expect(send).toHaveBeenCalledTimes(3);
        expect(notices).toEqual([describeBatchStop('repeated_failures')]);
    });
});
