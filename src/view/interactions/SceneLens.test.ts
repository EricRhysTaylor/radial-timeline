import { describe, expect, it } from 'vitest';
import { needsLens, openLens, type LensItem, type SceneLens } from './SceneLens';

const RADIUS = 715;
const WIDTH = 170 / RADIUS;
const TURN = 2 * Math.PI;

function ring(count: number): LensItem[] {
    return Array.from({ length: count }, (_, i) => ({
        startAngle: i * TURN / count - Math.PI / 2,
        endAngle: (i + 1) * TURN / count - Math.PI / 2,
    }));
}

const middle = (s: LensItem) => (s.startAngle + s.endAngle) / 2;
const width = (s: LensItem) => s.endAngle - s.startAngle;
const delta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function at(lens: SceneLens, angle: number) {
    return lens.slices.find(s => Math.abs(delta(angle, middle(s))) < width(s) / 2)?.index;
}

/** Include the resting wedges. Nothing may overlap or leave a hole on either side of twelve. */
function checkRing(items: LensItem[], lens: SceneLens) {
    const all = [...items.filter((_, i) => !lens.covered.has(i)), ...lens.slices, ...lens.trail];
    const norm = (a: number) => (a + 2 * TURN) % TURN;
    all.sort((a, b) => norm(a.startAngle) - norm(b.startAngle));
    const gaps = all.map((s, i) => Math.abs(delta(s.endAngle, all[(i + 1) % all.length].startAngle)));
    expect(Math.max(...gaps)).toBeLessThan(1e-8);
    expect(Math.min(...all.map(width))).toBeGreaterThan(0);
}

describe('Dense scene hover', () => {
    it('keeps normal expansion for roomy rings', () => {
        expect(needsLens(ring(1000), RADIUS)).toBe(true);
        expect(needsLens(ring(300), RADIUS)).toBe(true);
        expect(needsLens(ring(61), RADIUS)).toBe(false);
        expect(needsLens(ring(1), RADIUS)).toBe(false);
    });

    it.each([0, 1, 176, 333, 665, 998, 999])('centres a symmetric five-scene bell at index %i', index => {
        const items = ring(1000);
        const pointer = middle(items[index]);
        const lens = openLens(items, index, pointer, WIDTH);
        expect(at(lens, pointer)).toBe(index);
        expect(lens.slices.map(s => s.index)).toEqual([-2, -1, 0, 1, 2].map(k => (1000 + index + k) % 1000));
        const [a, b, c, d, e] = lens.slices.map(width);
        expect(a).toBeCloseTo(e, 10);
        expect(b).toBeCloseTo(d, 10);
        expect(c).toBeGreaterThan(b);
        expect(b).toBeGreaterThan(a);
        expect(a * RADIUS).toBeGreaterThan(30);
        checkRing(items, lens);
    });

    it.each([1, -1])('lets the pointer walk across the seam and back, starting in direction %i', direction => {
        const items = ring(1000);
        let index = direction === 1 ? 997 : 2;
        let angle = middle(items[index]);
        let lens = openLens(items, index, angle, WIDTH);
        for (const dir of [direction, -direction]) {
            for (let n = 0; n < 10; n++) {
                const target = lens.slices[2 + dir];
                const start = angle;
                const travel = delta(middle(target), angle);
                for (let step = 1; step <= 30; step++) {
                    angle = start + travel * step / 30;
                    const hit = at(lens, angle);
                    if (hit === undefined) throw Error('Pointer left the five scenes');
                    if (hit === index) continue;
                    expect(hit).toBe(target.index);
                    index = hit;
                    lens = openLens(items, hit, angle, WIDTH, lens);
                    expect(at(lens, angle)).toBe(hit);
                }
                expect(index).toBe(target.index);
                expect(lens.slices[2].index).toBe(index);
                checkRing(items, lens);
            }
        }
    });

    it('keeps the outer target under a direct jump and skips beats in the title slots', () => {
        const items = ring(300);
        items[1].isScene = false;
        const lens = openLens(items, 0, middle(items[0]), WIDTH);
        expect(lens.slices.map(s => s.index)).toEqual([298, 299, 0, 2, 3]);
        for (const target of lens.slices) {
            const pointer = middle(target);
            const next = openLens(items, target.index, pointer, WIDTH, lens);
            expect(at(next, pointer)).toBe(target.index);
            checkRing(items, next);
        }
    });

    it('does not wrap across a vacant portion of a ring', () => {
        const items = ring(300).slice(0, 100);
        const lens = openLens(items, 0, middle(items[0]), WIDTH);
        expect(lens.slices.map(s => s.index)).toEqual([0, 1, 2]);
    });
});
