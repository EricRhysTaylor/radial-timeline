import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node } from '../../tests/helpers/cssCascade';
import { contrast, hex } from '../../tests/helpers/colorContrast';
import { getFillForScene } from '../renderer/utils/SceneFill';
import type { TimelineItem } from '../types';

const ink = '--ert-scene-title-fill';
const colors = cascade([node('html')], ['--ert-color-near-black', '--rt-color-working', '--rt-color-todo']).won;

function paint(status: string, mode = 'progress', muted = false, due?: string) {
    const scene = { status, due, 'Publish Stage': 'Press' } as TimelineItem;
    const fill = getFillForScene(scene, { Press: '#6FB971' });
    const wheel = { ...node('svg', 'radial-timeline-svg'), attributes: { 'data-mode': mode } };
    const path = { ...node('path', 'rt-scene-path'), attributes: { fill } };
    const title = {
        ...node('text', 'rt-scene-title'), attributes: { 'data-scene-id': 'scene-1' },
        previousSiblings: [path, node('path'), node('clipPath')],
    };
    if (muted) {
        wheel.classes.push('scene-hover');
        title.classes.push('rt-non-selected');
    }
    return cascade([wheel, node('g', 'rt-scene-group'), title], [ink, 'fill', 'stroke', 'paint-order']).won;
}

describe('Progress scene title contrast', () => {
    it.each(['Working', 'Todo'])('uses opaque dark ink over the %s tile', status => {
        const title = paint(status);
        expect(title[ink]).toBe('var(--ert-color-near-black)');
        expect(title.fill).toBe('var(--ert-scene-title-fill, var(--ert-color-white))');
        const background = colors['--rt-color-' + status.toLowerCase()];
        expect(contrast(hex(colors['--ert-color-near-black']), hex(background))).toBeGreaterThanOrEqual(4.5);
    });

    it('backs the letters only over the Working motif and removes the backing on muted scenes', () => {
        expect(paint('Working')).toMatchObject({ stroke: 'var(--rt-color-working)', 'paint-order': 'stroke fill' });
        expect(paint('Todo').stroke).toBeUndefined();
        expect(paint('Working', 'progress', true)).toMatchObject({ fill: 'var(--text-muted)', stroke: 'none' });
    });

    it('leaves completed and overdue slices and the other mode palettes alone', () => {
        expect(paint('Complete')[ink]).toBeUndefined();
        expect(paint('Working', 'progress', false, '2001-01-01')[ink]).toBeUndefined();
        for (const mode of ['narrative', 'chronologue', 'gossamer']) {
            expect(paint('Working', mode)[ink]).toBeUndefined();
        }
    });
});
