import { describe, expect, it } from 'vitest';
import { fitTitle, lensWidth, needsLens, openLens, withinLens, type LensItem, type SceneLens } from './SceneLens';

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

function hitAtOpening(lens: SceneLens, angle: number, focus: number) {
    const drawn = at(lens, angle);
    return lens.displacedBy !== undefined && drawn === lens.displacedBy ? focus : drawn;
}

function at(lens: SceneLens, angle: number) {
    return lens.slices.find(s => Math.abs(delta(angle, middle(s))) < width(s) / 2)?.index;
}

/** Include the resting wedges. Nothing may overlap or leave a hole on either side of twelve. */
function checkRing(items: LensItem[], lens: SceneLens) {
    const all = [...items.filter((_, i) => !lens.covered.has(i)), ...lens.slices, ...lens.trail];
    all.sort((a, b) => a.startAngle - b.startAngle);
    expect(all[0].startAngle).toBeCloseTo(items[0].startAngle, 9);
    expect(all[all.length - 1].endAngle).toBeCloseTo(items[items.length - 1].endAngle, 9);
    expect(all.slice(1).every((s, i) => Math.abs(s.startAngle - all[i].endAngle) < 1e-8)).toBe(true);
    expect(Math.min(...all.map(width))).toBeGreaterThan(0);
}

describe('Single-title fit on ordinary sections', () => {
    const items = ring(66).slice(0, 22);
    const radius = 736;
    const required = 142.12 / radius;

    it('borrows just the missing arc without enlarging neighbors or mutating resting positions', () => {
        const lens = fitTitle(items, 17, required);
        const focus = lens.slices.find(s => s.index === 17)!;
        expect(width(focus) * radius).toBeCloseTo(142.12);
        expect(middle(focus)).toBeCloseTo(middle(items[17]));
        expect(lens.slices.filter(s => s !== focus).every(s => width(s) < width(items[s.index]))).toBe(true);
        expect(items).toEqual(ring(66).slice(0, 22));
        checkRing(items, lens);
    });

    it('keeps a fitting scene still, even at its edges', () => {
        const item = items[10];
        for (const at of [item.startAngle, middle(item), item.endAngle]) {
            expect(fitTitle(items, 10, 0, at).slices).toEqual([{ ...item, index: 10 }]);
        }
    });

    it('does not inherit a long neighbor’s width on a handoff', () => {
        const prior = fitTitle(items, 16, 12);
        const target = prior.slices.find(s => s.index === 17)!;
        const next = fitTitle(items, 17, required, middle(target));
        expect(at(next, middle(target))).toBe(17);
        expect(width(next.slices.find(s => s.index === 17)!) * radius).toBeCloseTo(142.12);
        expect(width(prior.slices.find(s => s.index === 16)!)).toBeLessThanOrEqual(0.48 + 1e-9);
        checkRing(items, next);
    });

    it('keeps the visible target through forward and reverse handoffs, including both spokes', () => {
        for (let i = 0; i < items.length; i++) {
            const prior = fitTitle(items, i, 0.48);
            checkRing(items, prior);
            for (const s of prior.slices) {
                if (s.index === i) continue;
                for (const atPointer of [s.startAngle + 1e-6, middle(s), s.endAngle - 1e-6]) {
                    for (const target of [0, required, 0.48]) {
                        const next = fitTitle(items, s.index, target, atPointer);
                        expect(at(next, atPointer)).toBe(s.index);
                        expect(next.slices.every(t => width(t) >= width(items[t.index]) / 2 - 1e-9)).toBe(true);
                    }
                }
            }
        }
    });

    it.each([0, 3, 6])('fits a long title on a short-radius inner ring at %i', index => {
        const inner = ring(21).slice(0, 7);
        const radius = 240;
        const targetArc = 223.65;
        const lens = fitTitle(inner, index, targetArc / radius);
        expect(width(lens.slices.find(s => s.index === index)!) * radius).toBeCloseTo(targetArc);
        expect(lens.slices.every(s => width(s) >= width(inner[s.index]) / 2 - 1e-9)).toBe(true);
        checkRing(inner, lens);
    });

    it('fits the first title next to an opening beat without crossing the act spoke', () => {
        const first = ring(54).slice(0, 7);
        first[1].isScene = false;
        const lens = fitTitle(first, 0, 145.55 / radius);
        expect(width(lens.slices[0]) * radius).toBeCloseTo(145.55);
        expect(width(lens.slices[1])).toBeCloseTo(width(first[1]));
        expect(lens.slices[0].startAngle).toBe(first[0].startAngle);
        checkRing(first, lens);
    });

    it('moves a beat intact and stops at a time gap', () => {
        const limited = items.map(s => ({ ...s }));
        limited[8].isScene = false;
        limited[12].startAngle += 0.01;
        const lens = fitTitle(limited, 10, 1);
        expect(lens.slices.map(s => s.index)).toEqual([5, 6, 7, 8, 9, 10, 11]);
        expect(width(lens.slices[3])).toBeCloseTo(width(items[8]));
        expect(lens.bounds.startAngle).toBeCloseTo(items[5].startAngle);
        expect(lens.bounds.endAngle).toBeCloseTo(items[11].endAngle);
    });

    it('uses a five-scene window only where the same book has a crowded section', () => {
        const crowded = ring(1000).slice(0, 333);
        expect(needsLens(items, RADIUS)).toBe(false);
        expect(needsLens(crowded, RADIUS)).toBe(true);
        const previous = openLens(crowded, 62, middle(crowded[62]), lensWidth(crowded[62], 0.47));
        const pointer = middle(previous.slices[3]);
        const next = openLens(crowded, 63, pointer, lensWidth(crowded[63], WIDTH), previous);
        expect(next.slices).toHaveLength(5);
        expect(at(next, pointer)).toBe(63);
        expect(width(next.slices[2])).toBeLessThan(0.26);
        checkRing(crowded, next);
    });
});

