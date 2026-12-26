/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * The small planet drawn beside a world's name: its look (Earth always
 * Earth-like), lit from the upper left. Colours come from the theme, through
 * the ert-look classes in planet-look.css.
 */

import type { PlanetLook } from '../utils/planetLook';

/** The look classes a drawing of this world takes its colours from. */
export function lookClasses(look: PlanetLook | null): string[] {
    return ['ert-look', `ert-look--${look ?? 'plain'}`]; // SAFE: a world with no look picked is drawn plain
}

let nextId = 0;

/** The shapes on the small planet for each look, in a 20-unit circle centred on 0. */
function details(svg: SVGElement, look: PlanetLook | null): void {
    const path = (cls: string, d: string) => svg.createSvg('path', { cls, attr: { d } });
    switch (look) {
        case 'earth-like':
            path('ert-look__patch', 'M-7 -3C-5 -7 -1 -6 0 -2C1 1 -2 3 -4 2C-6 1 -8 0 -7 -3Z');
            path('ert-look__patch', 'M2 1C4 -2 8 0 7 3C6 6 3 7 2 5C1 4 1 2 2 1Z');
            path('ert-look__cap', 'M-5 -8.6C-2 -7.6 2 -7.6 5 -8.6L5 -10L-5 -10Z');
            path('ert-look__cap', 'M-4 8.8C-2 8 2 8 4 8.8L4 10L-4 10Z');
            return;
        case 'desert':
            path('ert-look__patch', 'M-7 -1C-4 -4 1 -3 1 0C0 2 -4 2 -7 -1Z');
            path('ert-look__patch', 'M2 3C4 1.5 7 3 6 5C4 6.5 2 5 2 3Z');
            path('ert-look__cap', 'M-3.5 -9.2C-1.5 -8.4 1.5 -8.4 3.5 -9.2L3.5 -10L-3.5 -10Z');
            return;
        case 'airless-moon':
            for (const [cx, cy, r] of [[-3, -3, 2.2], [3, 1, 1.6], [-1, 5, 1.2], [4, -5, 1]]) {
                svg.createSvg('circle', { cls: 'ert-look__crater', attr: { cx: String(cx), cy: String(cy), r: String(r) } });
            }
            return;
        case 'lava':
            path('ert-look__crack', 'M-8 -2L-3 -1L-1 -4L4 -3');
            path('ert-look__crack', 'M-5 4L0 2L3 4L7 2');
            return;
        case 'water':
            for (const [x, y] of [[-6, -3], [1, -1], [-3, 4]]) path('ert-look__ripple', `M${x} ${y + 1}l1.3 -2l1.3 2l1.3 -2`);
            return;
        case 'ice':
            path('ert-look__cap', 'M-8 -6C-4 -4 4 -4 8 -6L8 -10L-8 -10Z');
            path('ert-look__cap', 'M-8 6C-4 4 4 4 8 6L8 10L-8 10Z');
            path('ert-look__crack', 'M-7 0L-2 1L2 -1L7 1');
            return;
        case 'gas-giant':
            for (const [y, h] of [[-6, 2], [-1.5, 2.5], [3.5, 2]]) {
                svg.createSvg('rect', { cls: 'ert-look__band', attr: { x: '-10', y: String(y), width: '20', height: String(h) } });
            }
            return;
        case null:
            return;
    }
}

/**
 * Draw a world's small planet into `parent`. It is decoration: the world's
 * name always sits beside it, so screen readers skip it.
 */
export function drawPlanetIcon(parent: HTMLElement, look: PlanetLook | null, cls = ''): SVGSVGElement {
    const id = `ert-planet-${++nextId}`;
    const svg = parent.createSvg('svg', {
        cls: ['ert-planet-icon', ...lookClasses(look), ...(cls ? [cls] : [])],
        attr: { viewBox: '-10 -10 20 20', 'aria-hidden': 'true', focusable: 'false' },
    });
    const defs = svg.createSvg('defs');
    defs.createSvg('clipPath', { attr: { id: `${id}-clip` } }).createSvg('circle', { attr: { r: '9.5' } });
    const light = defs.createSvg('radialGradient', { attr: { id: `${id}-light`, cx: '35%', cy: '30%', r: '75%' } });
    light.createSvg('stop', { cls: 'ert-look__light', attr: { offset: '0' } });
    light.createSvg('stop', { cls: 'ert-look__light-fade', attr: { offset: '0.45' } });
    light.createSvg('stop', { cls: 'ert-look__shadow', attr: { offset: '1' } });
    svg.createSvg('circle', { cls: 'ert-look__surface', attr: { r: '9.5' } });
    details(svg.createSvg('g', { attr: { 'clip-path': `url(#${id}-clip)` } }), look);
    svg.createSvg('circle', { cls: 'ert-look__shade', attr: { r: '9.5', fill: `url(#${id}-light)` } });
    return svg;
}
