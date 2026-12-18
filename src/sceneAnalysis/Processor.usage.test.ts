import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vault, TFile } from 'obsidian';
import { AiCallFailedError, describeBatchStop } from '../ai/runtime/batchGuard';
import type RadialTimelinePlugin from '../main';
import type { SceneAnalysisProcessingModal, ProcessingMode } from '../modals/SceneAnalysisProcessingModal';
import type { SceneData } from './types';
import type { PulseUsageReport } from './usage';
import { summarizePulseUsage } from './usage';
import { processWithModal, processSubplotWithModal, processEntireSubplotWithModalInternal, isReviewableLocalOutputError } from './Processor';
import { linkSavedPulse } from './locatePassages';
import { LOCAL_MALFORMED_JSON_MESSAGE } from '../ai/errors';

const { getAllSceneData, provider, update, warnWrite, Stopped, activeProvider } = vi.hoisted(() => ({
    getAllSceneData: vi.fn(), provider: vi.fn(), update: vi.fn(), warnWrite: vi.fn(async () => true),
    Stopped: class extends Error {}, activeProvider: { current: 'anthropic' as 'anthropic' | 'ollama' }
}));
const pulse = {
    previousSceneAnalysis: [], currentSceneAnalysis: [{ title: 'Stakes', sign: '+', comment: 'Clear' }],
    nextSceneAnalysis: [], sceneGrade: 'A', improvement: 'Keep the ending'
};
vi.mock('./locatePassages', () => ({ linkSavedPulse: vi.fn() }));
vi.mock('./aiProvider', () => ({ callAiProvider: provider, PulseRunStoppedError: Stopped }));
vi.mock('./FileUpdater', () => ({ updateSceneAnalysis: update, setSceneAnalysisReviewWarning: warnWrite }));
vi.mock('./data', () => ({
    getAllSceneData,
    assertSceneSourcesUnchanged: vi.fn(async () => () => undefined),
    sceneSourceRevision: vi.fn((content: string) => `rev:${content}`),
    compareScenesByOrder: (a: SceneData, b: SceneData) => a.sceneNumber! - b.sceneNumber!,
    getSubplotNamesFromFM: () => ['Romance'],
    hasBeenProcessedForBeats: (fm: Record<string, unknown>) => fm.done === true,
    hasProcessableContent: (fm: Record<string, unknown>) => fm.empty !== true,
    getPulseUpdateFlag: () => true
}));
vi.mock('../ai/runtime/runtimeSelection', () => ({
    getCanonicalAiSettings: () => ({ provider: activeProvider.current }),
    resolveConfiguredSelection: () => ({ provider: activeProvider.current })
}));

const report: PulseUsageReport = { provider: 'anthropic', model: 'claude-opus-5-5', costUSD: 0.05, partial: false, cache: 'hit', cacheDetail: 'HIT' };
const scenes: SceneData[] = [1, 2].map(n => ({
    file: { basename: `${n} Scene`, path: `${n}.md` } as TFile,
    sceneNumber: n, frontmatter: {}, body: 'Scene prose'
}));
function setup() {
    const reports: PulseUsageReport[] = [];
    const completed = new Set<string>();
    const modal = {
        recordPulseUsage: vi.fn((_scene: string, value: PulseUsageReport) => reports.push(value)),
        isAborted: vi.fn(() => false), addError: vi.fn(), noteLogAttempt: vi.fn(), noteStoppedItself: vi.fn(),
        setProcessingQueue: vi.fn(), updateProgress: vi.fn(),
        completedSceneInRun: (path: string) => completed.has(path),
        markQueueStatus: vi.fn((path: string, status: 'success' | 'error') => {
            if (status === 'success') completed.add(path);
        })
    };
    const plugin = {
        settings: {}, openScenePaths: new Set(['1.md', '2.md']),
        saveSettings: vi.fn(), refreshTimelineIfNeeded: vi.fn()
    } as unknown as RadialTimelinePlugin;
    return { reports, modal, completed, typedModal: modal as unknown as SceneAnalysisProcessingModal, plugin, vault: { read: async () => "Scene prose" } as Vault };
}
beforeEach(() => {
    vi.clearAllMocks();
    activeProvider.current = 'anthropic';
    warnWrite.mockResolvedValue(true);
    getAllSceneData.mockResolvedValue(scenes.map(scene => ({ ...scene, frontmatter: {} })));
    update.mockResolvedValue(true);
    provider.mockImplementation(async (...args: unknown[]) => {
        const observer = args[7] as (report: PulseUsageReport) => void;
        observer(report);
        return { result: '{}', parsedAnalysis: pulse, attribution: 'Opus', providerUsed: 'anthropic' };
    });
});

