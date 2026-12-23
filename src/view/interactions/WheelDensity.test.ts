import { describe, expect, it } from 'vitest';
import { titleDetail } from './WheelDensity';
import { canGrowWindow, lensWidth, openLens } from './SceneLens';

describe('Title space within an act', () => {
    it('changes with glyph size and local space, without a manuscript count', () => {
        expect(titleDetail(10, 9)).toBe('overview');
        expect(titleDetail(24, 9)).toBe('compact');
        expect(titleDetail(45, 9)).toBe('normal');
        expect(titleDetail(45, 12)).toBe('compact');
    });

    it('reserves the title start offset before counting letters', () => {
        expect(titleDetail(14, 10)).toBe('overview');
        expect(titleDetail(15, 10)).toBe('compact');
        expect(titleDetail(45, 10)).toBe('normal');
    });
});

const ring = (n: number) => Array.from({ length: n }, (_, i) => ({
    startAngle: i * 2 * Math.PI / n, endAngle: (i + 1) * 2 * Math.PI / n,
}));

describe('Linked scene windows', () => {
    it('uses each ring’s own neighbors across the seam', () => {
        const outer = ring(1000);
        const inner = ring(200);
        const main = openLens(outer, 999, -0.003, lensWidth(outer[999], 0.23));
        const subplot = openLens(inner, 199, -0.015, lensWidth(inner[199], 0.36));
        expect(main.slices.map(s => s.index + 1)).toEqual([998, 999, 1000, 1, 2]);
        expect(subplot.slices.map(s => (s.index + 1) * 5)).toEqual([990, 995, 1000, 5, 10]);
    });

    it('keeps the neighbors readable when opening a single clipped title', () => {
        const items = ring(45);
        const width = lensWidth(items[0], 0.16);
        const window = openLens(items, 0, 0.07, width);
        expect(window.slices.every(s => s.endAngle - s.startAngle >= items[0].endAngle)).toBe(true);
        expect(canGrowWindow(items[0])).toBe(true);
        expect(canGrowWindow(ring(12)[0])).toBe(false);
    });
});
