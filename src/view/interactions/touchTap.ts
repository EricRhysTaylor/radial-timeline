/**
 * A touch screen has no hover. On a finger tap, the first tap on a scene shows
 * its synopsis (what hovering shows with a mouse), and a second tap on the same
 * scene opens it. Mouse, trackpad and pen are unchanged.
 */

import type { Component } from 'obsidian';

/** The scene each timeline is showing after a first finger tap. */
const shownByTap = new WeakMap<SVGSVGElement, Element>();

/** Timelines where a finger brought up a synopsis, by a tap or by a swipe across a scene. */
const raisedByFinger = new WeakSet<SVGSVGElement>();

/** The pointer that last pressed down in each timeline's window. */
const lastPressType = new WeakMap<SVGSVGElement, string>();

/** A finger, not a mouse, trackpad or pen. */
export function isTouch(event: Event): boolean {
    return (event as PointerEvent).pointerType === 'touch';
}

/**
 * Call on a scene click before opening it. True when this was the first finger
 * tap on the scene: its synopsis stays up and the caller does not open it.
 */
export function firstTapShowsScene(svg: SVGSVGElement, group: Element, event: Event): boolean {
    // WebKit (Obsidian on iPhone and iPad) can deliver a tap's click as a plain
    // mouse event with no pointerType; the pointerdown before it still names the finger.
    const type = (event as Partial<PointerEvent>).pointerType ?? lastPressType.get(svg);
    if (type !== 'touch' || shownByTap.get(svg) === group) {
        shownByTap.delete(svg);
        return false;
    }
    shownByTap.set(svg, group);
    return true;
}

/**
 * A finger tap anywhere but a scene or a pinned synopsis puts away a synopsis
 * that a finger brought up, and the next tap on a scene reads again. A lifted
 * finger leaves the synopsis up (no pointerout), whether it tapped or swiped
 * across the scene, so both are remembered here. The timeline hears only taps
 * on itself, so this listens on its whole window.
 */
export function clearOnTapAway(
    scope: Component, svg: SVGSVGElement, isScene: (target: Element) => boolean, clear: () => void
): void {
    scope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (event: PointerEvent) => {
        const target = event.target as Element | null;
        if (isTouch(event) && target?.closest && isScene(target)) raisedByFinger.add(svg);
    });
    scope.registerDomEvent(svg.ownerDocument, 'pointerdown', (event: PointerEvent) => {
        lastPressType.set(svg, event.pointerType);
        if (!isTouch(event) || !(raisedByFinger.has(svg) || shownByTap.has(svg))) return;
        const target = event.target as Element | null;
        if (target?.closest && ((svg.contains(target) && isScene(target)) || target.closest('.ert-scene-details'))) return;
        raisedByFinger.delete(svg);
        shownByTap.delete(svg);
        clear();
    });
}
