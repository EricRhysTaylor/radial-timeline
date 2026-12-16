import { describe, expect, it } from 'vitest';
import { projectPoint } from '../utils/worldMap';
import { drawPins, hidePinCards, watchPinCardTaps } from './SceneWhenModal';

type Listener = (event: { stopPropagation(): void }) => void;

/**
 * Just enough of an SVG element for drawPins: it records what is drawn, in
 * drawing order, so a test can ask which drawn shape is on top at a point,
 * as the pointer would, and send a click that bubbles up as a real one does.
 */
class FakeSvgEl {
    readonly children: FakeSvgEl[] = [];
    readonly attrs: Record<string, string> = {};
    readonly dataset: Record<string, string> = {};
    readonly listeners: Record<string, Listener[]> = {};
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
        return this.append(new FakeSvgEl(tag), options);
    }
    append(el: FakeSvgEl, options: { cls?: string | string[]; attr?: Record<string, string> } = {}): FakeSvgEl {
        for (const cls of [options.cls ?? []].flat()) el.classes.add(cls);
        Object.assign(el.attrs, options.attr ?? {});
        el.parent = this;
        this.children.push(el);
        return el;
    }
    setAttrs(attrs: Record<string, string>): void { Object.assign(this.attrs, attrs); }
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
    querySelectorAll(selector: string): FakeSvgEl[] {
        return [...this.drawn()].filter(el => el.classes.has(selector.replace(/^\./, '')));
    }
    addEventListener(type: string, listener: Listener, options?: { signal?: AbortSignal }): void {
        const list = (this.listeners[type] ??= []);
        list.push(listener);
        if (options?.signal) options.signal.onabort = () => { list.splice(list.indexOf(listener), 1); };
    }
    /** A click here, bubbling up through each parent until a listener stops it. */
    click(): void {
        let stopped = false;
        const event = { stopPropagation: () => { stopped = true; } };
        for (let el: FakeSvgEl | null = this; el && !stopped; el = el.parent) {
            for (const listener of [...(el.listeners.click ?? [])]) listener(event);
        }
    }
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

interface Place { name: string; lon: number; lat: number; clock: string }

const london: Place = { name: 'London', lon: -0.13, lat: 51.5, clock: '10:45 PM Tue' };
const brussels: Place = { name: 'Brussels', lon: 4.35, lat: 50.85, clock: '11:45 PM Tue' };
const chicago: Place = { name: 'Chicago', lon: -87.63, lat: 41.88, clock: '4:45 PM Tue' };

/**
 * Scene time's window as drawn: the map at a width in pixels (538 is the usual
 * window, 270 a phone) inside the window's content, which watches for taps.
 */
function drawMap(places: Place[], widthPx = 538): {
    content: FakeSvgEl; svg: FakeSvgEl; outside: FakeSvgEl; closeWindow: () => void;
    items: Array<{ x: number; y: number; name: string; clock: string }>;
} {
    const content = new FakeSvgEl('div');
    const outside = content.append(new FakeSvgEl('div'));
    const map = content.append(new FakeSvgEl('div'));
    const svg = map.append(new FakeSvgEl('svg', widthPx));
    const items = places.map(place => {
        const [x, y] = projectPoint(place.lon, place.lat);
        return { x, y, name: place.name, clock: place.clock, cls: ['is-away'], large: false };
    });
    // SAFE: the fakes stand in for the few DOM members drawPins and watchPinCardTaps use.
    drawPins(svg as unknown as SVGSVGElement, items);
    const listeners = new AbortController();
    watchPinCardTaps(content as unknown as HTMLElement, listeners.signal); // SAFE: as above.
    return { content, svg, outside, items, closeWindow: () => listeners.abort() };
}

/** The circle the pointer lands on at a point: the topmost drawn circle that contains it. */
function circleAt(svg: FakeSvgEl, x: number, y: number): FakeSvgEl | undefined {
    const under = [...svg.drawn()].filter(el => el.tag === 'circle'
        && Math.hypot(Number(el.attrs.cx) - x, Number(el.attrs.cy) - y) <= Number(el.attrs.r));
    return under[under.length - 1];
}

/** The text on the tapped-pin card, top to bottom. */
function card(svg: FakeSvgEl): string[] {
    return [...svg.drawn()].filter(el => el.tag === 'text' && el.parent?.classes.has('ert-scene-when__callout')).map(el => el.textContent);
}

