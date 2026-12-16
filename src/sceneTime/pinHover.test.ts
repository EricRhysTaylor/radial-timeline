import { describe, expect, it } from 'vitest';
import { projectPoint } from '../utils/worldMap';
import { drawPins } from './SceneWhenModal';

/**
 * Just enough of an SVG element for drawPins: it records what is drawn, in
 * drawing order, so a test can ask which drawn shape is on top at a point,
 * as the pointer would.
 */
class FakeSvgEl {
    readonly children: FakeSvgEl[] = [];
    readonly attrs: Record<string, string> = {};
    readonly dataset: Record<string, string> = {};
    readonly listeners: Record<string, Array<() => void>> = {};
    classes = new Set<string>();
    textContent = '';
    parent: FakeSvgEl | null = null;
    constructor(readonly tag: string, readonly width = 0) {}
    get parentElement(): FakeSvgEl | null { return this.parent; }
    get isConnected(): boolean { return false; }
    getBoundingClientRect(): { width: number } { return { width: this.width }; }
    getComputedTextLength(): number { return 0; }
    getBBox(): { x: number; y: number; width: number; height: number } { return { x: 0, y: 0, width: 0, height: 0 }; }
    setCssProps(): void {}
    createSvg(tag: string, options: { cls?: string | string[]; attr?: Record<string, string> } = {}): FakeSvgEl {
        const el = new FakeSvgEl(tag);
        for (const cls of [options.cls ?? []].flat()) el.classes.add(cls);
        Object.assign(el.attrs, options.attr ?? {});
        el.parent = this;
        this.children.push(el);
        return el;
    }
    setAttrs(attrs: Record<string, string>): void { Object.assign(this.attrs, attrs); }
    setAttr(name: string, value: string): void { this.attrs[name] = value; }
    setAttribute(name: string, value: string): void {
        if (name === 'class') this.classes = new Set(value.split(' '));
        else this.attrs[name] = value;
    }
    addClass(...classes: string[]): void { for (const cls of classes) this.classes.add(cls); }
    empty(): void { this.children.length = 0; }
    remove(): void {
        const siblings = this.parent?.children;
        if (siblings) siblings.splice(siblings.indexOf(this), 1);
    }
    addEventListener(type: string, listener: () => void): void { (this.listeners[type] ??= []).push(listener); }
    /** Every shape below this one, in drawing order: the last is drawn on top. */
    *drawn(): Generator<FakeSvgEl> {
        for (const child of this.children) {
            yield child;
            yield* child.drawn();
        }
    }
    /** The hover text the pointer gets here: this shape's own title, or its group's. */
    get title(): string | undefined {
        for (let el: FakeSvgEl | null = this; el; el = el.parent) {
            const title = el.children.find(child => child.tag === 'title');
            if (title) return title.textContent;
        }
        return undefined;
    }
}

const places = [
    { name: 'London', lon: -0.13, lat: 51.5, clock: '10:45 PM Tue' },
    { name: 'Brussels', lon: 4.35, lat: 50.85, clock: '11:45 PM Tue' },
    { name: 'Chicago', lon: -87.63, lat: 41.88, clock: '4:45 PM Tue' },
];

/** The map as drawn at a width in pixels: 538 is the usual window, 270 a phone. */
function drawMap(widthPx: number): { svg: FakeSvgEl; items: Array<{ x: number; y: number; name: string; clock: string }> } {
    const host = new FakeSvgEl('div');
    const svg = new FakeSvgEl('svg', widthPx);
    svg.parent = host;
    const items = places.map(place => {
        const [x, y] = projectPoint(place.lon, place.lat);
        return { x, y, name: place.name, clock: place.clock, cls: ['is-away'], large: false };
    });
    // SAFE: the fake stands in for the few SVGSVGElement members drawPins uses.
    drawPins(svg as unknown as SVGSVGElement, items);
    return { svg, items };
}

/** The circle the pointer lands on at a point: the topmost drawn circle that contains it. */
function circleAt(svg: FakeSvgEl, x: number, y: number): FakeSvgEl | undefined {
    const under = [...svg.drawn()].filter(el => el.tag === 'circle'
        && Math.hypot(Number(el.attrs.cx) - x, Number(el.attrs.cy) - y) <= Number(el.attrs.r));
    return under[under.length - 1];
}

describe('Scene time map: hovering a pin', () => {
    // London and Brussels sit about 10 map units apart.
    for (const width of [538, 270]) {
        it(`gives the nearest pin's clock, never a neighbour's (${width} px)`, () => {
            const { svg, items } = drawMap(width);
            const [london, brussels] = items;
            expect(circleAt(svg, london.x, london.y)?.title).toBe('London · 10:45 PM Tue');
            // A little way from London towards Brussels is still London.
            const towards = (t: number): [number, number] => [london.x + (brussels.x - london.x) * t, london.y + (brussels.y - london.y) * t];
            expect(circleAt(svg, ...towards(0.4))?.title).toBe('London · 10:45 PM Tue');
            expect(circleAt(svg, ...towards(0.6))?.title).toBe('Brussels · 11:45 PM Tue');
            expect(circleAt(svg, brussels.x, brussels.y)?.title).toBe('Brussels · 11:45 PM Tue');
            for (const item of items) expect(circleAt(svg, item.x, item.y)?.title).toBe(`${item.name} · ${item.clock}`);
        });
    }

    it('shows the tapped pin\'s name and clock on the map, and hides them on a second tap', () => {
        const { svg, items } = drawMap(270);
        const london = items[0];
        const tap = (): void => {
            for (let el: FakeSvgEl | null = circleAt(svg, london.x, london.y) ?? null; el; el = el.parent) {
                for (const listener of el.listeners.click ?? []) listener();
            }
        };
        const card = (): string[] => [...svg.drawn()]
            .filter(el => el.tag === 'text' && el.parent?.classes.has('ert-scene-when__callout'))
            .map(el => el.textContent);
        tap();
        expect(card()).toEqual(['London', '10:45 PM Tue']);
        tap();
        expect(card()).toEqual([]);
    });
});
