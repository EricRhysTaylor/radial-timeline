/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Markers: the small wheel
 * ------------------------
 * The Writing Studio's wheel at sidebar size, above the Whole book list
 * (Eric, 2026-12-09: a small wheel, no big labels, callouts that line up
 * with the markers below). Each marker has a numbered circle outside the rim
 * at its source scene, and a dashed copy at its linked scene; its card below
 * carries the same circle. A scene's circles sit side by side while they fit
 * across it, then step outward (Eric, 2026-12-09: circles over triangles and
 * pentagons, which left no room for two-digit numbers). Selecting a
 * marker lights its source and linked scenes in its color and draws an arc
 * inside the rings between them, clockwise in book order, so a link from the
 * first scene to the last runs almost all the way round.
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
 * The color a marker's dots and card wear, or null for the quiet gray:
 * every marker has its own color up to MARKER_HUE_LIMIT markers; past it,
 * only the selected one does.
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
/** A circle's radius: room for a two-digit number. */
const DOT_R = 7.5;
/** Center to center between two circles, side by side or one lane apart. */
const SPACING = 2 * DOT_R + 1.5;
const FIRST_LANE_R = STUDIO_WHEEL_RIM + 2 + DOT_R;
const LANE_COUNT = 2;
const ARC_R = STUDIO_WHEEL_HUB - 6;
/** Half the viewBox: room for every lane of dots outside the rim. */
const VIEW_R = FIRST_LANE_R + (LANE_COUNT - 1) * SPACING + DOT_R + 1;

const laneRadius = (lane: number): number => FIRST_LANE_R + lane * SPACING;
/** The turn between two dots side by side in a lane: SPACING apart in a straight line. */
const sideStep = (lane: number): number => 2 * Math.asin(SPACING / (2 * laneRadius(lane)));

export interface DotSpot {
    /** 0 next to the rim, 1 one step out. */
    lane: number;
    angle: number;
}

/**
 * Where each dot sits outside the rim. `scenes[i]` is the scene index of
 * dot i. A scene's dots line up side by side across the scene while
 * their centers stay inside it; when they don't fit, they split into two
 * lanes, the inner one fuller; when a neighbor's dots are in the way, each
 * takes the nearest free spot. Dots on one scene keep their order.
 */
export function placeDots(spans: readonly { start: number; end: number }[], scenes: readonly number[]): DotSpot[] {
    const spots: DotSpot[] = [];
    const taken: { x: number; y: number }[] = [];
    const at = (spot: DotSpot) => ({ x: laneRadius(spot.lane) * Math.cos(spot.angle), y: laneRadius(spot.lane) * Math.sin(spot.angle) });
    const free = (spot: DotSpot): boolean => {
        const here = at(spot);
        return taken.every(other => Math.hypot(other.x - here.x, other.y - here.y) >= SPACING - 0.01);
    };
    const take = (index: number, spot: DotSpot): void => {
        spots[index] = spot;
        taken.push(at(spot));
    };

    const byScene = new Map<number, number[]>();
    scenes.forEach((scene, index) => byScene.set(scene, [...(byScene.get(scene) ?? []), index])); // SAFE: a scene's first dot starts its list
    for (const [scene, members] of [...byScene].sort((a, b) => a[0] - b[0])) {
        const middle = (spans[scene].start + spans[scene].end) / 2;
        const half = (spans[scene].end - spans[scene].start) / 2;
        const inner = Math.ceil(members.length / 2);
        // In order of preference: one row by the rim, two rows, one row a step out.
        const layouts = [[members.length, 0], [inner, members.length - inner], [0, members.length]];
        const chosen = layouts.map(rows => rows.flatMap((count, lane) => Array.from({ length: count }, (_, place) => ({
            lane, angle: middle + (place - (count - 1) / 2) * sideStep(lane),
        })))).find(layout => layout.every(spot => Math.abs(spot.angle - middle) <= half + 1e-9 && free(spot)));
        if (chosen) {
            chosen.forEach((spot, place) => take(members[place], spot));
            continue;
        }
        for (const member of members) {
            const nearby = [0, 1, -1, 2, -2].flatMap(step => Array.from({ length: LANE_COUNT }, (_, lane) => ({
                lane, angle: middle + step * sideStep(lane),
            })));
            take(member, nearby.find(free) ?? { lane: LANE_COUNT - 1, angle: middle });
        }
    }
    return spots;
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

/**
 * A marker's numbered circle centered on (x, y): filled at its source scene,
 * dashed at its linked scene. The wheel and the card badge both draw it.
 */
export function markerDot(doc: Document, number: number, x: number, y: number, end: 'source' | 'linked'): SVGGElement {
    const make = <K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] => doc.createElementNS(SVG_NS, tag);
    const dot = make('g');
    dot.classList.add('ert-marker-dot');
    dot.classList.toggle('is-linked', end === 'linked');
    const outline = make('circle');
    outline.setAttribute('cx', String(x));
    outline.setAttribute('cy', String(y));
    outline.setAttribute('r', String(DOT_R));
    const label = make('text');
    label.setAttribute('x', String(x));
    label.setAttribute('y', String(y));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('dominant-baseline', 'central');
    label.textContent = String(number);
    dot.append(outline, label);
    return dot;
}

/** Draw the wheel with each marker's dots, and the selected marker's scenes and connection lit. */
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
    const selected = selectedId ? markers.find(marker => marker.id === selectedId) : undefined;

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
            svg.appendChild(arc);
        }
    }

    // Every source dot, then every linked one, so on a shared scene the sources come first.
    const ends: { marker: WheelMarker; end: 'source' | 'linked'; scene: number }[] = [];
    for (const marker of markers) if (marker.source !== null) ends.push({ marker, end: 'source', scene: marker.source });
    for (const marker of markers) if (marker.linked !== null) ends.push({ marker, end: 'linked', scene: marker.linked });
    const spots = placeDots(spans, ends.map(item => item.scene));

    const dots = make('g');
    dots.classList.add('ert-marker-wheel-dots');
    // The selected marker's dots last, so no neighbor covers them.
    const drawOrder = ends.map((item, position) => ({ ...item, spot: spots[position] }))
        .sort((a, b) => Number(a.marker === selected) - Number(b.marker === selected));
    for (const { marker, end, spot } of drawOrder) {
        const radius = laneRadius(spot.lane);
        const dot = markerDot(doc, marker.number, radius * Math.cos(spot.angle), radius * Math.sin(spot.angle), end);
        dot.classList.add('ert-marker-wheel-dot');
        dot.classList.toggle('is-selected', marker === selected);
        dot.dataset.markerId = marker.id;
        const hue = markerColor(marker.number, markers.length, marker === selected);
        if (hue) dot.style.setProperty('--ert-marker-hue', hue); // SAFE: CSS custom property carrying the marker's theme color to markers.css
        dots.appendChild(dot);
    }
    svg.appendChild(dots);
    return svg;
}
