import { describe, expect, it } from 'vitest';
import { addTooltipData } from '../../utils/tooltip';
import { refreshIndicator, refreshProgressLayers } from './ProgressDOMUpdater';

/** Minimal SVG surface for the live and freshly parsed indicator layers. */
class Mark {
    namespaceURI = 'http://www.w3.org/2000/svg';
    children: Mark[] = [];
    parentElement: Mark | null = null;
    id = '';
    textContent = '';
    classList = { remove: (token: string) => {
        if (this.attrs.class) this.attrs.class = this.attrs.class.split(' ').filter(name => name !== token).join(' ');
    } };
    ownerDocument = {
        createElementNS: (_ns: string, tag: string): Mark => new Mark(tag),
        importNode: (node: Mark): Mark => new Mark(node.localName, { ...node.attrs })
    };
    constructor(readonly localName: string, readonly attrs: Record<string, string> = {}) {}
    get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
    get parentNode() { return this.parentElement; }
    get nextElementSibling(): Mark | null {
        const siblings = this.parentNode?.children ?? [];
        return siblings[siblings.indexOf(this) + 1] ?? null;
    }
    getAttribute(key: string) { return this.attrs[key] ?? null; }
    setAttribute(key: string, value: string) { this.attrs[key] = value; }
    removeAttribute(key: string) { delete this.attrs[key]; }
    hasAttribute(key: string) { return key in this.attrs; }
    insertBefore(child: Mark, before: Mark | null) {
        child.parentElement = this;
        this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
        return child;
    }
    appendChild(child: Mark) { return this.insertBefore(child, null); }
    remove() {
        const siblings = this.parentElement?.children;
        if (siblings) siblings.splice(siblings.indexOf(this), 1);
        this.parentElement = null;
    }
    querySelector(selector: string) { return this.querySelectorAll(selector)[0]; }
    querySelectorAll(selector: string): Mark[] {
        const [tag, cls] = selector.split('.');
        return this.children.filter(n => selector.startsWith('#') ? n.id === selector.slice(1)
            : (!tag || tag === n.localName) && (!cls || n.attrs.class?.split(' ').includes(cls)));
    }
    svg() { return this as unknown as SVGSVGElement; } // SAFE: exposes only the DOM operations used here.
}

describe('incremental timeline indicators', () => {
    it('keeps the cell, count and accessible name while changing a count and scene list', () => {
        const cell = new Mark('g', { class: 'rt-grid-cell' });
        const count = cell.appendChild(new Mark('text'));
        count.textContent = '1';
        addTooltipData(cell.svg(), 'A');
        const desc = cell.children[1];
        const next = new Mark('g', { class: 'rt-tooltip-target rt-grid-cell', 'data-tooltip': 'A, B' });
        next.appendChild(new Mark('text')).textContent = '2';
        refreshIndicator(cell.svg(), next.svg());
        expect(cell.children[0]).toBe(count);
        expect(count.textContent).toBe('2');
        expect(cell.children[1]).toBe(desc);
        expect(desc.textContent).toBe('A, B');
        expect(cell.getAttribute('aria-labelledby')).toBe(desc.id);
        expect(cell.getAttribute('data-rt-tip')).toBe('A, B');
        expect(cell.hasAttribute('data-tooltip')).toBe(false);
    });

    it('updates an arrow in place and drops the previous stage color when reopened', () => {
        const live = new Mark('use', { href: '#icon-arrow-down', 'data-stage': 'press' });
        refreshIndicator(live.svg(), new Mark('use', { href: '#icon-arrow-right-dash' }).svg());
        expect(live.attrs).toEqual({ href: '#icon-arrow-right-dash' });
    });

    it('matches stage ticks by stage, adds and removes layers in paint order, and keeps the base', () => {
        const layer = new Mark('g');
        const base = layer.appendChild(new Mark('circle', { class: 'progress-ring-base' }));
        const tick = (stage: string) => new Mark('g', { class: 'rt-target-tick-group', 'data-stage': stage });
        const press = layer.appendChild(tick('Press'));
        const scenes = layer.appendChild(new Mark('g'));
        scenes.id = 'timeline-scene-layer';
        const foreground = layer.appendChild(new Mark('g', { class: 'ert-scene-foreground' }));
        const desired = new Mark('svg');
        desired.appendChild(new Mark('path', { class: 'progress-ring-base' }));
        desired.appendChild(new Mark('path', { class: 'progress-ring-fill', stroke: 'url(#linearColors1)' }));
        desired.appendChild(tick('Author'));
        desired.appendChild(tick('Press'));
        desired.appendChild(new Mark('g', { class: 'rt-estimate-tick-group' }));
        expect(refreshProgressLayers(layer.svg(), base.svg(), desired.svg())).toBe(true);
        expect(layer.children.map(n => n.attrs['data-stage'] || n.attrs.class || n.id)).toEqual([
            'progress-ring-base', 'progress-ring-base', 'progress-ring-fill', 'Author', 'Press',
            'timeline-scene-layer', 'rt-estimate-tick-group', 'ert-scene-foreground'
        ]);
        expect(layer.children[4]).toBe(press);
        const reduced = new Mark('svg');
        reduced.appendChild(tick('Press'));
        refreshProgressLayers(layer.svg(), base.svg(), reduced.svg());
        expect(layer.children).toEqual([base, press, scenes, foreground]);
        expect(refreshProgressLayers(layer.svg(), base.svg(), new Mark('parsererror').svg())).toBe(false);
        expect(layer.children[1]).toBe(press);
    });
});
