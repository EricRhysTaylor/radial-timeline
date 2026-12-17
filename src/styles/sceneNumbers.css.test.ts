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
                .toEqual(['var(--interactive-accent, var(--rt-accent-fallback))', 'var(--rt-color-empty)']);
        }
    });

    it('preserves ordinary graded squares and the search override', () => {
        expect(numberPaint(token)).toEqual(['var(--rt-grade-' + grade.toLowerCase() + '-color)', 'var(--rt-color-empty)']);
        expect(numberPaint(token, 'rt-scene-is-open', 'rt-search-result', 'rt-selected'))
            .toEqual(['var(--rt-color-search)', 'var(--rt-legacy-black)']);
    });
});

describe('Timeline number colors', () => {
    it('preserves the original accent fallback when the theme has no accent', () => {
        expect(cascade([cascadeNode('html')], ['--rt-accent-fallback']).won['--rt-accent-fallback']).toBe('#705DCF');
    });

    it.each([
        ['data-shift-mode', 'active', 'var(--text-muted)', '0.25'],
        ['data-shift-mode', 'alien', 'rgba(200, 50, 50, 0.8)', '0.7'],
        ['data-runtime-view', 'true', 'rgba(60, 140, 200, 0.9)', '0.8'],
    ])('keeps edited and graded numbers muted in %s=%s', (attr, value, fill, opacity) => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg'), attributes: { [attr]: value } };
        for (const state of ['rt-has-edits', 'rt-scene-is-open', 'rt-grade-A', 'rt-grade-B', 'rt-grade-C']) {
            const label = cascadeNode('text', 'rt-number-text', state);
            expect(cascade([svg, label], ['fill', 'opacity']).won).toEqual({ fill, opacity });
        }
    });
});
