/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/** Clockwise, unwrapped angles within one act on one ring. */
export interface LensItem {
    startAngle: number;
    endAngle: number;
    isScene?: boolean;
}

interface Slice extends LensItem {
    index: number;
}

export interface SceneLens {
    /** If a spoke moves a neighbor under a stationary pointer, keep that point on the focus. */
    displacedBy?: number;
    /** Fixed during each continuous sweep. Rolling slices must not enlarge the capture area. */
    bounds: LensItem;
    slices: Slice[];
    trail: Slice[];
    covered: Set<number>;
}

export function withinLens(lens: SceneLens, angle: number): boolean {
    return angle >= lens.bounds.startAngle && angle < lens.bounds.endAngle;
}

const EPSILON = 1e-9;
/** Centre, immediate neighbours, then the two outer shoulders of the bell. */
const WIDTH = [1, 0.84, 0.54];

/** Don't shrink the two shoulders on roomy wheels just to fit a longer title. */
const MAX_FOCUS_ANGLE = 0.48;

export function canGrowWindow(item: LensItem): boolean {
    return item.endAngle - item.startAngle < MAX_FOCUS_ANGLE * WIDTH[2];
}

export function lensWidth(item: LensItem, required: number): number {
    return Math.min(MAX_FOCUS_ANGLE, Math.max(required, (item.endAngle - item.startAngle) / WIDTH[2]));
}

export function needsLens(items: LensItem[], radius: number): boolean {
    if (items.length < 2) return false;
    const span = items[items.length - 1].endAngle - items[0].startAngle;
    // Keep normal expansion where a three-digit number square already fits.
    return span * radius / items.length < 30;
}

/**
 * Fit one ordinary title without snapping its width to the five-scene bell.
 * Only nearby scenes lend room. Keep at least half of each hit target and
 * stop at gaps and act boundaries. Beats move intact. A neighbor can
 * already be displaced, so keep the new focus under the pointer.
 */
export function fitTitle(items: LensItem[], index: number, required: number, pointer?: number): SceneLens {
    const item = items[index];
    const natural = item.endAngle - item.startAngle;
    // An inner ring may have only a handful of wide wedges. The same title
    // needs a much larger angle there. Cap those by the available space
    // in that section, still leaving at least half of every other scene.
    const narrow = canGrowWindow(item);
    const target = narrow ? Math.min(required, MAX_FOCUS_ANGLE) : required;
    const extra = Math.max(0, target - natural);
    const at = pointer ?? (item.startAngle + item.endAngle) / 2;
    const room = (dir: -1 | 1) => neighbors(items, index, dir, narrow ? 4 : items.length).reduce(
        (space, i) => space + (items[i].endAngle - items[i].startAngle), 0);
    const before = room(-1);
    const after = room(1);
    const width = natural + Math.min(extra, (before + after) / 2);
    const min = item.startAngle - before / 2;
    const max = item.endAngle + after / 2 - width;
    // Keep the resting center unless the pointer or an edge requires a shift.
    const centered = (item.startAngle + item.endAngle - width) / 2;
    const inset = Math.min(width * 0.12, natural * 0.25);
    const aim = at >= item.startAngle && at <= item.endAngle
        ? centered : Math.min(at - inset, Math.max(at + inset - width, centered));
    const start = before === 0 ? item.startAngle : after === 0 ? item.endAngle - width
        : Math.max(min, Math.min(max, aim));
    const end = start + width;
    const slices: Slice[] = [];
    const covered = new Set<number>();
    const add = (i: number, startAngle: number, endAngle: number) => {
        covered.add(i);
        slices.push({ index: i, startAngle, endAngle });
    };
    // Work outward from the focus. The shift reaches zero at the
    // original boundary. Beats are translated without taking any space.
    const placeSide = (dir: -1 | 1, space: number, shift: number) => {
        if (!space || Math.abs(shift) <= EPSILON) return;
        let remaining = space;
        for (let i = index + dir; items[i] && remaining > EPSILON; i += dir) {
            const neighbor = items[i];
            const near = shift * remaining / space;
            if (neighbor.isScene !== false) remaining -= neighbor.endAngle - neighbor.startAngle;
            const far = shift * remaining / space;
            add(i, neighbor.startAngle + (dir < 0 ? far : near), neighbor.endAngle + (dir < 0 ? near : far));
        }
    };
    placeSide(-1, before, start - item.startAngle);
    slices.reverse();
    add(index, start, end);
    placeSide(1, after, end - item.endAngle);
    const bounds = { startAngle: slices[0].startAngle, endAngle: slices[slices.length - 1].endAngle };
    return { slices, covered, bounds, trail: [] };
}

