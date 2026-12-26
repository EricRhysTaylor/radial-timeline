/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { isTouch } from './touchTap';

/**
 * A mouse or pen is pressed and has not started a drag, so this may still be a
 * click. Enlarged titles must stay where they are until it ends: if they fold
 * back, the release lands on another shape and the click opens nothing. A drag
 * needs the resting wheel, so this is false as soon as one begins.
 */
export function pressMayClick(svg: SVGSVGElement, event: PointerEvent): boolean {
    return event.buttons !== 0 && !isTouch(event)
        && !svg.classList.contains('rt-dragging-outer') && !svg.classList.contains('rt-dragging-subplot');
}

const dragHover = new WeakMap<SVGSVGElement, Set<() => void>>();

/** How a mode clears its hover when a drag begins on its wheel. */
export function clearHoverOnDrag(scope: { register(cleanup: () => void): void }, svg: SVGSVGElement, clear: () => void): void {
    const clears = dragHover.get(svg) ?? new Set(); // SAFE: the wheel's first listener starts its set
    dragHover.set(svg, clears.add(clear));
    scope.register(() => clears.delete(clear));
}

/**
 * Each drag controller calls this as its drag begins, before it looks for a
 * target. The wheel hears the move that starts a drag before the controller
 * does, and a drag that starts from a still hold makes no move at all.
 */
export function clearHoverForDrag(svg: SVGSVGElement): void {
    dragHover.get(svg)?.forEach(clear => clear());
}
