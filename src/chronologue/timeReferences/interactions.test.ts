import { describe, expect, it, vi } from 'vitest';

const shown: Element[] = [];
vi.mock('./editor', () => ({ openTimeReference: vi.fn() }));
vi.mock('./popover', async importOriginal => {
    const actual = await importOriginal<typeof import('./popover')>();
    class ReferencePopover {
        pinned = false;
        returningFocus = false;
        private anchor: Element | null = null;
        show(_content: unknown, anchor: Element, _center: unknown, _radius: unknown, choose?: unknown): void { shown.push(anchor); this.pinned = !!choose; this.anchor = anchor; }
        hide(): void { this.pinned = false; }
        openedFrom(marker: Element): boolean { return this.pinned && this.anchor === marker; }
        dismiss(): void {}
        contains(): boolean { return false; }
    }
    return { ...actual, ReferencePopover };
});

import { openTimeReference } from './editor';
import { setupTimeReferenceInteractions } from './interactions';
import { hoverTimeReference, pinTimeReference } from './selection';
import type { RadialTimelineView } from '../../view/TimeLineView';

class FakeNode {
    parent: FakeElement | null = null;
}
class FakeElement extends FakeNode {
    classList = { contains: (name: string) => this.classes.has(name), toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
    dataset: Record<string, string> = {};
    constructor(private readonly classes: Set<string>, private readonly attrs: Record<string, string> = {}) { super(); }
    instanceOf(type: typeof FakeNode): boolean { return this instanceof type; }
    getAttribute(name: string): string | null { return this.attrs[name] ?? null; }
    hasAttribute(name: string): boolean { return name in this.attrs; }
    querySelector(): null { return null; }
    getBoundingClientRect() { return { left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10 }; }
    contains(node: unknown): boolean {
        for (let at = node instanceof FakeNode ? node : null; at; at = at.parent) if (at === this) return true;
        return false;
    }
    closest(): FakeElement | null {
        for (let at: FakeElement | null = this; at; at = at.parent) if (at.classes.has('ert-time-reference')) return at;
        return null;
    }
    child(): FakeElement { const el = new FakeElement(new Set()); el.parent = this; return el; }
}

/** One marker holding the given references, on a timeline whose event handlers the test calls itself. */
function oneMarker(keys: string[]) {
    const marker = new FakeElement(new Set(['ert-time-reference']), { 'data-reference-keys': JSON.stringify(keys), 'data-directions': keys.map(() => 'back').join(' ') });
    const doc = {
        defaultView: { Node: FakeNode, Element: FakeElement, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} },
    };
    const svg = {
        ownerDocument: doc,
        classList: { toggle: () => {} },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
        querySelectorAll: (selector: string) => selector.startsWith('.ert-time-reference[data-reference-keys]') ? [marker] : [],
    };
    const handlers = new Map<EventTarget, Map<string, (event: Event) => void>>();
    const view = {
        sceneData: [],
        plugin: { settings: {} },
        renderScope: {
            register: () => {},
            registerDomEvent: (target: EventTarget, type: string, handler: (event: Event) => void) => {
                if (!handlers.has(target)) handlers.set(target, new Map());
                handlers.get(target)!.set(type, handler);
            },
        },
    } as unknown as RadialTimelineView;
    setupTimeReferenceInteractions(view, svg as unknown as SVGSVGElement);
    return { marker, on: (type: string) => handlers.get(svg as unknown as EventTarget)!.get(type)! };
}

