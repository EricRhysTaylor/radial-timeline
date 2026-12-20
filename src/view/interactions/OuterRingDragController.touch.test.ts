import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OuterRingDragController, isTouchPressActive, wasRecentlyHandledByDrag } from './OuterRingDragController';

type Press = { pointerType: string; clientX: number; clientY: number; button?: number };
type Handler = (evt: unknown) => void;

/** A controller with the page stood in for: one outer-ring scene that can move. */
function makeController() {
    const listeners = new Map<string, Handler>();
    const win = {
        addEventListener: (type: string, handler: Handler) => listeners.set(type, handler),
        removeEventListener: (type: string) => listeners.delete(type),
    };
    const quiet = { add() {}, remove() {} };
    const group = {
        win,
        getAttribute: (name: string) => ({ 'data-path': encodeURIComponent('Book/1 A.md'), 'data-item-type': 'Scene' } as Record<string, string>)[name] ?? null,
        querySelector: () => null,
        classList: quiet,
        style: { removeProperty() {}, setProperty() {} },
    };
    const controller = Object.assign(Object.create(OuterRingDragController.prototype), {
        CLICK_THRESHOLD_MS: 500,
        MOVE_THRESHOLD_PX: 7,
        dragging: false,
        confirming: false,
        holdTimer: null,
        endPress: null,
        sourceSceneGroup: null,
        sourceScenePathEl: null,
        svg: { classList: quiet },
        getSceneIdFromSceneGroup: () => 'scene-a',
        canDrag: () => true,
        resolvePublishStageColorFromGroup: () => undefined,
        resolveSubplotColorFromGroup: () => undefined,
        captureOriginGeometry: () => {},
        clearHighlight: () => {},
        hideDragIndicator: () => {},
        findDropTarget: () => null,
        setHighlight: () => {},
        log: () => {},
    });
    const press = (evt: Press) => (controller as unknown as { startDrag(e: unknown, g: unknown): void })
        .startDrag({ button: 0, ...evt }, group);
    const move = (evt: Press) => listeners.get('pointermove')?.(evt);
    const dragging = () => (controller as unknown as { dragging: boolean }).dragging;
    const release = () => (controller as unknown as { resetState(): void }).resetState();
    return { press, move, dragging, release };
}

describe('outer-ring drag with a finger', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('window', globalThis);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('a finger swipe before the hold moves nothing and opens nothing', () => {
        const c = makeController();
        c.press({ pointerType: 'touch', clientX: 100, clientY: 100 });
        expect(isTouchPressActive()).toBe(true);
        c.move({ pointerType: 'touch', clientX: 130, clientY: 100 });
        expect(c.dragging()).toBe(false);
        expect(isTouchPressActive()).toBe(false);
        expect(wasRecentlyHandledByDrag()).toBe(true);
        // The hold that would have lifted the scene is gone with the press.
        vi.advanceTimersByTime(600);
        expect(c.dragging()).toBe(false);
    });

    it('a finger held still lifts the scene, which then follows the finger', () => {
        const c = makeController();
        c.press({ pointerType: 'touch', clientX: 100, clientY: 100 });
        vi.advanceTimersByTime(500);
        expect(c.dragging()).toBe(true);
        c.move({ pointerType: 'touch', clientX: 160, clientY: 140 });
        expect(c.dragging()).toBe(true);
        c.release();
        expect(isTouchPressActive()).toBe(false);
    });

    it('a mouse still starts the drag as soon as it moves', () => {
        const c = makeController();
        c.press({ pointerType: 'mouse', clientX: 100, clientY: 100 });
        expect(isTouchPressActive()).toBe(false);
        c.move({ pointerType: 'mouse', clientX: 130, clientY: 100 });
        expect(c.dragging()).toBe(true);
        c.release();
    });
});
