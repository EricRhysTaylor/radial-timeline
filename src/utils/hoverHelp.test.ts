import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoverContentFor, listenForHoverHelp, stopHoverHelp, stopHoverHelpForDocument, HOVER_HINT_MAX_CHARS } from './hoverHelp';
import { setTooltip } from './domTooltip';
import { addTooltipData } from './tooltip';

describe('the size of hover help', () => {
    it('draws a sentence or two as a hint', () => {
        const text = "Show every scene's time on the book's Home time zone, set in Book details. Scenes stay in the order they happen.";
        expect(text.length).toBeLessThanOrEqual(HOVER_HINT_MAX_CHARS);
        expect(hoverContentFor(text)).toEqual({ size: 'hint', name: null, body: text });
    });
    it('draws a paragraph as a card', () => {
        const text = 'Words '.repeat(25).trim();
        expect(text.length).toBeGreaterThan(HOVER_HINT_MAX_CHARS);
        expect(hoverContentFor(text).size).toBe('card');
    });
    it('puts a short first paragraph on top as the name', () => {
        expect(hoverContentFor('Activity\n\nMeasures how much happens.\n\nHigher is busier.')).toEqual({
            size: 'card', name: 'Activity', body: 'Measures how much happens.\n\nHigher is busier.',
        });
    });
    it('keeps a first paragraph that is a sentence as text, not a name', () => {
        expect(hoverContentFor('Saved.\n\nOpen it from the menu.')).toEqual({
            size: 'hint', name: null, body: 'Saved.\n\nOpen it from the menu.',
        });
    });
    it('draws a list as a card', () => {
        expect(hoverContentFor('Scenes: 4\n- Two drafted\n- Two planned').size).toBe('card');
    });
});

// --- A small page for the hover component: enough layout to check what it shows and where. ---

const SVG_NS = 'http://www.w3.org/2000/svg';
const LINE_PX = 17;
type Handler = (event: Event) => void;

class FakeEl {
    nodeType = 1;
    namespaceURI = 'http://www.w3.org/1999/xhtml';
    isConnected = true;
    parentElement: FakeEl | null = null;
    children: FakeEl[] = [];
    textContent = '';
    attributes = new Map<string, string>();
    classes = new Set<string>();
    rect = { left: 0, top: 0, width: 0, height: 0 };
    style = {
        left: '', top: '', props: new Map<string, string>(),
        setProperty(name: string, value: string) { this.props.set(name, value); },
        removeProperty(name: string) { if (name === 'left' || name === 'top') this[name] = ''; else this.props.delete(name); },
    };
    classList = {
        add: (name: string) => { this.classes.add(name); },
        remove: (name: string) => { this.classes.delete(name); },
        contains: (name: string) => this.classes.has(name),
        toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); },
    };
    constructor(readonly ownerDocument: FakeDoc) {}
    get childNodes() { return this.children; }
    get className() { return Array.from(this.classes).join(' '); }
    set className(value: string) { this.classes = new Set(value.split(' ').filter(Boolean)); }
    instanceOf() { return true; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    getAttribute(name: string) { return this.attributes.get(name) ?? null; }
    hasAttribute(name: string) { return this.attributes.has(name); }
    removeAttribute(name: string) { this.attributes.delete(name); }
    querySelectorAll() { return []; }
    add(child = new FakeEl(this.ownerDocument)) { child.parentElement = this; this.children.push(child); return child; }
    appendChild(child: FakeEl) { return this.add(child); }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); }
    contains(other: FakeEl | null) { for (let node = other; node; node = node.parentElement) if (node === this) return true; return false; }
    matches(selector: string) {
        return selector.split(',').some(part => {
            const found = /^(?:\.([\w-]+))?(?:\[([\w-]+)\])?$/.exec(part.trim());
            if (!found) throw new Error(`FakeEl cannot match ${part}`);
            return (!found[1] || this.classes.has(found[1])) && (!found[2] || this.hasAttribute(found[2]));
        });
    }
    closest(selector: string) { for (let node: FakeEl | null = this; node; node = node.parentElement) if (node.matches(selector)) return node; return null; }
    createDiv(options: { cls: string; text?: string }) {
        const child = this.add(); child.className = options.cls; child.textContent = options.text ?? ''; return child;
    }
    empty() { this.children = []; this.textContent = ''; }
    setText(text: string) { this.textContent = text; }
    getBoundingClientRect() {
        if (this.parentElement !== this.ownerDocument.body || !this.classes.has('rt-tooltip')) {
            return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height };
        }
        // The hover box: as wide as it is told to be, and as tall as its text then needs.
        this.ownerDocument.layouts += 1;
        const { textWidth, maxWidth } = this.ownerDocument;
        const asked = parseFloat(this.style.props.get('--rt-tooltip-width') ?? '');
        const width = Number.isNaN(asked) ? Math.min(textWidth, maxWidth) : asked;
        const height = Math.ceil(textWidth / width) * LINE_PX;
        const left = parseFloat(this.style.left) || 0; const top = parseFloat(this.style.top) || 0;
        return { left, top, width, height, right: left + width, bottom: top + height };
    }
}

