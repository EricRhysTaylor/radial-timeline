import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let subplotDrag = false;
vi.mock('../interactions/SubplotRingDragController', () => ({
    isSubplotDragActive: () => subplotDrag, wasRecentlyHandledBySubplotDrag: () => false,
}));
let outerPress = false;
vi.mock('../interactions/OuterRingDragController', async importOriginal => ({
    ...await importOriginal<typeof import('../interactions/OuterRingDragController')>(),
    isDragInteractionActive: () => outerPress,
}));
let stopChronologueHover: () => void;
vi.mock('../interactions/SceneInteractionManager', () => ({
    SceneInteractionManager: class {
        constructor(_: unknown, private readonly svg: SVGSVGElement) {}
        setTitleExpansionEnabled(): void {}
        onHoverResolved?: (group: Element, id: string) => void;
        onSceneHover(group: Element, id: string, event: { resting?: Element }): void {
            const resolved = event.resting ?? group;
            this.onHoverResolved?.(resolved, resolved.querySelector('.rt-scene-path')?.id ?? id);
            if (this.svg.classList.contains('rt-global-fade')) calls.push('early fade');
            this.svg.classList.add('scene-hover');
            calls.push('hover');
        }
        onSceneLeave(): void { calls.push('leave'); }
        onMouseMove(): void { calls.push('move'); }
    },
}));
vi.mock('../interactions/ChronologueShiftController', () => ({ setupChronologueShiftController: (_view: unknown, _svg: unknown, stop: () => void) => { stopChronologueHover = stop; } }));
vi.mock('../../chronologue/timeReferences/interactions', () => ({ setupTimeReferenceInteractions: () => {} }));
vi.mock('../interactions/SceneContextMenu', () => ({ setupSceneContextMenu: () => {} }));
vi.mock('../interactions/TimetableLink', () => ({ linkSceneHoverToTimetable: () => {} }));
vi.mock('../interactions/touchTap', async importOriginal => ({
    ...await importOriginal<typeof import('../interactions/touchTap')>(), clearOnTapAway: () => {},
}));

import { setupAllScenesDelegatedHover } from './AllScenesMode';
import { setupChronologueMode } from './ChronologueMode';
import { setupMainPlotMode } from './MainPlotMode';
import type { RadialTimelineView } from '../TimeLineView';

type Handler = (event: unknown) => void;

/** A timeline with two scenes, and the pointer events its mode listens for. */
function timeline(mode: 'narrative' | 'progress' | 'chronologue', pointerType: 'mouse' | 'pen' | 'touch' = 'mouse') {
    const scene = (id: string) => {
        const group = {
            closest: () => group, contains: (node: unknown) => node === group,
            getAttribute: () => null, querySelector: (key: string) => key === '.rt-scene-path' ? { id } : null,
        };
        return group;
    };
    const scenes = [scene('one'), scene('two')];
    const classes = new Set<string>();
    const gap = { closest: () => null };
    const svg = {
        ownerDocument: { defaultView: globalThis },
        classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), contains: (name: string) => classes.has(name) },
        contains: (node: unknown) => node === gap || scenes.some(item => item === node),
        getAttribute: () => null, addEventListener: () => {}, removeEventListener: () => {},
        querySelector: () => null, querySelectorAll: () => [],
    };
    const handlers: Array<[string, Handler]> = [];
    const view = {
        currentMode: mode, chronologueState: { shift: false, alien: false }, sceneDetails: { pinned: null, hover: () => {} },
        plugin: { settings: { actCount: 3, timelineScope: 'saga' } },
        renderScope: { register: () => {}, registerDomEvent: (_: unknown, type: string, handler: Handler) => handlers.push([type, handler]) },
    } as unknown as RadialTimelineView; // SAFE: stub exposes only what the hover handlers read
    const wheel = svg as unknown as SVGSVGElement; // SAFE: stub exposes only the hover handlers' DOM operations
    if (mode === 'chronologue') setupChronologueMode(view, wheel);
    else if (mode === 'progress') setupMainPlotMode(view, wheel);
    else setupAllScenesDelegatedHover(view, { querySelector: () => svg } as unknown as HTMLElement, []); // SAFE: only finds the wheel
    const send = (type: string, target: unknown, relatedTarget: unknown = null, resting?: unknown, buttons = 0) =>
        handlers.filter(([name]) => name === type).forEach(([, handler]) => handler({ target, relatedTarget, resting, buttons, pointerType }));
    const press = (type: string, target: unknown, relatedTarget: unknown = null) => send(type, target, relatedTarget, undefined, 1);
    return { scenes, classes, press, send, view, gap };
}

it('enters Chronologue without restyling the wheel before the manager measures it', () => {
    const wheel = timeline('chronologue');
    calls.length = 0;
    wheel.send('pointerover', wheel.scenes[0]);
    expect(calls).toEqual(['hover']);
});

