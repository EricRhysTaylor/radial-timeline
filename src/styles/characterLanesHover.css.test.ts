import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode as node, type CascadeNode } from '../../tests/helpers/cssCascade';

const host = node('div', 'radial-timeline-container');
const hover = 'scene-hover';
const spotlight = 'ert-scene-spotlight';
const key = 'ert-show-lane-names';

function wheel(classes: string[], runtime = false): CascadeNode {
    return { ...node('svg', 'radial-timeline-svg', ...classes), attributes: { 'data-runtime-view': String(runtime) } };
}

function lanes(svg: CascadeNode) {
    const group = node('g', 'ert-character-lanes');
    const paint = (tag: string, part: string, ...keys: string[]) => cascade(
        [host, svg, group, node(tag, 'ert-character-lane-' + part)], keys,
    ).won;
    return {
        track: paint('circle', 'track', 'stroke', 'stroke-opacity'),
        behind: paint('circle', 'hover-backdrop', 'stroke').stroke,
        mark: paint('path', 'mark', 'fill', 'fill-opacity'),
        names: paint('g', 'names', 'display').display,
    };
}

function mutedSlice(svg: CascadeNode) {
    return cascade([host, svg, node('path', 'rt-scene-path', 'rt-non-selected')], ['fill', 'stroke']).won;
}

describe('Character lanes', () => {
    it('hides pinned key names during shaded scene hover', () => {
        const svg = wheel([key, 'ert-shaded-wheel']);
        const names = node('g', 'ert-character-lane-names', 'ert-hover-hidden');
        expect(cascade([host, svg, node('g', 'ert-character-lanes', 'ert-hover-lanes'), names], ['display']).won.display).toBe('none');
    });

    it.each([{ states: [hover] }, { states: [hover, spotlight] }])('follows muted scenes during $states', ({ states }) => {
        const svg = wheel([key, ...states]);
        const muted = mutedSlice(svg);
        const lane = lanes(svg);
        expect(muted).toEqual({ fill: 'var(--background-secondary)', stroke: 'var(--background-modifier-border)' });
        expect(lane.behind).toBe(muted.fill);
        expect(lane.track).toEqual({ stroke: muted.stroke, 'stroke-opacity': '1' });
        expect(lane.mark.fill).toBe(muted.stroke);
        expect(lane.names).toBe('none');
    });

    it('follows the pale scene fill for a spotlight from another view', () => {
        const svg = wheel([key, spotlight]);
        const lane = lanes(svg);
        expect(lane.behind).toBe('var(--ert-color-white)');
        expect(lane.track.stroke).toBe(mutedSlice(svg).fill);
        expect(lane.mark.fill).toBe(mutedSlice(svg).fill);
        expect(lane.names).toBe('none');
    });

    it('shows the names with the key and freezes the tracks during Runtime', () => {
        const rest = lanes(wheel([]));
        expect(rest.names).toBe('none');
        expect(lanes(wheel([key])).names).toBe('inline');
        for (const states of [[], [hover], [spotlight], [hover, spotlight]]) {
            const runtime = lanes(wheel([key, ...states], true));
            expect(runtime).toEqual({ ...rest, mark: { fill: 'var(--rt-color-runtime)', 'fill-opacity': '0.15' } });
        }
    });

    it('uses the same swatch for each track and its name', () => {
        const token = '--ert-character-lane-color';
        const group = node('g', 'ert-character-lanes');
        for (const index of ['0', '1', '2', '3']) {
            for (const el of [node('g', 'ert-character-lane'), node('text', 'ert-character-lane-name')]) {
                const item = { ...el, attributes: { 'data-lane': index } };
                expect(cascade([host, group, item], [token]).won[token]).toBe(`var(${token}-${index})`);
            }
        }
    });
});
