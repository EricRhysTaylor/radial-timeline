import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../../tests/helpers/cssCascade';
import { SceneHoverShade } from './SceneHoverShade';

// Only the SVG operations used by the shade. Use the real scene index so
// both drawings of a note must resolve to the same path.
function node(attrs: Record<string, string> = {}) {
    const classes = new Set<string>();
    return {
        attrs, children: [] as unknown[],
        classList: {
            contains: (name: string) => classes.has(name),
            add: (...names: string[]) => names.forEach(name => classes.add(name)),
            remove: (...names: string[]) => names.forEach(name => classes.delete(name)),
            toggle: (name: string, on: boolean) => on ? classes.add(name) : classes.delete(name)
        },
        hasAttribute: (key: string) => key in attrs,
        getAttribute: (key: string) => attrs[key] ?? null,
        setAttribute: (key: string, value: string) => { attrs[key] = value; },
        removeAttribute: (key: string) => { delete attrs[key]; },
        appendChild<T>(child: T) { this.children.push(child); return child; }
    };
}

function wheel(mode = 'chronologue', density = 'overview', gaps = false, simplified = false) {
    const root = node(), key = node();
    const rail = node(), label = node(), lanes = node();
    const layers: ReturnType<typeof node>[] = [];
    const markers = { before: (layer: ReturnType<typeof node>) => layers.push(layer) };
    const cells = ['a', 'a', 'b', 'b'].map((path, i) => {
        const arc = { ...node({ d: 'wedge' + i }), id: 'arc' + i };
        const title = node();
        const group = {
            ...node({ 'data-path': path, 'data-inner-r': '200', 'data-outer-r': '750' }),
            querySelector: (sel: string) => sel === '.rt-scene-path' ? arc : sel === '.rt-scene-title' ? title : null
        };
        const badge = {
            ...node({ 'data-ert-preview-side': i < 2 ? 'left' : 'right', 'data-outer-ring': 'true', 'data-start-angle': String(i) }),
            firstElementChild: node({ width: '30', height: '18' })
        };
        const square = { ...node({ 'data-scene-id': arc.id }), parentElement: badge };
        return { arc, title, group, badge, square };
    });
    const svg = {
        parentElement: { querySelector: (selector: string) => selector.includes('ert-timeline-subplot-key') ? key : null },
        ...node({ 'data-mode': mode, 'data-ert-density': density }),
        ownerDocument: { win: { createSvg: (_tag: string, options: { attr: Record<string, string> }) => node(options.attr) } },
        querySelector: (sel: string) => {
            if (sel === '.ert-character-lanes') return lanes;
            if (sel === '.ert-character-lane-mark:not(.ert-lane-detail)') return simplified ? null : node();
            if (sel === '#timeline-root') return root;
            if (sel.includes('ert-reference-markers') || sel.includes('subplot-labels-fixed')) return markers;
            return sel.includes('rt-void-cell') && gaps ? node() : null;
        },
        querySelectorAll: (sel: string) => {
            if (sel === '.rt-scene-group[data-path]') return cells.map(c => c.group);
            if (sel.startsWith('.rt-number-square,') || sel.startsWith('.rt-number-square:not')) return cells.map(c => c.square);
            if (sel.includes('ert-density-rail')) return sel.includes('rt-subplot-ring-label-text') ? [rail, label] : [rail];
            return [];
        }
    } as unknown as SVGSVGElement; // SAFE: stub of a single mounted wheel
    const shade = SceneHoverShade.create(svg);
    const group = (i: number) => cells[i].group as unknown as Element;
    return { layers, root, cells, shade, group, rail, label, key, lanes, svg };
}

