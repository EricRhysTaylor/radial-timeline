import { describe, expect, it, vi } from 'vitest';
import { clearOnTapAway, firstTapShowsScene, isTouch, isTouchClick, leavesSynopsisUp } from './touchTap';

const finger = () => ({ pointerType: 'touch' } as unknown as Event);
const mouse = () => ({ pointerType: 'mouse' } as unknown as Event);
const plainClick = () => ({} as Event);

describe('touch tap: read first, open second', () => {
    it('a first finger tap shows the scene and a second on the same scene opens it', () => {
        const svg = {} as SVGSVGElement;
        const scene = {} as Element;
        expect(firstTapShowsScene(svg, scene, finger())).toBe(true);
        expect(firstTapShowsScene(svg, scene, finger())).toBe(false);
        // After opening, the next tap reads again.
        expect(firstTapShowsScene(svg, scene, finger())).toBe(true);
    });

    it('one click gets one answer, however many listeners ask (a Gossamer beat has two)', () => {
        const svg = {} as SVGSVGElement;
        const beat = {} as Element;
        const firstTap = finger();
        expect(firstTapShowsScene(svg, beat, firstTap)).toBe(true);
        expect(firstTapShowsScene(svg, beat, firstTap)).toBe(true);
        const secondTap = finger();
        expect(firstTapShowsScene(svg, beat, secondTap)).toBe(false);
        expect(firstTapShowsScene(svg, beat, secondTap)).toBe(false);
    });

    it('a tap on another scene shows that scene instead of opening it', () => {
        const svg = {} as SVGSVGElement;
        const a = {} as Element;
        const b = {} as Element;
        expect(firstTapShowsScene(svg, a, finger())).toBe(true);
        expect(firstTapShowsScene(svg, b, finger())).toBe(true);
        expect(firstTapShowsScene(svg, b, finger())).toBe(false);
    });

    it('a mouse click always opens, and clears a finger tap', () => {
        const svg = {} as SVGSVGElement;
        const scene = {} as Element;
        expect(firstTapShowsScene(svg, scene, mouse())).toBe(false);
        expect(firstTapShowsScene(svg, scene, plainClick())).toBe(false);
        expect(firstTapShowsScene(svg, scene, finger())).toBe(true);
        expect(firstTapShowsScene(svg, scene, mouse())).toBe(false);
        expect(firstTapShowsScene(svg, scene, finger())).toBe(true);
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

        expect(firstTapShowsScene(svg, scene as unknown as Element, finger())).toBe(true);
        // A tap on a scene, or on a pinned synopsis card, keeps it.
        onTap({ pointerType: 'touch', target: scene });
        onTap({ pointerType: 'touch', target: card });
        // Nor does the header button that pins it (the hint says to tap that icon).
        onTap({ pointerType: 'touch', target: { closest: (sel: string) => (sel.split(', ').includes('.ert-scene-details-toggle') ? {} : null) } });
        // A mouse press is not a tap.
        onTap({ pointerType: 'mouse', target: blank });
        expect(clear).not.toHaveBeenCalled();

        onTap({ pointerType: 'touch', target: blank });
        expect(clear).toHaveBeenCalledTimes(1);
        // The next tap on the scene reads it again instead of opening it.
        expect(firstTapShowsScene(svg, scene as unknown as Element, finger())).toBe(true);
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
        expect(firstTapShowsScene(left, scene, finger())).toBe(true);
        expect(firstTapShowsScene(right, scene, finger())).toBe(true);
        expect(firstTapShowsScene(left, scene, finger())).toBe(false);
    });

    it('a click that hides its finger (iPad) still reads first: the lifted pointer says what it was', () => {
        const handlers: Record<string, (e: unknown) => void> = {};
        const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { handlers[type] = handler; } };
        const svg = { ownerDocument: {}, contains: () => false } as unknown as SVGSVGElement;
        const scene = {} as Element;
        clearOnTapAway(scope as never, svg, () => false, () => undefined);
        // WebKit: the finger lifts as 'touch', then the click arrives as 'mouse'.
        const webkitClick = (at: number) => ({ pointerType: 'mouse', timeStamp: at } as unknown as Event);

        handlers.pointerup({ pointerType: 'touch', timeStamp: 1000 });
        expect(isTouchClick(webkitClick(1004))).toBe(true);
        expect(firstTapShowsScene(svg, scene, webkitClick(1004))).toBe(true);
        handlers.pointerup({ pointerType: 'touch', timeStamp: 3000 });
        expect(firstTapShowsScene(svg, scene, webkitClick(3004))).toBe(false);

        // A mouse or trackpad lifts as 'mouse': its click opens at once.
        handlers.pointerup({ pointerType: 'mouse', timeStamp: 5000 });
        expect(isTouchClick(webkitClick(5004))).toBe(false);
        expect(firstTapShowsScene(svg, scene, webkitClick(5004))).toBe(false);

        // A click long after the finger lifted (a key press, a script) is not a tap.
        handlers.pointerup({ pointerType: 'touch', timeStamp: 7000 });
        expect(isTouchClick(webkitClick(9000))).toBe(false);
        expect(isTouchClick(webkitClick(6990))).toBe(false);
    });

    it('a tap whose click carries no pointer type at all still reads first', () => {
        const handlers: Record<string, (e: unknown) => void> = {};
        const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { handlers[type] = handler; } };
        const svg = { ownerDocument: {}, contains: () => false } as unknown as SVGSVGElement;
        const scene = {} as Element;
        clearOnTapAway(scope as never, svg, () => false, () => undefined);
        const bareClick = (at: number) => ({ timeStamp: at } as unknown as Event);

        handlers.pointerup({ pointerType: 'touch', timeStamp: 11000 });
        expect(firstTapShowsScene(svg, scene, bareClick(11004))).toBe(true);
        handlers.pointerup({ pointerType: 'touch', timeStamp: 13000 });
        expect(firstTapShowsScene(svg, scene, bareClick(13004))).toBe(false);
        // A mouse press before a bare click opens at once.
        handlers.pointerup({ pointerType: 'mouse', timeStamp: 15000 });
        expect(firstTapShowsScene(svg, scene, bareClick(15004))).toBe(false);
    });

    describe('a pen (Apple Pencil)', () => {
        /** A timeline with two scenes, and every listener on it, called in the order the page would. */
        const penTimeline = () => {
            const handlers: Record<string, ((e: unknown) => void)[]> = {};
            const scope = { registerDomEvent: (_el: unknown, type: string, handler: (e: unknown) => void) => { (handlers[type] ??= []).push(handler); } };
            const scene = (path: string) => {
                const el = { getAttribute: () => path, closest: (sel: string) => (sel.includes('.rt-scene-group') ? el : null) };
                return el as unknown as Element;
            };
            const [a, b, blank] = [scene('a.md'), scene('b.md'), { closest: () => null } as unknown as Element];
            const svg = { ownerDocument: {}, contains: () => true } as unknown as SVGSVGElement;
            const clear = vi.fn();
            clearOnTapAway(scope as never, svg, target => target !== blank, clear);
            const send = (type: string, target: Element, at: number, buttons = 0, pointerType = 'pen') => {
                const event = { type, target, timeStamp: at, buttons, pointerType } as unknown as Event;
                handlers[type]?.forEach(handler => handler(event));
                return event;
            };
            /** Down and up with nothing before it, as a Pencil that can't hover sends it. Answers: does the synopsis stay, and is this a first tap? */
            const tap = (target: Element, at: number) => {
                send('pointerover', target, at);
                send('pointerdown', target, at, 1);
                send('pointerup', target, at + 60);
                const stays = leavesSynopsisUp(svg, { pointerType: 'pen' } as unknown as Event);
                const first = target !== blank && firstTapShowsScene(svg, target, { pointerType: 'mouse', timeStamp: at + 62 } as unknown as Event);
                return { stays, first };
            };
            return { svg, a, b, blank, clear, send, tap };
        };

        it('clears a stationary pen hold after the menu consumes its click', () => {
            const { a, blank, clear, send } = penTimeline();
            send('pointerdown', a, 30000, 1);
            send('pointerup', a, 31000);
            send('pointerdown', blank, 33000, 1);
            expect(clear).toHaveBeenCalledTimes(1);
        });

        it('that does not hover reads first and opens second, and its synopsis stays up when it lifts', () => {
            const { a, b, tap } = penTimeline();
            expect(tap(a, 20000)).toEqual({ stays: true, first: true });
            expect(tap(a, 22000).first).toBe(false);
            expect(tap(a, 24000)).toEqual({ stays: true, first: true });
            expect(tap(b, 26000)).toEqual({ stays: true, first: true });
        });

        it('that hovered over the scene has shown it already, so one tap opens it', () => {
            const { svg, a, send } = penTimeline();
            send('pointerover', a, 30000);
            send('pointermove', a, 30500);
            send('pointerdown', a, 30600, 1);
            send('pointerup', a, 30660);
            expect(firstTapShowsScene(svg, a, { pointerType: 'mouse', timeStamp: 30662 } as unknown as Event)).toBe(false);
            expect(leavesSynopsisUp(svg, { pointerType: 'pen' } as unknown as Event)).toBe(false);
        });

        it('that only passed on its way down reads first, and the synopsis outlasts it lifting away', () => {
            const { svg, a, send } = penTimeline();
            send('pointerover', a, 40000);
            send('pointermove', a, 40050);
            send('pointerdown', a, 40120, 1);
            send('pointerup', a, 40180);
            expect(firstTapShowsScene(svg, a, { pointerType: 'mouse', timeStamp: 40182 } as unknown as Event)).toBe(true);
            send('pointermove', a, 40220);
            expect(leavesSynopsisUp(svg, { pointerType: 'pen' } as unknown as Event)).toBe(true);
        });

        it('hovering on to another scene lets go of the tapped one', () => {
            const { svg, a, b, send, tap } = penTimeline();
            expect(tap(a, 50000).first).toBe(true);
            send('pointerover', b, 51000);
            send('pointermove', b, 51010);
            expect(leavesSynopsisUp(svg, { pointerType: 'pen' } as unknown as Event)).toBe(false);
        });

        it('tapping away from the scenes puts the synopsis away', () => {
            const { a, blank, clear, tap } = penTimeline();
            tap(a, 60000);
            expect(clear).not.toHaveBeenCalled();
            tap(blank, 61000);
            expect(clear).toHaveBeenCalledTimes(1);
            expect(tap(a, 62000).first).toBe(true);
        });
    });

    it('only a finger counts as touch', () => {
        expect(isTouch(finger())).toBe(true);
        expect(isTouch(mouse())).toBe(false);
        expect(isTouch({ pointerType: 'pen' } as unknown as Event)).toBe(false);
        expect(isTouch(plainClick())).toBe(false);
    });
});
