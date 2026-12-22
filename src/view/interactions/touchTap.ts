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

/**
 * The longest wait between a pointer lifting and the click it makes. Engines
 * send the click in the same turn; this only has to be shorter than a person
 * takes to act twice.
 */
const CLICK_AFTER_LIFT_MS = 700;

/** The clicks already asked about, and the answer each got. Weak, so a click never keeps a closed timeline in memory. */
const answered = new WeakMap<Event, boolean>();

/** The last pointer that lifted, in any window: what it was and when (the event clock). */
let lastLift: { touch: boolean; at: number } | null = null;

/** A finger, not a mouse, trackpad or pen. Ask this of a pointer event, never of a click. */
export function isTouch(event: Event): boolean {
    return (event as PointerEvent).pointerType === 'touch';
}

/**
 * Whether a finger made this click. A click's own pointerType can't be trusted:
 * WebKit (iPad) builds the click after a tap from a mouse event it makes up, so
 * the click does not say 'touch'. The pointer that lifted just before it does.
 */
export function isTouchClick(click: Event): boolean {
    if (isTouch(click)) return true;
    if (!lastLift) return false;
    const since = click.timeStamp - lastLift.at;
    return lastLift.touch && since >= 0 && since <= CLICK_AFTER_LIFT_MS;
}

/** Remember each pointer as it lifts, before anything else hears of it. */
function notePointerLifts(scope: Component, doc: Document): void {
    scope.registerDomEvent(doc, 'pointerup', (event: PointerEvent) => {
        lastLift = { touch: isTouch(event), at: event.timeStamp };
    }, { capture: true });
}

/**
 * Call on a scene click before opening it. True when this was the first finger
 * tap on the scene: its synopsis stays up and the caller does not open it.
 */
export function firstTapShowsScene(svg: SVGSVGElement, group: Element, event: Event): boolean {
    // One click gets one answer. Gossamer listens for a beat's click on the beat and on the
    // timeline, and a second listener asking about the same click must not count as a second tap.
    const given = answered.get(event);
    if (given !== undefined) return given;
    const shows = isTouchClick(event) && shownByTap.get(svg) !== group;
    if (shows) shownByTap.set(svg, group);
    else shownByTap.delete(svg);
    answered.set(event, shows);
    return shows;
}

/**
 * A finger tap anywhere but a scene, a synopsis or the button that pins it puts away a synopsis
 * that a finger brought up, and the next tap on a scene reads again. A lifted
 * finger leaves the synopsis up (no pointerout), whether it tapped or swiped
 * across the scene, so both are remembered here. The timeline hears only taps
 * on itself, so this listens on its whole window.
 */
export function clearOnTapAway(
    scope: Component, svg: SVGSVGElement, isScene: (target: Element) => boolean, clear: () => void
): void {
    notePointerLifts(scope, svg.ownerDocument);
    scope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (event: PointerEvent) => {
        const target = event.target as Element | null;
        if (isTouch(event) && target?.closest && isScene(target)) raisedByFinger.add(svg);
    });
    scope.registerDomEvent(svg.ownerDocument, 'pointerdown', (event: PointerEvent) => {
        if (!isTouch(event) || !(raisedByFinger.has(svg) || shownByTap.has(svg))) return;
        const target = event.target as Element | null;
        if (target?.closest && ((svg.contains(target) && isScene(target)) || target.closest('.ert-scene-details, .ert-scene-details-toggle'))) return;
        raisedByFinger.delete(svg);
        shownByTap.delete(svg);
        clear();
    });
}