describe('Dense scene hover shading', () => {
    it('clears the Working halo only on muted Progress neighbors', () => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg', 'ert-shaded-wheel'), attributes: { 'data-mode': 'progress' } };
        const path = { ...cascadeNode('path', 'rt-scene-path'), attributes: { fill: 'url(#plaidWorking-1)' } };
        const title = { ...cascadeNode('text', 'rt-scene-title'), attributes: { 'data-scene-id': 'a' }, previousSiblings: [path] };
        const paint = (...flags: string[]) => cascade([svg, {
            ...cascadeNode('g', 'rt-scene-group', ...flags), attributes: { 'data-ert-detail': 'overview' }
        }, title], ['stroke', 'stroke-width']).won;
        expect(paint().stroke).toBe('var(--ert-title-backing)');
        expect(paint('ert-hover-neighbor')).toEqual({ stroke: 'none', 'stroke-width': '0' });
    });

    it('shades only the tracks when the marks are already transparent', () => {
        const { shade, group, lanes, svg } = wheel('narrative', 'overview', false, true);
        shade!.select(group(0), false);
        expect(lanes.classList.contains('ert-hover-tracks')).toBe(true);
        expect(lanes.classList.contains('ert-hover-lanes')).toBe(false);
        const wheelNodes = [
            { ...cascadeNode('svg', 'radial-timeline-svg', 'ert-shaded-wheel'), attributes: { 'data-runtime-view': 'false' } },
            cascadeNode('g', 'ert-character-lanes', 'ert-hover-tracks')
        ];
        const mark = cascade([...wheelNodes, cascadeNode('g', 'ert-character-lane'),
            cascadeNode('path', 'ert-character-lane-mark', 'ert-lane-detail')], ['fill']).won;
        expect(mark.fill).toBe('transparent');
        const track = cascade([...wheelNodes, cascadeNode('circle', 'ert-character-lane-track')],
            ['stroke', 'stroke-opacity']).won;
        expect(track).toEqual({ stroke: 'var(--background-modifier-border)', 'stroke-opacity': '1' });
        shade!.clear();
        expect(lanes.classList.contains('ert-hover-tracks')).toBe(false);
        svg.classList.add('ert-show-lane-names');
        shade!.select(group(1), false);
        expect(lanes.classList.contains('ert-hover-lanes')).toBe(true);
        shade!.clear();
        expect(lanes.classList.contains('ert-hover-lanes')).toBe(false);
    });

    it('mutes character marks locally and restores their resting style on exit', () => {
        const { shade, group, lanes } = wheel('narrative');
        const fill = () => cascade([
            { ...cascadeNode('svg', 'radial-timeline-svg', 'ert-shaded-wheel'), attributes: { 'data-runtime-view': 'false' } },
            cascadeNode('g', 'ert-character-lanes', ...(lanes.classList.contains('ert-hover-lanes') ? ['ert-hover-lanes'] : [])),
            cascadeNode('g', 'ert-character-lane'),
            cascadeNode('path', 'ert-character-lane-mark', 'ert-lane-detail')
        ], ['fill']).won.fill;
        shade!.select(group(0), false);
        expect(fill()).toBe('var(--background-modifier-border)');
        shade!.clear();
        expect(fill()).toBe('transparent');
    });

    it('keeps expanded numbers legible during search while other misses stay dim', () => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg', 'ert-shaded-wheel'), attributes: { 'data-search-active': 'true', 'data-shift-mode': '', 'data-runtime-view': 'false' } };
        for (const [tag, name] of [['rect', 'rt-number-square'], ['text', 'rt-number-text']]) {
            const opacity = (...flags: string[]) => cascade([svg, cascadeNode('g', 'number-square-group', ...flags),
                cascadeNode(tag, name)], ['opacity']).won.opacity;
            expect(opacity()).toBe('0.3');
            expect(opacity('ert-hover-focus')).not.toBe('0.3');
            expect(opacity('ert-number-in-lens')).not.toBe('0.3');
        }
    });

    it('lets the synopsis through a pinned ring key, except while Shift holds it open', () => {
        const { shade, group, key } = wheel();
        const style = (...classes: string[]) => cascade([{
            ...cascadeNode('div', 'ert-timeline-subplot-key', 'is-visible', ...classes),
            attributes: key.attrs,
        }], ['opacity', 'pointer-events']).won;
        shade!.select(group(0), false);
        expect(style()).toMatchObject({ opacity: '0.12', 'pointer-events': 'none' });
        expect(style('is-key-held').opacity).not.toBe('0.12');
        shade!.clear();
        expect(style().opacity).not.toBe('0.12');
    });

    it('uses the regular shading for other layouts and incomplete rings', () => {
        expect(wheel('gossamer').shade).toBeUndefined();
        expect(wheel('progress', 'compact', true).shade).toBeUndefined();
        expect(wheel('narrative', 'overview', true).shade).toBeUndefined();
        expect(wheel('narrative', 'compact').shade).toBeUndefined();
        expect(wheel('chronologue', 'compact').shade).toBeUndefined();
        expect(wheel('chronologue', 'overview', true).shade).toBeUndefined();
    });

    it.each(['narrative', 'progress'])('keeps inline titles and spokes visible in %s', mode => {
        const { shade, group, cells, root, layers } = wheel(mode, mode === 'progress' ? 'compact' : 'overview');
        expect(shade).toBeDefined();
        const base = layers[0].children[1] as ReturnType<typeof node>;
        expect(root.children).toHaveLength(0); // No calendar shade over the chapter markers.
        shade!.select(group(0), false);
        shade!.setLensMember(group(0), true);
        shade!.setLensMember(group(2), true);
        shade!.draw(group(0), undefined, new Map());
        expect(base.attrs.d.match(/wedge\d/g)).toEqual(['wedge0', 'wedge1', 'wedge2']);
        expect(cells[0].title.classList.contains('rt-selected')).toBe(true);
        expect(cells[2].group.classList.contains('ert-hover-neighbor')).toBe(true);
        shade!.select(group(2), true);
        shade!.draw(group(2), 'a', new Map());
        expect(cells[2].title.classList.contains('ert-hover-bold')).toBe(true);
        expect(cells[2].group.classList.contains('ert-hover-neighbor')).toBe(false);
        expect(cells[0].group.classList.contains('ert-hover-neighbor')).toBe(false);
        expect(base.attrs.d.match(/wedge\d/g)).toHaveLength(4);
        shade!.draw(group(2), undefined, new Map());
        expect(cells[0].group.classList.contains('ert-hover-neighbor')).toBe(true);
        shade!.clear();
        expect(cells[0].group.classList.contains('ert-hover-neighbor')).toBe(false);
        expect(cells[2].title.classList.contains('rt-selected')).toBe(false);
    });

    it('clears a collision at the leading edge, including across the seam, and restores the badge', () => {
        const { shade, group, cells } = wheel('narrative');
        const first = cells[2].badge;
        const resting = cells[0].badge;
        shade!.select(group(2), false);
        first.classList.add('ert-number-in-lens');
        const reserve = (angle: number) => shade!.reserveBadgeSpace(first as unknown as Element, angle, 700);
        reserve(2 * Math.PI - 0.01);
        expect(resting.classList.contains('ert-hover-hidden')).toBe(true);
        expect(first.classList.contains('ert-hover-hidden')).toBe(false);
        reserve(0.1);
        expect(resting.classList.contains('ert-hover-hidden')).toBe(false);
        reserve(0);
        shade!.clear();
        expect(resting.classList.contains('ert-hover-hidden')).toBe(false);
    });

    it('follows the lens on both rings and restores every layer on exit and re-entry', () => {
        const { shade, layers, cells, group, root, rail, label } = wheel();
        const [clip, base, dim] = layers[0].children as ReturnType<typeof node>[];
        const rim = root.children[0] as ReturnType<typeof node>;
        expect(layers[0].attrs['pointer-events']).toBe('none');
        expect(rim.attrs['pointer-events']).toBe('none');
        for (const index of [0, 3, 1]) {
            shade!.select(group(index), false);
            shade!.preview(index < 2 ? 'right' : 'left');
            shade!.draw(group(index), undefined, new Map());
            expect(base.attrs.d.match(/wedge\d/g)).toEqual(index < 2 ? ['wedge0', 'wedge1'] : ['wedge2', 'wedge3']);
            expect(dim.attrs.d).toBe(base.attrs.d);
            expect((clip.children[0] as ReturnType<typeof node>).attrs.x).toBe(index < 2 ? '0' : '-750');
            expect(rail.classList.contains('ert-hover-hidden')).toBe(true);
            expect(label.classList.contains('ert-hover-hidden')).toBe(true);
            expect(cells[3].badge.classList.contains('ert-preview-muted')).toBe(index < 2);
            cells[index].arc.setAttribute('d', 'expanded');
            shade!.draw(group(index), undefined, new Map());
            expect(base.attrs.d).toContain('expanded');
            cells[index].arc.setAttribute('d', 'wedge' + index);
            shade!.clear();
            for (const path of [base, dim, rim]) expect(path.attrs.d).toBeUndefined();
            expect(rail.classList.contains('ert-hover-hidden')).toBe(false);
            expect(label.classList.contains('ert-hover-hidden')).toBe(false);
            for (const { square, badge } of cells) {
                expect(square.classList.contains('rt-selected')).toBe(false);
                expect(badge.classList.contains('ert-hover-badge')).toBe(false);
                expect(badge.classList.contains('ert-preview-muted')).toBe(false);
            }
        }
        expect(layers).toHaveLength(1);
    });

    it('keeps the pin lit once, skipping covered paths and artificial hit areas', () => {
        const { shade, group, layers, cells } = wheel();
        const [, base, dim] = layers[0].children as ReturnType<typeof node>[];
        shade!.preview('pinned');
        shade!.select(group(0), true);
        shade!.draw(group(0), 'a', new Map());
        expect(base.attrs.d.match(/wedge\d/g)).toEqual(['wedge0', 'wedge1']);
        cells[2].arc.setAttribute('display', 'none');
        const anchors = new Map([[cells[0].arc, node({ d: 'paint' })]]) as unknown as Map<SVGPathElement, SVGPathElement>;
        shade!.draw(group(0), 'b', anchors);
        expect(base.attrs.d.match(/paint|wedge\d/g)).toEqual(['paint', 'wedge1', 'wedge3']);
        expect(dim.attrs.d).toBeUndefined();
        shade!.preview('left');
        expect(dim.attrs.d).toBe(base.attrs.d);
    });
});