class FakeDoc {
    defaultView: { innerWidth: number; innerHeight: number } | null = { innerWidth: 800, innerHeight: 600 };
    /** The width the text would take on one line, and the widest the box may be. */
    textWidth = 200;
    maxWidth = 300;
    /** How many times the hover box was measured: each one makes the browser lay the page out. */
    layouts = 0;
    body: FakeEl = new FakeEl(this);
    handlers = new Map<string, Handler>();
    win = { createSpan: () => new FakeEl(this) };
    addEventListener(name: string, handler: Handler) { this.handlers.set(name, handler); }
    removeEventListener(name: string, handler: Handler) { if (this.handlers.get(name) === handler) this.handlers.delete(name); }
    createElementNS(ns: string) { const el = new FakeEl(this); el.namespaceURI = ns; return el; }
    fire(name: string, event: object = {}) { this.handlers.get(name)?.(event as Event); }
    get tip() { return this.body.children.find(child => child.classes.has('rt-tooltip')) ?? null; }
    get shownText() {
        const tip = this.tip;
        if (!tip?.classes.has('rt-visible')) return null;
        return tip.children.length ? tip.children.map(child => child.textContent).join(' | ') : tip.textContent;
    }
}

let doc: FakeDoc;
const over = (el: FakeEl, x = 0, y = 0) => el.ownerDocument.fire('mouseover', { target: el, clientX: x, clientY: y });
const control = (text: string, rect = { left: 100, top: 50, width: 20, height: 20 }, inDoc = doc) => {
    const el = inDoc.body.add();
    el.setAttribute('data-rt-tip', text); el.setAttribute('aria-label', text); el.rect = rect;
    return el;
};
const mark = (text: string) => { const el = control(text); el.namespaceURI = SVG_NS; el.attributes.delete('aria-label'); return el; };

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('Element', FakeEl);
    doc = new FakeDoc();
});
afterEach(() => {
    stopHoverHelp();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('the windows hover help works in', () => {
    it('starts in a window when help is written for a control there', () => {
        // Settings can open in its own window, and Obsidian does not announce that window to plugins.
        const settingsWindow = new FakeDoc();
        const button = settingsWindow.body.add();
        setTooltip(button as unknown as HTMLElement, 'Remove this profile. Your files stay.');
        button.rect = { left: 100, top: 50, width: 20, height: 20 };
        over(button); vi.advanceTimersByTime(1000);
        expect(settingsWindow.shownText).toBe('Remove this profile. Your files stay.');
        expect(doc.handlers.size).toBe(0);
    });

    it('starts in a window when help is written for a mark drawn there', () => {
        const ring = doc.body.add(); ring.namespaceURI = SVG_NS;
        addTooltipData(ring as unknown as SVGElement, 'Scene 4: The Ball');
        over(ring);
        expect(doc.shownText).toBe('Scene 4: The Ball');
    });

    it('moves its box to the window the pointer is in', () => {
        const other = new FakeDoc();
        listenForHoverHelp(doc as unknown as Document); listenForHoverHelp(other as unknown as Document);
        over(mark('In the main window'));
        const there = control('In the other window', undefined, other); there.namespaceURI = SVG_NS;
        over(there);
        expect(other.shownText).toBe('In the other window');
        expect(doc.tip).toBeNull();
    });

    it('lets go of a window that has closed', () => {
        const closed = new FakeDoc();
        listenForHoverHelp(closed as unknown as Document);
        expect(closed.handlers.size).toBe(8);
        closed.defaultView = null;
        listenForHoverHelp(doc as unknown as Document);
        expect(closed.handlers.size).toBe(0);
    });

    it('stops everywhere when the plugin unloads', () => {
        listenForHoverHelp(doc as unknown as Document);
        over(mark('Scene 4'));
        stopHoverHelp();
        expect(doc.handlers.size).toBe(0);
        expect(doc.tip).toBeNull();
    });
});

describe('hovering', () => {
    beforeEach(() => listenForHoverHelp(doc as unknown as Document));

    it('waits before showing help for a control, then shows the next control at once', () => {
        const first = control('Save the book'); const second = control('Open settings');
        over(first);
        vi.advanceTimersByTime(999);
        expect(doc.shownText).toBeNull();
        vi.advanceTimersByTime(1);
        expect(doc.shownText).toBe('Save the book');
        over(second);
        expect(doc.shownText).toBe('Open settings');
    });

    it('shows the next control at once just after help closed, and waits again later', () => {
        const first = control('Save the book'); const second = control('Open settings'); const gap = doc.body.add();
        over(first); vi.advanceTimersByTime(1000);
        over(gap); vi.advanceTimersByTime(200);
        over(second);
        expect(doc.shownText).toBe('Open settings');
        over(gap); vi.advanceTimersByTime(400);
        over(first);
        expect(doc.shownText).toBeNull();
        vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('Save the book');
    });

    it('shows help for a mark drawn in a view at once', () => {
        over(mark('Scene 4: The Ball'));
        expect(doc.shownText).toBe('Scene 4: The Ball');
    });

    it('hides shortly after the pointer leaves, and not while it moves inside the control', () => {
        const el = control('Save the book'); const icon = el.add();
        over(el); vi.advanceTimersByTime(1000);
        doc.fire('mouseout', { target: el, relatedTarget: icon });
        vi.advanceTimersByTime(500);
        expect(doc.shownText).toBe('Save the book');
        doc.fire('mouseout', { target: icon, relatedTarget: null });
        vi.advanceTimersByTime(100);
        expect(doc.shownText).toBeNull();
    });

    it('closes on a click and stays closed until the pointer leaves the control', () => {
        const el = control('Save the book'); const icon = el.add(); const elsewhere = doc.body.add();
        over(el); vi.advanceTimersByTime(1000);
        doc.fire('mousedown');
        expect(doc.shownText).toBeNull();
        over(icon); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
        over(elsewhere); over(el); vi.advanceTimersByTime(999);
        expect(doc.shownText).toBeNull();
        vi.advanceTimersByTime(1);
        expect(doc.shownText).toBe('Save the book');
    });

    it('opens again after a click once the pointer has left the window and come back', () => {
        // Leaving the window is a mouseout to nothing; no other element hears the pointer go.
        const el = control('Save the book');
        over(el); vi.advanceTimersByTime(1000);
        doc.fire('mousedown');
        doc.fire('mouseout', { target: el, relatedTarget: null });
        over(el); vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('Save the book');
    });

    it('closes on a key press and when the page scrolls', () => {
        const el = mark('Scene 4');
        over(el); doc.fire('keydown', { key: 'a' });
        expect(doc.shownText).toBeNull();
        over(doc.body.add()); over(el); doc.fire('scroll');
        expect(doc.shownText).toBeNull();
    });

    it('stays open while Shift or another modifier is held', () => {
        // Shift changes what a drag does in the timeline; holding it is not typing.
        over(mark('Scene 4'));
        for (const key of ['Shift', 'Meta', 'Control', 'Alt']) doc.fire('keydown', { key });
        expect(doc.shownText).toBe('Scene 4');
    });

    it('closes when its control is removed from the page', () => {
        const el = control('Save the book');
        over(el); vi.advanceTimersByTime(1000);
        el.isConnected = false;
        doc.fire('mousemove', { clientX: 5, clientY: 5 });
        expect(doc.shownText).toBeNull();
    });

    it('closes when its control is removed while the pointer stays still', () => {
        // A view that redraws on its own (a run in progress, a file change) sends no mouse event.
        const el = mark('Scene 4');
        over(el);
        el.isConnected = false;
        vi.advanceTimersByTime(250);
        expect(doc.shownText).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('takes an unknown side as below', () => {
        const el = mark('Scene 4'); el.setAttribute('data-rt-tip-placement', 'centre');
        over(el);
        expect(doc.tip!.classes.has('rt-placement-bottom')).toBe(true);
        expect(doc.tip!.style.top).toBe('78px');
    });

    it('does not search for a width when the text did not wrap', () => {
        // 200px of text in a 300px box is one line: measure, check once, place.
        over(mark('Scene 4'));
        expect(doc.tip!.style.props.get('--rt-tooltip-width')).toBe('200px');
        expect(doc.layouts).toBeLessThanOrEqual(3);
    });

    it('leaves a label inside a control to Obsidian when the plugin did not write it', () => {
        const row = control('About this row'); const obsidianButton = row.add();
        obsidianButton.setAttribute('aria-label', 'More options');
        over(obsidianButton); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it('shows a name on top of a card', () => {
        over(mark('Activity\n\nMeasures how much happens in the scene.'));
        expect(doc.shownText).toBe('Activity | Measures how much happens in the scene.');
        expect(doc.tip!.classes.has('rt-tooltip--card')).toBe(true);
        expect(doc.tip!.children.map(child => child.className)).toEqual(['rt-tooltip__name', 'rt-tooltip__body']);
    });

    it('narrows the box to the least width that keeps its lines', () => {
        // 520px of text in a 300px box makes two lines. Two lines still fit at 260px, and no narrower.
        doc.textWidth = 520;
        over(mark('A hint that wraps onto a second line'));
        const width = parseFloat(doc.tip!.style.props.get('--rt-tooltip-width')!);
        expect(width).toBeGreaterThanOrEqual(260);
        expect(width).toBeLessThanOrEqual(261);
        expect(doc.tip!.getBoundingClientRect().height).toBe(2 * LINE_PX);
    });

    it('sits under its control, centred, with the arrow on the control', () => {
        over(mark('Scene 4'));
        const tip = doc.tip!;
        // The control is 100–120 across and 50–70 down; the box is 200 by 17.
        expect([tip.style.left, tip.style.top]).toEqual(['10px', '78px']);
        expect(tip.classes.has('rt-placement-bottom')).toBe(true);
        expect(tip.style.props.get('--rt-tooltip-arrow')).toBe('100px');
    });

    it('moves above its control when there is no room below', () => {
        const el = mark('Scene 4'); el.rect = { left: 100, top: 570, width: 20, height: 20 };
        over(el);
        const tip = doc.tip!;
        expect(tip.style.top).toBe(`${570 - 8 - LINE_PX}px`);
        expect(tip.classes.has('rt-placement-top')).toBe(true);
        expect(tip.classes.has('rt-placement-bottom')).toBe(false);
    });

    it('stays inside the window and keeps the arrow on the box', () => {
        const el = mark('Scene 4'); el.rect = { left: 0, top: 50, width: 20, height: 20 };
        over(el);
        const tip = doc.tip!;
        expect(tip.style.left).toBe('8px');
        expect(tip.style.props.get('--rt-tooltip-arrow')).toBe('12px');
    });

    it('follows the pointer on a mark that asks for it', () => {
        const el = mark('March'); el.setAttribute('data-rt-tip-anchor', 'cursor');
        over(el, 400, 300);
        expect([doc.tip!.style.left, doc.tip!.style.top]).toEqual(['300px', '308px']);
        doc.fire('mousemove', { clientX: 420, clientY: 310 });
        expect([doc.tip!.style.left, doc.tip!.style.top]).toEqual(['320px', '318px']);
    });

    it('hides hover help when its target becomes hidden (zero bounding box) before or after showing', () => {
        const el = control('Save the book');
        over(el);
        el.rect = { left: 0, top: 0, width: 0, height: 0 };
        vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBeNull();

        const visible = control('Open settings');
        over(visible);
        vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('Open settings');
        visible.rect = { left: 0, top: 0, width: 0, height: 0 };
        vi.advanceTimersByTime(250);
        expect(doc.shownText).toBeNull();
    });

    it('closes hover help and stops its watch timer when its popout window closes', () => {
        const popout = new FakeDoc();
        listenForHoverHelp(popout as unknown as Document);
        const el = control('In popout', undefined, popout);
        over(el);
        vi.advanceTimersByTime(1000);
        expect(popout.shownText).toBe('In popout');
        popout.defaultView = null;
        vi.advanceTimersByTime(250);
        expect(popout.shownText).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('cleans up listeners, tip, and timer immediately on stopHoverHelpForDocument', () => {
        const popout = new FakeDoc();
        listenForHoverHelp(popout as unknown as Document);
        const el = control('In popout', undefined, popout);
        over(el);
        vi.advanceTimersByTime(1000);
        expect(popout.shownText).toBe('In popout');
        stopHoverHelpForDocument(popout as unknown as Document);
        expect(popout.handlers.size).toBe(0);
        expect(popout.tip).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('wires role=tooltip and aria-describedby while hover help is shown', () => {
        const el = control('Save the book');
        over(el);
        vi.advanceTimersByTime(1000);
        expect(doc.tip?.getAttribute('role')).toBe('tooltip');
        expect(el.getAttribute('aria-describedby')).toBe('rt-hover-help-tooltip');
        doc.fire('mousedown');
        expect(el.getAttribute('aria-describedby')).toBeNull();
    });
});