const paths = [
    ...(['flagged', 'open', 'force-all', 'unprocessed'] as ProcessingMode[]).map(mode => ({
        name: `manuscript ${mode}`,
        run: (s: ReturnType<typeof setup>) => processWithModal(s.plugin, s.vault, mode, s.typedModal)
    })),
    { name: 'flagged subplot', run: (s: ReturnType<typeof setup>) => processSubplotWithModal(s.plugin, s.vault, 'Romance', s.typedModal) },
    { name: 'entire subplot', run: (s: ReturnType<typeof setup>) => processEntireSubplotWithModalInternal(s.plugin, s.vault, 'Romance', s.typedModal) }
];
describe.each(paths)('$name completion usage wiring', ({ run }) => {
    it.each(['auth', 'spend_cap', 'quota_exceeded'] as const)('stops on the first %s response', async reason => {
        const s = setup();
        const failure = reason === 'auth' ? { aiStatus: reason } : { aiStatus: 'rejected', aiReason: reason };
        provider.mockRejectedValueOnce(new AiCallFailedError('Request refused', failure));
        await run(s);
        expect(provider).toHaveBeenCalledTimes(1);
        expect(update).not.toHaveBeenCalled();
        expect(warnWrite).not.toHaveBeenCalled();
        expect(s.modal.noteLogAttempt).toHaveBeenCalledTimes(1);
        expect(s.modal.markQueueStatus).toHaveBeenCalledTimes(1);
        expect(s.modal.addError).toHaveBeenCalledExactlyOnceWith(describeBatchStop(reason));
        expect(s.modal.noteStoppedItself).toHaveBeenCalledExactlyOnceWith({ reason, message: describeBatchStop(reason) });
        expect(s.completed.size).toBe(0);
    });
    it('ignores an answer that arrives after Stop, without marking a failure', async () => {
        const s = setup();
        provider.mockImplementationOnce(async () => {
            s.modal.isAborted.mockReturnValue(true);
            return { result: '{}', parsedAnalysis: pulse, attribution: 'Opus', providerUsed: 'anthropic' };
        });
        await expect(run(s)).rejects.toThrow();
        expect(provider).toHaveBeenCalledTimes(1);
        expect(update).not.toHaveBeenCalled();
        expect(s.modal.markQueueStatus).not.toHaveBeenCalled();
        expect(s.modal.addError).not.toHaveBeenCalled();
        expect(s.modal.noteStoppedItself).not.toHaveBeenCalled();
    });
    it('reports each billed response and retains costs when scene writes fail', async () => {
        const s = setup();
        update.mockResolvedValueOnce(false);
        await run(s);
        expect(s.modal.recordPulseUsage).toHaveBeenCalledTimes(2);
        expect(s.modal.addError).toHaveBeenCalledTimes(1);
        expect(s.modal.markQueueStatus.mock.calls).toEqual([
            ['1.md', 'error', undefined, undefined],
            ['2.md', 'success', 'A', 'Keep the ending']
        ]);
        expect(summarizePulseUsage(s.reports).costUSD).toBe(0.1);
    });
    it('retains a failed request report and keeps unstarted calls out after cancellation', async () => {
        const s = setup();
        provider.mockImplementationOnce(async (...args: unknown[]) => {
            (args[7] as (r: PulseUsageReport) => void)({ ...report, partial: true });
            s.modal.isAborted.mockReturnValue(true);
            throw new Error('Response invalid');
        });
        await expect(run(s)).rejects.toThrow();
        expect(summarizePulseUsage(s.reports)).toMatchObject({ count: 1, costUSD: 0.05, partial: true });
        expect(provider).toHaveBeenCalledTimes(1);
    });
    it('stopping while a scene is with the AI leaves that scene not done, not failed', async () => {
        const s = setup();
        provider.mockImplementationOnce(async () => {
            s.modal.isAborted.mockReturnValue(true);
            throw new Stopped();
        });
        await expect(run(s)).rejects.toThrow();
        expect(s.modal.addError).not.toHaveBeenCalled();
        expect(s.modal.markQueueStatus.mock.calls.filter(call => call[1] === 'error')).toEqual([]);
        expect(s.modal.noteLogAttempt).not.toHaveBeenCalled();
        expect(provider).toHaveBeenCalledTimes(1);
    });
});
describe('saving a Pulse result', () => {
    it('saves the lines with the plugin\'s own scene numbers', async () => {
        const s = setup();
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(update.mock.calls.map(call => call[2].currentSceneAnalysis)).toEqual([
            ['1 A / Keep the ending', 'Stakes + / Clear'],
            ['2 A / Keep the ending', 'Stakes + / Clear']
        ]);
    });
    it.each(paths)('$name: saves the settings after each scene, so a stopped run can resume', async ({ run }) => {
        const s = setup();
        const savesBeforeEachWrite: number[] = [];
        update.mockImplementation(async () => {
            savesBeforeEachWrite.push(vi.mocked(s.plugin.saveSettings).mock.calls.length);
            return true;
        });
        await run(s);
        expect(savesBeforeEachWrite).toEqual([0, 1]);
    });
    it('counts a scene as done when its note was written and only the settings save failed', async () => {
        const s = setup();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.mocked(s.plugin.saveSettings).mockRejectedValueOnce(new Error('disk full'));
        await processEntireSubplotWithModalInternal(s.plugin, s.vault, 'Romance', s.typedModal);
        expect(s.modal.addError).not.toHaveBeenCalled();
        expect(s.modal.updateProgress).toHaveBeenCalledTimes(2);
    });
    it('asks for and saves nothing about a neighbor whose note has no text', async () => {
        const s = setup();
        getAllSceneData.mockResolvedValue([{ ...scenes[0], body: '  ' }, { ...scenes[1] }]);
        provider.mockImplementation(async (...args: unknown[]) => {
            (args[7] as (r: PulseUsageReport) => void)(report);
            const points = [{ title: 'Echo', sign: '+', comment: 'Invented' }];
            return { result: '{}', parsedAnalysis: { ...pulse, previousSceneAnalysis: points }, attribution: 'Opus', providerUsed: 'anthropic' };
        });
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        const scene2Prompt = provider.mock.calls[1][2] as string;
        expect(scene2Prompt).toContain('"previousSceneAnalysis": []');
        expect(scene2Prompt).not.toContain('Previous scene');
        expect(update.mock.calls[1][2].previousSceneAnalysis).toEqual([]);
    });
});
describe('Local LLM answers that are not the JSON Pulse needs', () => {
    it.each([
        ['the AI client\'s message for a Local model', LOCAL_MALFORMED_JSON_MESSAGE],
        ['the Pulse parser\'s schema error', 'JSON does not match the response schema: data/sceneGrade must be equal to one of the allowed values'],
        ['the Pulse parser\'s JSON error', 'Invalid JSON: Unexpected token H']
    ])('marks the scene for review on %s', (_name, message) => {
        expect(isReviewableLocalOutputError(new Error(message))).toBe(true);
    });
    it('leaves a network failure alone', () => {
        expect(isReviewableLocalOutputError(new Error('connect ECONNREFUSED 127.0.0.1:11434'))).toBe(false);
    });
});
/** Scene numbers of the scenes a run sent to the AI. */
const scenesRun = () => provider.mock.calls.map(call => call[5]);
describe('resumed Pulse batch', () => {
    it('counts only newly executed calls, without importing a previous modal total', async () => {
        const s = setup();
        s.completed.add('1.md');
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal, true);
        expect(summarizePulseUsage(s.reports)).toMatchObject({ count: 1, costUSD: 0.05 });
        expect(scenesRun()).toEqual(['2 Scene']);
    });
    it('reruns a scene that has Pulse from a different run when all scenes are resumed', async () => {
        const s = setup();
        getAllSceneData.mockResolvedValue([{ ...scenes[0], frontmatter: { done: true } }, scenes[1]]);
        s.plugin.settings.aiUpdateTimestamps = { '1.md': { pulseUpdated: new Date().toISOString() } };
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal, true);
        expect(scenesRun()).toEqual(['1 Scene', '2 Scene']);
    });
    it.each([true, false])('skips every scene that has Pulse in an unprocessed run (resumed: %s)', async resumed => {
        const s = setup();
        getAllSceneData.mockResolvedValue([{ ...scenes[0], frontmatter: { done: true } }, scenes[1]]);
        await processWithModal(s.plugin, s.vault, 'unprocessed', s.typedModal, resumed);
        expect(scenesRun()).toEqual(['2 Scene']);
    });
    it('skips open scenes saved by the stopped run when an open-scenes run is resumed', async () => {
        const s = setup();
        s.completed.add('1.md');
        await processWithModal(s.plugin, s.vault, 'open', s.typedModal, true);
        expect(scenesRun()).toEqual(['2 Scene']);
    });
    it('skips scenes saved by the stopped run when an entire-subplot run is resumed', async () => {
        const s = setup();
        s.completed.add('1.md');
        await processEntireSubplotWithModalInternal(s.plugin, s.vault, 'Romance', s.typedModal, true);
        expect(scenesRun()).toEqual(['2 Scene']);
    });
    it('runs every scene when an entire-subplot run starts fresh', async () => {
        const s = setup();
        s.completed.add('1.md');
        await processEntireSubplotWithModalInternal(s.plugin, s.vault, 'Romance', s.typedModal);
        expect(scenesRun()).toEqual(['1 Scene', '2 Scene']);
    });
});

