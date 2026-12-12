import { describe, expect, it } from 'vitest';
import { sceneNavigation, previewBox, previewSection } from './sceneNavigation';

describe('pinned scene navigation', () => {
    const paths = ['one', 'two', 'three', 'four'];
    const hits = new Map([['one', true], ['four', true], ['beat', true]]);
    it('holds an unmatched scene between its previous and next matches', () => {
        expect(sceneNavigation(paths, 'two', hits)).toEqual({ previous: 'one', next: 'four', total: 2, index: -1 });
        expect(sceneNavigation(paths, 'two', new Map())).toEqual({ previous: undefined, next: undefined, total: 0, index: -1 });
    });
    it('recomputes the index in the active order without wrapping', () => {
        expect(sceneNavigation(paths, 'four', hits)).toMatchObject({ previous: 'one', next: undefined, index: 1 });
        expect(sceneNavigation([...paths].reverse(), 'four')).toMatchObject({ previous: undefined, next: 'three', index: 0 });
    });
});

describe('curved hover sections', () => {
    it('keeps the full section between rim and hub on both sides', () => {
        for (const radius of [160, 360, 640]) for (const right of [true, false]) {
            const hub = radius * 0.27;
            const box = previewBox(radius, right);
            for (const height of [18, 72, 150]) {
                for (let top = box.y; top < box.y + box.height; top += 10) {
                    const bottom = Math.min(top + height, box.y + box.height);
                    const section = previewSection(radius, hub, right, top, bottom);
                    const x = box.x + section.left;
                    expect(section.width).toBeGreaterThan(0);
                    for (const edge of [x, x + section.width]) {
                        expect(Math.hypot(edge, Math.max(top, Math.min(0, bottom)))).toBeGreaterThan(hub);
                        expect(Math.hypot(edge, top)).toBeLessThan(radius);
                        expect(Math.hypot(edge, bottom)).toBeLessThan(radius);
                    }
                }
            }
        }
    });
    it('steps outwards toward the equator and mirrors a shared category indent', () => {
        const title = previewSection(400, 105, false, -250, -215);
        const clock = previewSection(400, 105, false, -205, -160);
        const other = previewSection(400, 105, true, -205, -160);
        expect(title.left).toBeGreaterThan(clock.left);
        expect(clock.left + clock.width + other.left).toBeCloseTo(400);
        expect(previewSection(400, 105, false, 160, 205)).toEqual(clock);
    });
});
