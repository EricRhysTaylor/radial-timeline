/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * The hover lens for a crowded ring (Eric, 2026-12-23: "an effect like the
 * macOS app dock"). Pausing on a scene opens a stretch of the ring around it:
 * the scene takes its title's width and its neighbours grow wide enough to
 * point at. The stretch lies over the scenes it covers; the rest of the ring
 * never moves, so a hover redraws a few dozen scenes, not the whole act.
 *
 * Moving inside the stretch hands the title's width to the next scene. Scenes
 * ahead of the pointer keep their places, so it lands on the one aimed at.
 */

export interface LensItem {
    startAngle: number;
    endAngle: number;
}

export interface SceneLens {
    /** First and last opened scene, as indexes into the ring's items. */
    first: number;
    last: number;
    start: number;
    end: number;
    /** A neighbour's width before and after the scene the lens opened on. */
    widthBefore: number;
    widthAfter: number;
    origin: number;
    /** It covers the places its scenes left. Opened too far from them, it would leave a hole. */
    coversItsScenes: boolean;
}

/** Opened neighbours on each side. */
export const LENS_NEIGHBOURS = 6;
/** A neighbour's width in wheel units: a three-digit number square with room around it. */
export const LENS_NEIGHBOUR_PX = 30;
/** Of the room left before an act's edge, the share its last scenes may take. */
const EDGE_SHARE = 0.7;

/** Scenes too thin to point at once one of them takes its title's width. */
export function needsLens(items: LensItem[], radius: number): boolean {
    if (items.length < 2) return false;
    const span = items[items.length - 1].endAngle - items[0].startAngle;
    return span * radius / items.length < LENS_NEIGHBOUR_PX;
}

export function openLens(items: LensItem[], hovered: number, pointer: number, titleSize: number, neighbourSize: number): SceneLens {
    const actStart = items[0].startAngle;
    const actEnd = items[items.length - 1].endAngle;
    const first = Math.max(0, hovered - LENS_NEIGHBOURS);
    const last = Math.min(items.length - 1, hovered + LENS_NEIGHBOURS);
    const before = hovered - first;
    const after = last - hovered;
    // The hovered scene has to stay under the pointer, so near an act's edge its neighbours take what is left.
    const fit = (count: number, room: number) => count ? Math.min(neighbourSize, Math.max(0, room) * EDGE_SHARE / count) : 0;
    const widthBefore = fit(before, pointer - actStart);
    const widthAfter = fit(after, actEnd - pointer);
    const lowest = actStart + widthBefore * before;
    const highest = actEnd - widthAfter * after;
    let from = Math.max(lowest, pointer - titleSize / 2);
    const to = Math.min(highest, from + titleSize);
    from = Math.max(lowest, Math.min(from, to - titleSize));

    // Whole scenes only: the lens ends where a scene it leaves alone begins.
    const start = from - widthBefore * before;
    const end = to + widthAfter * after;
    const under = items.filter(item => item.endAngle > start && item.startAngle < end);
    return {
        first, last, widthBefore, widthAfter, origin: hovered,
        coversItsScenes: start <= items[first].startAngle + 1e-9 && end >= items[last].endAngle - 1e-9,
        start: Math.min(start, items[first].startAngle, under[0]?.startAngle ?? start),
        end: Math.max(end, items[last].endAngle, under[under.length - 1]?.endAngle ?? end),
    };
}

/** Where each opened scene sits while `hovered` has the title's width. */
export function lensLayout(lens: SceneLens, hovered: number): LensItem[] {
    const width = (i: number) => i < lens.origin ? lens.widthBefore : i > lens.origin ? lens.widthAfter
        : Math.max(lens.widthBefore, lens.widthAfter);
    const layout: LensItem[] = [];
    let at = lens.start;
    for (let i = lens.first; i < hovered; i++) {
        layout[i - lens.first] = { startAngle: at, endAngle: at + width(i) };
        at += width(i);
    }
    let back = lens.end;
    for (let i = lens.last; i > hovered; i--) {
        layout[i - lens.first] = { startAngle: back - width(i), endAngle: back };
        back -= width(i);
    }
    layout[hovered - lens.first] = { startAngle: at, endAngle: back };
    return layout;
}

/** The pointer walked near the lens's end and the ring goes on: open it again around the scene it is on. */
export function shouldRecentre(lens: SceneLens, hovered: number, count: number): boolean {
    return (hovered - lens.first < 3 && lens.first > 0) || (lens.last - hovered < 3 && lens.last < count - 1);
}
