import { describe, expect, it } from 'vitest';
import {
    LENS_BELL_PX, LENS_END_PX, LENS_FOCUS_PX, LENS_WALL_PX, lensFocus, lensLayout, needsLens, openingSpan, walkingSpan,
    type LensItem, type LensLayout,
} from './SceneLens';

const RADIUS = 715;
const TOP = -Math.PI / 2;

/** A full ring of equal scenes, clockwise from the top of the wheel. */
function ring(count: number): LensItem[] {
    const size = 2 * Math.PI / count;
    return Array.from({ length: count }, (_, i) => ({ startAngle: TOP + i * size, endAngle: TOP + (i + 1) * size }));
}

const width = LENS_FOCUS_PX / RADIUS;
const px = (item: LensItem) => Math.round((item.endAngle - item.startAngle) * RADIUS);
const middle = (item: LensItem) => (item.startAngle + item.endAngle) / 2;

function open(items: LensItem[], hovered: number, pointer = middle(items[hovered])): { focus: number; layout: LensLayout } {
    const focus = lensFocus(items, hovered, pointer, LENS_END_PX / RADIUS);
    const layout = lensLayout(items, focus, openingSpan(items, focus, pointer, width, RADIUS), RADIUS);
    return { focus, layout };
}

function walk(items: LensItem[], from: { focus: number; layout: LensLayout }, to: number): { focus: number; layout: LensLayout } {
    const drawn = from.layout.get(to);
    if (!drawn?.opened) throw new Error(`scene ${to} is not open`);
    const layout = lensLayout(items, to, walkingSpan(from.focus, to, drawn, width), RADIUS);
    return { focus: to, layout };
}

const opened = (layout: LensLayout) => Array.from(layout).filter(([, slice]) => slice?.opened).map(([i]) => i).sort((a, b) => a - b);

/** Every opened scene starts where the one before it ends. */
function expectNoHoles(layout: LensLayout): void {
    const indexes = opened(layout);
    indexes.slice(1).forEach((index, i) => {
        expect(index).toBe(indexes[i] + 1);
        expect(layout.get(index)!.startAngle).toBeCloseTo(layout.get(indexes[i])!.endAngle, 9);
    });
}

describe('needsLens', () => {
    it('opens on a crowded ring only', () => {
        expect(needsLens(ring(1000), RADIUS)).toBe(true);
        expect(needsLens(ring(60), RADIUS)).toBe(false);
        expect(needsLens(ring(1000).slice(0, 1), RADIUS)).toBe(false);
    });
});

describe('the set of five', () => {
    const items = ring(1000);

    it('is a bell curve centred on the pointer', () => {
        const { layout } = open(items, 500);
        expect(opened(layout)).toEqual([498, 499, 500, 501, 502]);
        const [near, far] = LENS_BELL_PX;
        expect([498, 499, 500, 501, 502].map(i => px(layout.get(i)!))).toEqual([far, near, LENS_FOCUS_PX, near, far]);
        expect(middle(layout.get(500)!)).toBeCloseTo(middle(items[500]), 9);
        expectNoHoles(layout);
    });

    it('hides the scenes under it and trims the two it half covers', () => {
        const { layout } = open(items, 500);
        const start = layout.get(498)!.startAngle;
        const end = layout.get(502)!.endAngle;
        items.forEach((item, i) => {
            if (i >= 498 && i <= 502) return;
            const slice = layout.get(i);
            // Just before the set, a scene keeps its place and gives up its number.
            if (item.endAngle <= start && start - item.startAngle < 30 / RADIUS) expect(slice).toEqual({ ...item, opened: false });
            else if (item.endAngle <= start || item.startAngle >= end) expect(slice).toBeUndefined();
            else if (item.startAngle >= start && item.endAngle <= end) expect(slice).toBeNull();
            else expect(slice).toMatchObject({ opened: false });
        });
    });

    it('runs across an act line like anywhere else', () => {
        expect(opened(open(items, 333).layout)).toEqual([331, 332, 333, 334, 335]);
    });

    it('never makes a scene thinner than the ring draws it', () => {
        const wide = ring(1000);
        const cut = wide[501].startAngle;
        const next = cut + 200 / RADIUS;
        const uneven = [...wide.slice(0, 501), { startAngle: cut, endAngle: next },
            ...wide.slice(501).map(item => ({ startAngle: item.startAngle + 200 / RADIUS, endAngle: item.endAngle + 200 / RADIUS }))].slice(0, 900);
        expect(px(open(uneven, 500).layout.get(501)!)).toBe(200);
    });
});

