import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node, type CascadeNode } from '../../tests/helpers/cssCascade';

const host = node('div', 'radial-timeline-container');
const wheel = node('svg', 'radial-timeline-svg');
const paint = (...nodes: CascadeNode[]) => cascade([host, wheel, ...nodes],
    ['opacity', 'fill-opacity', 'stroke-opacity', 'color', 'fill']).won;

describe('Resting wheel opacity', () => {
    it('keeps subplot headings muted even with contrast ink on dense rings', () => {
        for (const label of [node('text', 'rt-subplot-ring-label-text'),
            node('text', 'rt-subplot-ring-label-text', 'ert-readable-ring')]) {
            expect(Number(paint(label).opacity)).toBeCloseTo(0.24);
        }
    });

    it('uses solid gap fills and keeps the micro-ring tooltip fade', () => {
        const gap = paint(node('path', 'rt-void-cell'));
        expect(gap.fill).toBe('var(--rt-color-empty-selected)');
        expect(gap['fill-opacity'] ?? '1').toBe('1');
        for (const mark of [node('path', 'rt-backdrop-micro-ring'), node('line', 'rt-backdrop-micro-tick')]) {
            expect(paint(mark).opacity ?? '1').toBe('1');
        }
        expect(paint(node('path', 'rt-backdrop-micro-ring', 'rt-tooltip-active')).opacity).toBe('0.8');
    });

    it('keeps the estimator prompt distinct from a measured runtime', () => {
        const total = node('text', 'center-key-text', 'rt-runtime-total');
        expect(paint(node('g', 'rt-runtime-display'), total).fill).toBe('rgb(var(--rt-color-runtime-tick-rgb))');
        expect(paint(node('g', 'rt-runtime-display', 'rt-runtime-missing'), total).fill)
            .toBe('rgba(var(--rt-color-runtime-tick-rgb), 0.9)');
    });

    it('does not stack opacity on controls or their icons', () => {
        const signal = paint(node('div', 'ert-gossamer-runs'), node('div', 'ert-gossamer-runs__signal'));
        expect(signal.color).toBe('var(--ert-iconBtn-color)');
        expect(signal.opacity ?? '1').toBe('1');
        for (const [state, icon] of [['settings', 'settings'], ['none', 'bug'], ['major', 'alert']]) {
            const version = node('g', 'rt-version-indicator', `rt-update-${state}`);
            expect(paint(version).opacity ?? '1').toBe('1');
            expect(paint(version, node('g', `rt-version-${icon}-icon`)).opacity ?? '1').toBe('1');
            expect(paint(version, node('text', 'rt-version-text', 'rt-version-action')).opacity).toBe('0');
        }
    });
});
