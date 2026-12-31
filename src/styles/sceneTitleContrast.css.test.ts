import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node } from '../../tests/helpers/cssCascade';
import { contrast, hex } from '../../tests/helpers/colorContrast';
import { getFillForScene } from '../renderer/utils/SceneFill';
import type { TimelineItem } from '../types';
import { createSceneTitleInk } from '../renderer/utils/sceneTitleInk';
import { SHIPPED_STATUS_LOOKS, statusLooks } from '../renderer/utils/statusLook';

const colors = cascade([node('html')], ['--ert-color-near-black', '--rt-color-working', '--rt-color-todo']).won;

function paint(status: string, mode = 'progress', muted = false, due?: string, overlay?: 'colored' | 'receded', looks = SHIPPED_STATUS_LOOKS) {
    const scene = { status, due, 'Publish Stage': 'Press' } as TimelineItem;
    const fill = getFillForScene(scene, { Press: '#6FB971' }, undefined, undefined, undefined, false, false, looks);
    const wheel = { ...node('svg', 'radial-timeline-svg'), attributes: { 'data-mode': mode } };
    const path = { ...node('path', 'rt-scene-path'), attributes: { fill } };
    if (overlay === 'colored') path.classes.push('ert-colored-by');
    if (overlay === 'receded') Object.assign(path.attributes, { 'data-timetable-recede': 'cell' });
    const title = {
        ...node('text', 'rt-scene-title'), attributes: { 'data-scene-id': 'scene-1' },
        previousSiblings: [path, node('path'), node('clipPath')],
    };
    if (muted) {
        wheel.classes.push('scene-hover');
        title.classes.push('rt-non-selected');
    }
    const styles = cascade([wheel, node('g', 'rt-scene-group'), title], ['fill', 'stroke', 'paint-order', '--ert-title-backing']).won;
    return { ...styles, color: createSceneTitleInk(undefined, mode, { looks, stageColors: { Press: '#6FB971' } })(fill) };
}

describe('Scene title contrast', () => {
    it.each(['progress', 'narrative', 'chronologue'])('mutes %s titles outside a spotlight or ring selection', mode => {
        const svg = { ...node('svg', 'radial-timeline-svg'), attributes: { 'data-mode': mode } };
        const muted = node('text', 'rt-scene-title', 'rt-non-selected');
        const selected = node('text', 'rt-scene-title', 'rt-selected');
        const fill = (title: typeof muted) => cascade([svg, node('g', 'rt-scene-group'), title], ['fill']).won.fill;
        for (const spotlight of [false, true]) {
            if (spotlight) svg.classes.push('ert-scene-spotlight');
            expect(fill(muted)).toBe('var(--ert-scene-title-fill, var(--ert-color-white))');
            expect(fill(selected)).toBe('var(--ert-scene-title-fill, currentColor)');
        }
    });

    it.each(['Working', 'Todo'])('uses opaque dark ink over the %s tile', status => {
        const title = paint(status);
        expect(title.color).toBe('var(--ert-color-near-black)');
        expect(title.fill).toBe('var(--ert-scene-title-fill, currentColor)');
        const background = colors['--rt-color-' + status.toLowerCase()];
        expect(contrast(hex(colors['--ert-color-near-black']), hex(background))).toBeGreaterThanOrEqual(4.5);
    });

    it('backs the letters with the color under the pattern and removes the backing on muted scenes', () => {
        expect(paint('Working')).toMatchObject({ stroke: 'var(--ert-title-backing)', '--ert-title-backing': 'var(--ert-title-backing-Working, var(--rt-color-working))', 'paint-order': 'stroke fill' });
        expect(paint('Working', 'progress', false, undefined, 'colored').stroke).toBeUndefined();
        expect(paint('Working', 'progress', false, undefined, 'receded').stroke).toBeUndefined();
        // ThemeService sets a Todo color only with a pattern.
        expect(paint('Todo')).toMatchObject({ '--ert-title-backing': 'var(--ert-title-backing-Todo, none)' });
        const patterned = statusLooks({ statusPatterns: { Completed: 'signal', Due: 'signal' }, statusColors: { Due: '#101010' } });
        expect(paint('Complete', 'progress', false, undefined, undefined, patterned)).toMatchObject({
            stroke: 'var(--ert-title-backing)', '--ert-title-backing': 'var(--ert-title-backing-Completed, var(--rt-publishStageColors-Press))',
        });
        const overdue = paint('Todo', 'progress', false, '2001-01-01', undefined, patterned);
        expect(overdue).toMatchObject({ '--ert-title-backing': 'var(--ert-title-backing-Due, var(--rt-color-due))', color: 'var(--ert-color-white)' });
        expect(paint('Working', 'progress', true)).toMatchObject({ fill: 'var(--text-muted)', stroke: 'none' });
    });

    it('follows a completed or overdue slice instead of the status name', () => {
        expect(paint('Complete').color).toBe('var(--ert-color-near-black)');
        expect(paint('Working', 'progress', false, '2001-01-01').stroke).toBeUndefined();
    });
});
