import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node } from '../../tests/helpers/cssCascade';
import { renderNarrativeRuntimeOverlay } from '../renderer/components/NarrativeRuntimeOverlay';

const host = node('div', 'radial-timeline-container');
const wheel = { ...node('svg', 'radial-timeline-svg'), attributes: { 'data-runtime-view': 'true' } };

describe('Runtime controls and wheel', () => {
    it('keeps the no-data warning on both parts of the active keycap', () => {
        const button = node('g', 'rt-shift-mode-button', 'rt-runtime-button', 'rt-shift-mode-active',
            'rt-runtime-mode-active', 'rt-runtime-no-data');
        const bg = node('path', 'rt-shift-button-bg', 'rt-runtime-icon-bg');
        const icon = node('svg', 'rt-runtime-lucide-icon');
        expect(cascade([button, bg], ['stroke']).won.stroke).toBe('var(--text-error)');
        expect(cascade([button, node('div', 'rt-runtime-icon-wrapper'), icon], ['stroke']).won.stroke)
            .toBe('var(--text-error)');
    });

    it('leaves scene hits available and distinguishes a missing duration on the wheel and in isolation', () => {
        const svg = renderNarrativeRuntimeOverlay({
            entries: [60, null].map((runtimeSeconds, i) => ({
                scene: { itemType: 'Scene', path: i + '.md', date: '', title: 'Scene' },
                startAngle: i * Math.PI, endAngle: (i + 1) * Math.PI, runtimeSeconds,
            })),
            arcRadius: 758, labelRadius: 790, tickStart: 764, tickEnd: 799,
        });
        const overlay = node('g', ...svg.match(/<g class="([^"]+)"/)![1].split(' '));
        expect(cascade([host, wheel, overlay], ['pointer-events']).won['pointer-events']).toBe('none');
        const [timed, missing] = Array.from(svg.matchAll(/class="(rt-duration-arc[^"]*)"/g),
            match => node('path', ...match[1].split(' ')));
        const arcs = node('g', 'rt-runtime-arcs');
        for (const parents of [[host, wheel, overlay, arcs], [overlay, arcs]]) {
            expect(cascade([...parents, missing], ['stroke', 'stroke-width']).won)
                .toEqual({ stroke: 'var(--rt-color-due)', 'stroke-width': '6px' });
        }
        expect(cascade([host, wheel, overlay, arcs, timed], ['stroke']).won.stroke)
            .toBe('rgba(var(--rt-color-runtime-tick-rgb), 0.8)');
        expect(cascade([overlay, arcs, timed], ['stroke']).won.stroke).toContain('var(--rt-color-runtime)');
    });

    it('gives missing durations priority over overlap and keeps comparison endpoints distinct', () => {
        const ticks = node('g', 'rt-chronologue-duration-ticks');
        const overlap = node('path', 'rt-duration-arc', 'rt-duration-arc-overlap', 'rt-duration-arc-unparseable');
        expect(cascade([ticks, overlap], ['stroke']).won.stroke).toBe('var(--rt-color-due)');
        const marker = node('line', 'rt-elapsed-endpoint-marker');
        expect(cascade([wheel, marker], ['stroke-width', 'stroke-linecap']).won)
            .toEqual({ 'stroke-width': '2px', 'stroke-linecap': 'round' });
        expect(cascade([marker], ['stroke-width']).won['stroke-width']).toBe('3px');
    });
});
