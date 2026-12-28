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

    it('keeps wide cells at the same height as narrow cells on one ring', () => {
        // Ten wide cells over half the ring, then forty thin cells over the other half.
        const ringInner = 300, ringWidth = 200, radius = ringInner + ringWidth / 2;
        const angles = [
            ...Array.from({ length: 10 }, (_, i) => (i * Math.PI) / 10),
            ...Array.from({ length: 40 }, (_, i) => Math.PI + (i * Math.PI) / 40),
        ];
        const squares = angles.map(angle => ({ ringInner, ringWidth, radius, angle, width: 24, height: 18 }));
        const scales = fitNumberSquareScales(squares, TITLE_CLEARANCE);
        expect(scales).toEqual(squares.map(() => 1));
    });

    it('uses the widest digit run when fitting both sides of the seam', () => {
        const mixed = ring(200, 150, 8);
        mixed[0].width = 52;
        const fitted = fitNumberSquareScales(mixed, 44, 1.15);
        expect(new Set(fitted).size).toBe(1);
        expect(fitted[0]).toBeLessThan(fitNumberSquareScales(ring(200, 150, 8), 44, 1.15)[0]);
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
