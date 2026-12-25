import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dimsAlongSceneBorders, markChronologueSides, markPreviewSides, markSceneBorderHover, sharesNarrativeHover, tracesHoveredScene } from './previewSides';

type Matrix = { a: number; c: number; e: number };

/** A drawn mark: what it matches, its attributes, and its box around the wheel's centre. */
class Mark {
    readonly properties = new Map<string, string>();
    readonly style = { setProperty: (name: string, value: string) => this.properties.set(name, value) };
    readonly attrs = new Map<string, string>();
    readonly children: Mark[] = [];
    readonly classes = new Set<string>();
    id = '';
    transform?: { baseVal: { consolidate(): { matrix: Matrix } | null } };
    constructor(readonly matches: string[] = [], attrs: Record<string, string> = {},
        readonly box = { x: 0, y: 0, width: 0, height: 0 }, readonly inner: Record<string, Mark> = {}) {
        for (const [key, value] of Object.entries(attrs)) this.attrs.set(key, value);
    }
    get classList() { return { add: (name: string) => this.classes.add(name) }; }
    get ownerDocument() { return { createElementNS: (_ns: string, tag: string) => new Mark([tag]) }; }
    getAttribute(key: string) { return this.attrs.get(key) ?? null; } // SAFE: the DOM answers null for a missing attribute
    setAttribute(key: string, value: string) { this.attrs.set(key, value); }
    getBBox() { return this.box; }
    closest(selector: string) { return this.inner[selector] ?? null; } // SAFE: the DOM answers null when nothing matches
    querySelector(selector: string) {
        if (selector === ':scope > .ert-preview-face-masks') return this.children.find(child => child.classes.has('ert-preview-face-masks')) ?? null; // SAFE: none yet
        return this.inner[selector] ?? null; // SAFE: the DOM answers null when nothing matches
    }
    get firstChild() { return this.children[0] ?? null; } // SAFE: an empty layer has no first child
    insertBefore(child: Mark, before: Mark | null) {
        this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
        return child;
    }
    appendChild(child: Mark) { this.children.push(child); return child; }
}

function wheel(marks: Mark[], layer = new Mark(['#timeline-root'])) {
    const all = [...marks, layer];
    const style = new Map<string, string>();
    return {
        layer,
        style,
        svg: {
            querySelectorAll: (selector: string) => all.filter(mark => selector.split(', ').some(one => mark.matches.includes(one))),
            querySelector: (selector: string) => all.find(mark => mark.matches.includes(selector)) ?? null, // SAFE: the DOM answers null when nothing matches
            ownerDocument: layer.ownerDocument,
            style: { setProperty: (key: string, value: string) => style.set(key, value) },
        } as unknown as SVGSVGElement,
    };
}

const box = (x: number, width: number) => ({ x, y: -50, width, height: 100 });

