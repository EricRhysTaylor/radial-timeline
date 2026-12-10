/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Markers: the small wheel
 * ------------------------
 * The Writing Studio's wheel at sidebar size, above the Whole book list
 * (Eric, 2026-12-09: a small wheel, no big labels, callouts that line up
 * with the markers below). Each marker has a numbered dot on the rim at its
 * source scene; its card below carries the same number. Selecting a marker
 * lights its source and linked scenes in its color and draws an arc inside
 * the rings between them, clockwise in book order, so a link from the first
 * scene to the last runs almost all the way round.
 */

import { SVG_NS } from '../inquiry/minimap/svgUtils';
import type { StudioBook } from '../writingStudio/studioModel';
import { buildStudioWheel, STUDIO_WHEEL_HUB, STUDIO_WHEEL_RIM, wheelAngles } from '../writingStudio/studioWheel';

/** Obsidian's theme colors, in the order markers take them. */
const MARKER_HUES = ['purple', 'cyan', 'orange', 'green', 'pink', 'blue', 'yellow', 'red'] as const;
/** Up to this many markers, each wears its own color; past it, only the selected one does. */
export const MARKER_HUE_LIMIT = MARKER_HUES.length;

/** The color of the marker numbered `number` (from 1). */
export function markerHue(number: number): string {
    return `var(--color-${MARKER_HUES[(number - 1) % MARKER_HUES.length]})`;
}

/**
 * The color a marker's dot and card wear, or null for the quiet gray: every
 * marker has its own color up to MARKER_HUE_LIMIT markers; past it, only the
 * selected one does.
 */
export function markerColor(number: number, total: number, selected: boolean): string | null {
    return selected || total <= MARKER_HUE_LIMIT ? markerHue(number) : null;
}

export interface WheelMarker {
    id: string;
    /** Its place in the Whole book list, from 1. */
    number: number;
    /** Its source scene's index in the book, or null when the source has no wedge (a Sketch, a missing scene). */
    source: number | null;
    /** Its linked scene's index, or null when it is unlinked or the linked scene has no wedge. */
    linked: number | null;
}

/** Where a marker's scene sits: its index on the wheel, a note off the wheel (a Sketch, an unplaced scene), or no note at all. */
export type ScenePlace = number | 'unplaced' | 'missing';

/**
 * Markers in manuscript order: by source scene as the timeline orders the
 * book, then markers on a Sketch or unplaced scene, then markers whose scene
 * is missing. Markers on one scene keep the order they were made in.
 */
