/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The <defs> the Inquiry SVG shell needs: icon symbols, the zone and
 * backbone gradients, and the scene dossier focus gradient. Pure over the
 * defs element and the two things the gradients read from the view.
 */

import type { InquiryMinimapRenderer } from '../minimap/InquiryMinimapRenderer';
import { buildGlyphFootprint, ZONE_RING_THICKNESS, ZONE_SEGMENT_RADIUS } from '../components/InquiryGlyph';
import { LENS_BACKDROP_GLYPH_MARGIN, LENS_BACKDROP_SIZE, VIEWBOX_MAX } from '../constants/inquiryLayout';
import { getBackboneStartColors, toRgbString } from '../minimap/InquiryMinimapRenderer';
import { createSvgElement } from '../minimap/svgUtils';
import { InquiryZone } from '../state';

export interface ZoneGradientDeps {
    /** The element whose computed style supplies the backbone colours. */
    styleSource: Element;
    minimap: Pick<InquiryMinimapRenderer, 'setGradientStops' | 'initBackboneClip'>;
}

export function buildIconSymbols(defs: SVGDefsElement, createIconSymbol: (defs: SVGDefsElement, iconName: string) => string | null): string[] {
    const ids: string[] = [];
    [
        'waves',
        'waves-arrow-down',
        'file',
        'file-text',
        'file-x-corner',
        'book',
        'columns-2',
        'cpu',
        'aperture',
        'chevron-left',
        'chevron-right',
        'chevron-up',
        'chevron-down',
        'help-circle',
        'activity',
        'arrow-big-up',
        'arrow-big-up-dash',
        'arrow-big-right-dash',
        'mouse-pointer-click',
        'check-circle',
        'flame-kindling',
        'sigma',
        'x',
        'circle',
        'circle-dot',
        'disc',
        'asterisk'
    ].forEach(icon => {
        const symbolId = createIconSymbol(defs, icon);
        if (symbolId) {
            ids.push(symbolId);
        }
    });
    return ids;
}

/** Fades the lens backdrop out toward its edges, into the background's dots, and hides it behind the glyph. */
export function buildLensBackdropMask(defs: SVGDefsElement): void {
    const radius = LENS_BACKDROP_SIZE / 2;
    const fade = createSvgElement('radialGradient');
    fade.setAttribute('id', 'ert-inquiry-lens-backdrop-fade');
    for (const [offset, opacity] of [['35%', '1'], ['85%', '0']]) {
        const stop = createSvgElement('stop');
        stop.setAttribute('offset', offset);
        stop.setAttribute('stop-color', '#ffffff');
        stop.setAttribute('stop-opacity', opacity);
        fade.appendChild(stop);
    }
    const mask = createSvgElement('mask');
    mask.setAttribute('id', 'ert-inquiry-lens-backdrop-mask');
    mask.setAttribute('maskUnits', 'userSpaceOnUse');
    const area = createSvgElement('rect');
    area.setAttribute('fill', 'url(#ert-inquiry-lens-backdrop-fade)');
    for (const el of [mask, area]) {
        el.setAttribute('x', String(-radius));
        el.setAttribute('y', String(-radius));
        el.setAttribute('width', String(radius * 2));
        el.setAttribute('height', String(radius * 2));
    }
    mask.appendChild(area);
    for (const part of buildGlyphFootprint()) {
        part.setAttribute('fill', '#000000');
        part.setAttribute('stroke', '#000000');
        part.setAttribute('stroke-width', String(LENS_BACKDROP_GLYPH_MARGIN));
        mask.appendChild(part);
    }
    defs.append(fade, mask);
}

