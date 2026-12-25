import { expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { updateSceneFills } from './SceneDOMUpdater';

it('updates both Chronologue warning marks on every copy when only Status changes', () => {
    const path = 'Book/3 Dispatch.md';
    const color = 'var(--rt-subplot-colors-0)';
    const warningNode = (id: string) => {
        const marks = new Set<string>();
        return {
            id, marks, getAttribute: (key: string) => key === 'data-scene-id' ? id : color,
            classList: {
                contains: (name: string) => marks.has(name),
                toggle: (name: string, on: boolean) => on ? marks.add(name) : marks.delete(name),
            },
        };
    };
    const groups = ['outer', 'inner', 'compact'].map((id, index) => {
        const arc = warningNode(id);
        return {
            arc,
            getAttribute: (key: string) => {
                if (key === 'data-path') return encodeURIComponent(path);
                if (key === 'data-ring') return String(2 - index);
                if (key === 'data-ert-detail') return id === 'compact' ? 'compact' : 'overview';
                return color;
            },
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
    const grades = groups.map(group => warningNode(group.arc.id));
    const slices = () => groups.map(({ arc }, i) => [arc, grades[i]].map(el => el.marks.has('ert-undated-slice')));
    const svg = {
        dataset: { timeRing: '2' },
        querySelectorAll: (selector: string) => {
            if (selector.startsWith('.rt-scene-group')) return groups;
            if (selector === '.rt-number-square, .rt-number-text') return numbers;
            if (selector === '.ert-scene-mark') return grades;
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
    expect(grades.every(el => el.marks.has('ert-mark-missing-when'))).toBe(true);
    expect(slices()).toEqual([[false, false], [true, true], [false, false]]);
    expect(refresh('Working')).toBe(false);
    expect(refresh('Todo')).toBe(true);
    expect(grades.every(el => !el.marks.size)).toBe(true);
    expect(slices()).toEqual([[false, false], [false, false], [false, false]]);
    for (const node of numbers) expect(node.marks).toEqual(new Set(['rt-search-result', 'rt-scene-is-open']));
});
