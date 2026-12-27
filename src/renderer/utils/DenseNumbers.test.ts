import { describe, expect, it } from 'vitest';
import { numberStep, thinDenseNumbers, type DenseNumberInput } from './DenseNumbers';

const TAU = 2 * Math.PI;

/** `count` scenes spread evenly over one act's outer ring, at Chronologue's radius. */
function ring(count: number, overrides: Partial<DenseNumberInput> = {}, act = 0, segments = 1): DenseNumberInput[] {
    const span = TAU / segments;
    return Array.from({ length: count }, (_, i) => ({
        act, ringInner: 664, outer: true, radius: 707, width: 32,
        angle: act * span + i * span / count,
        endAngle: act * span + (i + 1) * span / count,
        number: String(i + 1),
        ...overrides,
    }));
}
const chronologue = { allScenesOuterRing: true, segments: 1 };
const shownNumbers = (inputs: DenseNumberInput[], options = chronologue) => {
    const results = thinDenseNumbers(inputs, options);
    return inputs.filter((_, i) => !results[i].thinned).map(input => Number(input.number));
};

describe('numbers on a crowded wheel', () => {
    it('steps up in round numbers', () => {
        expect([1.5, 3, 7, 18, 40, 90].map(numberStep)).toEqual([2, 5, 10, 20, 50, 100]);
    });

    it('leaves an ordinary book as it is', () => {
        const results = thinDenseNumbers(ring(61), chronologue);
        expect(results.every(result => !result.thinned && !result.mark)).toBe(true);
    });

    it('shows every 20th number at 1,000 scenes, and a mark for every scene', () => {
        const scenes = ring(1000);
        expect(shownNumbers(scenes)).toEqual(Array.from({ length: 50 }, (_, i) => (i + 1) * 20));
        const marks = thinDenseNumbers(scenes, chronologue).map(result => result.mark!);
        expect(marks).toHaveLength(1000);
        // Each mark is centred on its scene and thinner than it, clear of the number at mid-ring.
        marks.forEach((mark, i) => {
            expect(mark.angle).toBeCloseTo((scenes[i].angle + scenes[i].endAngle) / 2);
            expect(mark.width).toBeLessThan((scenes[i].endAngle - scenes[i].angle) * mark.radius);
            expect(mark.radius + 6.5).toBeLessThan(707 - 18);
        });
    });

    it('shows every 10th number at 300 and 500 scenes', () => {
        expect(shownNumbers(ring(300)).slice(0, 3)).toEqual([10, 20, 30]);
        expect(shownNumbers(ring(500)).slice(0, 3)).toEqual([10, 20, 30]);
    });

    it('preserves the reading intervals with padded 16px tabular numerals', () => {
        for (const [count, interval] of [[300, 10], [500, 10], [1000, 20]]) {
            const scenes = ring(count).map(scene => ({ ...scene, width: 7 + 10.5 * scene.number.length }));
            expect(shownNumbers(scenes)).toEqual(Array.from({ length: count / interval }, (_, i) => (i + 1) * interval));
        }
    });

    it('still shows every 20th number when 1000 itself is wider than the rest', () => {
        const scenes = ring(1000).map(scene => ({ ...scene, width: 12 + 7 * scene.number.length }));
        expect(shownNumbers(scenes)).toEqual(Array.from({ length: 50 }, (_, i) => (i + 1) * 20));
    });

    it('treats a ring the same in every act, though Act 1 has shorter numbers', () => {
        const wide = (scene: DenseNumberInput) => ({ ...scene, width: 12 + 7 * scene.number.length });
        const book = [0, 1, 2].flatMap(act => ring(100, {}, act, 3)
            .map((scene, i) => wide({ ...scene, number: String(act * 100 + i + 1) })));
        // 20 scenes an act on an inner ring: 28 apart, so two digits fit and three do not.
        const inner = [0, 1, 2].flatMap(act => ring(20, { ringInner: 240, radius: 270, outer: false }, act, 3)
            .map((scene, i) => wide({ ...scene, number: String(act * 100 + i * 4 + 10) })));
        const options = { allScenesOuterRing: true, segments: 3 };
        expect(shownNumbers(book, options)).toEqual(Array.from({ length: 30 }, (_, i) => (i + 1) * 10));
        const results = thinDenseNumbers([...book, ...inner], options).slice(300);
        expect(results.every(result => result.thinned && result.mark)).toBe(true);
    });

    it('decides act by act how crowded the book is', () => {
        const options = { allScenesOuterRing: true, segments: 2 };
        const crowded = ring(300, {}, 0, 2);
        const roomy = ring(20, {}, 1, 2);
        const results = thinDenseNumbers([...crowded, ...roomy], options);
        expect(results.slice(0, 300).some(result => result.thinned)).toBe(true);
        expect(results.slice(300).every(result => !result.thinned && !result.mark)).toBe(true);
    });

    it.each([[100, 30], [30, 100]])('keeps numbers apart where an act of %i scenes meets one of %i', (first, second) => {
        const scenes = [...ring(first, {}, 0, 3), ...ring(second, {}, 1, 3), ...ring(first, {}, 2, 3)]
            .map((scene, i) => ({ ...scene, number: String(i + 1) }));
        const results = thinDenseNumbers(scenes, { allScenesOuterRing: true, segments: 3 });
        const shown = scenes.filter((_, i) => !results[i].thinned);
        expect(shown.filter(scene => (first === 30) === (scene.act !== 1))).toHaveLength(first === 30 ? 60 : 30);
        shown.forEach((scene, k) => {
            const gap = (shown[(k + 1) % shown.length].angle - scene.angle + TAU) % TAU;
            expect(gap * 707).toBeGreaterThanOrEqual(32);
        });
    });

    it('thins a crowded act that has no scene on the outermost ring', () => {
        const options = { allScenesOuterRing: false, segments: 2 };
        const inner = ring(200, { ringInner: 300, radius: 340, outer: false }, 1, 2);
        const results = thinDenseNumbers([...ring(20, {}, 0, 2), ...inner], options);
        expect(results.slice(0, 20).every(result => !result.thinned && !result.mark)).toBe(true);
        expect(results.slice(20).every(result => result.thinned && result.mark)).toBe(true);
    });

    it('measures a Progress ring at its own radius: a crowded inner ring under a roomy outer one', () => {
        const options = { allScenesOuterRing: false, segments: 3 };
        // 25 scenes an act: 59 apart on the outer ring, 28 apart on the inner one, under a 32-wide number.
        const outer = ring(25, {}, 0, 3);
        const inner = ring(25, { ringInner: 300, radius: 340, outer: false }, 0, 3);
        const results = thinDenseNumbers([...outer, ...inner], options);
        expect(results.slice(0, 25).every(result => !result.thinned && !result.mark)).toBe(true);
        expect(results.slice(25).every(result => result.thinned && result.mark)).toBe(true);
    });

    it('judges a Progress act by its busiest ring, not by all its rings together', () => {
        const options = { allScenesOuterRing: false, segments: 3 };
        // Act 1 has 15 scenes on each of four rings: every number fits.
        const roomy = [
            ...ring(15, {}, 0, 3),
            ...[300, 400, 500].flatMap(inner => ring(15, { ringInner: inner, radius: inner + 40, outer: false }, 0, 3)),
        ];
        const results = thinDenseNumbers([...roomy, ...ring(150, {}, 1, 3)], options);
        expect(results.slice(0, roomy.length).every(result => !result.thinned && !result.mark)).toBe(true);
        expect(results.slice(roomy.length).some(result => result.thinned)).toBe(true);
    });

    it('hides every number on a crowded inner ring but keeps one whose numbers fit', () => {
        const inner = ring(200, { ringInner: 300, radius: 340, outer: false });
        const sparse = ring(10, { ringInner: 400, radius: 440, outer: false });
        const results = thinDenseNumbers([...ring(1000), ...inner, ...sparse], chronologue).slice(1000);
        expect(results.slice(0, 200).every(result => result.thinned && result.mark)).toBe(true);
        expect(results.slice(200).every(result => !result.thinned && !result.mark)).toBe(true);
    });

    it('keeps a crowded inner ring as it is in an ordinary book', () => {
        const inner = ring(61, { ringInner: 200, radius: 220, outer: false });
        expect(thinDenseNumbers([...ring(61), ...inner], chronologue).every(result => !result.thinned)).toBe(true);
    });

    it('never leaves two shown numbers touching when scenes have uneven widths', () => {
        // Chronologue's time scale: a burst of scenes in one short stretch.
        const burst = 600;
        const at = (i: number) => i < burst ? i * 0.001 : 0.6 + (i - burst) * (TAU - 0.6) / 200;
        const scenes = ring(800).map((scene, i) => ({ ...scene, angle: at(i), endAngle: at(i + 1) }));
        const results = thinDenseNumbers(scenes, chronologue);
        const shown = scenes.filter((_, i) => !results[i].thinned);
        expect(shown.length).toBeGreaterThan(5);
        shown.forEach((scene, k) => {
            const next = shown[(k + 1) % shown.length];
            const gap = (next.angle - scene.angle + TAU) % TAU;
            expect(gap * 707).toBeGreaterThanOrEqual(32);
        });
    });
});
