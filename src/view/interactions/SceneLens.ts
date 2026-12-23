/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/** Angles increase clockwise. The first and last scenes meet at twelve o'clock. */
export interface LensItem {
    startAngle: number;
    endAngle: number;
    isScene?: boolean;
}

interface Slice extends LensItem {
    index: number;
}

export interface SceneLens {
    slices: Slice[];
    trail: Slice[];
    covered: Set<number>;
}

const TURN = 2 * Math.PI;
const EPSILON = 1e-9;
/** Centre, immediate neighbours, then the two outer shoulders of the bell. */
const WIDTH = [1, 0.84, 0.54];

/** Don't shrink the two shoulders on roomy wheels just to fit a longer title. */
const MAX_FOCUS_ANGLE = 0.48;

export function canGrowWindow(item: LensItem): boolean {
    return item.endAngle - item.startAngle < MAX_FOCUS_ANGLE * WIDTH[2];
}

export function lensWidth(item: LensItem, required: number, previous = 0): number {
    return Math.min(MAX_FOCUS_ANGLE, Math.max(required, previous, (item.endAngle - item.startAngle) / WIDTH[2]));
}

export function needsLens(items: LensItem[], radius: number): boolean {
    if (items.length < 2) return false;
    const span = items[items.length - 1].endAngle - items[0].startAngle;
    // Keep normal expansion where a three-digit number square already fits.
    return span * radius / items.length < 30;
}

/** Express an angle on either side of the seam in the focus scene's turn. */
function near(angle: number, focus: number): number {
    return angle + TURN * Math.round((focus - angle) / TURN);
}

function neighbours(items: LensItem[], hovered: number): number[] {
    const indices = [hovered];
    // A beat can be covered by the lens, but never takes a title slot.
    for (const dir of [-1, 1]) {
        let last = hovered;
        let found = 0;
        for (let step = 1; step < items.length && found < WIDTH.length - 1; step++) {
            const i = (hovered + dir * step + items.length) % items.length;
            if (indices.includes(i)) break;
            const gap = dir === 1 ? items[i].startAngle - items[last].endAngle
                : items[last].startAngle - items[i].endAngle;
            // Do not join scenes across a vacant arc on a partial ring.
            if (Math.abs(near(gap, 0)) > 1e-5) break;
            last = i;
            if (items[i].isScene === false) continue;
            if (dir === 1) indices.push(i);
            else indices.unshift(i);
            found++;
        }
    }
    return indices;
}

/**
 * A long walk can move the five titles past their original positions.
 * Spread the thin wedges just behind them into the vacated arc. Keep them
 * narrow and unnumbered, with the far end anchored to the resting wheel.
 */
function fillTrail(items: LensItem[], lens: SceneLens, dir: number, origin: number, width: number): void {
    const slice = dir < 0 ? lens.slices[0] : lens.slices[lens.slices.length - 1];
    const edge = dir < 0 ? 'startAngle' : 'endAngle';
    const natural = near(items[slice.index][edge], origin);
    const gap = dir * (natural - slice[edge]);
    if (gap <= EPSILON) return;
    const count = Math.min(items.length - lens.covered.size, Math.max(4, Math.ceil(gap / (width * 0.24))));
    for (let step = 1; step <= count; step++) {
        const index = (slice.index + dir * step + items.length) % items.length;
        if (lens.covered.has(index)) break;
        const member = items[index];
        const shift = -dir * gap * (1 - step / count);
        lens.trail.push({
            index,
            startAngle: near(member.startAngle, natural) + shift - (dir > 0 ? gap / count : 0),
            endAngle: near(member.endAngle, natural) + shift + (dir < 0 ? gap / count : 0),
        });
        lens.covered.add(index);
    }
}

/** Rebuild the five slots from resting geometry, never from previously stretched arcs. */
export function openLens(items: LensItem[], hovered: number, pointer: number, width: number, previous?: SceneLens): SceneLens {
    const item = items[hovered];
    const origin = (item.startAngle + item.endAngle) / 2;
    const at = near(pointer, origin);
    // Lead the pointer slightly into the wedge it aimed at. Crossing an
    // edge must not immediately trigger a second handoff in either direction.
    const old = previous?.slices.find(slice => slice.index === hovered);
    const aim = old ? near((old.startAngle + old.endAngle) / 2, at) : at;
    const center = Math.max(at - width * 0.16, Math.min(aim, at + width * 0.16));
    const indices = neighbours(items, hovered);
    const slot = indices.indexOf(hovered);
    const weights = indices.map((_, i) => WIDTH[Math.abs(i - slot)]);
    const total = weights.reduce((sum, w) => sum + w, 0);
    const left = center - width * (0.5 + weights.slice(0, slot).reduce((sum, w) => sum + w, 0));
    const right = left + width * total;
    const covered = new Set(indices);
    let start = left;
    let end = right;
    // Cover the interval from the resting scene to the moving window and
    // snap its outer edges to whole wedges, including across twelve o'clock.
    const from = Math.min(origin, left);
    const to = Math.max(origin, right);
    items.forEach((member, i) => {
        const span = member.endAngle - member.startAngle;
        const a = near(member.startAngle + span / 2, (from + to) / 2) - span / 2;
        const b = a + span;
        if (b <= from + EPSILON || a >= to - EPSILON) return;
        covered.add(i);
        if (a < left && b > left + EPSILON) start = a;
        if (b > right && a < right - EPSILON) end = b;
    });

    const unit = (end - start) / total;
    let edge = start;
    const slices = indices.map((index, i) => {
        const startAngle = edge;
        edge += unit * weights[i];
        return { index, startAngle, endAngle: edge };
    });
    const lens: SceneLens = { slices, covered, trail: [] };
    fillTrail(items, lens, -1, origin, unit);
    fillTrail(items, lens, 1, origin, unit);
    return lens;
}
