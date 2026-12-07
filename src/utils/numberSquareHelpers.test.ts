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
    it('keeps today’s size on a narrow ring (a book with many rings)', () => {
        const scales = fitNumberSquareScales(ring(300, 88, 20), TITLE_CLEARANCE);
        expect(new Set(scales)).toEqual(new Set([1]));
    });

    it('grows squares on a wide ring, up to twice today’s size', () => {
        const scales = fitNumberSquareScales(ring(200, 260, 8), TITLE_CLEARANCE);
        expect(scales[0]).toBe(NUMBER_SQUARE_FIT.maxScale);
    });

    it('takes 20% of the ring’s width when that is the tightest limit', () => {
        const scales = fitNumberSquareScales(ring(200, 150, 6), TITLE_CLEARANCE);
        expect(scales[0]).toBeCloseTo((0.2 * 150) / 18, 5);
    });

    it('gives every square on a ring the same size', () => {
        const squares = ring(200, 150, 6).map((sq, i) => ({ ...sq, width: i % 2 ? 34 : 16 }));
        expect(new Set(fitNumberSquareScales(squares, TITLE_CLEARANCE)).size).toBe(1);
    });

    it('stops neighbours on a crowded ring from touching', () => {
        const squares = ring(300, 200, 61);
        const [scale] = fitNumberSquareScales(squares, TITLE_CLEARANCE);
        const arc = squares[0].radius * ((2 * Math.PI) / 61);
        const diagonal = Math.hypot(24, 18) * scale;
        expect(diagonal).toBeLessThanOrEqual(NUMBER_SQUARE_FIT.arcShare * arc + 1e-9);
        expect(scale).toBeLessThan((0.2 * 200) / 18);
    });

    it('keeps the square clear of the scene titles at the ring’s outer edge', () => {
        // A ring whose 20% share would allow 1.5×, but whose title band leaves room for 1.2×.
        const squares = ring(200, 135, 4);
        const [scale] = fitNumberSquareScales(squares, 49.5);
        expect(scale).toBeCloseTo(1.2, 5);
        const reach = (Math.hypot(24, 18) / 2) * scale;
        expect(squares[0].radius + reach).toBeLessThanOrEqual(200 + 135 - 49.5 + 1e-9);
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
        expect(scales[0]).toBe(2);
    });

    it('sizes each ring on its own', () => {
        const scales = fitNumberSquareScales([...ring(100, 80, 5), ...ring(180, 260, 5)], TITLE_CLEARANCE);
        expect(scales.slice(0, 5)).toEqual([1, 1, 1, 1, 1]);
        expect(scales[5]).toBe(2);
    });
});