describe('Chronologue hover face', () => {
    it('dims each scene title drawn above the subplot headlines with its own scene', () => {
        // Angles from 12 o'clock's right: 0–1 lies right of the centre line, 2–3 left of it.
        const right = new Mark(['.rt-scene-group'], { 'data-start-angle-raw': '0', 'data-end-angle-raw': '1' }, undefined, { '.rt-scene-path': Object.assign(new Mark(), { id: 'scene-1' }) });
        const left = new Mark(['.rt-scene-group'], { 'data-start-angle-raw': '2', 'data-end-angle-raw': '3' }, undefined, { '.rt-scene-path': Object.assign(new Mark(), { id: 'scene-2' }) });
        const rightTitle = new Mark(['.rt-scene-title-use[data-scene-id]'], { 'data-scene-id': 'scene-1' });
        const leftTitle = new Mark(['.rt-scene-title-use[data-scene-id]'], { 'data-scene-id': 'scene-2' });
        markPreviewSides(wheel([right, left, rightTitle, leftTitle]).svg);
        expect(rightTitle.getAttribute('data-ert-preview-side')).toBe('right');
        expect(leftTitle.getAttribute('data-ert-preview-side')).toBe('left');
    });

    it('dims the rim, backdrop rings, gap marks and rings with no scenes by side, and splits one that crosses the centre line', () => {
        const leftTick = new Mark(['.rt-chronological-outer-ticks > line'], {}, box(-320, 4));
        const microArc = new Mark(['.rt-backdrop-micro-outer'], {}, box(200, 40));
        const rightLabel = new Mark(['.rt-month-label-outer'], {}, box(150, 60));
        const topLabel = new Mark(['.rt-month-label-outer'], {}, box(-30, 60));
        const arc = new Mark(['.rt-chronologue-duration-ticks > path'], {}, box(-400, 120));
        const gap = new Mark(['.rt-discontinuity-marker'], {}, box(-280, 20));
        const emptyRing = new Mark(['.ert-placeholder-ring'], {}, box(-240, 480));
        const backdrop = new Mark(['.rt-backdrop-ring'], {}, box(-260, 520));
        const unseen = new Mark(['.rt-backdrop-micro-rings'], {}, box(0, 0));
        const marks = [leftTick, microArc, rightLabel, topLabel, arc, gap, emptyRing, backdrop, unseen];
        expect(markChronologueSides(wheel(marks).svg)).toBe(true);
        expect(marks.map(mark => mark.getAttribute('data-ert-preview-side')))
            .toEqual(['left', 'right', 'right', 'split', 'left', 'left', 'split', 'split', null]);
    });

    it('places a time-reference break by where its own transform puts it', () => {
        // The glyph is drawn in a 0–24 square, then moved 300 to the left of the centre.
        const leftBreak = new Mark(['.ert-time-reference-layer > *'], {}, box(0, 24));
        leftBreak.transform = { baseVal: { consolidate: () => ({ matrix: { a: 0.75, c: 0, e: -300 } }) } };
        markChronologueSides(wheel([leftBreak]).svg);
        expect(leftBreak.getAttribute('data-ert-preview-side')).toBe('left');
    });

    it('waits until the wheel is on screen to measure', () => {
        // A pinned scene shows again while the new wheel has no size yet.
        const tick = new Mark(['.rt-chronological-outer-ticks > line'], {}, box(0, 0));
        const { svg, layer } = wheel([tick]);
        expect(markChronologueSides(svg)).toBe(false);
        expect(tick.getAttribute('data-ert-preview-side')).toBeNull();
        expect(layer.children).toHaveLength(0);
    });

    it('cuts a split mark at the centre line with masks of its own wheel, dimming the side the preview covers', () => {
        const crossing = new Mark(['.rt-month-label-outer'], {}, box(-20, 40));
        const left = new Mark(['.rt-month-label-outer'], {}, box(-200, 40));
        const first = wheel([crossing, left]);
        markChronologueSides(first.svg);
        markChronologueSides(first.svg);
        expect(first.layer.children).toHaveLength(1);
        expect(first.style.size).toBe(0);
        expect(left.properties.size).toBe(0);
        const masks = first.layer.children[0].children;
        const dimmedHalf = (side: 'left' | 'right') => {
            const id = /^url\(#(.+)\)$/.exec(crossing.properties.get(`--ert-preview-face-${side}`) ?? '')?.[1]; // SAFE: no property fails the match below
            const rect = masks.find(mask => mask.id === id)?.children.find(child => child.getAttribute('class') === 'ert-preview-face-dim');
            return rect && [rect.getAttribute('x'), rect.getAttribute('width')];
        };
        expect(dimmedHalf('right')).toEqual(['0', '10000']);
        expect(dimmedHalf('left')).toEqual(['-10000', '10000']);

        // A second view's wheel gets other ids, so neither borrows the other's masks.
        const other = new Mark(['.rt-month-label-outer'], {}, box(-20, 40));
        const second = wheel([other]);
        markChronologueSides(second.svg);
        expect(other.properties.get('--ert-preview-face-right')).not.toBe(crossing.properties.get('--ert-preview-face-right'));

        // The stylesheet uses these masks for split marks, and the half-disc only on a wheel not marked by side.
        const css = readFileSync(resolve(__dirname, '../styles/scenes.css'), 'utf8');
        expect(css).toMatch(/\[data-ert-preview="right"\] > \.radial-timeline-svg\[data-ert-preview-sides\] \[data-ert-preview-side="split"\] \{\s*mask: var\(--ert-preview-face-right\)/);
        expect(css).toMatch(/\[data-ert-preview="left"\] > \.radial-timeline-svg\[data-ert-preview-sides\] \[data-ert-preview-side="split"\] \{\s*mask: var\(--ert-preview-face-left\)/);
        expect(css).toContain('.radial-timeline-svg:is(:not([data-ert-preview-sides]), [data-shift-mode]) ~ .ert-scene-details:not(.is-pinned)::before');
    });
});

describe('Progress hover', () => {
    it('dims along scene borders like Narrative and Chronologue; Gossamer keeps the half-disc', () => {
        expect(['narrative', 'progress', 'chronologue', 'gossamer'].map(dimsAlongSceneBorders)).toEqual([true, true, true, false]);
    });

    it('shares the Narrative hover, its traced scene and its relight on unpin', () => {
        expect(['narrative', 'progress', 'chronologue', 'gossamer'].map(sharesNarrativeHover)).toEqual([true, true, false, false]);
        expect(['narrative', 'progress', 'chronologue', 'gossamer'].map(tracesHoveredScene)).toEqual([true, true, true, false]);
    });

    it('marks the wheel for the stylesheet only in a mode that dims by side, so the CSS names no modes', () => {
        const css = readFileSync(resolve(__dirname, '../styles/scenes.css'), 'utf8');
        const halfDisc = css.split('\n').find(line => line.includes('.ert-scene-details:not(.is-pinned)::before {'));
        expect(halfDisc).not.toMatch(/data-mode/);
        for (const [mode, marked] of [['progress', true], ['gossamer', false]] as const) {
            const attrs = new Map<string, string>();
            const svg = { ...wheel([]).svg, setAttribute: (key: string, value: string) => attrs.set(key, value) } as unknown as SVGSVGElement;
            markSceneBorderHover(svg, mode);
            expect(attrs.has('data-ert-preview-sides')).toBe(marked);
        }
    });
});