describe('time reference marker hover', () => {
    it('opens the popover once on entering a marker, not again for each part the pointer crosses', () => {
        const key = JSON.stringify(['Book/01 Scene.md', 0, { Label: 'Ramsgate', When: '1811-07', Kind: 'recollection' }]);
        const { marker, on } = oneMarker([key]);
        const hit = marker.child(), label = marker.child();
        const outside = new FakeElement(new Set());
        const over = on('pointerover');
        const move = (target: FakeElement, relatedTarget: FakeElement) => over({ target, relatedTarget } as unknown as Event);

        move(hit, outside);
        expect(shown).toEqual([marker]);
        // Crossing from the hit area to the label and back stays inside the marker.
        move(label, hit);
        move(hit, label);
        expect(shown).toEqual([marker]);
        // Leaving and coming back opens it again.
        move(hit, outside);
        expect(shown).toEqual([marker, marker]);
    });
    it('shows a lone reference on a finger\'s first tap and opens it on the second; a mouse click opens it at once', () => {
        const key = JSON.stringify(['Book/01 Scene.md', 0, { Label: 'Ramsgate', When: '1811-07', Kind: 'recollection' }]);
        const { marker, on } = oneMarker([key]);
        const click = (pointerType: string) => on('click')({ target: marker, pointerType, timeStamp: 0, stopPropagation: () => {} } as unknown as Event);
        const opened = vi.mocked(openTimeReference);
        shown.length = 0; opened.mockClear();
        click('touch');
        expect(shown).toEqual([marker]);
        expect(opened).not.toHaveBeenCalled();
        click('touch');
        expect(opened).toHaveBeenCalledTimes(1);
        click('mouse');
        expect(opened).toHaveBeenCalledTimes(2);
        expect(shown).toEqual([marker]);
        // Opening a reference keeps it selected, for every test in this file.
        pinTimeReference(null);
        hoverTimeReference(null);
    });
    it('steps an unrelated scene\'s painted title back with its number square, and brings both back afterwards', () => {
        const key = JSON.stringify(['Book/01 Scene.md', 0, { Label: 'Ramsgate', When: '1811-07', Kind: 'recollection' }]);
        const scene = (id: string, path: string) => {
            const group = Object.assign(new FakeElement(new Set(['rt-scene-group']), { 'data-item-type': 'Scene', 'data-path': encodeURIComponent(path) }),
                { querySelector: () => ({ id }) });
            const parts = ['rt-number-square', 'rt-number-text', 'rt-scene-title-use'].map(cls => new FakeElement(new Set([cls]), { 'data-scene-id': id }));
            return { group, parts, all: [group, ...parts] };
        };
        const source = scene('scene-1', 'Book/01 Scene.md'), other = scene('scene-2', 'Book/02 Scene.md');
        const elements = [new FakeElement(new Set(['ert-time-reference']), { 'data-reference-keys': JSON.stringify([key]), 'data-directions': 'back' }), ...source.all, ...other.all];
        // Class and attribute names are all these selectors use.
        const matches = (el: FakeElement, part: string): boolean => Array.from(part.matchAll(/\.([\w-]+)/g), m => m[1]).every(cls => el.classList.contains(cls))
            && Array.from(part.matchAll(/\[([\w-]+)/g), m => m[1]).every(name => el.hasAttribute(name));
        const svg = {
            ownerDocument: { defaultView: { Node: FakeNode, Element: FakeElement, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} } },
            classList: { toggle: () => {} },
            querySelectorAll: (selector: string) => elements.filter(el => selector.split(',').some(part => matches(el, part))),
        };
        const cleanups: (() => void)[] = [];
        const view = { sceneData: [], plugin: { settings: {} }, renderScope: { register: (cleanup: () => void) => cleanups.push(cleanup), registerDomEvent: () => {} } };
        setupTimeReferenceInteractions(view as unknown as RadialTimelineView, svg as unknown as SVGSVGElement);
        const muted = (els: FakeElement[]) => els.map(el => el.classList.contains('ert-reference-other-scene'));
        hoverTimeReference({ path: 'Book/01 Scene.md', key });
        expect(muted(other.all)).toEqual([true, true, true, true]);
        expect(muted(source.all)).toEqual([false, false, false, false]);
        hoverTimeReference(null);
        expect(muted(other.all)).toEqual([false, false, false, false]);
        cleanups.forEach(cleanup => cleanup());
    });
});