/** Never borrow a neighbor from another act, even at twelve o'clock.
 * A beat can be covered but doesn't use a title slot. */
function neighbors(items: LensItem[], hovered: number, dir: number, count = 4): number[] {
    const result: number[] = [];
    for (let i = hovered + dir; i >= 0 && i < items.length && result.length < count; i += dir) {
        const gap = dir > 0 ? items[i].startAngle - items[i - 1].endAngle
            : items[i + 1].startAngle - items[i].endAngle;
        if (Math.abs(gap) > 1e-5) break;
        if (items[i].isScene !== false) result.push(i);
    }
    return result;
}

/** A focus near a spoke needs to stay under the pointer. Fold the shoulders
 * onto the other side rather than moving the focus out from under it. */
function slots(room: number, unit: number, count: number): number {
    // Keep the last two same-act neighbors readable at the spoke.
    if (count <= 2) return count;
    if (room < unit * 0.7) return 0;
    if (room < unit * 1.1) return Math.min(count, 1);
    return count;
}

/**
 * A long walk can move the five titles past their original positions.
 * Spread the thin wedges just behind them into the vacated arc. Keep them
 * narrow and unnumbered, with the far end anchored to the resting wheel.
 */
function fillTrail(items: LensItem[], lens: SceneLens, dir: number, width: number): void {
    const slice = dir < 0 ? lens.slices[0] : lens.slices[lens.slices.length - 1];
    const edge = dir < 0 ? 'startAngle' : 'endAngle';
    const natural = items[slice.index][edge];
    const gap = dir * (natural - slice[edge]);
    if (gap <= EPSILON) return;
    const available = dir < 0 ? slice.index : items.length - 1 - slice.index;
    const count = Math.min(available, Math.max(4, Math.ceil(gap / (width * 0.24))));
    for (let step = 1; step <= count; step++) {
        const index = slice.index + dir * step;
        if (lens.covered.has(index)) break;
        const member = items[index];
        const shift = -dir * gap * (1 - step / count);
        lens.trail.push({
            index,
            startAngle: member.startAngle + shift - (dir > 0 ? gap / count : 0),
            endAngle: member.endAngle + shift + (dir < 0 ? gap / count : 0),
        });
        lens.covered.add(index);
    }
}

/** Both ends of the supplied act are hard stops. A linked ring has no pointer
 * constraint and can slide its whole window inward to fit its own act. */
