import { beforeEach, describe, expect, it } from 'vitest';
import { setupSceneContextMenu } from './SceneContextMenu';
import { isHoldingStill } from './sceneHold';

type Handler = (evt: unknown) => void;

/** The scenes whose menu was asked for: opening a menu looks up the scene's note. */
const opened: string[] = [];

/** A timeline stood in for: one scene, and the window its presses are followed on. */
function makeTimeline() {
    const onWindow = new Map<string, Set<Handler>>();
    const onSvg = new Map<string, Handler>();
    const closing: Array<() => void> = [];
    const win = {
        addEventListener: (type: string, handler: Handler) => { (onWindow.get(type) ?? onWindow.set(type, new Set()).get(type))?.add(handler); },
        removeEventListener: (type: string, handler: Handler) => { onWindow.get(type)?.delete(handler); },
    };
    const group = { getAttribute: (name: string) => (name === 'data-path' ? encodeURIComponent('Book/1 A.md') : null), closest: () => group, querySelector: () => null };
    const view = {
        plugin: { app: { vault: { getAbstractFileByPath: (path: string) => { opened.push(path); return null; } } }, settings: {} },
        renderScope: {
            register: (cb: () => void) => { closing.push(cb); },
            registerDomEvent: (_el: unknown, type: string, handler: Handler) => { onSvg.set(type, handler); },
        },
    };
    setupSceneContextMenu(view as never, { win } as never);
    const pointer = (pointerType: string, x: number, y: number, more = {}) => ({ pointerType, button: 0, isPrimary: true, pointerId: 1, clientX: x, clientY: y, ...more });
    const send = (type: string, evt: unknown) => [...(onWindow.get(type) ?? [])].forEach(handler => handler(evt));
    return {
        press: (type: string, x = 100, y = 100, more = {}) => onSvg.get('pointerdown')?.(pointer(type, x, y, more)),
        move: (x: number, y: number) => send('pointermove', pointer('touch', x, y)),
        lift: (x = 100) => send('pointerup', pointer('touch', x, 100)),
        cancel: () => send('pointercancel', pointer('touch', 100, 100)),
        rightClick: () => onSvg.get('contextmenu')?.({ target: group, preventDefault() {}, stopPropagation() {} }),
        redraw: () => closing.forEach(cb => cb()),
        followed: () => [...onWindow.values()].reduce((sum, set) => sum + set.size, 0),
    };
}

describe('the scene menu while a finger holds a scene', () => {
    beforeEach(() => { opened.length = 0; });

    it('does not open a waiting menu when only the release reached another ring', () => {
        const timeline = makeTimeline();
        timeline.press('touch');
        timeline.rightClick();
        timeline.lift(168);
        expect(opened).toHaveLength(0);
        expect(timeline.followed()).toBe(0);
    });

    for (const type of ['touch', 'pen']) {
        it(`waits until the ${type} lifts`, () => {
            const timeline = makeTimeline();
            timeline.press(type);
            timeline.rightClick();
            expect(opened).toHaveLength(0);
            timeline.move(103, 98);
            expect(isHoldingStill()).toBe(true);
            timeline.lift();
            expect(opened).toHaveLength(1);
            expect(isHoldingStill()).toBe(false);
            expect(timeline.followed()).toBe(0);
        });
    }

    it('never opens once the finger has dragged, even back to where it started', () => {
        const timeline = makeTimeline();
        timeline.press('touch');
        timeline.rightClick();
        timeline.move(140, 160);
        expect(isHoldingStill()).toBe(false);
        timeline.move(100, 100);
        timeline.lift();
        expect(opened).toHaveLength(0);
    });

    it('never opens for a hold that comes after the drag began', () => {
        const timeline = makeTimeline();
        timeline.press('touch');
        timeline.move(140, 160);
        timeline.rightClick();
        timeline.lift();
        expect(opened).toHaveLength(0);
    });

    it('never opens when a second finger lands, the iPad takes the press, or the timeline redraws', () => {
        const pinch = makeTimeline();
        pinch.press('touch');
        pinch.press('touch', 200, 200, { isPrimary: false, pointerId: 2 });
        pinch.rightClick();
        pinch.lift();
        const taken = makeTimeline();
        taken.press('touch');
        taken.rightClick();
        taken.cancel();
        taken.lift();
        const redrawn = makeTimeline();
        redrawn.press('touch');
        redrawn.rightClick();
        redrawn.redraw();
        redrawn.lift();
        expect(opened).toHaveLength(0);
        expect(pinch.followed() + taken.followed() + redrawn.followed()).toBe(0);
    });

    it('opens at once for a mouse', () => {
        const timeline = makeTimeline();
        timeline.press('mouse');
        timeline.rightClick();
        expect(opened).toHaveLength(1);
    });
});
