/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * Where each pin's label goes on Scene time's maps. A label is the place's name,
 * with its clock on a second line. Each label is measured, then tried beside its
 * pin (above, below, right, left) and nudged sideways. Pins close together whose
 * labels don't all fit that way get their labels in a column at the side, each
 * with a leader line back to its pin; a label still without room goes further
 * out on its own leader. A label never covers another label, a pin, a leader or
 * the map's edge. When a label still has no room, its pin stays and shows the
 * name only, or nothing; the pin's hover gives the rest.
 *
 * Pure geometry in map units (the map's viewBox): nothing here draws.
 */

import { MAP_HEIGHT, MAP_WIDTH } from '../utils/worldMap';

/** The label's type sizes, in map units. styles/scene-when.css uses the same. */
export const PIN_NAME_SIZE = 22;
export const PIN_CLOCK_SIZE = 20;

/** From a name's baseline to the top of its letters. */
const ASCENT = 18;
/** From one line's baseline to the next. */
export const PIN_LINE = 22;
const LINE = PIN_LINE;
/** Below the last baseline. */
const DESCENT = 6;
/** A pin's radius and its outline: no label may reach inside it. */
const PIN_RADIUS = 9.5;
/** Room kept round every other pin, so a label never reads as that pin's. */
const OTHER_PIN_CLEAR = 22;
/** Room kept between two labels, and between a label and a leader. */
const LABEL_GAP = 4;
/** Room kept inside the map's edge. */
const EDGE = 2;
/** Space between a pin and a label beside it. */
const SIDE_GAP = 16;
/** A label further than this from its pin gets a leader line. */
const LEADER_FROM = PIN_RADIUS + 12;
/** Pins nearer than this to another are one crowd. */
const CROWD_REACH = 90;
/** How far a crowd's column of labels sits from its outermost pin, nearest first. */
const COLUMN_OFFSETS = [28, 44, 64, 90, 120, 160];
/** How far a column may move up or down from the crowd's middle, nearest first. */
const COLUMN_SHIFTS = [0, 12, -12, 24, -24, 48, -48, 72, -72, 96, -96];
/** Orders tried for a column's labels: by the pins' height, leaned by their distance from the column. */
const COLUMN_LEANS = [0, 1, -1, 2, -2, 4, -4];
/** The search grid for a label further out, in map units. */
const STEP_X = 20;
const STEP_Y = 12;
const REACH_X = 16;
const REACH_Y = 16;

export interface PinLabelInput {
    x: number;
    y: number;
    nameWidth: number;
    /** 0 when the pin has no clock. */
    clockWidth: number;
}

export interface LabelBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export interface PinLabelPlacement {
    /** `full`: name and clock. `name`: the clock is on the pin's hover. `none`: the pin alone; both are on its hover. */
    shows: 'full' | 'name' | 'none';
    /** Where the name's text starts: its anchor point and baseline. The clock sits one line below. */
    x: number;
    y: number;
    anchor: 'start' | 'middle' | 'end';
    box: LabelBox | null;
    /** From the pin's edge to the label, when the label sits away from its pin. */
    leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

/** Pins closer than this share a point, and one hover area. */
const SAME_POINT = 1;

/**
 * The hover and tap areas for the pins: a ring 20 map units round each (scaled
 * with the labels), cut to half the way to the nearest other pin, so no two
 * areas overlap and the pin under the pointer is always the nearest one. Pins
 * on the same point (two zones with one offset on a world map) share one area,
 * listed in `members`.
 */
export function pinHitAreas(pins: ReadonlyArray<{ x: number; y: number }>, scale = 1): Array<{ x: number; y: number; r: number; members: number[] }> {
    const areas: Array<{ x: number; y: number; r: number; members: number[] }> = [];
    pins.forEach((pin, i) => {
        const shared = areas.find(area => Math.hypot(area.x - pin.x, area.y - pin.y) < SAME_POINT);
        if (shared) shared.members.push(i);
        else areas.push({ x: pin.x, y: pin.y, r: 0, members: [i] });
    });
    for (const area of areas) {
        const others = areas.filter(other => other !== area).map(other => Math.hypot(other.x - area.x, other.y - area.y));
        area.r = Math.min(20 * scale, Math.min(Infinity, ...others) / 2);
    }
    return areas;
}

/** A rough width for text not yet on screen: wider than most letters, so labels keep their room. */
export function estimateTextWidth(text: string, fontSize: number): number {
    return text.length * fontSize * 0.6;
}

interface MapSize {
    width: number;
    height: number;
}

/**
 * Every pin's label on a map, with labels drawn `scale` times their usual
 * size (larger on a narrow map, so they stay readable). Scaling the text up is
 * the same as laying the labels out on a map that much smaller, so that is how
 * it is done.
 */
export function layoutPinLabels(pins: readonly PinLabelInput[], scale = 1): PinLabelPlacement[] {
    const map = { width: MAP_WIDTH / scale, height: MAP_HEIGHT / scale };
    const labels = layoutIn(pins.map(pin => ({ x: pin.x / scale, y: pin.y / scale, nameWidth: pin.nameWidth / scale, clockWidth: pin.clockWidth / scale })), map);
    return labels.map((label, i) => ({
        ...label,
        // The pin itself never moves.
        x: label.box ? label.x * scale : pins[i].x,
        y: label.box ? label.y * scale : pins[i].y,
        box: label.box && { left: label.box.left * scale, top: label.box.top * scale, right: label.box.right * scale, bottom: label.box.bottom * scale },
        leader: label.leader && { x1: label.leader.x1 * scale, y1: label.leader.y1 * scale, x2: label.leader.x2 * scale, y2: label.leader.y2 * scale },
    }));
}

interface Candidate {
    x: number;
    y: number;
    anchor: 'start' | 'middle' | 'end';
    box: LabelBox;
}

function boxAt(x: number, y: number, anchor: Candidate['anchor'], width: number, lines: number): LabelBox {
    const left = anchor === 'start' ? x : anchor === 'middle' ? x - width / 2 : x - width;
    return { left, right: left + width, top: y - ASCENT, bottom: y + (lines - 1) * LINE + DESCENT };
}

/** How far a point is from a box: 0 inside it. */
function distanceToBox(px: number, py: number, box: LabelBox): number {
    const dx = Math.max(box.left - px, 0, px - box.right);
    const dy = Math.max(box.top - py, 0, py - box.bottom);
    return Math.hypot(dx, dy);
}

function boxesOverlap(a: LabelBox, b: LabelBox, gap: number): boolean {
    return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

/** Whether a line from (x1, y1) to (x2, y2) passes through a box (Liang–Barsky clipping). */
function segmentHitsBox(x1: number, y1: number, x2: number, y2: number, box: LabelBox): boolean {
    const dx = x2 - x1, dy = y2 - y1;
    let t0 = 0, t1 = 1;
    const edges: Array<[number, number]> = [[-dx, x1 - box.left], [dx, box.right - x1], [-dy, y1 - box.top], [dy, box.bottom - y1]];
    for (const [p, q] of edges) {
        if (p === 0) {
            if (q < 0) return false;
        } else {
            const r = q / p;
            if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
            else { if (r < t0) return false; if (r < t1) t1 = r; }
        }
    }
    return t0 <= t1;
}

/**
 * The first place tried for a label: above its pin, or below when above would
 * leave the map; neighbours in the list take turns, so two or three pins far
 * apart look as they always have.
 */
function firstAbove(y: number, index: number, hasClock: boolean, map: MapSize): boolean {
    const fitsAbove = y - (hasClock ? 38 : 22) >= 24;
    const fitsBelow = y + 30 + (hasClock ? 22 : 0) + 6 <= map.height;
    if (!fitsAbove) return false;
    if (!fitsBelow) return true;
    return index % 2 === 0;
}

/** Beside the pin: above and below (in the order `firstAbove` gives), then right and left. */
function besideCandidates(pin: PinLabelInput, index: number, width: number, lines: number, map: MapSize): Candidate[] {
    const anchor: Candidate['anchor'] = pin.x > map.width * 0.8 ? 'end' : pin.x < map.width * 0.2 ? 'start' : 'middle';
    const clampY = (y: number): number => Math.max(24, Math.min(map.height - 28, y));
    const at = (x: number, y: number, a: Candidate['anchor']): Candidate => ({ x, y, anchor: a, box: boxAt(x, y, a, width, lines) });
    const above = at(pin.x, clampY(pin.y - (lines > 1 ? 38 : 22)), anchor);
    const below = at(pin.x, clampY(pin.y + 30), anchor);
    const height = ASCENT + DESCENT + (lines - 1) * LINE;
    const middleY = pin.y - height / 2 + ASCENT;
    const right = at(pin.x + SIDE_GAP, middleY, 'start');
    const left = at(pin.x - SIDE_GAP, middleY, 'end');
    const sides = [...(firstAbove(pin.y, index, lines > 1, map) ? [above, below] : [below, above]), right, left];
    // Nudged sideways, still touching the pin's column.
    for (let shift = STEP_X; shift < width / 2; shift += STEP_X) {
        for (const base of [sides[0], sides[1]]) {
            const cx = (base.box.left + base.box.right) / 2;
            for (const sign of [1, -1]) sides.push(at(cx + sign * shift, base.y, 'middle'));
        }
    }
    return sides;
}

/** Further out on a grid round the pin, nearest first. */
function outerCandidates(pin: PinLabelInput, width: number, lines: number): Candidate[] {
    const height = ASCENT + DESCENT + (lines - 1) * LINE;
    const found: Array<Candidate & { distance: number; order: number }> = [];
    let order = 0;
    for (let j = -REACH_Y; j <= REACH_Y; j++) {
        for (let i = -REACH_X; i <= REACH_X; i++) {
            const cx = pin.x + i * STEP_X;
            const top = pin.y + j * STEP_Y - height / 2;
            const y = top + ASCENT;
            const box = boxAt(cx, y, 'middle', width, lines);
            found.push({ x: cx, y, anchor: 'middle', box, distance: distanceToBox(pin.x, pin.y, box), order: order++ });
        }
    }
    return found.sort((a, b) => a.distance - b.distance || a.order - b.order);
}

/** From the pin's edge towards the label's nearest point, stopping short of it. */
function leaderTo(pin: PinLabelInput, box: LabelBox): PinLabelPlacement['leader'] {
    const nx = Math.max(box.left, Math.min(box.right, pin.x));
    const ny = Math.max(box.top, Math.min(box.bottom, pin.y));
    const length = Math.hypot(nx - pin.x, ny - pin.y);
    if (length < LEADER_FROM) return null;
    const ux = (nx - pin.x) / length, uy = (ny - pin.y) / length;
    return { x1: pin.x + ux * (PIN_RADIUS + 2), y1: pin.y + uy * (PIN_RADIUS + 2), x2: nx - ux * 3, y2: ny - uy * 3 };
}

type Segment = NonNullable<PinLabelPlacement['leader']>;

/** Whether two leaders cross. */
function segmentsCross(a: Segment, b: Segment): boolean {
    const side = (s: Segment, x: number, y: number): number => Math.sign((s.x2 - s.x1) * (y - s.y1) - (s.y2 - s.y1) * (x - s.x1));
    return side(a, b.x1, b.y1) * side(a, b.x2, b.y2) < 0 && side(b, a.x1, a.y1) * side(b, a.x2, a.y2) < 0;
}

/** Pins within reach of each other, as groups: a crowd's labels are set out together. */
function crowdsOf(indexes: readonly number[], pins: readonly PinLabelInput[]): number[][] {
    const groups: number[][] = [];
    const left = [...indexes];
    while (left.length > 0) {
        const group = [left.shift() as number];
        for (let k = 0; k < group.length; k++) {
            const here = pins[group[k]];
            for (let j = left.length - 1; j >= 0; j--) {
                const there = pins[left[j]];
                if (Math.hypot(there.x - here.x, there.y - here.y) < CROWD_REACH) group.push(...left.splice(j, 1));
            }
        }
        groups.push(group.sort((a, b) => a - b));
    }
    return groups;
}

/**
 * Place every pin's label, in four steps. First beside its pin, for the pins
 * with the most room round them. Then each crowd's labels in a column at its
 * side, west pins to the left and east pins to the right, in the order of
 * their pins from top to bottom, so the leaders run side by side. Then any
 * label still without a place further out, then its name alone. A pin with no
 * room even for its name keeps no label. Every pin is kept.
 */
function layoutIn(pins: readonly PinLabelInput[], map: MapSize): PinLabelPlacement[] {
    const placed: Array<{ box: LabelBox; leader: Segment | null }> = [];
    const result: PinLabelPlacement[] = pins.map(pin => ({ shows: 'none', x: pin.x, y: pin.y, anchor: 'middle', box: null, leader: null }));
    const done = new Set<number>();

    const fits = (pin: PinLabelInput, box: LabelBox, leader: Segment | null): boolean => {
        if (box.left < EDGE || box.top < EDGE || box.right > map.width - EDGE || box.bottom > map.height - EDGE) return false;
        if (pins.some(other => distanceToBox(other.x, other.y, box) < (other === pin ? PIN_RADIUS : OTHER_PIN_CLEAR))) return false;
        for (const item of placed) {
            if (boxesOverlap(box, item.box, LABEL_GAP)) return false;
            if (item.leader && segmentHitsBox(item.leader.x1, item.leader.y1, item.leader.x2, item.leader.y2, box)) return false;
            if (leader && segmentHitsBox(leader.x1, leader.y1, leader.x2, leader.y2, item.box)) return false;
            if (leader && item.leader && segmentsCross(leader, item.leader)) return false;
        }
        return true;
    };
    const size = (pin: PinLabelInput, withClock: boolean) => {
        const lines = withClock && pin.clockWidth > 0 ? 2 : 1;
        return { lines, width: lines > 1 ? Math.max(pin.nameWidth, pin.clockWidth) : pin.nameWidth, height: ASCENT + DESCENT + (lines - 1) * LINE };
    };
    const commit = (index: number, candidate: Candidate, leader: Segment | null, withClock: boolean): void => {
        placed.push({ box: candidate.box, leader });
        const shows = !withClock && pins[index].clockWidth > 0 ? 'name' : 'full';
        result[index] = { shows, x: candidate.x, y: candidate.y, anchor: candidate.anchor, box: candidate.box, leader };
        done.add(index);
    };
    const tryEach = (index: number, withClock: boolean, near: boolean, far: boolean): boolean => {
        const pin = pins[index];
        const { width, lines } = size(pin, withClock);
        const candidates = [...(near ? besideCandidates(pin, index, width, lines, map) : []), ...(far ? outerCandidates(pin, width, lines) : [])];
        for (const candidate of candidates) {
            const leader = leaderTo(pin, candidate.box);
            if (!fits(pin, candidate.box, leader)) continue;
            commit(index, candidate, leader, withClock);
            return true;
        }
        return false;
    };
    const tryColumn = (group: readonly number[], side: 'left' | 'right', withClock: boolean): boolean => {
        const xs = group.map(index => pins[index].x);
        const edgeX = side === 'right' ? Math.max(...xs) : Math.min(...xs);
        const middleY = group.reduce((sum, index) => sum + pins[index].y, 0) / group.length;
        const anchor: Candidate['anchor'] = side === 'right' ? 'start' : 'end';
        // Top to bottom by the pins' height; leaning the order by each pin's distance
        // from the column keeps leaders that run up or down from crossing.
        const orders = COLUMN_LEANS.map(lean => [...group].sort((a, b) => {
            const key = (index: number): number => pins[index].y + lean * Math.abs(edgeX - pins[index].x);
            return key(a) - key(b) || a - b;
        }));
        for (const offset of COLUMN_OFFSETS) {
            const x = side === 'right' ? edgeX + offset : edgeX - offset;
            for (const shift of COLUMN_SHIFTS) for (const members of orders) {
                const sizes = members.map(index => size(pins[index], withClock));
                const total = sizes.reduce((sum, item) => sum + item.height, 0) + 2 * LABEL_GAP * (members.length - 1);
                let top = Math.max(EDGE, Math.min(map.height - EDGE - total, middleY - total / 2 + shift));
                const chosen: Array<{ index: number; candidate: Candidate; leader: Segment | null }> = [];
                for (let k = 0; k < members.length; k++) {
                    const index = members[k];
                    const y = top + ASCENT;
                    const candidate = { x, y, anchor, box: boxAt(x, y, anchor, sizes[k].width, sizes[k].lines) };
                    const leader = leaderTo(pins[index], candidate.box);
                    if (!fits(pins[index], candidate.box, leader)) break;
                    placed.push({ box: candidate.box, leader });
                    chosen.push({ index, candidate, leader });
                    top += sizes[k].height + 2 * LABEL_GAP;
                }
                placed.splice(placed.length - chosen.length, chosen.length);
                if (chosen.length === members.length) {
                    for (const item of chosen) commit(item.index, item.candidate, item.leader, withClock);
                    return true;
                }
            }
        }
        return false;
    };

    const undo = (group: readonly number[], mark: number): void => {
        placed.length = mark;
        for (const index of group) {
            done.delete(index);
            result[index] = { shows: 'none', x: pins[index].x, y: pins[index].y, anchor: 'middle', box: null, leader: null };
        }
    };

    // The pins furthest from their nearest neighbour go first.
    const nearest = (pin: PinLabelInput): number => Math.min(Infinity, ...pins.filter(other => other !== pin).map(other => Math.hypot(other.x - pin.x, other.y - pin.y)));
    const order = pins.map((pin, index) => ({ index, room: nearest(pin) })).sort((a, b) => b.room - a.room || a.index - b.index).map(item => item.index);
    const rank = (index: number): number => order.indexOf(index);

    for (const group of crowdsOf(order, pins).sort((a, b) => rank(a[0]) - rank(b[0]))) {
        group.sort((a, b) => rank(a) - rank(b));
        // 1. Beside the pin, when every label of the crowd fits that way.
        const mark = placed.length;
        if (group.every(index => tryEach(index, true, true, false))) continue;
        if (group.length === 1) continue;
        undo(group, mark);
        // 2. Else the crowd's labels in columns: west pins to the left and east pins to the right, or all on one side.
        const middleX = group.reduce((sum, index) => sum + pins[index].x, 0) / group.length;
        const west = group.filter(index => pins[index].x < middleX);
        const east = group.filter(index => pins[index].x >= middleX);
        const layouts: Array<Array<[readonly number[], 'left' | 'right']>> = [
            ...(west.length > 0 && east.length > 0 ? [[[west, 'left'], [east, 'right']] as Array<[readonly number[], 'left' | 'right']>] : []),
            [[group, 'right']], [[group, 'left']],
        ];
        const columned = [true, false].some(withClock => layouts.some(layout => {
            if (layout.every(([members, side]) => tryColumn(members, side, withClock))) return true;
            undo(group, mark);
            return false;
        }));
        if (!columned) undo(group, mark);
    }

    // 3. Further out, then the name alone.
    for (const index of order) if (!done.has(index)) tryEach(index, true, false, true);
    for (const index of order) if (!done.has(index) && pins[index].clockWidth > 0) tryEach(index, false, true, true);
    return result;
}

