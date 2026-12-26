/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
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
