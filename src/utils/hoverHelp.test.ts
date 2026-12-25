import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoverContentFor, listenForHoverHelp, startHoverHelp, stopHoverHelp, stopHoverHelpForDocument, HOVER_HINT_MAX_CHARS } from './hoverHelp';
import { setTooltip } from './domTooltip';
import { addTooltipData } from './tooltip';

describe('the size of hover help', () => {
    it('draws a sentence or two as a hint', () => {
        const text = "Show every scene's time on the book's Setting time zone, set in Book setup. Scenes stay in the order they happen.";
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
    /** Whether the browser would draw a focus ring on this element: after Tab, and on any text field. */
    focusVisible = false;
    matches(selector: string) {
        if (selector === ':focus-visible') return this.focusVisible;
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
        if (this.parentElement !== this.ownerDocument.body || !this.classes.has('ert-tooltip')) {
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
    /** The events the component hears on their way down to a control, before the control can stop them. */
    captured = new Set<string>();
    win = { createSpan: () => new FakeEl(this) };
    addEventListener(name: string, handler: Handler, options?: AddEventListenerOptions) {
        this.handlers.set(name, handler);
        if (options?.capture) this.captured.add(name);
    }
    removeEventListener(name: string, handler: Handler) { if (this.handlers.get(name) === handler) this.handlers.delete(name); }
    createElementNS(ns: string) { const el = new FakeEl(this); el.namespaceURI = ns; return el; }
    fire(name: string, event: object = {}) { this.handlers.get(name)?.(event as Event); }
    get tip() { return this.body.children.find(child => child.classes.has('ert-tooltip')) ?? null; }
    get shownText() {
        const tip = this.tip;
        if (!tip?.classes.has('ert-tooltip--visible')) return null;
        return tip.children.length ? tip.children.map(child => child.textContent).join(' | ') : tip.textContent;
    }
}

let doc: FakeDoc;
const over = (el: FakeEl, x = 0, y = 0, buttons = 0) => el.ownerDocument.fire('mouseover', { target: el, clientX: x, clientY: y, buttons });
/** The pointer leaves the window: no other element hears it go. */
const leaveWindow = (el: FakeEl) => el.ownerDocument.fire('mouseout', { target: el, relatedTarget: null });
const drop = (el: FakeEl, x = 0, y = 0) => el.ownerDocument.fire('drop', { target: el, clientX: x, clientY: y });
const dragEnd = (el: FakeEl, x = 0, y = 0) => el.ownerDocument.fire('dragend', { target: el, clientX: x, clientY: y });
/** A press on a control. A control may stop the mouse events that follow, so the page hears only this. */
const press = (el: FakeEl, x = 0, y = 0, pointerType = 'mouse') => el.ownerDocument.fire('pointerdown', { target: el, clientX: x, clientY: y, pointerType });
const lift = (el: FakeEl, x = 0, y = 0, pointerType = 'mouse') => el.ownerDocument.fire('pointerup', { target: el, clientX: x, clientY: y, pointerType });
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
    startHoverHelp();
});
afterEach(() => {
    stopHoverHelp();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('turning hover help on', () => {
    it('is the first thing the plugin does when it loads, unless it stops at a phone', () => {
        // Off, the writers start nothing. If this call went missing, no hover help would show anywhere.
        // Only the phone check may come first: a phone gets a message and no hover help.
        const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
        const phoneCheck = /\s*this\.onPhone = isPhoneScreen\(\);\n\s*if \(this\.onPhone\) \{\n\s*startOnPhone\(this\);\n\s*return;\n\s*\}\n/;
        expect(main).toMatch(new RegExp(`async onload\\(\\) \\{\\n${phoneCheck.source}(\\s*\\/\\/[^\\n]*\\n)*\\s*startHoverHelp\\(\\);`));
    });

    it('starts nothing until then', () => {
        stopHoverHelp();
        setTooltip(doc.body.add() as unknown as HTMLElement, 'Save the book');
        expect(doc.handlers.size).toBe(0);
    });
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
        expect(closed.handlers.size).toBe(12);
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

    it('does not start again when help is written after the plugin unloads', () => {
        // A view that finishes drawing after the plugin was turned off still writes its help.
        listenForHoverHelp(doc as unknown as Document);
        stopHoverHelp();
        const late = doc.body.add();
        setTooltip(late as unknown as HTMLElement, 'Save the book');
        const ring = doc.body.add(); ring.namespaceURI = SVG_NS;
        addTooltipData(ring as unknown as SVGElement, 'Scene 4: The Ball');
        expect(doc.handlers.size).toBe(0);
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
        over(el, 104, 60); vi.advanceTimersByTime(1000);
        press(el, 104, 60);
        expect(doc.shownText).toBeNull();
        over(icon, 110, 60); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
        over(elsewhere, 300, 60); over(el, 118, 60); vi.advanceTimersByTime(999);
        expect(doc.shownText).toBeNull();
        vi.advanceTimersByTime(1);
        expect(doc.shownText).toBe('Save the book');
    });

    it('closes on a press on a control that stops the mouse events', () => {
        // The Gossamer panel and the book cards in Settings stop mousedown before it reaches the page,
        // so the page never hears it. The press is heard on its way down, before the control can stop it.
        const el = control('Momentum');
        over(el, 104, 60); vi.advanceTimersByTime(1000);
        press(el, 104, 60);
        expect(doc.shownText).toBeNull();
        expect(doc.captured.has('pointerdown')).toBe(true);
        expect(doc.handlers.has('mousedown')).toBe(false);
    });

    it('does not open when the press comes during the wait', () => {
        const el = control('Momentum');
        over(el, 104, 60); vi.advanceTimersByTime(600);
        press(el, 104, 60);
        vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it('stays closed when its control is redrawn under a pointer that has not moved', () => {
        // A click that redraws the view puts a new mark under the pointer, and the browser reports the pointer over it.
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        press(scene, 300, 200);
        scene.isConnected = false;
        const redrawn = mark('Scene 4: The Ball');
        over(redrawn, 300, 200);
        expect(doc.shownText).toBeNull();
        // The pointer moves on: help opens as usual.
        over(mark('Scene 5: The Letter'), 340, 200);
        expect(doc.shownText).toBe('Scene 5: The Letter');
    });

    it('opens again after a click once the pointer has left the window and come back', () => {
        // Leaving the window is a mouseout to nothing; no other element hears the pointer go.
        const el = control('Save the book');
        over(el, 104, 60); vi.advanceTimersByTime(1000);
        press(el, 104, 60);
        doc.fire('mouseout', { target: el, relatedTarget: null });
        over(el, 118, 60); vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('Save the book');
    });

    it('ignores the mouse events a tap makes', () => {
        // A finger that slid a little: the mouse events arrive after it lifts, where it lifted.
        const el = control('Save the book');
        press(el, 104, 60, 'touch'); vi.advanceTimersByTime(700);
        lift(el, 109, 63, 'touch');
        over(el, 109, 63); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
        // A mouse on the same control later is a pointer again.
        doc.fire('mouseout', { target: el, relatedTarget: null });
        over(el, 112, 60); vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('Save the book');
    });

    it('shows the new text when help changes while it is open', () => {
        // The Gossamer cache note adds the last run's cost while the pointer rests on it.
        const pill = doc.body.add(); pill.rect = { left: 100, top: 50, width: 60, height: 20 };
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready for the next run.');
        over(pill, 104, 60); vi.advanceTimersByTime(1000);
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready for the next run. (Last run: $0.02)');
        expect(doc.shownText).toBe('Anthropic keeps this book ready for the next run. (Last run: $0.02)');
    });

    it('shows the new text on a mark drawn in a view', () => {
        const ring = doc.body.add(); ring.namespaceURI = SVG_NS; ring.rect = { left: 100, top: 50, width: 20, height: 20 };
        addTooltipData(ring as unknown as SVGElement, 'Scene 4: The Ball');
        over(ring, 104, 60);
        addTooltipData(ring as unknown as SVGElement, 'Scene 4: The Ball (moved)');
        expect(doc.shownText).toBe('Scene 4: The Ball (moved)');
    });

    it('leaves open help alone when the same text is written again', () => {
        const pill = doc.body.add(); pill.rect = { left: 100, top: 50, width: 60, height: 20 };
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready.');
        over(pill, 104, 60); vi.advanceTimersByTime(1000);
        const measured = doc.layouts;
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready.');
        expect(doc.shownText).toBe('Anthropic keeps this book ready.');
        expect(doc.layouts).toBe(measured);
    });

    it('closes at once when its help is taken away', () => {
        const pill = doc.body.add(); pill.rect = { left: 100, top: 50, width: 60, height: 20 };
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready.');
        over(pill, 104, 60); vi.advanceTimersByTime(1000);
        setTooltip(pill as unknown as HTMLElement, '');
        expect(doc.shownText).toBeNull();

        const ring = doc.body.add(); ring.namespaceURI = SVG_NS; ring.rect = { left: 200, top: 50, width: 20, height: 20 };
        addTooltipData(ring as unknown as SVGElement, 'Scene 4: The Ball');
        over(ring, 204, 60);
        expect(doc.shownText).toBe('Scene 4: The Ball');
        addTooltipData(ring as unknown as SVGElement, '');
        expect(doc.shownText).toBeNull();
    });

    it('does not open help whose text changed while it was still waiting', () => {
        const pill = doc.body.add(); pill.rect = { left: 100, top: 50, width: 60, height: 20 };
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready.');
        over(pill, 104, 60); vi.advanceTimersByTime(400);
        setTooltip(pill as unknown as HTMLElement, 'Google keeps this book ready.');
        expect(doc.shownText).toBeNull();
        vi.advanceTimersByTime(600);
        expect(doc.shownText).toBe('Google keeps this book ready.');
    });

    it("gives a control its own description back after its help changed while open", () => {
        const pill = doc.body.add(); pill.rect = { left: 100, top: 50, width: 60, height: 20 };
        pill.setAttribute('aria-describedby', 'cache-note');
        setTooltip(pill as unknown as HTMLElement, 'Anthropic keeps this book ready.');
        over(pill, 104, 60); vi.advanceTimersByTime(1000);
        setTooltip(pill as unknown as HTMLElement, 'Google keeps this book ready.');
        expect(pill.getAttribute('aria-describedby')).toBe('cache-note rt-hover-help-tooltip');
        press(pill, 104, 60);
        expect(pill.getAttribute('aria-describedby')).toBe('cache-note');
    });

    it('closes on a key press and when the page scrolls', () => {
        const el = mark('Scene 4');
        over(el, 104, 60); doc.fire('keydown', { key: 'a' });
        expect(doc.shownText).toBeNull();
        over(doc.body.add(), 300, 60); over(el, 118, 60);
        expect(doc.shownText).toBe('Scene 4');
        doc.fire('scroll');
        expect(doc.shownText).toBeNull();
    });

    it('stays closed when a key redraws the view under a pointer that has not moved', () => {
        // 1 to 4 change the timeline's mode. The view stops some keys, so the key is heard on its way down.
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        doc.fire('mousemove', { clientX: 306, clientY: 204 });
        doc.fire('keydown', { key: '2' });
        scene.isConnected = false;
        over(mark('Scene 4: The Ball'), 306, 204);
        expect(doc.shownText).toBeNull();
        over(mark('Scene 5: The Letter'), 340, 200);
        expect(doc.shownText).toBe('Scene 5: The Letter');
        expect(doc.captured.has('keydown')).toBe(true);
    });

    it('stays closed when the hand slipped between the press and the lift', () => {
        // The click acts on the lift. What it redraws appears where the pointer is then.
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        press(scene, 300, 200); lift(scene, 303, 202);
        scene.isConnected = false;
        over(mark('Scene 4: The Ball'), 303, 202);
        expect(doc.shownText).toBeNull();
    });

    it('stays closed when the click itself scrolls the page', () => {
        // A click that redraws a page of Settings scrolls it too. The scroll is not the author pointing.
        const first = control('The first book');
        over(first, 104, 60); press(first, 104, 60); lift(first, 104, 60);
        first.isConnected = false;
        doc.fire('scroll');
        over(control('The first book'), 104, 60); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it("opens for what the author's own scroll brings under a resting pointer after a click", () => {
        // The wheel and the trackpad send a wheel event. A scroll that a click causes sends none.
        const first = control('The first book'); const second = control('The second book');
        over(first, 104, 60); press(first, 104, 60); lift(first, 104, 60);
        doc.fire('wheel'); doc.fire('scroll');
        over(second, 104, 60); vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('The second book');
        expect(doc.captured.has('wheel')).toBe(true);
    });

    it('lets help open again on the pressed mark once the pointer has slid off it with the button held', () => {
        const scene = mark('Scene 4: The Ball'); const next = mark('Scene 5: The Letter');
        over(scene, 300, 200);
        press(scene, 300, 200);
        over(next, 320, 200, 1);
        lift(next, 320, 200);
        over(scene, 302, 200);
        expect(doc.shownText).toBe('Scene 4: The Ball');
    });

    it('opens no help while a mouse button is held', () => {
        // A scene dragged across the timeline passes over other scenes and marks.
        const scene = mark('Scene 4: The Ball');
        press(scene, 300, 200);
        over(mark('Scene 5: The Letter'), 340, 200, 1);
        expect(doc.shownText).toBeNull();
    });

    it('stays closed when a control is drawn again while the button is still held and the hand slips', () => {
        // Some controls act on the press. The new control reports the pointer before the button lifts.
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        press(scene, 300, 200);
        scene.isConnected = false;
        const redrawn = mark('Scene 4: The Ball');
        over(redrawn, 303, 202, 1);
        lift(redrawn, 303, 202);
        over(redrawn.add(), 303, 202);
        expect(doc.shownText).toBeNull();
    });

    it('stays closed on a control the pointer was slid onto with the button held, until it leaves and comes back', () => {
        const first = control('Save the book'); const second = control('Open settings', { left: 200, top: 50, width: 20, height: 20 });
        press(first, 104, 60);
        over(second, 204, 60, 1);
        lift(second, 204, 60);
        vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
        leaveWindow(second);
        over(second, 210, 60); vi.advanceTimersByTime(1000);
        expect(doc.shownText).toBe('Open settings');
    });

    it('stays closed on the row drawn under the pointer where a dragged row was dropped', () => {
        // A dragged row sends no lift. The list is drawn again, with another row's grip under the pointer.
        const grip = control('Drag to reorder');
        over(grip, 104, 60); press(grip, 104, 60);
        drop(doc.body, 104, 140);
        grip.isConnected = false;
        over(control('Drag to reorder', { left: 100, top: 130, width: 20, height: 20 }), 104, 140); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
        expect(doc.captured.has('drop')).toBe(true);
    });

    it("keeps the drop's place when the drag's end reports another", () => {
        // Not every system gives a drag's end a true place.
        const grip = control('Drag to reorder');
        over(grip, 104, 60); press(grip, 104, 60);
        drop(doc.body, 104, 140); dragEnd(grip, 0, 0);
        over(control('Drag to reorder', { left: 100, top: 130, width: 20, height: 20 }), 104, 140); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it('stays closed where a drag ended with no drop', () => {
        // Let go over nothing, or Escape: the row goes back, and the list may be drawn again.
        const grip = control('Drag to reorder');
        over(grip, 104, 60); press(grip, 104, 60);
        dragEnd(grip, 220, 90);
        over(control('Remove this row', { left: 210, top: 80, width: 20, height: 20 }), 220, 90); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
        expect(doc.captured.has('dragend')).toBe(true);
    });

    it('uses the place of an earlier drop no longer once the author presses again', () => {
        const grip = control('Drag to reorder');
        press(grip, 104, 60); drop(doc.body, 104, 140);
        // A second drag, ended with no drop: its end is the place to keep.
        press(grip, 104, 60); dragEnd(grip, 220, 90);
        over(control('Remove this row', { left: 210, top: 80, width: 20, height: 20 }), 220, 90); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it("uses the lift as the pointer's place when a key comes next", () => {
        // A control that takes the press for itself gets no mouse moves until the lift.
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        press(scene, 300, 200); lift(scene, 320, 210);
        doc.fire('keydown', { key: '2' });
        scene.isConnected = false;
        over(mark('Scene 4: The Ball'), 320, 210);
        expect(doc.shownText).toBeNull();
    });

    it("uses the press as the pointer's place when a key comes before the lift", () => {
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        press(scene, 306, 204);
        doc.fire('keydown', { key: '2' });
        scene.isConnected = false;
        over(mark('Scene 4: The Ball'), 306, 204);
        expect(doc.shownText).toBeNull();
    });

    it("uses a drop as the pointer's place when a key comes next", () => {
        const grip = control('Drag to reorder');
        over(grip, 104, 60); press(grip, 104, 60);
        drop(doc.body, 104, 140);
        doc.fire('keydown', { key: 'Escape' });
        over(control('Drag to reorder', { left: 100, top: 130, width: 20, height: 20 }), 104, 140); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it("uses a drag's end as the pointer's place when a key comes next", () => {
        const grip = control('Drag to reorder');
        over(grip, 104, 60); press(grip, 104, 60);
        dragEnd(grip, 220, 90);
        doc.fire('keydown', { key: 'Escape' });
        over(control('Remove this row', { left: 210, top: 80, width: 20, height: 20 }), 220, 90); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it("forgets the pointer's place once the pointer has left the window", () => {
        const scene = mark('Scene 4: The Ball');
        over(scene, 300, 200);
        leaveWindow(scene); vi.advanceTimersByTime(150);
        doc.fire('keydown', { key: 'a' });
        over(scene, 300, 200);
        expect(doc.shownText).toBe('Scene 4: The Ball');
    });

    it('hears the pointer move in a view that stops the move', () => {
        expect(doc.captured.has('mousemove')).toBe(true);
    });

    it('forgets the last press when the plugin unloads', () => {
        const el = mark('Scene 4');
        over(el, 104, 60); press(el, 104, 60);
        stopHoverHelp(); startHoverHelp(); listenForHoverHelp(doc as unknown as Document);
        over(mark('Scene 5'), 104, 60);
        expect(doc.shownText).toBe('Scene 5');
    });

    it('forgets a drop when the plugin unloads', () => {
        const grip = control('Drag to reorder');
        press(grip, 104, 60); drop(doc.body, 104, 140);
        stopHoverHelp(); startHoverHelp(); listenForHoverHelp(doc as unknown as Document);
        dragEnd(grip, 220, 90);
        over(control('Remove this row', { left: 210, top: 80, width: 20, height: 20 }), 220, 90); vi.advanceTimersByTime(3000);
        expect(doc.shownText).toBeNull();
    });

    it('opens at once on a control reached with the keyboard', () => {
        const el = control('Save the book'); el.focusVisible = true;
        doc.fire('keydown', { key: 'Tab' });
        doc.fire('focusin', { target: el });
        expect(doc.shownText).toBe('Save the book');
    });

    it('does not open when a click puts the cursor in a text field', () => {
        // The browser counts a text field as keyboard-focused however it was focused.
        const field = control('Where this book mostly happens.'); field.focusVisible = true;
        over(field, 104, 60);
        press(field, 104, 60);
        doc.fire('focusin', { target: field });
        vi.advanceTimersByTime(3000);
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
        expect(doc.tip!.getAttribute('data-ert-side')).toBe('bottom');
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
        expect(doc.tip!.classes.has('ert-tooltip--card')).toBe(true);
        expect(doc.tip!.children.map(child => child.className)).toEqual(['ert-tooltip__name', 'ert-tooltip__body']);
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
        expect(tip.getAttribute('data-ert-side')).toBe('bottom');
        expect(tip.style.props.get('--rt-tooltip-arrow')).toBe('100px');
    });

    it('moves above its control when there is no room below', () => {
        const el = mark('Scene 4'); el.rect = { left: 100, top: 570, width: 20, height: 20 };
        over(el);
        const tip = doc.tip!;
        expect(tip.style.top).toBe(`${570 - 8 - LINE_PX}px`);
        expect(tip.getAttribute('data-ert-side')).toBe('top');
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
        press(el);
        expect(el.getAttribute('aria-describedby')).toBeNull();
    });
});
