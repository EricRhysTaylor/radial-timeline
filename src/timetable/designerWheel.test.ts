import { describe, expect, it } from 'vitest';
import type { SubplotColor } from '../renderer/utils/subplotColors';
import { bookWheelFill, usePlotSections } from './designerWheel';

const palette = new Map<string, SubplotColor>([
    ['Shield', { kind: 'own', color: '#eeaa00' }],
    ['Quest', { kind: 'slot', slot: 2 }]
]);

describe('Book Designer wheel density', () => {
    it('keeps distinct slices through 39 entries at full size and 22 in a split pane', () => {
        expect(usePlotSections(39, 88)).toBe(false);
        expect(usePlotSections(40, 88)).toBe(true);
        expect(usePlotSections(22, 49)).toBe(false);
        expect(usePlotSections(23, 49)).toBe(true);
    });

    it('adapts to the pane without changing the book', () => {
        expect([88, 49, 88].map(width => usePlotSections(32, width))).toEqual([false, true, false]);
        expect(usePlotSections(12, 48)).toBe(false);
        expect(usePlotSections(0, 88)).toBe(false);
        expect(bookWheelFill([], palette, false)).toBe('');
    });

    it('keeps small books in manuscript order with a gap per entry', () => {
        const fill = bookWheelFill(['Quest', 'Shield', 'Quest'], palette, false);
        expect(fill).toContain('var(--rt-subplot-colors-2) 0deg');
        expect(fill).toContain('#eeaa00 120deg');
        expect(fill).toContain('var(--rt-subplot-colors-2) 240deg');
        expect(fill.match(/transparent/g)).toHaveLength(3);
    });

    it.each([60, 100, 200])('summarizes %i interleaved entries in palette order without gaps', count => {
        const plots = Array.from({ length: count }, (_, i) => i % 4 === 0 ? 'Quest' : 'Shield');
        for (const width of [48, 88]) {
            expect(bookWheelFill(plots, palette, usePlotSections(count, width))).toBe(
                'conic-gradient(#eeaa00 0deg 270deg,var(--rt-subplot-colors-2) 270deg 360deg)'
            );
        }
    });

    it('accounts for unassigned entries and single-plot books', () => {
        const plots = [...Array<string>(60).fill('Shield'), ...Array<string>(30).fill('Quest'),
            ...Array<string>(9).fill('unknown'), undefined];
        expect(bookWheelFill(plots, palette, true)).toBe(
            'conic-gradient(#eeaa00 0deg 216deg,var(--rt-subplot-colors-2) 216deg 324deg,var(--text-muted) 324deg 360deg)'
        );
        expect(bookWheelFill(Array<string>(100).fill('Shield'), palette, true)).toBe(
            'conic-gradient(#eeaa00 0deg 360deg)'
        );
    });
});