describe('Pulse safety guards', () => {
    it('skips flagged outline scenes with no processable content in manuscript mode', async () => {
        const s = setup();
        getAllSceneData.mockResolvedValue([
            { ...scenes[0], frontmatter: { empty: true } },
            { ...scenes[1], frontmatter: {} }
        ]);
        await processWithModal(s.plugin, s.vault, 'flagged', s.typedModal);
        expect(scenesRun()).toEqual(['2 Scene']);
        expect(update).toHaveBeenCalledTimes(1);
    });

    it('treats a Local LLM warning-only write as an error, not a successful Pulse', async () => {
        const s = setup();
        provider.mockResolvedValueOnce({ result: 'bad', parsedAnalysis: null, attribution: 'Ollama', providerUsed: 'ollama' });
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(warnWrite).toHaveBeenCalledTimes(1);
        expect(s.modal.markQueueStatus.mock.calls[0]).toEqual(['1.md', 'error', undefined, undefined]);
        expect(s.modal.addError).toHaveBeenCalledTimes(1);
    });

    it('refreshes scene.sourceRevision after writing a Local LLM review warning, and skips if author edited the file', async () => {
        const s = setup();
        activeProvider.current = 'ollama';
        let disk = 'initial';
        const batch = scenes.map(scene => ({ ...scene, frontmatter: {}, sourceRevision: 'rev:initial' }));
        getAllSceneData.mockResolvedValue(batch);
        (s.vault as unknown as { read: () => Promise<string> }).read = async () => disk;
        warnWrite.mockImplementationOnce(async () => { disk = 'with-warning'; return true; });
        provider.mockRejectedValueOnce(new Error('Invalid JSON: Unexpected token'));
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(warnWrite).toHaveBeenCalledTimes(1);
        expect(batch[0].sourceRevision).toBe('rev:with-warning');

        // If the author edited Scene 1 while Ollama was running, do not overwrite warning or sourceRevision.
        warnWrite.mockClear();
        disk = 'author-edited';
        const editedBatch = scenes.map(scene => ({ ...scene, frontmatter: {}, sourceRevision: 'rev:initial' }));
        getAllSceneData.mockResolvedValue(editedBatch);
        provider.mockRejectedValueOnce(new Error('Invalid JSON: Unexpected token'));
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(warnWrite).not.toHaveBeenCalled();
        expect(editedBatch[0].sourceRevision).toBe('rev:initial');
    });
});

