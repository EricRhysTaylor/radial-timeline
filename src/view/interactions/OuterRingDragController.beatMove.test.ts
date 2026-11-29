import { describe, expect, it, vi } from 'vitest';

vi.mock('../../modals/DragConfirmModal', () => ({
    DragConfirmModal: class {
        waitForBegin = async () => true;
        updateProgress = () => {};
        finishWithDismiss = async () => {};
    },
}));
vi.mock('../../services/SceneReorderService', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../services/SceneReorderService')>(),
    applySceneNumberUpdates: vi.fn(async () => {}),
}));
vi.mock('../../timetable/sketchSceneMove', () => ({
    askAboutAttachedSketches: vi.fn(async () => undefined),
    applyAttachedSketchMove: vi.fn(async () => {}),
    runSceneMoveWithSketches: async (move: () => Promise<void>, _sketches: unknown, applied: () => void) => { await move(); applied(); },
}));
vi.mock('../../timetable/timetablePlacement', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../timetable/timetablePlacement')>(),
    timetableBeatKeepsOrder: () => true,
}));
vi.mock('../../utils/sleep', () => ({ sleep: async () => {} }));

import { OuterRingDragController, type OuterRingOrderEntry } from './OuterRingDragController';

describe('Timetable beat move', () => {
    it('logs a beat move without a ripple rename, since none runs, even with Ripple rename on', async () => {
        const order: OuterRingOrderEntry[] = [
            { sceneId: 's1', path: 'Book/1 One.md', basename: '1 One', numberText: '1', act: 0, ring: 0, itemType: 'Scene', startAngle: 0 },
            { sceneId: 'b1', path: 'Book/1.01 Beat.md', basename: '1.01 Beat', numberText: '1.01', act: 0, ring: 0, itemType: 'Beat', startAngle: 1 },
            { sceneId: 's2', path: 'Book/2 Two.md', basename: '2 Two', numberText: '2', act: 0, ring: 0, itemType: 'Scene', startAngle: 2 },
        ];
        const recordRecentMove = vi.fn(async () => {});
        const runRippleRenameIfEnabled = vi.fn(async () => {});
        const controller = Object.assign(Object.create(OuterRingDragController.prototype), {
            confirming: false, dragging: false,
            options: { mode: 'narrative', onRefresh: vi.fn() },
            view: { plugin: { app: {}, settings: { recentStructuralMoves: [] } } },
            svg: { querySelector: () => null },
            isRippleRenameEnabled: () => true,
            recordRecentMove,
            runRippleRenameIfEnabled,
            resolveStableItemId: () => 'b1',
            resetState: vi.fn(),
        }) as OuterRingDragController;

        // Move the beat after scene 2.
        const placed = await controller.placeBeatFromTimetable('Book/1.01 Beat.md', 'Book/2 Two.md', true, async () => ({ all: order, active: order }));

        expect(placed).toBe(true);
        expect(recordRecentMove).toHaveBeenCalledTimes(1);
        expect(recordRecentMove).toHaveBeenCalledWith(expect.objectContaining({ itemType: 'Beat', rippleRename: false }));
        expect(runRippleRenameIfEnabled).not.toHaveBeenCalled();
    });
});
