import { expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { updateSceneFills } from './SceneDOMUpdater';

it('updates both Chronologue warning marks on every copy when only Status changes', () => {
    const path = 'Book/3 Dispatch.md';
    const color = 'var(--rt-subplot-colors-0)';
    const groups = ['outer', 'inner'].map(id => {
        const arc = { id, getAttribute: () => color };
        return {
            getAttribute: (key: string) => key === 'data-path' ? encodeURIComponent(path) : color,
            querySelector: (selector: string) => selector === '.rt-scene-path' ? arc : {},
        };
    });
    const numbers = ['outer', 'outer', 'inner', 'inner', 'unrelated'].map(id => {
        const marks = new Set(['rt-search-result', 'rt-scene-is-open']);
        return {
            getAttribute: (key: string) => key === 'data-scene-id' ? id : null,
            marks,
            classList: {
                contains: (name: string) => marks.has(name),
                toggle: (name: string, on: boolean) => on ? marks.add(name) : marks.delete(name),
            },
        };
    });
    const markClasses = new Set<string>();
    const gradeMark = {
        getAttribute: () => 'outer',
        classList: {
            contains: (name: string) => markClasses.has(name),
            toggle: (name: string, on: boolean) => on ? markClasses.add(name) : markClasses.delete(name),
        },
    };
    const svg = {
        querySelectorAll: (selector: string) => {
            if (selector.startsWith('.rt-scene-group')) return groups;
            if (selector === '.rt-number-square, .rt-number-text') return numbers;
            if (selector === '.ert-scene-mark') return [gradeMark];
            return [];
        },
    } as unknown as SVGSVGElement; // SAFE: only the scene and number layers are queried.
    const plugin = { settings: { currentMode: 'chronologue' } } as PluginRendererFacade;
    const refresh = (status: string) => updateSceneFills(svg, plugin, [
        { path, title: '3 Dispatch', itemType: 'Scene', missingWhen: true, status } as TimelineItem,
    ], 'chronologue');
    const warnings = () => numbers.map(n => n.marks.has('rt-missing-when'));
    refresh('Todo');
    expect(warnings()).toEqual([false, false, false, false, false]);
    expect(refresh('Working')).toBe(true);
    expect(warnings()).toEqual([true, true, true, true, false]);
    // A crowded ring hides the number, so its grade mark turns red too.
    expect([...markClasses]).toEqual(['ert-mark-missing-when']);
    expect(refresh('Working')).toBe(false);
    expect(refresh('Todo')).toBe(true);
    expect(markClasses.size).toBe(0);
    for (const node of numbers) expect(node.marks).toEqual(new Set(['rt-search-result', 'rt-scene-is-open']));
});