export function buildZoneGradients(defs: SVGDefsElement, deps: ZoneGradientDeps): void {
    const zones: InquiryZone[] = ['setup', 'pressure', 'payoff'];
    const zoneAnchors: Record<InquiryZone, { cx: string; cy: string; r: string }> = {
        setup: { cx: '1', cy: '0', r: '1.42' },
        pressure: { cx: '0', cy: '0', r: '1.42' },
        payoff: { cx: '0.5', cy: '0', r: '1' }
    };
    const zoneStopOpacity = '0.35';
    const createStop = (offset: string, color: string, opacity?: string): SVGStopElement => {
        const stop = createSvgElement('stop');
        stop.setAttribute('offset', offset);
        stop.setAttribute('stop-color', color);
        if (opacity) {
            stop.setAttribute('stop-opacity', opacity);
        }
        return stop;
    };
    const createGradient = (
        id: string,
        stops: Array<[string, string]>,
        anchor: { cx: string; cy: string; r: string },
        stopOpacity?: string
    ): SVGRadialGradientElement => {
        const gradient = createSvgElement('radialGradient');
        gradient.setAttribute('id', id);
        gradient.setAttribute('cx', anchor.cx);
        gradient.setAttribute('cy', anchor.cy);
        gradient.setAttribute('fx', anchor.cx);
        gradient.setAttribute('fy', anchor.cy);
        gradient.setAttribute('r', anchor.r);
        stops.forEach(([offset, color]) => {
            gradient.appendChild(createStop(offset, color, stopOpacity));
        });
        return gradient;
    };

    const glassGradient = createSvgElement('radialGradient');
    glassGradient.setAttribute('id', 'ert-inquiry-zone-glass');
    glassGradient.setAttribute('gradientUnits', 'userSpaceOnUse');
    glassGradient.setAttribute('cx', '0');
    glassGradient.setAttribute('cy', '0');
    glassGradient.setAttribute('fx', '0');
    glassGradient.setAttribute('fy', '0');
    glassGradient.setAttribute('r', String(VIEWBOX_MAX));
    const toPercent = (radius: number): string => {
        const clamped = Math.min(Math.max(radius / VIEWBOX_MAX, 0), 1);
        return `${(clamped * 100).toFixed(2)}%`;
    };
    const zoneInner = ZONE_SEGMENT_RADIUS - (ZONE_RING_THICKNESS / 2);
    const zoneOuter = ZONE_SEGMENT_RADIUS + (ZONE_RING_THICKNESS / 2);
    const bandInset = ZONE_RING_THICKNESS * 0.18;
    const innerFade = Math.max(0, zoneInner - (ZONE_RING_THICKNESS * 0.22));
    const outerFade = zoneOuter + (ZONE_RING_THICKNESS * 0.22);
    [
        [toPercent(innerFade), '#ffffff', '0.015'],
        [toPercent(zoneInner), '#ffffff', '0.03'],
        [toPercent(zoneInner + bandInset), '#ffffff', '0.12'],
        [toPercent(zoneInner + (ZONE_RING_THICKNESS * 0.5)), '#ffffff', '0.26'],
        [toPercent(zoneOuter - bandInset), '#ffffff', '0.12'],
        [toPercent(zoneOuter), '#ffffff', '0.03'],
        [toPercent(outerFade), '#ffffff', '0.015']
    ].forEach(([offset, color, opacity]) => {
        glassGradient.appendChild(createStop(offset, color, opacity));
    });
    defs.appendChild(glassGradient);

    zones.forEach(zone => {
        const zoneVar = `var(--ert-inquiry-zone-${zone})`;
        const anchor = zoneAnchors[zone];
        defs.appendChild(createGradient(
            `ert-inquiry-zone-${zone}-raised`,
            [
                ['0%', `color-mix(in srgb, ${zoneVar} 55%, #ffffff)`],
                ['50%', zoneVar],
                ['100%', `color-mix(in srgb, ${zoneVar} 55%, #000000)`]
            ],
            anchor,
            zoneStopOpacity
        ));
    });

    const backboneGradient = createSvgElement('linearGradient');
    backboneGradient.setAttribute('id', 'ert-inquiry-minimap-backbone-grad');
    backboneGradient.setAttribute('x1', '0%');
    backboneGradient.setAttribute('y1', '0%');
    backboneGradient.setAttribute('x2', '100%');
    backboneGradient.setAttribute('y2', '0%');
    const [gradientStart, gradientMid, gradientEnd] = getBackboneStartColors(deps.styleSource);
    const backboneGradientStops = [
        createStop('0%', toRgbString(gradientStart)),
        createStop('50%', toRgbString(gradientMid)),
        createStop('100%', toRgbString(gradientEnd))
    ];
    backboneGradientStops.forEach(stop => backboneGradient.appendChild(stop));
    deps.minimap.setGradientStops(backboneGradientStops);
    defs.appendChild(backboneGradient);

    deps.minimap.initBackboneClip(defs);
}

export function buildSceneDossierResources(defs: SVGDefsElement): void {
    if (defs.querySelector('#ert-inquiry-scene-dossier-focus-grad')) return;
    const gradient = createSvgElement('radialGradient');
    gradient.setAttribute('id', 'ert-inquiry-scene-dossier-focus-grad');
    gradient.setAttribute('cx', '50%');
    gradient.setAttribute('cy', '46%');
    gradient.setAttribute('fx', '50%');
    gradient.setAttribute('fy', '42%');
    gradient.setAttribute('r', '54%');
    ['0%', '32%', '70%', '100%'].forEach(offset => {
        const stop = createSvgElement('stop');
        stop.setAttribute('offset', offset);
        gradient.appendChild(stop);
    });
    defs.appendChild(gradient);
}