export function inBookOrder<M extends { id: string; sourceSceneId: string; createdAt: string }>(
    markers: readonly M[], place: (sceneId: string) => ScenePlace, sceneCount: number,
): M[] {
    const rank = (marker: M): number => {
        const where = place(marker.sourceSceneId);
        return where === 'missing' ? sceneCount + 1 : where === 'unplaced' ? sceneCount : where;
    };
    return [...markers].sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

const TAU = Math.PI * 2;
const DOT_R = 6.5;
const DOT_GAP = 1;
const LANE_STEP = 2 * DOT_R + DOT_GAP;
const FIRST_LANE_R = STUDIO_WHEEL_RIM + 2 + DOT_R;
const LANE_COUNT = 2;
const ARC_R = STUDIO_WHEEL_HUB - 6;
/** Half the viewBox: room for every lane of dots outside the rim. */
const VIEW_R = FIRST_LANE_R + (LANE_COUNT - 1) * LANE_STEP + DOT_R + 1;

const laneRadius = (lane: number): number => FIRST_LANE_R + lane * LANE_STEP;

/**
 * Each dot's lane: the innermost one where it clears every dot already
 * placed there. Two markers on one scene, or on neighboring scenes of a long
 * book, step outward. Past the last lane, a dot shares the outermost.
 */
export function dotLanes(angles: readonly number[]): number[] {
    const placed: number[][] = Array.from({ length: LANE_COUNT }, () => []);
    return angles.map(angle => {
        const lane = placed.findIndex((others, index) => others.every(other => {
            const turn = Math.abs(angle - other) % TAU;
            const chord = 2 * laneRadius(index) * Math.sin(Math.min(turn, TAU - turn) / 2);
            return chord >= 2 * DOT_R + DOT_GAP;
        }));
        const chosen = lane >= 0 ? lane : LANE_COUNT - 1;
        placed[chosen].push(angle);
        return chosen;
    });
}

/** The arc between two scenes, clockwise from the earlier to the later in book order. */
export function connectionArc(book: StudioBook, a: number, b: number): string {
    const spans = wheelAngles(book);
    const middle = (index: number): number => (spans[index].start + spans[index].end) / 2;
    const from = middle(Math.min(a, b));
    const to = middle(Math.max(a, b));
    // The clockwise turn between the two angles, wherever the acts put them.
    const sweep = ((to - from) % TAU + TAU) % TAU;
    const point = (angle: number): string => `${ARC_R * Math.cos(angle)} ${ARC_R * Math.sin(angle)}`;
    return `M ${point(from)} A ${ARC_R} ${ARC_R} 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(to)}`;
}

/** Draw the wheel with each marker's dot, and the selected marker's scenes and connection lit. */
export function buildMarkerWheel(
    doc: Document, book: StudioBook, markers: readonly WheelMarker[], selectedId: string | null,
): SVGSVGElement {
    const make = <K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] => doc.createElementNS(SVG_NS, tag);
    // The marker's color lights the wedges; the Studio's subplot colors stay unused.
    const { svg } = buildStudioWheel(doc, book, () => '');
    svg.setAttribute('viewBox', `-${VIEW_R} -${VIEW_R} ${VIEW_R * 2} ${VIEW_R * 2}`);
    svg.classList.add('ert-marker-wheel-svg');

    const wedges = new Map<number, SVGPathElement[]>();
    svg.querySelectorAll<SVGPathElement>('.ert-studio-wedge').forEach(wedge => {
        const index = Number(wedge.dataset.sceneIndex);
        wedges.set(index, [...(wedges.get(index) ?? []), wedge]); // SAFE: a scene's first wedge starts its list
    });

    // A scene that holds a marker answers a click; the rest stay quiet.
    for (const marker of markers) {
        for (const end of [marker.source, marker.linked]) {
            if (end !== null) for (const wedge of wedges.get(end) ?? []) wedge.classList.add('has-marker'); // SAFE: a scene with no drawn wedge has none to mark
        }
    }

    const spans = wheelAngles(book);
    const middle = (index: number): number => (spans[index].start + spans[index].end) / 2;
    const selected = selectedId ? markers.find(marker => marker.id === selectedId) : undefined;
    const placed = markers.filter((marker): marker is WheelMarker & { source: number } => marker.source !== null);
    const lanes = dotLanes(placed.map(marker => middle(marker.source)));

    if (selected) {
        // Its own name, so the other dots never inherit the selected marker's color.
        svg.style.setProperty('--ert-marker-selected-hue', markerHue(selected.number)); // SAFE: CSS custom property carrying the selected marker's theme color to markers.css
        for (const end of [selected.source, selected.linked]) {
            if (end !== null) for (const wedge of wedges.get(end) ?? []) wedge.classList.add('is-marker-end'); // SAFE: a scene with no drawn wedge has none to light
        }
        if (selected.source !== null && selected.linked !== null) {
            const arc = make('path');
            arc.setAttribute('d', connectionArc(book, selected.source, selected.linked));
            arc.classList.add('ert-marker-wheel-arc');
            const ring = make('circle');
            const linkedAngle = middle(selected.linked);
            ring.setAttribute('cx', String(FIRST_LANE_R * Math.cos(linkedAngle)));
            ring.setAttribute('cy', String(FIRST_LANE_R * Math.sin(linkedAngle)));
            ring.setAttribute('r', String(DOT_R - 2));
            ring.classList.add('ert-marker-wheel-linked');
            svg.append(arc, ring);
        }
    }

    const dots = make('g');
    dots.classList.add('ert-marker-wheel-dots');
    // The selected dot last, so no neighbor covers it.
    const drawOrder = placed.map((marker, position) => ({ marker, lane: lanes[position] }))
        .sort((a, b) => Number(a.marker === selected) - Number(b.marker === selected));
    for (const { marker, lane } of drawOrder) {
        const angle = middle(marker.source);
        const radius = laneRadius(lane);
        const dot = make('g');
        dot.classList.add('ert-marker-wheel-dot');
        dot.classList.toggle('is-selected', marker === selected);
        dot.dataset.markerId = marker.id;
        const hue = markerColor(marker.number, markers.length, marker === selected);
        if (hue) dot.style.setProperty('--ert-marker-hue', hue); // SAFE: CSS custom property carrying the marker's theme color to markers.css
        const circle = make('circle');
        circle.setAttribute('cx', String(radius * Math.cos(angle)));
        circle.setAttribute('cy', String(radius * Math.sin(angle)));
        circle.setAttribute('r', String(DOT_R));
        const label = make('text');
        label.setAttribute('x', String(radius * Math.cos(angle)));
        label.setAttribute('y', String(radius * Math.sin(angle)));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('dominant-baseline', 'central');
        label.textContent = String(marker.number);
        dot.append(circle, label);
        dots.appendChild(dot);
    }
    svg.appendChild(dots);
    return svg;
}
