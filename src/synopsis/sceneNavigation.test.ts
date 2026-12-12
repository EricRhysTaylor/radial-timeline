import { describe, expect, it } from 'vitest';
import { sceneNavigation, previewBox } from './sceneNavigation';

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
    it('clears the hub and keeps every corner inside the fitted wheel on either side', () => {
        for (const radius of [160, 360, 640]) for (const right of [true, false]) {
            const hub = radius * 0.26;
            const box = previewBox(radius, hub, right);
            for (const x of [box.x, box.x + box.width]) for (const y of [box.y, box.y + box.height]) {
                expect(Math.abs(x)).toBeGreaterThan(hub);
                expect(Math.hypot(x, y)).toBeLessThanOrEqual(radius + 0.001);
            }
        }
    });
});