describe('passage lookup scheduling', () => {
    it('always schedules local links for successful saves without an AI choice', async () => {
        const s = setup();
        await processWithModal(s.plugin, s.vault, 'open', s.typedModal);
        expect(linkSavedPulse).toHaveBeenCalledTimes(2);
    });
    it('schedules only saved analyses and passes the exact scene order and saved lines', async () => {
        const s = setup();
        s.typedModal.passageLookup = { model: 'haiku', config: '{}' };
        update.mockResolvedValueOnce(false);
        await processWithModal(s.plugin, s.vault, 'open', s.typedModal);
        expect(linkSavedPulse).toHaveBeenCalledExactlyOnceWith(s.plugin, update.mock.calls[1][6],
            update.mock.calls[1][2], s.modal);
        expect(vi.mocked(linkSavedPulse).mock.invocationCallOrder[0]).toBeGreaterThan(update.mock.invocationCallOrder[1]);
        expect(s.completed).toEqual(new Set(['2.md']));
    });
});

describe('Pulse batch failure boundaries', () => {
    const batch = Array.from({ length: 7 }, (_, i) => ({
        ...scenes[0], file: { basename: String(i + 1), path: String(i + 1) + '.md' }, sceneNumber: i + 1
    }));
    it('advances the scene position on failure without counting failed scenes as saved', async () => {
        const s = setup();
        const startSceneAnimation = vi.fn();
        Object.assign(s.modal, { startSceneAnimation });
        getAllSceneData.mockResolvedValue(batch);
        provider.mockRejectedValue(new AiCallFailedError('Timed out.', { aiStatus: 'timeout' }));
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(startSceneAnimation.mock.calls.map(([, index]) => index)).toEqual([0, 1, 2]);
        expect(s.modal.updateProgress).not.toHaveBeenCalled();
        expect(s.completed.size).toBe(0);
    });

    it('starts a fresh failure count after success, then stops after three consecutive failures', async () => {
        const s = setup();
        getAllSceneData.mockResolvedValue(batch);
        const failed = new AiCallFailedError('Timeout', { aiStatus: 'timeout' });
        provider.mockRejectedValueOnce(failed).mockRejectedValueOnce(failed)
            .mockResolvedValueOnce({ result: '{}', parsedAnalysis: pulse, attribution: 'Opus', providerUsed: 'anthropic' })
            .mockRejectedValueOnce(failed).mockRejectedValueOnce(failed).mockRejectedValueOnce(failed);
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(provider).toHaveBeenCalledTimes(6);
        expect(s.modal.addError).toHaveBeenLastCalledWith(describeBatchStop('repeated_failures'));
        expect(s.modal.noteStoppedItself).toHaveBeenCalledExactlyOnceWith({
            reason: 'repeated_failures', message: describeBatchStop('repeated_failures')
        });
        expect([...s.completed]).toEqual(['3.md']);
        provider.mockClear();
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal, true);
        expect(provider.mock.calls.map(args => args[5])).toEqual(['1', '2', '4', '5', '6', '7']);
    });
    it('reports the same stop reason in the window and activity panel for three empty answers', async () => {
        const s = setup();
        getAllSceneData.mockResolvedValue(batch);
        provider.mockResolvedValue({ result: '' });
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(provider).toHaveBeenCalledTimes(3);
        const message = describeBatchStop('repeated_failures');
        expect(s.modal.addError).toHaveBeenLastCalledWith(message);
        expect(s.modal.noteStoppedItself).toHaveBeenCalledExactlyOnceWith({ reason: 'repeated_failures', message });
    });
    it('keeps local write errors out of the provider failure count', async () => {
        const s = setup();
        getAllSceneData.mockResolvedValue(batch);
        update.mockRejectedValue(new Error('Permission denied writing local note'));
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(provider).toHaveBeenCalledTimes(batch.length);
        expect(s.modal.addError).toHaveBeenCalledTimes(batch.length);
    });
    it('stops after a thrown 401 even without a structured result', async () => {
        const s = setup();
        provider.mockRejectedValueOnce(new Error('401 Unauthorized'));
        await processWithModal(s.plugin, s.vault, 'force-all', s.typedModal);
        expect(provider).toHaveBeenCalledTimes(1);
        expect(s.modal.addError).toHaveBeenCalledExactlyOnceWith(describeBatchStop('auth'));
    });
});