describe('Dense scene hover', () => {
    it.each([false, true])('keeps both shoulders open when a wide time gap snaps the edge (reverse %s)', reverse => {
        const items = ring(1000).slice(0, 20);
        items.push({ startAngle: items[19].endAngle, endAngle: 3 * Math.PI / 2 });
        if (reverse) items.reverse().forEach(item => {
            [item.startAngle, item.endAngle] = [-item.endAngle, -item.startAngle];
        });
        const i = reverse ? items.length - 1 - 9 : 9;
        const lens = openLens(items, i, middle(items[i]), 0.05);
        expect(lens.slices).toHaveLength(5);
        checkRing(items, lens);
    });

    it('walks through manuscript boundaries on a nonuniform time scale without moving its source angles', () => {
        const items = ring(1000);
        for (const i of [333, 667]) {
            items[i].endAngle += 0.002;
            items[i + 1].startAngle = items[i].endAngle;
        }
        const original = items.map(item => ({ ...item }));
        for (const i of [333, 667]) {
            const lens = openLens(items, i, middle(items[i]), WIDTH);
            expect(lens.slices.map(s => s.index)).toEqual([i - 2, i - 1, i, i + 1, i + 2]);
            const next = openLens(items, i + 1, middle(lens.slices[3]), WIDTH, lens);
            const back = openLens(items, i, middle(next.slices[1]), WIDTH, next);
            for (const window of [lens, next, back]) checkRing(items, window);
            expect(back.slices.map(s => s.index)).toEqual(lens.slices.map(s => s.index));
        }
        expect(items).toEqual(original);
    });

    it('keeps normal expansion for roomy rings', () => {
        expect(needsLens(ring(1000), RADIUS)).toBe(true);
        expect(needsLens(ring(300), RADIUS)).toBe(true);
        expect(needsLens(ring(61), RADIUS)).toBe(false);
        expect(needsLens(ring(1), RADIUS)).toBe(false);
    });

    it.each([176, 333, 665])('centres a symmetric five-scene bell at index %i', index => {
        const items = ring(1000);
        const pointer = middle(items[index]);
        const lens = openLens(items, index, pointer, WIDTH);
        expect(hitAtOpening(lens, pointer, index)).toBe(index);
        expect(lens.slices.map(s => s.index)).toEqual([-2, -1, 0, 1, 2].map(k => index + k));
        const [a, b, c, d, e] = lens.slices.map(width);
        expect(a).toBeCloseTo(e, 10);
        expect(b).toBeCloseTo(d, 10);
        expect(c).toBeGreaterThan(b);
        expect(b).toBeGreaterThan(a);
        expect(a * RADIUS).toBeGreaterThan(30);
        checkRing(items, lens);
    });

    it.each([1, -1])('lets the pointer walk through the interior and back, starting in direction %i', direction => {
        const items = ring(1000);
        let index = 500;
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

    it.each([1, -1])('releases the original window on a continuous sweep in direction %i', dir => {
        const items = ring(1000).slice(0, 334);
        const stops = [40, 300, 35, 290, 28, 175].map(i => dir > 0 ? i : items.length - 1 - i);
        let i = stops[0];
        let lens = openLens(items, i, middle(items[i]), WIDTH);
        for (const stop of stops.slice(1)) {
            const step = Math.sign(stop - i);
            const origin = lens.bounds;
            const previous = i;
            let handoffs = 0;
            let focus = i;
            for (i += step; i !== stop; i += step) {
                const pointer = middle(items[i]);
                if (!withinLens(lens, pointer)) break;
                const hit = at(lens, pointer);
                if (hit === undefined) break;
                if (hit !== focus) {
                    focus = hit;
                    lens = openLens(items, hit, pointer, WIDTH, lens);
                    handoffs++;
                    expect(lens.bounds).toEqual(origin);
                }
            }
            expect(handoffs).toBeGreaterThan(0);
            expect(withinLens(lens, middle(items[stop]))).toBe(false);
            // After the reset the pointer keeps moving over resting geometry
            // until a new pause, even though it never left the ring.
            i = stop;
            lens = openLens(items, i, middle(items[i]), WIDTH);
            expect(at(lens, middle(items[i]))).toBe(i);
            expect(lens.covered.has(previous)).toBe(false);
        }
    });

    it('keeps the outer target under a direct jump and skips beats in the title slots', () => {
        const items = ring(300);
        items[1].isScene = false;
        const lens = openLens(items, 0, middle(items[0]), WIDTH);
        expect(lens.slices.map(s => s.index)).toEqual([0, 2, 3, 4, 5]);
        for (const target of lens.slices) {
            const pointer = middle(target);
            const next = openLens(items, target.index, pointer, WIDTH, lens);
            expect(hitAtOpening(next, pointer, target.index)).toBe(target.index);
            checkRing(items, next);
        }
    });

    it.each([0, 1, 2])('keeps both ends of act %i selectable and contained', act => {
        const items = ring(999).slice(act * 333, (act + 1) * 333);
        for (const index of [0, 1, 4, 21, 310, 328, 331, 332]) {
            const pointer = middle(items[index]);
            const lens = openLens(items, index, pointer, WIDTH);
            expect(hitAtOpening(lens, pointer, index)).toBe(index);
            expect(lens.slices).toHaveLength(5);
            checkRing(items, lens);
            if (index === 332) expect(lens.slices.map(s => s.index)).toEqual([328, 329, 330, 331, 332]);
            if (index === 0) expect(lens.slices.map(s => s.index)).toEqual([0, 1, 2, 3, 4]);
            for (const target of lens.slices) {
                for (const fraction of [0.01, 0.5, 0.99]) {
                    const aim = target.startAngle + width(target) * fraction;
                    const next = openLens(items, target.index, aim, WIDTH, lens);
                    expect(hitAtOpening(next, aim, target.index)).toBe(target.index);
                    checkRing(items, next);
                }
            }
        }
    });

    it.each([2, 331])('keeps the endpoint scene wide beside %i when beats bookend the act', index => {
        const items = ring(1000).slice(666);
        items[0].isScene = items[items.length - 1].isScene = false;
        const endpoint = index === 2 ? 1 : items.length - 2;
        const pointer = middle(items[index]);
        const lens = openLens(items, index, pointer, WIDTH);
        const neighbor = lens.slices.find(s => s.index === endpoint)!;
        expect(lens.slices).toHaveLength(5);
        expect(width(neighbor)).toBeGreaterThanOrEqual(WIDTH * 0.53);
        expect(hitAtOpening(lens, pointer, index)).toBe(index);
        const next = openLens(items, endpoint, middle(neighbor), WIDTH, lens);
        expect(at(next, middle(neighbor))).toBe(endpoint);
        checkRing(items, lens);
        checkRing(items, next);
    });

    it.each([1, 2, 331, 332])('makes room for the endpoint beside %i without crossing the spoke', index => {
        const items = ring(1000).slice(666);
        const pointer = middle(items[index]);
        const lens = openLens(items, index, pointer, WIDTH);
        const end = index < 3 ? 0 : items.length - 1;
        const endpoint = lens.slices.find(s => s.index === end)!;
        expect(width(endpoint)).toBeGreaterThanOrEqual(WIDTH * 0.53);
        expect(width(lens.slices.find(s => s.index === index)!)).toBeGreaterThan(width(endpoint));
        expect(lens.displacedBy).toBe(end);
        expect(at(lens, pointer)).toBe(end);
        const next = openLens(items, end, middle(endpoint), WIDTH, lens);
        expect(at(next, middle(endpoint))).toBe(end);
        expect(next.displacedBy).toBeUndefined();
        checkRing(items, lens);
        checkRing(items, next);
    });

    it.each([334, 333, 67, 66])('reverses at both boundaries on a %i-scene section', count => {
        // All Scenes and subplot rings have different counts and usable title radii.
        const size = count > 100 ? WIDTH : 0.48;
        for (let act = 0; act < 3; act++) {
            const items = ring(count * 3).slice(act * count, (act + 1) * count);
            for (const edge of [0, count - 1]) {
                const near = edge === 0 ? 1 : count - 2;
                let lens = openLens(items, near, middle(items[near]), size);
                const bounds = lens.bounds;
                for (const next of [edge, near, edge, near]) {
                    const target = lens.slices.find(s => s.index === next)!;
                    expect(width(target)).toBeGreaterThan(width(items[next]));
                    const pointer = middle(target);
                    expect(withinLens(lens, pointer)).toBe(true);
                    lens = openLens(items, next, pointer, size, lens);
                    expect(at(lens, pointer)).toBe(next);
                    expect(lens.bounds).toEqual(bounds);
                    expect(lens.slices).toHaveLength(5);
                    checkRing(items, lens);
                }
            }
        }
    });

    it.each([1, -1])('keeps a displaced shoulder selectable near the seam in direction %i', dir => {
        const items = ring(1000);
        const index = dir === 1 ? 968 : 31;
        let lens = openLens(items, index, middle(items[index]), WIDTH);
        for (const offset of [1, 2, 1, 0]) {
            const next = index + dir * offset;
            const target = lens.slices.find(s => s.index === next)!;
            const pointer = middle(target);
            lens = openLens(items, next, pointer, WIDTH, lens);
            expect(at(lens, pointer)).toBe(next);
            const focus = lens.slices.find(s => s.index === next)!;
            expect(Math.min(pointer - focus.startAngle, focus.endAngle - pointer) * RADIUS).toBeGreaterThan(2);
            checkRing(items, lens);
        }
    });

    it('leaves the last slivers selectable when approaching the spoke', () => {
        const items = ring(1000).slice(666);
        for (let i = items.length - 6; i < items.length - 3; i++) {
            const lens = openLens(items, i, middle(items[i]), WIDTH);
            expect(lens.covered.has(i + 1)).toBe(false);
            expect(lens.slices[lens.slices.length - 1].endAngle).toBeCloseTo(items[i].endAngle);
        }
    });

    it('fits a very short act without inventing more scenes', () => {
        const items = ring(1000).slice(5, 8);
        const lens = openLens(items, 2, middle(items[2]), WIDTH);
        expect(lens.slices.map(s => s.index)).toEqual([0, 1, 2]);
        checkRing(items, lens);
    });

    it('does not wrap across a vacant portion of a ring', () => {
        const items = ring(300).slice(0, 100);
        const lens = openLens(items, 0, middle(items[0]), WIDTH);
        expect(lens.slices.map(s => s.index)).toEqual([0, 1, 2, 3, 4]);
    });
});
