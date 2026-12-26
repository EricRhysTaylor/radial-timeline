import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vault } from 'obsidian';
import type RadialTimelinePlugin from './main';
import { processByManuscriptOrder, processEntireSubplotWithModal } from './SceneAnalysisCommands';

const { runEntireSubplot, modalOpens } = vi.hoisted(() => ({
    runEntireSubplot: vi.fn(), modalOpens: vi.fn()
}));
vi.mock('./main', () => ({ default: class {} }));
vi.mock('./sceneAnalysis/Maintenance', () => ({}));
vi.mock('./sceneAnalysis/Processor', () => ({
    processWithModal: vi.fn(),
    processSubplotWithModal: vi.fn(),
    processEntireSubplotWithModalInternal: runEntireSubplot
}));
vi.mock('./sceneAnalysis/data', () => ({
    calculateSceneCount: vi.fn(async () => 2),
    getAllSceneData: async () => ['1.md', '2.md'].map(path => ({ file: { path }, frontmatter: {} })),
    getSubplotNamesFromFM: () => ['Romance'],
    hasProcessableContent: () => true
}));
// Invoke the exact same confirmation callback on the initial run and on Resume.
vi.mock('./modals/SceneAnalysisProcessingModal', () => ({
    SceneAnalysisProcessingModal: class {
        constructor(
            _app: unknown, _plugin: unknown, public getSceneCount: () => Promise<string[]>,
            private confirm: (mode: string, weak: undefined, words: undefined, resume: boolean) => Promise<void>,
            private resumable: boolean,
        ) {}
        open() { modalOpens(this); }
        start() { void this.confirm('all', undefined, undefined, false); }
        resume() {
            if (this.resumable) return this.confirm('all', undefined, undefined, true);
        }
    }
}));

const plugin = { app: {}, settings: {}, activeBeatsModal: null } as unknown as RadialTimelinePlugin;
const vault = {} as Vault;

beforeEach(() => vi.clearAllMocks());

describe('Pulse on an entire subplot', () => {
    it('resumes with the same modal that tracks which scenes were completed', async () => {
        await processEntireSubplotWithModal(plugin, vault, 'Romance');
        expect(runEntireSubplot).not.toHaveBeenCalled();
        const modal = modalOpens.mock.calls[0][0];
        modal.start();
        expect(runEntireSubplot.mock.calls[0][3]).toBe(modal);
        expect(runEntireSubplot.mock.calls[0][4]).toBe(false);
        expect(await modal.getSceneCount()).toEqual(['1.md', '2.md']);
        await modal.resume();
        expect(runEntireSubplot).toHaveBeenCalledTimes(2);
        expect(runEntireSubplot.mock.calls[1].slice(2)).toEqual(['Romance', modal, true]);
    });

    it('reopens an already-running Pulse modal instead of starting a concurrent manuscript run', async () => {
        const reopen = vi.fn();
        const busyPlugin = {
            app: {},
            settings: {},
            activeBeatsModal: { isProcessing: true, open: reopen }
        } as unknown as RadialTimelinePlugin;
        await processByManuscriptOrder(busyPlugin, vault);
        expect(reopen).toHaveBeenCalledTimes(1);
        expect(modalOpens).not.toHaveBeenCalled();
    });
});
