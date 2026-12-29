/*
 * Runtime AI: Stop cuts the call off and nothing more is written; a failed AI
 * estimate keeps the scene's Runtime; a run that can only keep failing stops.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from './main';
import type { AIRunRequest, AIRunResult } from './ai/types';
import type { RuntimeProcessingModal } from './modals/RuntimeProcessingModal';
import { DEFAULT_SETTINGS } from './settings/defaults';

const { run, notices } = vi.hoisted(() => ({
    run: vi.fn<(request: AIRunRequest) => Promise<AIRunResult>>(),
    notices: [] as string[]
}));
vi.mock('./ai/runtime/aiClient', () => ({ getAIClient: () => ({ run }) }));
vi.mock('./ai/runtime/batchGuard', async importOriginal => {
    const original = await importOriginal<typeof import('./ai/runtime/batchGuard')>();
    return {
        ...original,
        announceBatchStop: (reason: Parameters<typeof original.describeBatchStop>[0]) => {
            const message = original.describeBatchStop(reason);
            notices.push(message);
            return message;
        }
    };
});

import { processScenes } from './RuntimeCommands';
import { describeBatchStop } from './ai/runtime/batchGuard';

function fixture(sceneCount: number) {
    const written: string[] = [];
    const paths = Array.from({ length: sceneCount }, (_, i) => `Book/Scene ${i + 1}.md`);
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, enableAiSceneAnalysis: true },
        getSceneData: async () => paths.map((path, i) => ({ path, title: `Scene ${i + 1}`, itemType: 'Scene', status: 'Todo' })),
        getTimelineViews: () => [],
        app: {
            vault: {
                getAbstractFileByPath: (path: string) => new TFile(path),
                read: async () => 'Ada crossed the harbour in the rain and did not look back at the lighthouse.'
            },
            fileManager: {
                processFrontMatter: async (file: TFile) => { written.push(file.path); }
            },
            workspace: { getActiveFile: () => null }
        }
    } as unknown as RadialTimelinePlugin; // SAFE: only the seams processScenes reads
    let aborted = false;
    const modal = {
        isAborted: () => aborted,
        requestAbort: () => { aborted = true; },
        abort: () => { aborted = true; },
        setTotalCount: vi.fn(),
        setStatusMessage: vi.fn(),
        startScene: vi.fn(),
        setAiAdvancedContext: vi.fn(),
        updateProgress: vi.fn()
    };
    const runAi = () => processScenes(plugin, 'all', undefined, true,
        { includeTodo: true, includeWorking: true, includeComplete: true }, 'ai',
        modal as unknown as RuntimeProcessingModal); // SAFE: the modal seams the loop calls
    return { runAi, modal, written, plugin };
}

const answer = (runtimeSeconds: number) =>
    ({ aiStatus: 'success', content: JSON.stringify({ runtimeSeconds, reasoning: 'Steady pace.' }) } as unknown as AIRunResult); // SAFE: only the fields the loop reads
const failed = (aiStatus: string, aiReason?: string) =>
    ({ aiStatus, aiReason, content: null, error: 'Provider said no.' } as unknown as AIRunResult); // SAFE: only the fields the loop reads

describe('Runtime AI and Stop', () => {
    beforeEach(() => { run.mockReset(); notices.length = 0; });

    it.each(['book', 'routing', 'disabled'])('stops a pending request and later scenes after a change to %s', async change => {
        const { runAi, written, plugin } = fixture(3);
        let aborted = false;
        run.mockImplementationOnce(async request => {
            if (change === 'book') plugin.settings.activeBookId = 'another-book';
            if (change === 'routing') plugin.settings.aiSettings = { ...plugin.settings.aiSettings!, provider: 'google' };
            if (change === 'disabled') plugin.settings.enableAiSceneAnalysis = false;
            aborted = !!request.shouldAbort?.();
            return answer(90);
        });
        await runAi();
        expect(aborted).toBe(true);
        expect(run).toHaveBeenCalledTimes(1);
        expect(written).toEqual([]);
    });

    it('passes Stop into the AI call and writes nothing once Stop is pressed mid-call', async () => {
        const { runAi, modal, written } = fixture(3);
        run.mockImplementationOnce(async request => {
            expect(request.shouldAbort?.()).toBe(false);
            modal.abort();
            expect(request.shouldAbort?.()).toBe(true);
            return answer(90);
        });
        const result = await runAi();
        expect(result.message).toBe('Estimation aborted');
        expect(run).toHaveBeenCalledTimes(1);
        expect(written).toEqual([]);
    });

    it('keeps a scene’s Runtime when its AI estimate fails, instead of writing a local estimate as AI', async () => {
        const { runAi, written } = fixture(2);
        run.mockResolvedValueOnce(failed('timeout')).mockResolvedValueOnce(answer(120));
        await runAi();
        expect(written).toEqual(['Book/Scene 2.md']);
    });

    it('stops at a rejected key without sending the remaining scenes', async () => {
        const { runAi, modal, written } = fixture(6);
        run.mockResolvedValue(failed('auth'));
        const result = await runAi();
        expect(run).toHaveBeenCalledTimes(1);
        // The window was told which scene was being sent: the first, and no other.
        expect(modal.startScene.mock.calls).toEqual([[1]]);
        expect(written).toEqual([]);
        expect(notices).toEqual([describeBatchStop('auth')]);
        // The notice fades, so the window's last line keeps the reason.
        expect(result.message).toBe(describeBatchStop('auth'));
        // The status bar icon keeps the same reason until it has been looked at,
        // and knows it was the key, so its panel can lead to Settings.
        expect(result.stoppedItself).toEqual({ reason: 'auth', message: describeBatchStop('auth') });
    });

    it('stops after three failures in a row', async () => {
        const { runAi } = fixture(6);
        run.mockResolvedValue(failed('timeout'));
        await runAi();
        expect(run).toHaveBeenCalledTimes(3);
        expect(notices).toEqual([describeBatchStop('repeated_failures')]);
    });
});
