import { describe, expect, it, vi } from 'vitest';
import { clearOnTapAway, firstTapShowsScene, isTouch } from './touchTap';

const finger = { pointerType: 'touch' } as unknown as Event;
const mouse = { pointerType: 'mouse' } as unknown as Event;
const plainClick = {} as Event;

describe('touch tap: read first, open second', () => {
    it('a first finger tap shows the scene and a second on the same scene opens it', () => {
        const svg = {} as SVGSVGElement;
        const scene = {} as Element;
        expect(firstTapShowsScene(svg, scene, finger)).toBe(true);
        expect(firstTapShowsScene(svg, scene, finger)).toBe(false);
        // After opening, the next tap reads again.
        expect(firstTapShowsScene(svg, scene, finger)).toBe(true);
    });

    it('a tap on another scene shows that scene instead of opening it', () => {
        const svg = {} as SVGSVGElement;
        const a = {} as Element;
        const b = {} as Element;
        expect(firstTapShowsScene(svg, a, finger)).toBe(true);
        expect(firstTapShowsScene(svg, b, finger)).toBe(true);
        expect(firstTapShowsScene(svg, b, finger)).toBe(false);
    });

    it('a mouse click always opens, and clears a finger tap', () => {
        const svg = {} as SVGSVGElement;
        const scene = {} as Element;
        expect(firstTapShowsScene(svg, scene, mouse)).toBe(false);
        expect(firstTapShowsScene(svg, scene, plainClick)).toBe(false);
        expect(firstTapShowsScene(svg, scene, finger)).toBe(true);
        expect(firstTapShowsScene(svg, scene, mouse)).toBe(false);
        expect(firstTapShowsScene(svg, scene, finger)).toBe(true);
    });

    it('a tap whose click carries no pointer type (WebKit) still reads first', () => {
        const handlers: Record<string, (e: unknown) => void> = {};
        const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { handlers[type] = handler; } };
        const scene = { closest: () => ({}), contains: (node: unknown) => node === scene };
        const svg = { ownerDocument: {}, contains: () => true } as unknown as SVGSVGElement;
        clearOnTapAway(scope as never, svg, () => true, vi.fn());
        handlers.pointerdown({ pointerType: 'touch', target: scene });
        expect(firstTapShowsScene(svg, scene as unknown as Element, plainClick)).toBe(true);
        handlers.pointerdown({ pointerType: 'touch', target: scene });
        expect(firstTapShowsScene(svg, scene as unknown as Element, plainClick)).toBe(false);
        // A mouse press before a plain click opens at once, as before.
        handlers.pointerdown({ pointerType: 'mouse', target: scene });
        expect(firstTapShowsScene(svg, scene as unknown as Element, plainClick)).toBe(false);
    });

    it('a plain click with no finger press on that scene just before it opens at once', () => {
        const handlers: Record<string, (e: unknown) => void> = {};
        const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { handlers[type] = handler; } };
        const element = (isScene: boolean) => {
            const el: { closest: () => unknown; contains: (node: unknown) => boolean } = {
                closest: () => (isScene ? {} : null),
                contains: node => node === el,
            };
            return el;
        };
        const scene = element(true);
        const other = element(true);
        const elsewhere = element(false);
        const inside = new Set<unknown>([scene, other]);
        const svg = { ownerDocument: {}, contains: (node: unknown) => inside.has(node) } as unknown as SVGSVGElement;
        clearOnTapAway(scope as never, svg, target => (target as unknown as { closest(): unknown }).closest() !== null, vi.fn());
        const click = (el: unknown) => firstTapShowsScene(svg, el as Element, plainClick);

        // A finger touches somewhere else in the window; a keyboard click on a scene opens it.
        handlers.pointerdown({ pointerType: 'touch', target: elsewhere });
        expect(click(scene)).toBe(false);

        // A finger press that the system cancels (a scroll) is forgotten.
        handlers.pointerdown({ pointerType: 'touch', target: scene });
        handlers.pointercancel({ pointerType: 'touch', target: scene });
        expect(click(scene)).toBe(false);

        // A finger press on one scene does not make a plain click on another a tap.
        handlers.pointerdown({ pointerType: 'touch', target: other });
        expect(click(scene)).toBe(false);

        // A tap is used once: the keyboard click after it opens the scene.
        handlers.pointerdown({ pointerType: 'touch', target: scene });
        expect(click(scene)).toBe(true);
        expect(click(scene)).toBe(false);
        expect(click(other)).toBe(false);
    });

    it('a finger tap away from the scenes puts the synopsis away and starts over', () => {
        const handlers: Record<string, (e: unknown) => void> = {};
        const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { handlers[type] = handler; } };
        const onTap = (e: unknown) => handlers.pointerdown?.(e);
        const inside = new Set<unknown>();
        const svg = { ownerDocument: {}, contains: (node: unknown) => inside.has(node) } as unknown as SVGSVGElement;
        const element = (classes: string[]) => ({ closest: (sel: string) => (classes.some(c => sel.includes(c)) ? {} : null) });
        const scene = element(['rt-scene-group']);
        const blank = element([]);
        const card = element(['ert-scene-details']);
        inside.add(scene);
        inside.add(blank);
        const clear = vi.fn();
        clearOnTapAway(scope as never, svg, target => (target as unknown as { closest(s: string): unknown }).closest('.rt-scene-group') !== null, clear);

        // Nothing shown by a tap yet: a tap anywhere changes nothing.
        onTap({ pointerType: 'touch', target: blank });
        expect(clear).not.toHaveBeenCalled();

        expect(firstTapShowsScene(svg, scene as unknown as Element, finger)).toBe(true);
        // A tap on a scene, or on a pinned synopsis card, keeps it.
        onTap({ pointerType: 'touch', target: scene });
        onTap({ pointerType: 'touch', target: card });
        // A mouse press is not a tap.
        onTap({ pointerType: 'mouse', target: blank });
        expect(clear).not.toHaveBeenCalled();

        onTap({ pointerType: 'touch', target: blank });
        expect(clear).toHaveBeenCalledTimes(1);
        // The next tap on the scene reads it again instead of opening it.
        expect(firstTapShowsScene(svg, scene as unknown as Element, finger)).toBe(true);
    });

    it('a synopsis a finger swiped up, with no tap, is put away by a tap away', () => {
        const handlers: Record<string, (e: unknown) => void> = {};
        const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { handlers[type] = handler; } };
        const inside = new Set<unknown>();
        const svg = { ownerDocument: {}, contains: (node: unknown) => inside.has(node) } as unknown as SVGSVGElement;
        const element = (classes: string[]) => ({ closest: (sel: string) => (classes.some(c => sel.includes(c)) ? {} : null) });
        const scene = element(['rt-scene-group']);
        const blank = element([]);
        inside.add(scene);
        inside.add(blank);
        const clear = vi.fn();
        clearOnTapAway(scope as never, svg, target => (target as unknown as { closest(s: string): unknown }).closest('.rt-scene-group') !== null, clear);

        // A mouse passing over a scene is not a finger.
        handlers.pointerover({ pointerType: 'mouse', target: scene });
        handlers.pointerdown({ pointerType: 'touch', target: blank });
        expect(clear).not.toHaveBeenCalled();

        // A finger crosses a scene and lifts without a click: its synopsis is up.
        handlers.pointerover({ pointerType: 'touch', target: scene });
        handlers.pointerdown({ pointerType: 'touch', target: blank });
        expect(clear).toHaveBeenCalledTimes(1);
        // Put away once; a second tap away changes nothing.
        handlers.pointerdown({ pointerType: 'touch', target: blank });
        expect(clear).toHaveBeenCalledTimes(1);
    });

    it('each timeline keeps its own tapped scene', () => {
        const left = {} as SVGSVGElement;
        const right = {} as SVGSVGElement;
        const scene = {} as Element;
        expect(firstTapShowsScene(left, scene, finger)).toBe(true);
        expect(firstTapShowsScene(right, scene, finger)).toBe(true);
        expect(firstTapShowsScene(left, scene, finger)).toBe(false);
    });

    it('only a finger counts as touch', () => {
        expect(isTouch(finger)).toBe(true);
        expect(isTouch(mouse)).toBe(false);
        expect(isTouch({ pointerType: 'pen' } as unknown as Event)).toBe(false);
        expect(isTouch(plainClick)).toBe(false);
    });
});
