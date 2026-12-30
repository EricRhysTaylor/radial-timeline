/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/** Give each subplot headline the size the renderer worked out for its ring. */
export function applySubplotLabelSizes(svg: SVGSVGElement): void {
    svg.querySelectorAll<SVGElement>('.subplot-label-group[data-font-size]').forEach((group) => {
        const fontSize = group.getAttribute('data-font-size');
        if (fontSize) group.style.setProperty('--rt-subplot-font-size', `${fontSize}px`);
    });
}
