import { readFileSync } from 'node:fs';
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
    const svg = { ...mark('radial-timeline-svg', {}), contains: () => true, ownerDocument: {}, querySelector: (selector: string) => find(selector)[0] ?? null, querySelectorAll: () => [] };
    const listeners: Array<{ type: string; run: (event: unknown) => void }> = [];
    const listen = (_el: unknown, type: string, run: (event: unknown) => void) => { listeners.push({ type, run }); };
    const view = { renderScope: { registerDomEvent: listen }, sceneDetails: { hover: vi.fn(), leave: vi.fn() } };
    setupGossamerMode(view as never, svg as never); // SAFE: only what Gossamer's highlighting reads
    const over = (target: unknown) => listeners.filter(one => one.type === 'pointerover').forEach(one => one.run({ pointerType: 'touch', target }));
    const down = (target: unknown) => listeners.filter(one => one.type === 'pointerdown').forEach(one => one.run({ pointerType: 'touch', target }));
    return { beats, over, down, details: view.sceneDetails };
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

    it('a beat tapped, put away by a tap elsewhere, and tapped again shows its details again', () => {
        const { beats: [beat], over, down, details } = wheel();
        over(beat.group);
        expect(details.hover).toHaveBeenCalledTimes(1);
        down({ closest: () => null });
        expect(details.leave).toHaveBeenCalled();
        expect(beat.group.classList.contains('rt-gossamer-hover')).toBe(false);
        over(beat.group);
        expect(details.hover).toHaveBeenCalledTimes(2);
    });

    // Two setups on one timeline each remember the shown beat, and a tap away resets only one of them.
    it('a drawn timeline sets up its mode once', () => {
        const source = readFileSync(new URL('../TimeLineView.ts', import.meta.url), 'utf8');
        expect(source.match(/interactionController\.setupMode\(/g)).toHaveLength(1);
        expect(source.match(/this\.setupInteractionsForMode\(/g)).toHaveLength(1);
    });
});
