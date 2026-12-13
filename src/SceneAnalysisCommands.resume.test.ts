import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vault } from 'obsidian';
import type RadialTimelinePlugin from './main';
import { processEntireSubplotWithModal } from './SceneAnalysisCommands';

const { runEntireSubplot, updatedToday } = vi.hoisted(() => ({ runEntireSubplot: vi.fn(), updatedToday: new Set<string>() }));
vi.mock('./main', () => ({ default: class {} }));
vi.mock('./sceneAnalysis/Maintenance', () => ({}));
vi.mock('./sceneAnalysis/Processor', () => ({
    processWithModal: vi.fn(),
    processSubplotWithModal: vi.fn(),
    processEntireSubplotWithModalInternal: runEntireSubplot
}));
vi.mock('./sceneAnalysis/data', () => ({
    getAllSceneData: async () => ['1.md', '2.md'].map(path => ({ file: { path }, frontmatter: {} })),
    getSubplotNamesFromFM: () => ['Romance'],
    hasProcessableContent: () => true,
    wasPulseUpdatedToday: (_settings: unknown, path: string) => updatedToday.has(path)
}));
// The run window, reduced to what the command uses: it counts, then runs.
vi.mock('./modals/SceneAnalysisProcessingModal', () => ({
    SceneAnalysisProcessingModal: class {
        constructor(_app: unknown, _plugin: unknown, public getSceneCount: () => Promise<number>) {}
        openAndRun(run: () => Promise<void>) { void run(); }
    }
}));

const plugin = { app: {}, settings: {}, activeBeatsModal: null } as unknown as RadialTimelinePlugin;
const vault = {} as Vault;

beforeEach(() => {
    vi.clearAllMocks();
    updatedToday.clear();
});

describe('Pulse on an entire subplot', () => {
    it('tells the run it is resumed when Resume started it', async () => {
        updatedToday.add('1.md');
        await processEntireSubplotWithModal(plugin, vault, 'Romance', true);
        expect(runEntireSubplot).toHaveBeenCalledTimes(1);
        expect(runEntireSubplot.mock.calls[0][4]).toBe(true);
        expect(await runEntireSubplot.mock.calls[0][3].getSceneCount()).toBe(1);
    });

    it('runs every scene when started fresh', async () => {
        updatedToday.add('1.md');
        await processEntireSubplotWithModal(plugin, vault, 'Romance');
        expect(runEntireSubplot.mock.calls[0][4]).toBe(false);
        expect(await runEntireSubplot.mock.calls[0][3].getSceneCount()).toBe(2);
    });

    it('starts nothing when Resume finds every scene done today', async () => {
        updatedToday.add('1.md');
        updatedToday.add('2.md');
        await processEntireSubplotWithModal(plugin, vault, 'Romance', true);
        expect(runEntireSubplot).not.toHaveBeenCalled();
    });
});