it.each(['touch', 'pen'] as const)('replaces a tapped Chronologue synopsis once when a %s selects another scene', pointer => {
    const { scenes, send } = timeline('chronologue', pointer);
    calls.length = 0;
    send('pointerover', scenes[0]);
    // A lift can leave the synopsis on screen without sending pointerout.
    send('pointerover', scenes[1]);
    expect(calls).toEqual(['hover', 'leave', 'hover']);
    stopChronologueHover();
    expect(calls.at(-1)).toBe('leave');
});

it.each(['touch', 'pen'] as const)('clears a retained %s preview on lift during a subplot drag', pointer => {
    const { scenes, classes, send } = timeline('progress', pointer);
    send('pointerover', scenes[0]);
    calls.length = 0;
    subplotDrag = true;
    try {
        send('pointerout', scenes[0]);
        expect(calls).toEqual(['leave']);
        expect(classes.has('scene-hover')).toBe(false);
    } finally {
        subplotDrag = false;
    }
    send('pointerover', scenes[1]);
    expect(calls.at(-1)).toBe('hover');
});

it.each(['pointermove', 'pointerout', 'frame'])('clears Progress hover on %s during subplot drag', event => {
    const { scenes, classes, send } = timeline('progress');
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal('window', {
        requestAnimationFrame: (next: FrameRequestCallback) => { frame = next; return 1; },
        cancelAnimationFrame: () => { frame = undefined; },
    });
    try {
        send('pointerover', scenes[0]);
        calls.length = 0;
        send('pointermove', scenes[0]);
        expect(frame).toBeDefined();
        subplotDrag = true;
        classes.add('rt-dragging-subplot');
        if (event !== 'frame') send(event, scenes[0], scenes[0]);
        frame?.(0);
        expect(classes.has('scene-hover')).toBe(false);
        expect(calls).toEqual(['leave']);
        classes.delete('rt-dragging-subplot');
        subplotDrag = false;
        send('pointerover', scenes[0]);
        expect(calls.at(-1)).toBe('hover');
        expect(classes.has('scene-hover')).toBe(true);
    } finally {
        subplotDrag = false;
        vi.unstubAllGlobals();
    }
});

