/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * The hover lens for a crowded ring (Eric, 2026-12-23: "an effect like the
 * macOS app dock", then "sets of 5 adjacent scenes, in a bell curve").
 *
 * Pausing on a scene opens it with two neighbours on each side: the scene is
 * widest, the pair beside it narrower, the outer pair narrower again. The five
 * lie over the scenes they cover, so a hover redraws a few dozen scenes and the
 * rest of the ring never moves.
 *
 * On the way to a neighbour, the edge ahead of the pointer keeps its place and
 * the set forms again around the new scene. So the pointer lands on the scene
 * aimed at, and there is always a next one to aim at. The set runs across act
 * lines, but the book's two ends are walls: a set presses its scenes together
 * against one, and a pointer that reaches the wall is on the first or last scene.
 */

export interface LensItem {
    startAngle: number;
    endAngle: number;
}

/** A redrawn scene. `opened`: part of the lens. Otherwise a scene at its end, or what it leaves of one, without its number. */
export interface LensSlice extends LensItem {
    opened: boolean;
}

/** The scenes to redraw, by index; null hides a scene the lens covers. */
export type LensLayout = Map<number, LensSlice | null>;

/** In wheel units, at the middle of the ring. The hovered scene is at least FOCUS wide. */
export const LENS_FOCUS_PX = 170;
export const LENS_BELL_PX = [125, 85];
/** Room for a scene number, the least a scene needs to be read and pointed at. */
const ROOMY_PX = 30;
/** Resting this near the book's first or last edge opens on the first or last scene. */
export const LENS_END_PX = 45;
/** With a set open, the pointer comes this near the edge to be on the first or last scene. */
export const LENS_WALL_PX = 15;
/** The least of the hovered scene on either side of the pointer when a set opens beside a wall. */
const GRIP_PX = 12;

const EPSILON = 1e-9;

/** Scenes too thin to point at once one of them takes its title's width. */
export function needsLens(items: LensItem[], radius: number): boolean {
    if (items.length < 2) return false;
    const span = items[items.length - 1].endAngle - items[0].startAngle;
    return span * radius / items.length < ROOMY_PX;
}

/** The book's first or last scene when the pointer is at its edge, otherwise the hovered one. */
export function lensFocus(items: LensItem[], hovered: number, pointer: number, reach: number): number {
    if (items[items.length - 1].endAngle - pointer < reach) return items.length - 1;
    if (pointer - items[0].startAngle < reach) return 0;
    return hovered;
}

/** Around the pointer, aside from a wall to leave its neighbours room. The first and last scenes lie against theirs. */
export function openingSpan(items: LensItem[], focus: number, pointer: number, width: number, radius: number): LensItem {
    const start = items[0].startAngle;
    const end = items[items.length - 1].endAngle;
    if (focus === items.length - 1) return { startAngle: end - width, endAngle: end };
    if (focus === 0) return { startAngle: start, endAngle: start + width };
    const beside = LENS_BELL_PX.reduce((sum, px) => sum + px, 0) / radius;
    const grip = GRIP_PX / radius;
    let from = pointer - width / 2;
    from = Math.max(from, Math.min(pointer - grip, start + beside));
    from = Math.min(from, Math.max(pointer + grip, end - beside) - width);
    return { startAngle: from, endAngle: from + width };
}

/** The scene the pointer has just entered: its far edge stays, and it grows back over the pointer. */
export function walkingSpan(from: number, to: number, drawn: LensItem, width: number): LensItem {
    const size = Math.max(width, drawn.endAngle - drawn.startAngle);
    return to > from
        ? { startAngle: drawn.endAngle - size, endAngle: drawn.endAngle }
        : { startAngle: drawn.startAngle, endAngle: drawn.startAngle + size };
}

/** Lays the set around the focus. */
export function lensLayout(items: LensItem[], focus: number, span: LensItem, radius: number): LensLayout {
    const layout: LensLayout = new Map([[focus, { ...span, opened: true }]]);
    let { startAngle: start, endAngle: end } = span;
    for (const dir of [-1, 1]) {
        const beside = LENS_BELL_PX
            .map((px, step) => ({ i: focus + dir * (step + 1), px }))
            .filter(({ i }) => i >= 0 && i < items.length)
            .map(({ i, px }) => ({ i, width: Math.max(px / radius, items[i].endAngle - items[i].startAngle) }));
        const room = dir === 1 ? items[items.length - 1].endAngle - end : start - items[0].startAngle;
        if (room <= EPSILON) continue;
        const scale = Math.min(1, room / beside.reduce((sum, { width }) => sum + width, 0));
        for (const { i, width } of beside) {
            const size = width * scale;
            layout.set(i, dir === 1
                ? { startAngle: end, endAngle: end + size, opened: true }
                : { startAngle: start - size, endAngle: start, opened: true });
            if (dir === 1) end += size;
            else start -= size;
        }
    }

    items.forEach(({ startAngle, endAngle }, i) => {
        if (layout.has(i) || startAngle >= end - EPSILON) return;
        if (endAngle <= start + EPSILON) {
            // A number stands at its scene's start, so one just before the set would run into the set's first.
            if (start - startAngle < ROOMY_PX / radius) layout.set(i, { startAngle, endAngle, opened: false });
            return;
        }
        if (startAngle < start - EPSILON) layout.set(i, { startAngle, endAngle: start, opened: false });
        else if (endAngle > end + EPSILON) layout.set(i, { startAngle: end, endAngle, opened: false });
        else layout.set(i, null);
    });
    return layout;
}
