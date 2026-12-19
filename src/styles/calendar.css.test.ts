import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';
import { renderGossamerMonthSpokes } from '../renderer/components/MonthSpokes';
import { renderChronologueOuterTicks } from '../renderer/utils/Chronologue';

const host = cascadeNode('div', 'radial-timeline-container');
const wheel = (attributes: Record<string, string> = {}) => ({
    ...cascadeNode('svg', 'radial-timeline-svg'), attributes,
});
const lines = (svg: string) => Array.from(svg.matchAll(/<line\b[^>]*class="([^"]+)"/g),
    match => cascadeNode('line', ...match[1].split(/\s+/)));

describe('Calendar and backdrop styles', () => {
    it('keeps both boundary ticks solid and hides a minor tick under a comparison endpoint', () => {
        const [first, minor, last] = lines(renderChronologueOuterTicks({
            outerLabels: [
                { name: 'Jan', shortName: 'Jan', angle: 0, isMajor: true, isFirst: true },
                { name: '', shortName: '', angle: 1 },
                { name: 'Mar', shortName: 'Mar', angle: 2, isMajor: true, isLast: true },
            ],
            monthTickStart: 100, monthTickEnd: 120,
        }));
        const svg = wheel({ 'data-mode': 'chronologue' });
        const paint = (tick: typeof first) => cascade([host, svg, tick], ['stroke', 'stroke-width', 'stroke-dasharray']).won;
        expect(paint(first)).toEqual({ stroke: 'var(--rt-publishStageColors-Zero)', 'stroke-width': '2' });
        expect(paint(last)).toEqual({ stroke: 'var(--rt-publishStageColors-Press)', 'stroke-width': '2' });
        expect(paint(minor)).toEqual({ stroke: 'var(--text-muted)', 'stroke-width': '1', 'stroke-dasharray': '2, 2' });
        minor.classes.push('rt-tick-hidden');
        expect(cascade([host, svg, minor], ['opacity', 'pointer-events']).won)
            .toEqual({ opacity: '0', 'pointer-events': 'none' });
    });

    it('uses the calendar grid for Gossamer, including extra boundaries in a five-act book', () => {
        const spokes = lines(renderGossamerMonthSpokes({ innerRadius: 80, outerRadius: 200, numActs: 5 }));
        const svg = wheel({ 'data-gossamer-mode': 'true' });
        expect(spokes).toHaveLength(17);
        for (const spoke of spokes) {
            const boundary = spoke.classes.includes('rt-act-boundary');
            expect(cascade([host, svg, spoke], ['stroke', 'stroke-width', 'stroke-dasharray']).won).toEqual({
                stroke: 'var(--text-normal)', 'stroke-width': boundary ? '2px' : '1px',
                'stroke-dasharray': boundary ? 'none' : '2, 2',
            });
        }
        svg.classes.push('scene-hover');
        expect(cascade([host, svg, spokes[0]], ['opacity']).won.opacity).toBe('0.35');
        svg.classes.push('gossamer-hover');
        expect(cascade([host, svg, spokes[0]], ['opacity']).won.opacity).toBe('0.15');
    });

    it('passes backdrop input through comparison modes while keeping the plain segment interactive', () => {
        const group = { ...cascadeNode('g', 'rt-scene-group'), attributes: { 'data-item-type': 'Backdrop' } };
        const path = cascadeNode('path', 'rt-backdrop-segment', 'rt-scene-path');
        const hit = (svg: ReturnType<typeof wheel>) =>
            cascade([host, svg, cascadeNode('g', 'rt-backdrop-ring'), group, path], ['pointer-events']).won['pointer-events'];
        expect(hit(wheel())).toBe('fill');
        expect(hit(wheel({ 'data-shift-mode': 'active' }))).toBe('none');
        expect(hit(wheel({ 'data-shift-mode': 'alien' }))).toBe('none');
        expect(hit(wheel({ 'data-runtime-view': 'true' }))).toBe('none');
    });
});