describe('a mouse press that moves a pixel or two', () => {
    beforeEach(() => {
        calls.length = 0;
        vi.stubGlobal('window', {
            requestAnimationFrame: (next: FrameRequestCallback) => { next(0); return 1; }, cancelAnimationFrame: () => {},
        });
    });
    afterEach(() => { subplotDrag = false; outerPress = false; vi.unstubAllGlobals(); });

    it.each(['narrative', 'progress'] as const)('cancels a gap leave when a press returns to its %s scene', mode => {
        vi.useFakeTimers();
        try {
            const { scenes, classes, press, send, gap } = timeline(mode);
            send('pointerover', scenes[0]);
            calls.length = 0;
            press('pointerdown', scenes[0]);
            press('pointerout', scenes[0], gap);
            vi.advanceTimersByTime(35);
            press('pointerover', scenes[0], gap);
            vi.advanceTimersByTime(100);
            expect(calls).toEqual([]);
            expect(classes.has('scene-hover')).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        ['narrative', 'outer'], ['narrative', 'subplot'], ['progress', 'subplot'],
        ['chronologue', 'outer'], ['chronologue', 'subplot'],
    ] as const)('keeps the enlarged titles of %s in place, pressed on the %s ring', (mode, ring) => {
        const { scenes, classes, press, send } = timeline(mode);
        send('pointerover', scenes[0]);
        calls.length = 0;
        if (ring === 'subplot') subplotDrag = true;
        else outerPress = true;
        press('pointermove', scenes[0]);
        press('pointerout', scenes[0], scenes[0]);
        press('pointerover', scenes[0], scenes[0]);
        expect(calls).toEqual([]);
        expect(classes.has('scene-hover')).toBe(true);
    });

    it.each([['narrative', 'outer'], ['narrative', 'subplot'], ['progress', 'subplot']] as const)(
        'keeps the enlarged titles of %s for a click on the %s ring straight after a move', (mode, ring) => {
            let frame: FrameRequestCallback | undefined;
            vi.stubGlobal('window', {
                requestAnimationFrame: (next: FrameRequestCallback) => { frame = next; return 1; },
                cancelAnimationFrame: () => { frame = undefined; },
            });
            const { scenes, classes, press, send } = timeline(mode);
            send('pointerover', scenes[0]);
            calls.length = 0;
            send('pointermove', scenes[0]);
            expect(frame).toBeDefined();
            press('pointerdown', scenes[0]);
            if (ring === 'subplot') subplotDrag = true;
            else outerPress = true;
            frame?.(0);
            expect(calls).toEqual([]);
            expect(classes.has('scene-hover')).toBe(true);
        });

    // Beside a seam the hovered scene can hold only the pointer's own spot, so any move lands on its neighbor.
    // Folding puts the pressed scene back under the pointer; enlarging the neighbor would lose the click.
    it.each([['narrative', 'outer'], ['progress', 'subplot'], ['chronologue', 'outer'], ['chronologue', 'subplot']] as const)(
        'folds %s, pressed on the %s ring, when the press slips onto the next scene, until the button is up', (mode, ring) => {
            const { scenes, press, send } = timeline(mode);
            send('pointerover', scenes[0]);
            calls.length = 0;
            if (ring === 'subplot') subplotDrag = true;
            else outerPress = true;
            press('pointerout', scenes[0], scenes[1]);
            press('pointerover', scenes[1], scenes[0]);
            press('pointerout', scenes[1], scenes[0]);
            press('pointerover', scenes[0], scenes[1]);
            expect(new Set(calls)).toEqual(new Set(['leave']));
            subplotDrag = false;
            outerPress = false;
            send('pointerover', scenes[1], scenes[0]);
            expect(calls.at(-1)).toBe('hover');
        });

    it('shows a scene a pen touches, though a pen on the screen counts as pressed', () => {
        const { scenes, press, send } = timeline('chronologue', 'pen');
        send('pointerover', scenes[0]);
        calls.length = 0;
        press('pointerover', scenes[1]);
        expect(calls).toEqual(['leave', 'hover']);
    });

    it.each(['narrative', 'progress', 'chronologue'] as const)('still clears %s once the press is a drag', mode => {
        const { scenes, classes, press, send } = timeline(mode);
        send('pointerover', scenes[0]);
        calls.length = 0;
        subplotDrag = true;
        classes.add('rt-dragging-subplot');
        press('pointermove', scenes[0]);
        expect(calls).toEqual(['leave']);
    });
});

it('skips Chronologue hover across scenes during a date drag and resumes after release', () => {
    const { scenes, classes, send } = timeline('chronologue');
    calls.length = 0;
    classes.add('rt-dragging-outer');
    for (const scene of scenes) {
        send('pointerover', scene);
        send('pointermove', scene);
    }
    expect(calls).toEqual([]);
    classes.delete('rt-dragging-outer');
    send('pointerover', scenes[0]);
    expect(calls).toEqual(['hover']);
});

it.each(['shift', 'alien'] as const)('restores Chronologue before %s and resumes hover after it', key => {
    const { scenes, classes, send, view } = timeline('chronologue');
    calls.length = 0;
    send('pointerover', scenes[0]);
    send('pointermove', scenes[0]);
    stopChronologueHover();
    view.chronologueState[key] = true;
    send('pointerover', scenes[1]);
    send('pointermove', scenes[1]);
    expect(calls).toEqual(['hover', 'move', 'leave']);
    expect([...classes]).toEqual([]);
    view.chronologueState[key] = false;
    send('pointerover', scenes[0]);
    expect(calls.at(-1)).toBe('hover');
});

describe.each(['narrative', 'progress', 'chronologue'] as const)('%s hover with two timelines open', mode => {
    beforeEach(() => { calls.length = 0; });

    it('keeps the tapped synopsis visible when a finger lifts', () => {
        const { scenes, send, classes } = timeline(mode, 'touch');
        send('pointerover', scenes[0]);
        calls.length = 0;
        send('pointerout', scenes[0]);
        expect(calls).toEqual([]);
        expect(classes.has('scene-hover')).toBe(true);
    });

    it('leaves a scene when the pointer jumps to a scene in the other timeline', () => {
        const here = timeline(mode), there = timeline(mode);
        here.send('pointerover', here.scenes[0]);
        expect(here.classes.has('scene-hover')).toBe(true);
        calls.length = 0;
        here.send('pointerout', here.scenes[0], there.scenes[0]);
        expect(calls).toEqual(['leave']);
        expect([...here.classes]).toEqual([]);
    });

    it('can immediately re-enter a scene displaced by the previous lens', () => {
        const { scenes, send } = timeline(mode);
        send('pointerover', scenes[0], null, scenes[1]);
        calls.length = 0;
        send('pointerover', scenes[0]);
        expect(calls).toEqual(['hover']);
    });

    it('swaps scenes in one timeline without leaving first', () => {
        const { scenes, classes, send } = timeline(mode);
        send('pointerover', scenes[0]);
        calls.length = 0;
        send('pointerout', scenes[0], scenes[1]);
        send('pointerover', scenes[1], scenes[0]);
        expect(calls).toEqual(['hover']);
        expect(classes.has('scene-hover')).toBe(true);
    });
});
