/* The import's wheel is the timeline's own drawing, and it leaves the open book alone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../renderer/utils/FontMetricsCache', () => ({ estimateBeatLabelWidth: (title: string) => title.length * 8, getNumberSquareWidthFromCache: () => 20 }));

import { createTimelineSVG } from '../renderer/TimelineRenderer';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getConfiguredActCount, parseActLabels } from '../utils/acts';
import { changeBookSetup, syncBookSetups, timelineSetup } from '../utils/bookSetup';
import { COLOR_THEMES } from '../utils/colorThemes';
import { getMainPlotName, syncMainPlotName, withMainPlotName } from '../utils/mainPlot';
import type { PluginRendererFacade } from '../utils/sceneHelpers';
import type { DraftBook } from './importDraft';
import { importWheelSettings, ownPaints, timelineItems } from './importWheel';

const doc = { documentElement: {}, body: {}, defaultView: { getComputedStyle: () => ({ getPropertyValue: (name: string) => /^--rt-subplot-colors-/.test(name) ? '#aa3355' : '' }) } } as unknown as Document; // SAFE: drawing reads only computed variables from the document

const scene = (number: number, act: number, subplots: string[]) => ({ id: number - 1, number, title: `Scene ${number}`, synopsis: '', act, subplots, chapter: '', words: 1 });
const book: DraftBook = {
    scenes: [scene(1, 1, ['Main Plot']), scene(2, 2, ['Main Plot', 'Courtship']), scene(3, 3, ['Main Plot'])],
    proposals: [], subplots: [{ name: 'Main Plot', scenes: 3 }, { name: 'Courtship', scenes: 1 }], words: 3, actCount: 3, fileActCount: 3, namesActs: false, canRestoreActs: false, spread: 'length',
};

function draw(settings: typeof DEFAULT_SETTINGS, items: ReturnType<typeof timelineItems>): string {
    const plugin = { settings, openScenePaths: new Set<string>(), searchState: { active: false }, calculateCompletionEstimate: () => null, desaturateColor: (color: string) => color } as unknown as PluginRendererFacade; // SAFE: the facade drawImportWheel hands over
    return createTimelineSVG(plugin, items, { doc, viewMode: 'narrative', wheelOnly: true }).svgString;
}

beforeEach(() => {
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => /^--rt-subplot-colors-/.test(name) ? '#aa3355' : '' }));
    vi.stubGlobal('createEl', () => ({ getContext: () => null }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the import wheel', () => {
    it('is the starter timeline with three empty rings before a drop', () => {
        const svg = draw(importWheelSettings(DEFAULT_SETTINGS, '', 3), []);
        expect(svg.match(/ert-placeholder-ring-band/g)).toHaveLength(3);
        expect(svg).not.toContain('rt-scene-group');
    });

    it('draws every scene once per subplot, under the number its note gets', () => {
        const items = timelineItems(book, 'Zero');
        expect(items.map(item => [item.title, item.subplot, item.path])).toEqual([
            ['1 Scene 1', 'Main Plot', 'import/0'], ['2 Scene 2', 'Main Plot', 'import/1'], ['2 Scene 2', 'Courtship', 'import/1'], ['3 Scene 3', 'Main Plot', 'import/2'],
        ]);
        const svg = draw(importWheelSettings(DEFAULT_SETTINGS, 'Book', 3), items);
        for (const id of [0, 1, 2]) expect(svg).toContain(`data-path="${encodeURIComponent(`import/${id}`)}"`);
        // The center is the import's own: no progress grid, no version mark.
        expect(svg).not.toContain('rt-center-stage-grid');
        expect(svg).not.toMatch(/version-indicator/);
    });

    it("keeps the open book's choices to itself", () => {
        const live = { ...DEFAULT_SETTINGS, dominantSubplots: { 'Book/2 Ball.md': 'Courtship' }, activeBookId: 'open' };
        const before = JSON.stringify(live);
        draw(importWheelSettings(live, 'Book', 5), timelineItems(book, 'Zero'));
        expect(JSON.stringify(live)).toBe(before);
    });

    it('shares no color or pattern with a timeline in the same window', () => {
        const drawn = draw(importWheelSettings(DEFAULT_SETTINGS, 'Book', 3), timelineItems(book, 'Zero'));
        const paints = (svg: string): string[] => [...svg.matchAll(/<(?:linearGradient|pattern)\b[^>]*?\sid="([^"]+)"/g)].map(match => match[1]);
        expect(paints(drawn).some(id => id.startsWith('plaid')) && paints(drawn).some(id => id.startsWith('linearColors'))).toBe(true);
        expect(paints(ownPaints(drawn)).filter(id => paints(drawn).includes(id))).toEqual([]);
    });

    it("starts from the active book's act labels and ring colors, with its own acts", () => {
        const colors = ['#123456', ...DEFAULT_SETTINGS.subplotColors.slice(1)];
        const live = { ...DEFAULT_SETTINGS, activeBookId: 'open', books: [{ id: 'open', title: 'Open', sourceFolder: 'Open' }] };
        syncBookSetups(live, 'open');
        changeBookSetup(live, 'open', { actCount: 4, actLabelsRaw: 'Dawn, Noon, Dusk, Night, Dawn again', subplotColors: colors });
        const settings = importWheelSettings(live, 'Book', 5);
        expect(getConfiguredActCount(settings, 'import')).toBe(5);
        expect(parseActLabels(settings, undefined)).toEqual(['Dawn', 'Noon', 'Dusk', 'Night', 'Dawn again']);
        expect(timelineSetup(settings).subplotColors).toEqual(colors);
        const picked = COLOR_THEMES.wildflower.rings;
        expect(timelineSetup(importWheelSettings(live, 'Book', 5, picked)).subplotColors).toEqual(picked);
        expect(draw(importWheelSettings(live, 'Book', 3, picked), timelineItems(book, 'Zero'))).toContain(picked[1]);
    });
});

describe('withMainPlotName', () => {
    it("gives the open book's main plot name back, even after an error", () => {
        syncMainPlotName({ books: [{ id: 'a', title: 'Open', sourceFolder: 'Open', mainPlotName: 'The Hunt' }], activeBookId: 'a' });
        expect(withMainPlotName('Main Plot', getMainPlotName)).toBe('Main Plot');
        expect(() => withMainPlotName('Main Plot', () => { throw new Error('stop'); })).toThrow('stop');
        expect(getMainPlotName()).toBe('The Hunt');
        syncMainPlotName({ books: [], activeBookId: undefined });
    });
});
