import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('../interactions/SceneInteractionManager', () => ({
    SceneInteractionManager: class {
        onHoverResolved?: (group: Element, id: string) => void;
        constructor(_: unknown, private readonly svg: SVGSVGElement) {}
        setTitleExpansionEnabled(): void {}
        onSceneHover(group: Element, id: string): void {
            this.onHoverResolved?.(group, id);
            this.svg.classList.add('scene-hover');
        }
        onSceneLeave(): void { calls.push('fold'); }
        onMouseMove(): void {}
    },
}));
vi.mock('../interactions/ChronologueShiftController', () => ({ setupChronologueShiftController: () => {} }));
vi.mock('../../chronologue/timeReferences/interactions', () => ({ setupTimeReferenceInteractions: () => {} }));
vi.mock('../interactions/SceneContextMenu', () => ({ setupSceneContextMenu: () => {} }));
vi.mock('../interactions/TimetableLink', () => ({ linkSceneHoverToTimetable: () => {} }));
vi.mock('../interactions/touchTap', async importOriginal => ({
    ...await importOriginal<typeof import('../interactions/touchTap')>(), clearOnTapAway: () => {},
}));
vi.mock('../interactions/dragGeometry', async importOriginal => ({
    ...await importOriginal<typeof import('../interactions/dragGeometry')>(),
    resolvePublishStageColorFromGroup: () => undefined, resolveSubplotColorFromGroup: () => undefined,
}));

import { ChronologueDragController } from '../interactions/ChronologueDragController';
import { OuterRingDragController } from '../interactions/OuterRingDragController';
import { SubplotRingDragController } from '../interactions/SubplotRingDragController';
import type { RadialTimelineView } from '../TimeLineView';
import { setupAllScenesDelegatedHover } from './AllScenesMode';
import { setupChronologueMode } from './ChronologueMode';
import { setupMainPlotMode } from './MainPlotMode';

type Handler = (event: unknown) => void;
type Mode = 'narrative' | 'progress' | 'chronologue';

/** A hovered scene in a real mode, with a real drag controller on the same wheel. */
function wheel(mode: Mode, ring: 'outer' | 'subplot') {
    const onWheel: Array<[string, Handler]> = [];
    const onWindow = new Map<string, Handler>();
    const quiet = { add: () => {}, remove: () => {} };
    const scene = {
        win: { addEventListener: (type: string, run: Handler) => onWindow.set(type, run), removeEventListener: (type: string) => onWindow.delete(type) },
        closest: () => scene, contains: (node: unknown) => node === scene, classList: quiet,
        style: { setProperty: () => {}, removeProperty: () => {} },
        getAttribute: (name: string) => name === 'data-path' ? 'Book%2F1%20A.md' : name === 'data-ring' ? '1' : null,
        querySelector: (key: string) => key === '.rt-scene-path' ? { id: 'one', style: { setProperty: () => {}, removeProperty: () => {} } } : null,
    };
    const classes = new Set<string>();
    const svg = {
        ownerDocument: { elementFromPoint: () => null },
        classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), contains: (name: string) => classes.has(name) },
        contains: (node: unknown) => node === scene, getAttribute: () => null,
        addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [],
    };
    const view = {
        currentMode: mode, chronologueState: { shift: false, alien: false }, sceneDetails: { pinned: null, hover: () => {} },
        plugin: { app: {}, settings: { actCount: 3, timelineScope: 'saga' } },
        renderScope: { register: () => {}, registerDomEvent: (_: unknown, type: string, run: Handler) => onWheel.push([type, run]) },
    } as unknown as RadialTimelineView; // SAFE: stub exposes only what the hover handlers read
    const element = svg as unknown as SVGSVGElement; // SAFE: stub exposes only the hover and drag handlers' DOM operations
    if (mode === 'chronologue') setupChronologueMode(view, element);
    else if (mode === 'progress') setupMainPlotMode(view, element);
    else setupAllScenesDelegatedHover(view, { querySelector: () => svg } as unknown as HTMLElement, []); // SAFE: only finds the wheel

    const controllerClass = ring === 'subplot' ? SubplotRingDragController : mode === 'chronologue' ? ChronologueDragController : OuterRingDragController;
    // Skip the constructors, which draw on the wheel. The press and the drag's start are the real code.
    const controller = Object.assign(Object.create(controllerClass.prototype), {
        view, svg, options: { mode, onRefresh: () => {} }, overlays: { hideIndicator: () => {}, clear: () => {} },
        CLICK_THRESHOLD_MS: 500, MOVE_THRESHOLD_PX: 7,
        dragging: false, confirming: false, committing: false, refusedPress: false, holdTimer: null, endPress: null,
        sourceGroup: null, sourceSceneGroup: null, currentTarget: null, outline: { clear: () => {} }, label: { hide: () => {} }, preview: null, ringColors: new Map(),
        canDrag: () => true, captureOriginGeometry: () => {}, membershipOf: () => 'Letters Home', refuseUnplaced: () => false,
        findTarget: () => { calls.push('find target'); return null; }, findDropTarget: () => { calls.push('find target'); return null; },
        setHighlight: () => {}, clearHighlight: () => {}, updateFeedback: () => {}, setSourceFill: () => {}, ringColor: () => undefined,
    }) as { startDrag(event: unknown, group: unknown): void; reset?(): void; resetState?(): void };

    const event = (x: number, buttons: number) => ({ target: scene, relatedTarget: null, clientX: x, clientY: 0, button: 0, buttons, shiftKey: false, pointerType: 'mouse' });
    const send = (type: string, x: number, buttons: number) => onWheel.filter(([name]) => name === type).forEach(([, run]) => run(event(x, buttons)));
    send('pointerover', 0, 0);
    calls.length = 0;
    return {
        press: () => { controller.startDrag(event(0, 1), scene); send('pointerdown', 0, 1); },
        // The browser reaches the wheel first and the controller's window listener after it.
        move: (x: number) => { send('pointermove', x, 1); onWindow.get('pointermove')?.(event(x, 1)); },
        end: () => (controller.reset ?? controller.resetState)?.call(controller),
        dragging: () => classes.has('rt-dragging-outer') || classes.has('rt-dragging-subplot'),
    };
}

describe.each([
    ['narrative', 'outer'], ['narrative', 'subplot'], ['progress', 'subplot'], ['chronologue', 'outer'], ['chronologue', 'subplot'],
] as const)('a drag in %s from the %s ring', (mode, ring) => {
    beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis); });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

    it('folds the enlarged titles on the move that starts it, before looking for a target', () => {
        const { press, move, end, dragging } = wheel(mode, ring);
        press();
        move(6);
        expect(calls).toEqual([]);
        move(8);
        expect(dragging()).toBe(true);
        expect(calls).toEqual(['fold', 'find target']);
        end();
    });

    it('folds the enlarged titles when a still hold starts it', () => {
        const { press, end, dragging } = wheel(mode, ring);
        press();
        vi.advanceTimersByTime(499);
        expect(calls).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(dragging()).toBe(true);
        expect(calls).toEqual(['fold']);
        end();
    });
});
