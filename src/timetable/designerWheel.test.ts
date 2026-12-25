import { describe, expect, it } from 'vitest';
import type { SubplotColor } from '../renderer/utils/subplotColors';
import { bookWheel, wheelIndex, wheelLocator } from './designerWheel';

const palette = new Map<string, SubplotColor>([
    ['Shield', { kind: 'own', color: '#eeaa00' }],
    ['Quest', { kind: 'slot', slot: 2 }]
]);

describe('Book Designer wheels', () => {
    it('adjusts the locator to actual arc pixels without changing the indexed angle', () => {
        expect(wheelLocator(88, 32).opacity).toBe(0);
        expect(wheelLocator(48, 32).opacity).toBeGreaterThan(0);
        expect(wheelLocator(48, 32).opacity).toBeLessThan(1);
        expect(wheelLocator(88, 1000).opacity).toBe(1);
        expect(wheelLocator(48, 1000).degrees * 48).toBeCloseTo(wheelLocator(88, 1000).degrees * 88);
    });

    it.each([12, 32, 60, 100, 120, 200, 1000])('keeps %i borderless slices in order and a separate preview', count => {
        const plots = Array.from({ length: count }, (_, i) => i % 4 === 0 ? 'Quest' : 'Shield');
        const wheel = bookWheel(plots, palette);
        expect(wheel.manuscript).not.toContain('transparent');
        expect(wheel.manuscript.match(/deg/g)).toHaveLength(count * 2);
        for (let i = 0; i < count; i++) {
            const angle = (i + 0.5) / count * Math.PI * 2;
            expect(wheelIndex(Math.sin(angle), -Math.cos(angle), count)).toBe(i);
            const color = plots[i] === 'Quest' ? 'var(--rt-subplot-colors-2)' : '#eeaa00';
            expect(wheel.manuscript).toContain(color + ' ' + i * 360 / count + 'deg ' + (i + 1) * 360 / count + 'deg');
        }
        expect(wheel.summary).toBe('conic-gradient(#eeaa00 0deg 270deg,var(--rt-subplot-colors-2) 270deg 360deg)');
        expect(wheel.shares).toEqual([{ plot: 'Shield', count: count * 0.75 }, { plot: 'Quest', count: count / 4 }]);
    });

    it('identifies adjacent entries with the same color on either side of twelve', () => {
        const wheel = bookWheel(['Shield', 'Shield'], palette);
        expect(wheel.manuscript).toBe('conic-gradient(#eeaa00 0deg 180deg,#eeaa00 180deg 360deg)');
        expect(wheel.summary).toBe('conic-gradient(#eeaa00 0deg 360deg)');
        expect(wheelIndex(-1, -40, 2)).toBe(1);
        expect(wheelIndex(0, -40, 2)).toBe(0);
        expect(wheelIndex(0, 40, 2)).toBe(1);
        // Just left of twelve, turn + 1 rounds to exactly 1; the last slice, not one past it.
        expect(wheelIndex(-1e-17, -40, 12)).toBe(11);
    });

    it('keeps neutral entries in place and counts them once in the preview', () => {
        const wheel = bookWheel([undefined, 'Shield', 'unknown', 'Quest'], palette);
        expect(wheel.manuscript).toContain('var(--text-muted) 0deg 90deg');
        expect(wheel.manuscript).toContain('var(--text-muted) 180deg 270deg');
        expect(wheel.summary).toBe('conic-gradient(#eeaa00 0deg 90deg,var(--rt-subplot-colors-2) 90deg 180deg,var(--text-muted) 180deg 360deg)');
        expect(wheel.shares.at(-1)).toEqual({ plot: undefined, count: 2 });
    });

    it('leaves empty books unpainted', () => {
        expect(bookWheel([], palette)).toEqual({ manuscript: '', summary: '', shares: [] });
    });
});
