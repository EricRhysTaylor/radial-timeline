import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node } from '../../tests/helpers/cssCascade';

const wheel = (mode: string, ...states: string[]) =>
    ({ ...node('svg', 'radial-timeline-svg', ...states), attributes: { 'data-mode': mode } });

describe('Subplot drag feedback', () => {
    it.each(['narrative', 'chronologue', 'progress'])('keeps the membership color and cursor in %s', mode => {
        const source = { ...node('g', 'rt-scene-group', 'rt-drag-source'), attributes: { 'data-subplot-draggable': 'true' } };
        const paint = (...states: string[]) => cascade([wheel(mode, ...states), source, node('path', 'rt-scene-path')],
            ['cursor', 'fill', 'fill-opacity']).won;
        expect(paint().cursor).toBe('grab');
        expect(paint('rt-dragging-subplot')).toEqual({
            cursor: 'grabbing', fill: 'var(--rt-membership-color, var(--rt-drag-stroke-color, var(--interactive-accent)))', 'fill-opacity': '1'
        });
    });

    it('keeps the outer ring reorder color and cursor independent of subplot drags', () => {
        const outer = { ...node('g', 'rt-scene-group', 'rt-drag-source'), attributes: { 'data-draggable': 'true' } };
        const paint = (state: string) => cascade([wheel('narrative', state), outer, node('path', 'rt-scene-path')],
            ['cursor', 'fill']).won;
        expect(paint('rt-dragging-outer')).toEqual({
            cursor: 'grabbing', fill: 'var(--rt-drag-stroke-color, var(--interactive-accent, var(--rt-accent-fallback)))'
        });
        const crossing = cascade([wheel('narrative', 'rt-dragging-outer', 'rt-dragging-subplot'),
            outer, node('path', 'rt-scene-path')], ['fill']).won;
        expect(crossing.fill).toBe('var(--rt-membership-color, var(--rt-drag-stroke-color, var(--interactive-accent)))');
        expect(paint('').cursor).toBe('grab');
    });

    it('lets the pointer pass through the preview and both edges of the destination ring', () => {
        const outline = [wheel('progress'), node('g', 'rt-membership-ring-outline')];
        const preview = node('div', 'ert-drag-membership-preview');
        for (const chain of [outline, [preview]]) expect(cascade(chain, ['pointer-events']).won['pointer-events']).toBe('none');
        const edge = (name: string) => cascade([...outline, node('path', name)], ['fill', 'stroke', 'stroke-width']).won;
        expect(edge('rt-membership-ring-halo')).toEqual({ fill: 'none', stroke: 'var(--background-primary)', 'stroke-width': '7px' });
        expect(edge('rt-membership-ring-line')).toEqual({
            fill: 'none', stroke: 'var(--rt-membership-color, var(--interactive-accent))', 'stroke-width': '3px'
        });
    });
});
