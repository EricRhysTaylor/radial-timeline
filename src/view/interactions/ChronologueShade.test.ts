import { describe, expect, it } from 'vitest';
import { ChronologueShade } from './ChronologueShade';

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
        getAttribute: (key: string) => attrs[key] ?? null,
        setAttribute: (key: string, value: string) => { attrs[key] = value; },
        removeAttribute: (key: string) => { delete attrs[key]; },
        appendChild<T>(child: T) { this.children.push(child); return child; }
    };
}

function wheel(mode = 'chronologue', density = 'overview', gaps = false) {
    const root = node();
    const rail = node(), label = node();
    const layers: ReturnType<typeof node>[] = [];
    const markers = { before: (layer: ReturnType<typeof node>) => layers.push(layer) };
    const cells = ['a', 'a', 'b', 'b'].map((path, i) => {
        const arc = { ...node({ d: 'wedge' + i }), id: 'arc' + i };
        const group = {
            ...node({ 'data-path': path, 'data-inner-r': '200', 'data-outer-r': '750' }),
            querySelector: (sel: string) => sel === '.rt-scene-path' ? arc : null
        };
        const badge = node({ 'data-ert-preview-side': i < 2 ? 'left' : 'right' });
        const square = { ...node({ 'data-scene-id': arc.id }), parentElement: badge };
        return { arc, group, badge, square };
    });
    const svg = {
        ...node({ 'data-mode': mode, 'data-ert-density': density }),
        ownerDocument: { win: { createSvg: (_tag: string, options: { attr: Record<string, string> }) => node(options.attr) } },
        querySelector: (sel: string) => sel === '#timeline-root' ? root : sel.includes('ert-reference-markers') ? markers :
            sel.includes('rt-void-cell') && gaps ? node() : null,
        querySelectorAll: (sel: string) => {
            if (sel === '.rt-scene-group[data-path]') return cells.map(c => c.group);
            if (sel.startsWith('.rt-number-square,') || sel.startsWith('.rt-number-square:not')) return cells.map(c => c.square);
            if (sel.includes('ert-density-rail')) return sel.includes('rt-subplot-ring-label-text') ? [rail, label] : [rail];
            return [];
        }
    } as unknown as SVGSVGElement; // SAFE: stub of a single mounted wheel
    const shade = ChronologueShade.create(svg);
    const group = (i: number) => cells[i].group as unknown as Element;
    return { layers, root, cells, shade, group, rail, label };
}

describe('Chronologue overview shading', () => {
    it('uses the regular shading for other layouts and incomplete rings', () => {
        expect(wheel('narrative').shade).toBeUndefined();
        expect(wheel('chronologue', 'compact').shade).toBeUndefined();
        expect(wheel('chronologue', 'overview', true).shade).toBeUndefined();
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
