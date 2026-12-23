import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node } from '../../tests/helpers/cssCascade';

const wheel = { ...node('svg', 'radial-timeline-svg', 'ert-has-reference-selection'), attributes: { 'data-mode': 'chronologue' } };

describe('Chronologue time references', () => {
    it('keeps the connector and seam break visible over their wider casings', () => {
        for (const [part, width, casing] of [['', '3.5px', '5.5px'], ['ert-time-reference-break', '1.5px', '3.5px']]) {
            const line = node('path', 'ert-time-reference-connector', 'is-active');
            if (part) line.classes.push(part);
            const paint = () => cascade([wheel, line], ['stroke', 'stroke-width', 'opacity', 'pointer-events']).won;
            expect(paint()).toEqual({ stroke: 'var(--text-normal)', 'stroke-width': width, opacity: '1', 'pointer-events': 'none' });
            line.classes.push('ert-time-reference-casing');
            expect(paint()).toMatchObject({ stroke: 'var(--background-primary)', 'stroke-width': casing });
            line.classes.push('ert-time-reference-filtered');
            expect(paint().opacity).toBe('0');
        }
    });

    it('dims the mark, range and count together and blocks hit targets only when filtered', () => {
        const date = node('g', 'ert-time-reference');
        for (const part of ['mark', 'range', 'count']) {
            const label = node(part === 'mark' ? 'g' : 'text', 'ert-time-reference-' + part);
            expect(cascade([wheel, date, label], ['opacity']).won.opacity).toBe('0.25');
        }
        for (const part of [node('rect', 'ert-time-reference-hit'), node('text', 'ert-time-reference-range')]) {
            const hits = (...classes: string[]) => cascade([wheel, node('g', 'ert-time-reference', ...classes), part], ['pointer-events']).won;
            expect(hits()['pointer-events']).toBe('all');
            expect(hits('ert-time-reference-filtered')['pointer-events']).toBe('none');
            expect(hits('rt-non-selected')['pointer-events']).toBe('none');
        }
    });

    it('distinguishes a solid source from a dashed destination and dims unrelated scene numbers', () => {
        const outline = (role: string) => cascade([wheel, node('g', 'rt-scene-group', 'ert-reference-' + role + '-scene'),
            node('path', 'rt-scene-path')], ['stroke', 'stroke-width', 'stroke-dasharray']).won;
        expect(outline('source')).toEqual({ stroke: 'var(--text-normal)', 'stroke-width': '2.5px' });
        expect(outline('destination')).toEqual({ stroke: 'var(--text-muted)', 'stroke-width': '1.5px', 'stroke-dasharray': '5 3' });
        for (const type of ['rt-number-square', 'rt-number-text', 'ert-scene-mark', 'rt-scene-group']) {
            const other = node('g', type, 'ert-reference-other-scene');
            expect(cascade([wheel, other], ['opacity']).won.opacity).toBe('.28');
        }
    });
});
