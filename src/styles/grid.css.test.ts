import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';

const host = cascadeNode('div', 'radial-timeline-container');
const wheel = cascadeNode('svg', 'radial-timeline-svg');

describe('Gossamer controls and progress grid', () => {
    it('keeps the wheel accessible behind the panel and the two interactive regions clickable', () => {
        const panel = cascadeNode('section', 'ert-gossamer-runs');
        const path = [host, wheel, cascadeNode('foreignObject', 'rt-gossamer-runs-fo'), panel];
        expect(cascade(path, ['pointer-events', '--ert-iconBtn-size', 'mask-image']).won).toEqual({
            'pointer-events': 'none', '--ert-iconBtn-size': '28px', 'mask-image': 'var(--_wheel-mask)',
        });
        for (const part of ['controls', 'list']) {
            const row = cascadeNode('div', 'ert-gossamer-runs__' + part);
            expect(cascade([...path, row], ['pointer-events']).won['pointer-events']).toBe('auto');
        }
    });

    it('keeps custom header colors independent of the completed arrows', () => {
        for (const stage of ['Zero', 'Author', 'House', 'Press']) {
            const key = stage.toLowerCase();
            const attributes = { 'data-stage': key };
            const label = { ...cascadeNode('text', 'center-key-text', 'stage-header-letter'), attributes };
            const arrow = { ...cascadeNode('use', 'rt-grid-arrow', 'rt-grid-arrow-complete'), attributes };
            expect(cascade([host, wheel, label], ['color', 'fill']).won).toEqual({
                color: `var(--rt-publishStageColors-${stage}, var(--rt-color-${key}))`, fill: 'currentColor',
            });
            expect(cascade([host, wheel, arrow], ['color']).won.color).toBe(`var(--rt-color-${key})`);
        }
        const pending = cascadeNode('use', 'rt-grid-arrow');
        expect(cascade([host, wheel, pending], ['color']).won.color).toContain('var(--text-muted');
    });

    it('keeps counts transparent to pointer hits, in the ink the cell chose, and completion marks black', () => {
        const count = cascadeNode('text', 'grid-cell-count');
        const icon = cascadeNode('use', 'completed-icon');
        const paint = cascade([host, wheel, count], ['fill', 'pointer-events']).won;
        expect(paint).toEqual({ fill: 'currentColor', 'pointer-events': 'none' });
        expect(cascade([host, wheel, icon], ['color']).won.color).toBe('var(--rt-legacy-black)');
    });
});
