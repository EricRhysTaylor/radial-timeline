import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('../interactions/SceneInteractionManager', () => ({
    SceneInteractionManager: class {
        constructor(_: unknown, private readonly svg: SVGSVGElement) {}
        setTitleExpansionEnabled(): void {}
        onSceneHover(): void { this.svg.classList.add('scene-hover'); calls.push('hover'); }
        onSceneLeave(): void { calls.push('leave'); }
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

import { setupAllScenesDelegatedHover } from './AllScenesMode';
import { setupChronologueMode } from './ChronologueMode';
import { setupMainPlotMode } from './MainPlotMode';
import type { RadialTimelineView } from '../TimeLineView';

type Handler = (event: unknown) => void;

/** A timeline with two scenes, and the pointer events its mode listens for. */
function timeline(mode: 'narrative' | 'progress' | 'chronologue') {
    const scene = (id: string) => {
        const group = {
            closest: () => group, contains: (node: unknown) => node === group,
            getAttribute: () => null, querySelector: (key: string) => key === '.rt-scene-path' ? { id } : null,
        };
        return group;
    };
    const scenes = [scene('one'), scene('two')];
    const classes = new Set<string>();
    const svg = {
        classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), contains: (name: string) => classes.has(name) },
        contains: (node: unknown) => scenes.some(item => item === node),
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
    const send = (type: string, target: unknown, relatedTarget: unknown = null) =>
        handlers.filter(([name]) => name === type).forEach(([, handler]) => handler({ target, relatedTarget, pointerType: 'mouse' }));
    return { scenes, classes, send };
}

describe.each(['narrative', 'progress', 'chronologue'] as const)('%s hover with two timelines open', mode => {
    beforeEach(() => { calls.length = 0; });

    it('leaves a scene when the pointer jumps to a scene in the other timeline', () => {
        const here = timeline(mode), there = timeline(mode);
        here.send('pointerover', here.scenes[0]);
        expect(here.classes.has('scene-hover')).toBe(true);
        calls.length = 0;
        here.send('pointerout', here.scenes[0], there.scenes[0]);
        expect(calls).toEqual(['leave']);
        expect([...here.classes]).toEqual([]);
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
