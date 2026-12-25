import { describe, expect, it, vi } from 'vitest';
import { watchGossamerDensity } from '../interactions/GossamerDensity';
import { setupGossamerMode } from './GossamerMode';

vi.mock('../TimeLineView', () => ({ RadialTimelineView: class {} }));
vi.mock('../../timetable/readingPane', () => ({ openFromWheel: vi.fn() }));

/** One mark on the wheel: its classes and data attributes. */
function mark(cls: string, data: Record<string, string>) {
    const classes = new Set([cls]);
    return {
        classList: {
            add: (name: string) => { classes.add(name); }, remove: (name: string) => { classes.delete(name); }, contains: (name: string) => classes.has(name),
            toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); },
        },
        getAttribute: (name: string) => data[name] ?? null,
        querySelector: () => null,
        closest(selector: string): unknown { return selector.split(', ').some(one => one.startsWith(`.${cls}`)) ? this : null; },
    };
}

/** A wheel with two scored beats, and the listeners Gossamer puts on it. */
function wheel() {
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    const beats = ['Catalyst', 'Midpoint'].map(beat => {
        const data = { 'data-path': `${beat}.md`, 'data-beat': beat, 'data-item-type': 'Beat' };
        return { group: mark('rt-scene-group', data), score: mark('rt-gossamer-score-text', data), spoke: mark('rt-gossamer-spoke', data) };
    });
    const all = beats.flatMap(beat => Object.values(beat));
    const find = (selector: string) => all.filter(one => selector.includes(`.${['rt-scene-group', 'rt-gossamer-score-text', 'rt-gossamer-spoke'].find(cls => one.classList.contains(cls))}[`)
        && (selector.includes(`"${one.getAttribute('data-path')}"`) || selector.includes(`"${one.getAttribute('data-beat')}"`)));
    const svg = { ...mark('radial-timeline-svg', {}), ownerDocument: {}, querySelector: (selector: string) => find(selector)[0] ?? null, querySelectorAll: () => [] };
    const listeners: Array<{ type: string; run: (event: unknown) => void }> = [];
    const listen = (_el: unknown, type: string, run: (event: unknown) => void) => { listeners.push({ type, run }); };
    const view = { renderScope: { registerDomEvent: listen }, registerGossamerHandler: () => undefined, sceneDetails: { hover: vi.fn(), leave: vi.fn() } };
    setupGossamerMode(view as never, svg as never); // SAFE: only what Gossamer's highlighting reads
    const over = (target: unknown) => listeners.filter(one => one.type === 'pointerover').forEach(one => one.run({ pointerType: 'touch', target }));
    return { beats, over };
}

it('watches a Gossamer wheel once across both setup passes and releases both observers', () => {
    const observe = vi.fn(), disconnect = vi.fn();
    class Observer { observe = observe; disconnect = disconnect; }
    vi.stubGlobal('MutationObserver', Observer);
    const svg = {
        dataset: {}, ownerDocument: { defaultView: { ResizeObserver: Observer } },
        getAttribute: () => null, querySelector: () => null,
    } as unknown as SVGSVGElement; // SAFE: no scene data, only the observer lifecycle
    try {
        const release = watchGossamerDensity(svg);
        const second = watchGossamerDensity(svg);
        expect(observe).toHaveBeenCalledTimes(2);
        second();
        release();
        expect(disconnect).toHaveBeenCalledTimes(2);
        watchGossamerDensity(svg)();
        expect(disconnect).toHaveBeenCalledTimes(4);
    } finally {
        vi.unstubAllGlobals();
    }
});

describe('Gossamer scores under a finger', () => {
    it('going from one score to the next takes the first one’s marks down', () => {
        const { beats: [first, second], over } = wheel();
        over(first.score);
        expect(first.score.classList.contains('rt-hover')).toBe(true);
        expect(first.spoke.classList.contains('rt-gossamer-spoke-hover')).toBe(true);
        expect(first.group.classList.contains('rt-gossamer-hover')).toBe(true);

        // No pointerout comes between two taps.
        over(second.score);
        expect(first.score.classList.contains('rt-hover')).toBe(false);
        expect(first.spoke.classList.contains('rt-gossamer-spoke-hover')).toBe(false);
        expect(first.group.classList.contains('rt-gossamer-hover')).toBe(false);
        expect(second.score.classList.contains('rt-hover')).toBe(true);
        expect(second.spoke.classList.contains('rt-gossamer-spoke-hover')).toBe(true);
    });
});
