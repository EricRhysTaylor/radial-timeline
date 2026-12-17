import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';

function numberPaint(...classes: string[]) {
    const svg = {
        ...cascadeNode('svg', 'radial-timeline-svg', ...(classes.includes('rt-selected') ? ['scene-hover'] : [])),
        attributes: { 'data-mode': 'narrative', 'data-shift-mode': '', 'data-runtime-view': 'false' }
    };
    const read = (tag: string, name: string) => cascade([svg, cascadeNode(tag, name, ...classes)], ['fill']).won.fill;
    return [read('rect', 'rt-number-square'), read('text', 'rt-number-text')];
}

describe.each(['A', 'B', 'C'])('Pulse grade %s number square', grade => {
    const token = 'rt-grade-' + grade;
    it('uses white for an open tab, including pending edits and hover', () => {
        for (const extra of [[], ['rt-has-edits'], ['rt-selected'], ['rt-selected', 'rt-has-edits']]) {
            expect(numberPaint(token, 'rt-scene-is-open', ...extra))
                .toEqual(['var(--interactive-accent, #705DCF)', 'var(--rt-color-empty)']);
        }
    });

    it('preserves ordinary graded squares and the search override', () => {
        expect(numberPaint(token)).toEqual(['var(--rt-grade-' + grade.toLowerCase() + '-color)', 'var(--rt-color-empty)']);
        expect(numberPaint(token, 'rt-scene-is-open', 'rt-search-result', 'rt-selected'))
            .toEqual(['var(--rt-color-search)', 'var(--rt-legacy-black)']);
    });
});

/** A number square and its number on a wheel with a search, at rest or with matches. */
function searchPaint(matches: boolean, properties: string[], ...classes: string[]) {
    const svg = {
        ...cascadeNode('svg', 'radial-timeline-svg', ...(classes.includes('rt-selected') ? ['scene-hover'] : [])),
        attributes: {
            'data-mode': 'progress', 'data-shift-mode': '', 'data-runtime-view': 'false',
            'data-search-active': matches ? 'true' : 'false'
        }
    };
    const read = (tag: string, name: string) => {
        const result = cascade([svg, cascadeNode(tag, name, ...classes)], properties);
        expect(result.undecided).toEqual([]);
        return result.won;
    };
    return { square: read('rect', 'rt-number-square'), text: read('text', 'rt-number-text') };
}

describe('search matches stand out on the wheel (Eric, 2026-12-17)', () => {
    it('gives a matching square a dark bold number, never its Pulse grade colour', () => {
        for (const grade of ['rt-grade-A', 'rt-grade-B', 'rt-grade-C', '']) {
            const { square, text } = searchPaint(true, ['fill', 'font-weight'], ...[grade, 'rt-search-result'].filter(Boolean));
            expect(square.fill).toBe('var(--rt-color-search)');
            expect(text.fill).toBe('var(--rt-legacy-black)');
            expect(text['font-weight']).toBe('var(--font-bold)');
        }
    });

    it('outlines and lights a matching square', () => {
        const { square } = searchPaint(true, ['stroke', 'filter'], 'rt-search-result');
        expect(square.stroke).toBe('var(--rt-legacy-black)');
        expect(square.filter).toBe('drop-shadow(0 0 4px var(--rt-color-search))');
    });

    it('dims every other square and number while there are matches', () => {
        for (const grade of ['', 'rt-grade-A', 'rt-scene-is-open', 'rt-has-edits']) {
            const { square, text } = searchPaint(true, ['opacity'], ...[grade].filter(Boolean));
            expect(square.opacity).toBe('0.3');
            expect(text.opacity).toBe('0.3');
        }
        const hit = searchPaint(true, ['opacity'], 'rt-search-result');
        expect(hit.square.opacity).toBeUndefined();
        expect(hit.text.opacity).toBeUndefined();
    });

    it('brings back the hovered scene and dims nothing without matches', () => {
        const hovered = searchPaint(true, ['opacity'], 'rt-selected');
        expect(hovered.square.opacity).toBeUndefined();
        const none = searchPaint(false, ['opacity', 'stroke']);
        expect(none.square.opacity).toBeUndefined();
        expect(none.text.opacity).toBeUndefined();
    });
});
