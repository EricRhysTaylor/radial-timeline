import { describe, expect, it, vi } from 'vitest';
import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { updateOpenScenes } from './SceneDOMIndex';
import { updateSceneFills } from './SceneDOMUpdater';

const first = 'Drafts/50% "Ready" #1.md';
const other = 'Other/Scene.md';
const open = 'rt-scene-is-open';

function element(attrs: Record<string, string> = {}) {
    const classes = new Set(['rt-selected', 'rt-search-result', 'rt-grade-B']);
    return {
        classes,
        classList: {
            toggle: vi.fn((name: string, on: boolean) => on ? classes.add(name) : classes.delete(name))
        },
        getAttribute: (key: string) => attrs[key] ?? null,
        setAttribute: vi.fn((key: string, value: string) => { attrs[key] = value; })
    };
}

function wheel() {
    const copies = [first, other, first].map((path, i) => {
        const id = 'arc-' + i;
        const arc = { ...element(), id };
        const title = element();
        const group = {
            ...element({ 'data-path': encodeURIComponent(path), 'data-subplot-color': ['#111111', '#333333', '#eeeeee'][i] }),
            querySelector: vi.fn((selector: string) => selector === '.rt-scene-path' ? arc : title)
        };
        const numbers = [element({ 'data-scene-id': id }), element({ 'data-scene-id': id })];
        return { group, arc, title, numbers, nodes: [group, arc, title, ...numbers] };
    });
    const label = element();
    const stage = vi.fn();
    const query = vi.fn((selector: string) => {
        if (selector === '.rt-scene-group[data-path]') return copies.map(c => c.group);
        if (selector === '.rt-number-square, .rt-number-text') return copies.flatMap(c => c.numbers).reverse();
        if (selector === '.ert-scene-mark') return [];
        if (selector === '.rt-act-label') return [label];
        throw Error('Unexpected SVG scan ' + selector);
    });
    const root = { querySelectorAll: query, ownerDocument: { documentElement: { style: { setProperty: stage } } } };
    return { svg: root as unknown as SVGSVGElement, copies, query, label, stage }; // SAFE: test double for the two updaters.
}

function plugin(currentMode: string) {
    const settings = { currentMode, publishStageColors: { Zero: '#ffffff', Press: '#121212' } };
    return { settings } as unknown as PluginRendererFacade; // SAFE: the fill updater reads only these settings.
}

describe('indexed wheel updates', () => {
    it('joins every copy to its numbers by id and touches only newly opened or closed paths', () => {
        const { svg, copies, query } = wheel();
        const paths = new Set([first]);
        copies[1].arc.classes.add(open);
        updateOpenScenes(svg, paths);
        expect(query).toHaveBeenCalledTimes(3);
        for (const [i, copy] of copies.entries()) {
            for (const node of copy.nodes) expect(node.classes.has(open)).toBe(i !== 1);
        }

        paths.add(other);
        updateOpenScenes(svg, paths);
        updateOpenScenes(svg, paths);
        for (const [i, copy] of copies.entries()) {
            for (const node of copy.nodes) {
                expect(node.classes.has(open)).toBe(true);
                expect(node.classList.toggle).toHaveBeenCalledTimes(i === 1 ? 2 : 1);
            }
        }
        paths.clear();
        updateOpenScenes(svg, paths);
        for (const node of copies.flatMap(c => c.nodes)) {
            expect(node.classes).toEqual(new Set(['rt-selected', 'rt-search-result', 'rt-grade-B']));
        }
        expect(query).toHaveBeenCalledTimes(3);
    });

    it('keeps separate indexes for simultaneous views and replacement SVG roots', () => {
        const a = wheel();
        const b = wheel();
        updateOpenScenes(a.svg, new Set([first]));
        updateOpenScenes(b.svg, new Set([other]));
        expect(a.copies[0].arc.classes.has(open)).toBe(true);
        expect(b.copies[0].arc.classes.has(open)).toBe(false);
        expect(b.copies[1].arc.classes.has(open)).toBe(true);
    });

    it('reuses the open-file index for fills, preserving separate subplot colors, ink and book stage', () => {
        const { svg, copies, label, query, stage } = wheel();
        const scenes: TimelineItem[] = [
            { date: '', path: first, subplot: 'Main Plot' },
            { date: '', path: first, subplot: 'Other' },
            { date: '', path: other, 'Publish Stage': 'Press' }
        ];
        updateOpenScenes(svg, new Set([other]));
        query.mockClear();
        expect(updateSceneFills(svg, plugin('narrative'), scenes, 'narrative')).toBe(true);
        expect(copies.map(c => c.arc.getAttribute('fill'))).toEqual(['#111111', '#333333', '#eeeeee']);
        expect(copies[0].title.getAttribute('color')).toBe('var(--ert-color-white)');
        expect(copies[2].title.getAttribute('color')).toBe('var(--ert-color-near-black)');
        expect(label.getAttribute('fill')).toBe('#121212');
        expect(stage).toHaveBeenCalledWith('--rt-max-publish-stage-color', '#121212');
        expect(updateSceneFills(svg, plugin('narrative'), scenes, 'narrative')).toBe(false);
        for (const copy of copies) {
            expect(copy.group.querySelector).toHaveBeenCalledTimes(2);
            expect(copy.arc.setAttribute).toHaveBeenCalledTimes(1);
        }
        expect(query.mock.calls).toEqual([['.rt-act-label'], ['.rt-act-label']]);
    });

    it('fills a wheel by its own mode when another timeline was put in another mode last', () => {
        const scenes: TimelineItem[] = [{ date: '', path: first, status: 'Todo' }, { date: '', path: other, status: 'Completed', 'Publish Stage': 'Press' }];
        const progress = wheel();
        updateSceneFills(progress.svg, plugin('narrative'), scenes, 'progress');
        expect(progress.copies.map(c => c.arc.getAttribute('fill'))).toEqual(['url(#plaidTodoZero)', '#121212', 'url(#plaidTodoZero)']);
        const narrative = wheel();
        updateSceneFills(narrative.svg, plugin('gossamer'), scenes, 'narrative');
        expect(narrative.copies.map(c => c.arc.getAttribute('fill'))).toEqual(['#111111', '#333333', '#eeeeee']);
        // Gossamer titles are always light; a pale wedge in Narrative needs dark ones.
        expect(narrative.copies[2].title.getAttribute('color')).toBe('var(--ert-color-near-black)');
    });
});