export function openLens(items: LensItem[], hovered: number, pointer: number | undefined, width: number, previous?: SceneLens): SceneLens {
    const first = items[0].startAngle;
    const last = items[items.length - 1].endAngle;
    const origin = (items[hovered].startAngle + items[hovered].endAngle) / 2;
    const at = Math.max(first, Math.min(last, pointer ?? origin));
    const left = neighbors(items, hovered, -1);
    const right = neighbors(items, hovered, 1);
    const unit = Math.min(width, (last - first) / (1 + 2 * (WIDTH[1] + WIDTH[2])));
    const old = previous?.slices.find(s => s.index === hovered);
    // A displaced neighbor can sit beyond its resting wedge. Closing the
    // shoulder exactly under the pointer would hit a different resting scene.
    // Keep the next neighbor reachable while there is still room to hand off.
    const ahead = old && at > items[hovered].endAngle;
    const behind = old && at < items[hovered].startAngle;
    const before = pointer === undefined ? left.length : Math.max(slots(at - first, unit, left.length),
        behind && left.length && at - first > unit * 0.4 ? 1 : 0);
    const after = pointer === undefined ? right.length : Math.max(slots(last - at, unit, right.length),
        ahead && right.length && last - at > unit * 0.4 ? 1 : 0);
    const slot = Math.min(before, Math.max(2, 4 - after));
    const indices = [...left.slice(0, slot).reverse(), hovered, ...right.slice(0, Math.min(after, 4 - slot))];
    // Stretch the original taper over any extra slots on the longer side.
    // The farthest neighbor still gets the same readable minimum width.
    const weights = indices.map((_, i) => {
        const distance = Math.abs(i - slot);
        if (distance <= 1) return WIDTH[distance];
        const count = i < slot ? slot : indices.length - slot - 1;
        return WIDTH[1] + (WIDTH[2] - WIDTH[1]) * (distance - 1) / (count - 1);
    });
    const total = weights.reduce((sum, w) => sum + w, 0);
    const lead = weights.slice(0, slot).reduce((sum, w) => sum + w, 0);

    // Preserve the previous handoff when the next scene takes over. Leave the
    // remaining slivers selectable when the cursor is close to a spoke.
    const aim = old ? (old.startAngle + old.endAngle) / 2 : at;
    const center = Math.max(at - unit * 0.16, Math.min(aim, at + unit * 0.16));
    const lo = indices[0], hi = indices[indices.length - 1];
    // With no shoulder toward the spoke, stop at the scene's own edge so
    // the very next unexpanded scene remains reachable without a skip.
    const min = lo === hovered ? Math.min(items[lo].startAngle, behind ? old.startAngle : at)
        : Math.min(items[lo].startAngle, first + unit * 0.2);
    const max = hi === hovered ? Math.max(items[hi].endAngle, ahead ? old.endAngle : at)
        : Math.max(items[hi].endAngle, last - unit * 0.2);
    const size = Math.min(unit * total, max - min);
    let start = Math.max(min, Math.min(center - unit * (lead + 0.5), max - size));
    let end = start + size;
    if (lo === 0) start = first;
    if (hi === items.length - 1) end = last;

    // Snap the outside edges to whole resting wedges and cover the intervening
    // arc. Only inspect the affected range, even on a thousand-scene wheel.
    let from = lo, to = hi;
    while (from > 0 && items[from - 1].endAngle > start + EPSILON) from--;
    while (to + 1 < items.length && items[to + 1].startAngle < end - EPSILON) to++;
    if (from < lo) start = items[from].startAngle;
    if (to > hi) end = items[to].endAngle;
    const covered = new Set<number>();
    for (let i = from; i <= to; i++) covered.add(i);

    const step = (end - start) / total;
    // Snapping or pinning an edge can put the pointer in a neighbor.
    // Move the focus back under it, scaling each shoulder independently.
    const ideal = start + lead * step;
    // A beat can sit between the spoke and the first or last scene. Pin
    // the shoulder when it includes every scene on that side, even then.
    const pinnedEdge = (slot > 0 && at < ideal && slot === left.length)
        || (slot < indices.length - 1 && at > ideal + step && indices.length - slot - 1 === right.length);
    // Snapping across a long time gap can inflate step even on the first hover.
    const leftInset = Math.min(step * 0.18, (at - start) * 0.25);
    const rightInset = Math.min(step * 0.18, (end - at) * 0.25);
    const focus = pointer === undefined || pinnedEdge ? ideal : Math.max(start, Math.min(end - step,
        Math.max(at - step + rightInset, Math.min(ideal, at - leftInset))));
    const tail = total - lead - 1;
    const leftUnit = slot ? (focus - start) / lead : 0;
    const rightUnit = slot < indices.length - 1 ? (end - focus - step) / tail : 0;
    let edge = start;
    const slices = indices.map((index, i) => {
        const startAngle = edge;
        if (index === hi) edge = end;
        else if (i === slot) edge = focus + step;
        else edge += (i < slot ? leftUnit : rightUnit) * weights[i];
        return { index, startAngle, endAngle: edge };
    });
    const bounds = previous?.bounds ?? { startAngle: start, endAngle: end };
    const lens: SceneLens = { bounds, slices, covered, trail: [] };
    if (pointer !== undefined && pinnedEdge) {
        lens.displacedBy = slices.find(s => s.index !== hovered && s.startAngle <= at && at < s.endAngle)?.index;
    }
    fillTrail(items, lens, -1, step);
    fillTrail(items, lens, 1, step);
    return lens;
}
