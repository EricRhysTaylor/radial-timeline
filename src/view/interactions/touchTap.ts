/**
 * A touch screen has no hover. On a finger tap, the first tap on a scene shows
 * its synopsis (what hovering shows with a mouse), and a second tap on the same
 * scene opens it. A pen that touches down without hovering first reads the same
 * way; one that hovered over the scene has shown the synopsis already, so its
 * tap opens the scene, as a mouse click does. Mouse and trackpad are unchanged.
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

/** How long a pen hovers over a scene before its synopsis counts as shown. Shorter is a pen on its way down to tap. */
const PEN_HOVER_MS = 300;

/** What a tap can land on: a scene, beat or backdrop, or a Gossamer score. */
const TAP_TARGET = '.rt-scene-group, .rt-gossamer-score-text';

/** The scene a pen (or the mouse some systems report for a hovering pen) came over, and when. */
let hovered: { target: Element; at: number } | null = null;

/** The pen came down without hovering over its scene first, so this tap reads as a finger's does. */
let penTapsLikeFinger = false;

/** The clicks already asked about, and the answer each got. Weak, so a click never keeps a closed timeline in memory. */
const answered = new WeakMap<Event, boolean>();

/** The last pointer that lifted, in any window: what it was and when (the event clock). */
let lastLift: { touch: boolean; at: number } | null = null;

/** A finger, not a mouse, trackpad or pen. Ask this of a pointer event, never of a click. */
export function isTouch(event: Event): boolean {
    return (event as PointerEvent).pointerType === 'touch';
}

export function isPen(event: Event): boolean {
    return (event as PointerEvent).pointerType === 'pen';
}

/**
 * Whether the synopsis stays up when this pointer leaves a scene: always for a
 * lifted finger, and for a pen whose tap brought the synopsis up.
 */
export function leavesSynopsisUp(svg: SVGSVGElement, event: Event): boolean {
    return isTouch(event) || (isPen(event) && (penTapsLikeFinger || shownByTap.has(svg)));
}

/**
 * Whether a finger made this click, or a pen that taps like one. A click's own pointerType can't be trusted:
 * WebKit (iPad) builds the click after a tap from a mouse event it makes up, so
 * the click does not say 'touch'. The pointer that lifted just before it does.
 */
export function isTouchClick(click: Event): boolean {
    if (isTouch(click)) return true;
    if (!lastLift) return false;
    const since = click.timeStamp - lastLift.at;
    return lastLift.touch && since >= 0 && since <= CLICK_AFTER_LIFT_MS;
}

function tapTarget(event: Event): Element | null {
    const target = event.target as Element | null;
    return target?.closest?.(TAP_TARGET) ?? null; // SAFE: a document or window target has no closest, and is no scene
}

/** Follow a pen as it comes down, and remember each pointer as it lifts, before anything else hears of it. */
function notePointers(scope: Component, doc: Document): void {
    scope.registerDomEvent(doc, 'pointerover', (event: PointerEvent) => {
        if (isTouch(event)) return;
        const target = tapTarget(event);
        if (target !== hovered?.target) hovered = target && { target, at: event.timeStamp };
    }, { capture: true });
    scope.registerDomEvent(doc, 'pointerdown', (event: PointerEvent) => {
        if (!isPen(event)) return;
        const target = tapTarget(event);
        penTapsLikeFinger = !(target && hovered?.target === target && event.timeStamp - hovered.at >= PEN_HOVER_MS);
    }, { capture: true });
    scope.registerDomEvent(doc, 'pointerup', (event: PointerEvent) => {
        lastLift = { touch: isTouch(event) || (isPen(event) && penTapsLikeFinger), at: event.timeStamp };
        // A pen that lifts away is no longer over the scene. One that still hovers comes over it again.
        if (isPen(event)) hovered = null;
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
    notePointers(scope, svg.ownerDocument);
    // A stationary Pencil hold can end in a menu without a move or click.
    scope.registerDomEvent(svg as unknown as HTMLElement, 'pointerdown', (event: PointerEvent) => {
        if (isPen(event) && penTapsLikeFinger && event.target && isScene(event.target as Element)) raisedByFinger.add(svg);
    });
    scope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (event: PointerEvent) => {
        const target = event.target as Element | null;
        if (isTouch(event) && target?.closest && isScene(target)) raisedByFinger.add(svg);
    });
    scope.registerDomEvent(svg as unknown as HTMLElement, 'pointermove', (event: PointerEvent) => {
        if (!isPen(event)) return;
        // A pen hovering again reads as a mouse does: moving on to another scene lets go of the tapped one.
        if (event.buttons === 0) {
            penTapsLikeFinger = false;
            const shown = shownByTap.get(svg);
            const target = tapTarget(event);
            if (shown && target && target !== shown && target.getAttribute('data-path') !== shown.getAttribute('data-path')) shownByTap.delete(svg);
        } else if (penTapsLikeFinger && isScene(event.target as Element)) {
            raisedByFinger.add(svg);
        }
    });
    scope.registerDomEvent(svg.ownerDocument, 'pointerdown', (event: PointerEvent) => {
        if (!(isTouch(event) || isPen(event)) || !(raisedByFinger.has(svg) || shownByTap.has(svg))) return;
        const target = event.target as Element | null;
        if (target?.closest && ((svg.contains(target) && isScene(target)) || target.closest('.ert-scene-details, .ert-scene-details-toggle'))) return;
        raisedByFinger.delete(svg);
        shownByTap.delete(svg);
        clear();
    });
}
