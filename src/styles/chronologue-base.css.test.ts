import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';

describe('Chronologue markers', () => {
    const wheel = (shift: string) => ({
        ...cascadeNode('svg', 'radial-timeline-svg'),
        attributes: { 'data-mode': 'chronologue', 'data-shift-mode': shift },
    });

    it('keeps compressed gaps visible outside Shift and lets hits pass through both kinds of marker', () => {
        for (const shift of ['', 'active', 'alien']) {
            for (const compressed of [false, true]) {
                const marker = cascadeNode('text', 'rt-discontinuity-marker');
                if (compressed) marker.classes.push('rt-compressed-gap-marker');
                const shown = compressed || shift === 'active';
                expect(cascade([wheel(shift), marker], ['visibility', 'opacity', 'pointer-events']).won).toEqual({
                    visibility: shown ? 'visible' : 'hidden',
                    opacity: shown ? '1' : '0',
                    'pointer-events': 'none',
                });
            }
        }
    });

    it('keeps the missing When warning when the outer numbers are spaced apart', () => {
        const group = cascadeNode('g', 'number-square-group', 'ert-spaced-number');
        for (const [tag, name] of [['rect', 'rt-number-square'], ['text', 'rt-number-text']]) {
            const display = (...classes: string[]) =>
                cascade([wheel(''), group, cascadeNode(tag, name, ...classes)], ['display']).won.display;
            expect(display()).toBe('var(--ert-thinned-number-display, none)');
            expect(display('rt-missing-when')).not.toBe('var(--ert-thinned-number-display, none)');
        }
    });

    it('shows the missing When warning on the scene number', () => {
        const square = cascadeNode('rect', 'rt-number-square', 'rt-missing-when');
        const text = cascadeNode('text', 'rt-number-text', 'rt-missing-when');
        expect(cascade([wheel(''), square], ['fill', 'stroke']).won)
            .toEqual({ fill: 'var(--rt-color-due)', stroke: 'var(--rt-color-due)' });
        expect(cascade([wheel(''), text], ['fill']).won.fill).toBe('var(--rt-color-empty)');
    });
});
