import { describe, expect, it } from 'vitest';
import { fitNumberSquareScales, NUMBER_SQUARE_FIT, type NumberSquareFitInput } from './numberSquareHelpers';

const TITLE_CLEARANCE = 36.4; // title inset 22 + 0.8 of an 18px title

/** `count` squares spread evenly round one ring band. */
function ring(ringInner: number, ringWidth: number, count: number, size = { width: 24, height: 18 }): NumberSquareFitInput[] {
    const radius = ringInner + ringWidth / 2;
    return Array.from({ length: count }, (_, i) => ({
        ringInner,
        ringWidth,
        radius,
        angle: -Math.PI / 2 + (i * 2 * Math.PI) / count,
        ...size,
    }));
}

describe('fitNumberSquareScales', () => {
    it('enlarges the fitted number and badge together only where space permits', () => {
        expect(fitNumberSquareScales(ring(200, 260, 8), TITLE_CLEARANCE, 1.15)[0]).toBeCloseTo(1.5 * 1.15);
        expect(fitNumberSquareScales(ring(300, 88, 20), TITLE_CLEARANCE, 1.15)[0]).toBe(1);
        expect(fitNumberSquareScales(ring(200, 100, 6), 10, 1.15)[0]).toBeCloseTo(25 / 18);
    });

    it('keeps today’s size on a narrow ring (a book with many rings)', () => {
        const scales = fitNumberSquareScales(ring(300, 88, 20), TITLE_CLEARANCE);
        expect(new Set(scales)).toEqual(new Set([1]));
    });

    it('grows squares on a wide ring, up to 1.5× today’s size', () => {
        const scales = fitNumberSquareScales(ring(200, 260, 8), TITLE_CLEARANCE);
        expect(NUMBER_SQUARE_FIT.maxScale).toBe(1.5);
        expect(scales[0]).toBe(1.5);
    });

    it('takes a quarter of the ring’s width when that is the tightest limit, in whole steps', () => {
        // A quarter of 100 is 25px: room for 1.39×, which steps down to 1.25×.
        const scales = fitNumberSquareScales(ring(200, 100, 6), 10);
        expect(NUMBER_SQUARE_FIT.ringShare).toBe(0.25);
        expect(scales[0]).toBe(1.25);
    });

    it('stops neighbours on a crowded ring from touching', () => {
        const squares = ring(300, 200, 61);
        const scales = fitNumberSquareScales(squares, TITLE_CLEARANCE);
        const arc = squares[0].radius * ((2 * Math.PI) / 61);
        const reach = (i: number) => (Math.hypot(24, 18) / 2) * scales[i];
        expect(reach(0) + reach(1)).toBeLessThanOrEqual(NUMBER_SQUARE_FIT.arcShare * arc + 1e-9);
    });

    it('keeps the square clear of the scene titles at the ring’s outer edge', () => {
        // A ring whose 20% share would allow 1.5×, but whose title band leaves room for 1.2×.
        const squares = ring(200, 135, 4);
        const [scale] = fitNumberSquareScales(squares, 49.5);
        expect(scale).toBe(1);
        const reach = (Math.hypot(24, 18) / 2) * scale;
        expect(squares[0].radius + reach).toBeLessThanOrEqual(200 + 135 - 49.5 + 1e-9);
    });

    it('grows squares in wide cells even when the same ring has thin ones', () => {
        // Eric, 2026-12-08: one crowded stretch held every square on the ring at today's size.
        // Ten wide cells over half the ring, then forty thin cells over the other half.
        const ringInner = 300, ringWidth = 200, radius = ringInner + ringWidth / 2;
        const angles = [
            ...Array.from({ length: 10 }, (_, i) => (i * Math.PI) / 10),
            ...Array.from({ length: 40 }, (_, i) => Math.PI + (i * Math.PI) / 40),
        ];
        const squares = angles.map(angle => ({ ringInner, ringWidth, radius, angle, width: 24, height: 18 }));
        const scales = fitNumberSquareScales(squares, TITLE_CLEARANCE);
        // Squares between two wide cells grow; squares beside a thin cell stay at today's size.
        expect(scales.slice(1, 10)).toEqual(new Array(9).fill(1.5));
        expect(scales.slice(11)).toEqual(new Array(39).fill(1));
        // Every grown square still keeps clear of its neighbours and of each cell's middle.
        const reach = (i: number) => (Math.hypot(24, 18) / 2) * scales[i];
        squares.forEach((sq, i) => {
            const j = (i + 1) % squares.length;
            if (scales[i] === 1 && scales[j] === 1) return; // today's size, as before
            let gap = squares[j].angle - sq.angle;
            if (gap <= 0) gap += 2 * Math.PI;
            const arc = radius * gap;
            expect(reach(i) + reach(j)).toBeLessThanOrEqual(NUMBER_SQUARE_FIT.arcShare * arc + 1e-9);
            expect(Math.max(reach(i), reach(j)) + NUMBER_SQUARE_FIT.midMarkHalf).toBeLessThanOrEqual(arc / 2 + 1e-9);
        });
    });

    it('uses only whole steps: 1×, 1.25× or 1.5×', () => {
        const scales = fitNumberSquareScales([...ring(100, 112, 6), ...ring(300, 200, 61), ...ring(600, 260, 8)], TITLE_CLEARANCE);
        expect(new Set(scales)).toEqual(new Set([1, 1.25, 1.5]));
    });

    it('never shrinks a square below today’s size', () => {
        const crowded = ring(300, 40, 200);
        expect(Math.min(...fitNumberSquareScales(crowded, TITLE_CLEARANCE))).toBe(1);
    });

    it('leaves room for a mark at the middle of each scene’s cell', () => {
        // 8 cells of ~70px: neighbours alone would allow about 2×.
        const squares = ring(300, 300, 36, { width: 26, height: 18 });
        const [scale] = fitNumberSquareScales(squares, TITLE_CLEARANCE);
        const arc = squares[0].radius * ((2 * Math.PI) / 36);
        const reach = (Math.hypot(26, 18) / 2) * scale;
        expect(reach + NUMBER_SQUARE_FIT.midMarkHalf).toBeLessThanOrEqual(arc / 2 + 1e-9);
        expect(scale).toBeGreaterThan(1);
    });

    it('keeps a ring’s squares when one square has a broken position', () => {
        const squares = ring(200, 260, 8);
        squares[3] = { ...squares[3], angle: Number.NaN };
        const scales = fitNumberSquareScales(squares, TITLE_CLEARANCE);
        expect(scales.every(Number.isFinite)).toBe(true);
        expect(scales[3]).toBe(1);
        expect(scales[0]).toBe(1.5);
    });

    it('sizes each ring on its own', () => {
        const scales = fitNumberSquareScales([...ring(100, 80, 5), ...ring(180, 260, 5)], TITLE_CLEARANCE);
        expect(scales.slice(0, 5)).toEqual([1, 1, 1, 1, 1]);
        expect(scales[5]).toBe(1.5);
    });
});
