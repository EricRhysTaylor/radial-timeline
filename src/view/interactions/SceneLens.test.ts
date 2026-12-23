import { describe, expect, it } from 'vitest';
import { LENS_NEIGHBOURS, lensLayout, needsLens, openLens, shouldRecentre, type LensItem } from './SceneLens';

const RADIUS = 715;
const ACT = (2 * Math.PI) / 3;
const TITLE = 130 / RADIUS;
const NEIGHBOUR = 30 / RADIUS;

/** One act of a book: `count` scenes of equal width from the top of the wheel. */
function act(count: number): LensItem[] {
    const width = ACT / count;
    return Array.from({ length: count }, (_, i) => ({ startAngle: -Math.PI / 2 + i * width, endAngle: -Math.PI / 2 + (i + 1) * width }));
}
const middle = (item: LensItem) => (item.startAngle + item.endAngle) / 2;
/** The scene drawn at an angle, or null outside the lens. */
const drawnAt = (layout: LensItem[], angle: number, first: number) => {
    const i = layout.findIndex(item => angle >= item.startAngle && angle < item.endAngle);
    return i === -1 ? null : first + i;
};

describe('SceneLens', () => {
    it('opens in a crowded act and leaves a roomy one alone', () => {
        expect(needsLens(act(333), RADIUS)).toBe(true);
        expect(needsLens(act(20), RADIUS)).toBe(false);
        expect(needsLens(act(1), RADIUS)).toBe(false);
    });

    it.each([0, 1, 2, 6, 87, 200, 330, 332])('keeps scene %i under the pointer, inside its act and in order', hovered => {
        const items = act(333);
        const pointer = middle(items[hovered]);
        const lens = openLens(items, hovered, pointer, TITLE, NEIGHBOUR);
        const layout = lensLayout(lens, hovered);
        expect(drawnAt(layout, pointer, lens.first)).toBe(hovered);
        expect(lens.start).toBeGreaterThanOrEqual(items[0].startAngle - 1e-9);
        expect(lens.end).toBeLessThanOrEqual(items[332].endAngle + 1e-9);
        expect(layout[0].startAngle).toBeCloseTo(lens.start, 9);
        expect(layout[layout.length - 1].endAngle).toBeCloseTo(lens.end, 9);
        layout.forEach((item, i) => {
            expect(item.endAngle).toBeGreaterThan(item.startAngle);
            if (i) expect(item.startAngle).toBeCloseTo(layout[i - 1].endAngle, 9);
        });
    });

    it('makes six neighbours on each side wide enough to point at', () => {
        const lens = openLens(act(333), 87, middle(act(333)[87]), TITLE, NEIGHBOUR);
        expect([lens.first, lens.last]).toEqual([87 - LENS_NEIGHBOURS, 87 + LENS_NEIGHBOURS]);
        lensLayout(lens, 87).forEach(item => expect(item.endAngle - item.startAngle).toBeGreaterThanOrEqual(NEIGHBOUR - 1e-9));
    });

    it('lands on the scene aimed at: nothing ahead of the pointer moves on the way', () => {
        const items = act(333);
        const lens = openLens(items, 87, middle(items[87]), TITLE, NEIGHBOUR);
        for (const target of [81, 84, 86, 88, 90, 93]) {
            const aim = middle(lensLayout(lens, 87)[target - lens.first]);
            let at = middle(items[87]);
            let hovered = 87;
            for (let step = 1; step <= 200; step++) {
                at = middle(items[87]) + (aim - middle(items[87])) * step / 200;
                hovered = drawnAt(lensLayout(lens, hovered), at, lens.first) ?? -1;
            }
            expect(hovered).toBe(target);
        }
    });

    it('moves along only near its end, and never where it would leave a hole', () => {
        const items = act(333);
        const lens = openLens(items, 87, middle(items[87]), TITLE, NEIGHBOUR);
        expect(shouldRecentre(lens, 88, 333)).toBe(false);
        expect(shouldRecentre(lens, 92, 333)).toBe(true);
        expect(shouldRecentre(openLens(items, 332, middle(items[332]), TITLE, NEIGHBOUR), 332, 333)).toBe(false);
        expect(openLens(items, 92, middle(items[95]), TITLE, NEIGHBOUR).coversItsScenes).toBe(true);
        expect(openLens(items, 92, middle(items[250]), TITLE, NEIGHBOUR).coversItsScenes).toBe(false);
    });
});