describe('walking the set', () => {
    const items = ring(1000);

    it('forms again around the scene the pointer enters, on either side', () => {
        const start = open(items, 500);
        for (const [to, dir] of [[501, 1], [499, -1], [502, 1], [498, -1]]) {
            const entered = start.layout.get(to)!;
            const edge = dir === 1 ? entered.startAngle + 1e-6 : entered.endAngle - 1e-6;
            const { layout } = walk(items, start, to);
            const slice = layout.get(to)!;
            expect(px(slice)).toBe(LENS_FOCUS_PX);
            // The pointer has only just crossed the edge, and is still on the scene it aimed at.
            expect(slice.startAngle).toBeLessThan(edge);
            expect(slice.endAngle).toBeGreaterThan(edge);
            for (const beside of [to - 2, to - 1, to + 1, to + 2]) expect(layout.get(beside)?.opened).toBe(true);
            expectNoHoles(layout);
        }
    });

    it('opens five scenes and no more, however long the walk', () => {
        let at = open(items, 500);
        for (let i = 501; i <= 515; i++) {
            at = walk(items, at, i);
            expect(opened(at.layout)).toEqual([i - 2, i - 1, i, i + 1, i + 2]);
        }
    });
});

describe('the ends of the book', () => {
    const items = ring(1000);
    const bookStart = items[0].startAngle;
    const bookEnd = items[999].endAngle;

    it('opens on the last scene, against the edge, for a pointer resting near it', () => {
        for (const away of [1, 10, 20, LENS_END_PX - 1]) {
            const pointer = bookEnd - away / RADIUS;
            const { focus, layout } = open(items, items.findIndex(item => item.endAngle > pointer), pointer);
            expect(focus).toBe(999);
            expect(px(layout.get(999)!)).toBe(LENS_FOCUS_PX);
            expect(layout.get(999)!.endAngle).toBeCloseTo(bookEnd, 9);
            expect(layout.get(999)!.startAngle).toBeLessThan(pointer);
            expect(opened(layout)).toEqual([997, 998, 999]);
        }
    });

    it('opens on the first scene in the same way', () => {
        const pointer = bookStart + 20 / RADIUS;
        const { focus, layout } = open(items, items.findIndex(item => item.endAngle > pointer), pointer);
        expect(focus).toBe(0);
        expect(px(layout.get(0)!)).toBe(LENS_FOCUS_PX);
        expect(layout.get(0)!.startAngle).toBeCloseTo(bookStart, 9);
        expect(opened(layout)).toEqual([0, 1, 2]);
    });

    it('never lets a set past the wall, and keeps the pointer on the scene it opened on', () => {
        for (const away of [46, 60, 90, 150, 300]) {
            for (const [pointer, side] of [[bookEnd - away / RADIUS, 1], [bookStart + away / RADIUS, -1]]) {
                const hovered = items.findIndex(item => item.endAngle > pointer);
                const { focus, layout } = open(items, hovered, pointer);
                expect(focus).toBe(hovered);
                expect(layout.get(focus)!.startAngle).toBeLessThan(pointer);
                expect(layout.get(focus)!.endAngle).toBeGreaterThan(pointer);
                expect(opened(layout)).toEqual([focus - 2, focus - 1, focus, focus + 1, focus + 2]);
                expectNoHoles(layout);
                expect(layout.get(focus + 2)!.endAngle).toBeLessThanOrEqual(bookEnd + 1e-9);
                expect(layout.get(focus - 2)!.startAngle).toBeGreaterThanOrEqual(bookStart - 1e-9);
                // The neighbour on the wall's side can still be aimed at before the wall is met.
                const next = layout.get(focus + side)!;
                const aim = side === 1 ? bookEnd - middle(next) : middle(next) - bookStart;
                expect(aim * RADIUS).toBeGreaterThan(LENS_WALL_PX);
            }
        }
    });

    it('walks up to the wall and back without passing it', () => {
        let at = open(items, 970);
        for (let i = 971; i <= 976; i++) {
            at = walk(items, at, i);
            Array.from(at.layout.values()).forEach(slice => expect(slice?.endAngle ?? 0).toBeLessThanOrEqual(bookEnd + 1e-9));
        }
        at = open(items, 999, bookEnd - 1 / RADIUS);
        for (let i = 998; i >= 990; i--) at = walk(items, at, i);
        expect(opened(at.layout)).toEqual([988, 989, 990, 991, 992]);
    });
});