function tap(svg: FakeSvgEl, at: { x: number; y: number }): void {
    const circle = circleAt(svg, at.x, at.y);
    expect(circle).toBeDefined();
    circle?.click();
}

describe('Scene time map: hovering a pin', () => {
    // London and Brussels sit about 10 map units apart.
    for (const width of [538, 270]) {
        it(`gives the nearest pin's clock, never a neighbour's (${width} px)`, () => {
            const { svg, items } = drawMap([london, brussels, chicago], width);
            const [l, b] = items;
            expect(circleAt(svg, l.x, l.y)?.title).toBe('London · 10:45 PM Tue');
            // A little way from London towards Brussels is still London.
            const towards = (t: number): [number, number] => [l.x + (b.x - l.x) * t, l.y + (b.y - l.y) * t];
            expect(circleAt(svg, ...towards(0.4))?.title).toBe('London · 10:45 PM Tue');
            expect(circleAt(svg, ...towards(0.6))?.title).toBe('Brussels · 11:45 PM Tue');
            expect(circleAt(svg, b.x, b.y)?.title).toBe('Brussels · 11:45 PM Tue');
            for (const item of items) expect(circleAt(svg, item.x, item.y)?.title).toBe(`${item.name} · ${item.clock}`);
        });
    }

    it('gives a single pin its full hover area', () => {
        const { svg, items: [pin] } = drawMap([chicago]);
        expect(circleAt(svg, pin.x, pin.y)?.title).toBe('Chicago · 4:45 PM Tue');
        expect(circleAt(svg, pin.x + 19, pin.y)?.title).toBe('Chicago · 4:45 PM Tue');
    });

    it('gives pins on the same point one hover area that names them all', () => {
        const base: Place = { name: 'Olympus Base', lon: 20, lat: 10, clock: '3:10 Sol 12' };
        const dome: Place = { name: 'Tharsis Dome', lon: 20, lat: 10, clock: '3:10 Sol 12' };
        const { svg, items: [pin] } = drawMap([base, dome, chicago]);
        const area = circleAt(svg, pin.x, pin.y);
        expect(Number(area?.attrs.r)).toBeGreaterThan(10);
        expect(area?.title).toBe('Olympus Base · 3:10 Sol 12\nTharsis Dome · 3:10 Sol 12');
        tap(svg, pin);
        expect(card(svg)).toEqual(['Olympus Base', '3:10 Sol 12', 'Tharsis Dome', '3:10 Sol 12']);
    });
});

describe('Scene time map: tapping a pin', () => {
    it('shows its name and clock until the same pin is tapped again', () => {
        const { svg, items: [pin] } = drawMap([london, brussels, chicago], 270);
        tap(svg, pin);
        expect(card(svg)).toEqual(['London', '10:45 PM Tue']);
        tap(svg, pin);
        expect(card(svg)).toEqual([]);
    });

    it('moves the card to another pin when that one is tapped', () => {
        const { svg, items: [first, second] } = drawMap([london, brussels, chicago]);
        tap(svg, first);
        tap(svg, second);
        expect(card(svg)).toEqual(['Brussels', '11:45 PM Tue']);
    });

    it('hides the card on a tap elsewhere in the window', () => {
        const { svg, outside, items: [pin] } = drawMap([london, brussels, chicago]);
        tap(svg, pin);
        outside.click();
        expect(card(svg)).toEqual([]);
        // A tap on the map away from every pin hides it too.
        tap(svg, pin);
        svg.click();
        expect(card(svg)).toEqual([]);
    });

    it('hides the card on Escape, and lets Escape close the window when no card shows', () => {
        // Scene time's Escape handler hides a card when hidePinCards finds one, and otherwise closes the window.
        const { content, svg, items: [pin] } = drawMap([london, brussels, chicago]);
        tap(svg, pin);
        expect(hidePinCards(content as unknown as Element)).toBe(true); // SAFE: fake element, as above.
        expect(card(svg)).toEqual([]);
        expect(hidePinCards(content as unknown as Element)).toBe(false); // SAFE: fake element, as above.
    });

    it('stops watching for taps when the window closes', () => {
        const { svg, outside, items: [pin], closeWindow } = drawMap([london, brussels, chicago]);
        tap(svg, pin);
        closeWindow();
        outside.click();
        expect(card(svg)).toEqual(['London', '10:45 PM Tue']);
    });
});
