/*
 * Two timelines open in different modes: each is drawn whole by its own mode
 * (rings, order, labels, number squares, warnings), whichever was chosen last.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./utils/FontMetricsCache', () => ({ estimateBeatLabelWidth: (title: string) => title.length * 8, getNumberSquareWidthFromCache: () => 20 }));

import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { TimelineItem } from '../types';
import type { PluginRendererFacade } from '../utils/sceneHelpers';
import { ownWheelIds } from '../utils/svgDom';
import { createTimelineSVG } from './TimelineRenderer';

const MODES = ['narrative', 'progress', 'chronologue', 'gossamer'];

const computed = () => ({ getPropertyValue: (name: string) => name.startsWith('--rt-subplot-colors-') ? `#00000${name.at(-1)}` : '' });
const doc = { documentElement: {}, body: {}, defaultView: { getComputedStyle: computed } } as unknown as Document; // SAFE: drawing reads only computed variables from the document

const scene = (n: number, subplot: string, actNumber: number, when: string | null, more: Record<string, unknown> = {}) => ({
    itemType: 'Scene', title: `${n} Scene`, path: `Book/${n} Scene.md`, date: '', subplot, act: String(actNumber), actNumber,
    status: 'Working', 'Publish Stage': 'Author', Character: ['Nora', 'Marco'], pov: 'first', Duration: '2 hours',
    ...(when ? { when: new Date(when), whenHasClock: true } : { missingWhen: true }),
    rawFrontmatter: { ...(when ? { When: when.replace('T', ' ') } : {}), ...(n === 1 || n === 4 ? { Chapter: `Chapter ${n}` } : {}) }, ...more,
});
const beat = (title: string, actNumber: number) => ({ itemType: 'Beat', title, path: `Book/${title}.md`, date: '', subplot: 'Main Plot', act: String(actNumber), actNumber, 'Beat Model': 'Save The Cat', 'Publish Stage': 'Zero' });

/** Told out of order, across three acts and two subplots, with an undated scene, beats and a backdrop. */
const scenes = [
    scene(1, 'Main Plot', 1, '2026-03-04T09:00'), beat('1 Opening Image', 1), scene(2, 'Voyage', 1, '2026-01-02T12:00', { status: 'Completed', currentSceneAnalysis: '1 B / Tension sags midway' }),
    scene(3, 'Voyage', 2, null), beat('2 Midpoint', 2), scene(4, 'Main Plot', 2, '2026-02-01T08:00'),
    scene(5, 'Voyage', 3, '2026-01-20T18:00', { status: 'Todo' }), scene(6, 'Main Plot', 3, '2026-05-01T10:00'), beat('3 Finale', 3),
    { itemType: 'Backdrop', title: 'Storm season', path: 'Book/Storm.md', date: '', when: new Date('2026-01-10T00:00'), End: '2026-02-10' },
] as unknown as TimelineItem[]; // SAFE: the fields plain notes yield

const SETTINGS: Array<[string, Partial<typeof DEFAULT_SETTINGS>, { runtimeModeActive?: boolean; compressedTime?: boolean }?]> = [
    ['ordinary settings', {}],
    ['subplots in Sequence, with character lanes and chapters', { subplotAlignment: 'sequence', showCharacterLanes: true, showChapterMarkers: true }],
    ['scenes sorted by When', { sortByWhenDate: true, pulseHeatmap: true }],
    ['the runtime view and compressed time', {}, { runtimeModeActive: true, compressedTime: true }],
];

function open(viewMode: string, lastChosen: string, settings: Partial<typeof DEFAULT_SETTINGS>): PluginRendererFacade {
    return {
        app: { workspace: { getLeavesOfType: () => [viewMode, lastChosen].map(currentMode => ({ view: { currentMode } })) } },
        settings: { ...DEFAULT_SETTINGS, ...structuredClone(settings), currentMode: lastChosen },
        openScenePaths: new Set<string>(), searchState: { active: false, results: new Set<string>() },
        lastSceneData: scenes, calculateCompletionEstimate: () => null, desaturateColor: (color: string) => color,
        _gossamerLastRun: { beats: [{ beat: 'Opening Image', score: 20, status: 'present' }, { beat: 'Midpoint', score: 60, status: 'present' }, { beat: 'Finale', score: 90, status: 'present' }], meta: { model: 'Save The Cat' } },
        _gossamerHasAnyScores: true,
    } as unknown as PluginRendererFacade; // SAFE: the facade members a draw reads
}

function draw(viewMode: string, lastChosen: string, settings: Partial<typeof DEFAULT_SETTINGS>, options = {}): string {
    return createTimelineSVG(open(viewMode, lastChosen, settings), scenes, { doc, viewMode, ...options }).svgString;
}

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-06-15T12:00') });
    vi.stubGlobal('getComputedStyle', computed);
    vi.stubGlobal('createEl', () => ({ getContext: () => null }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe.each(SETTINGS)('two timelines in different modes, with %s', (_, settings, options) => {
    it.each(MODES)('draws %s the same whichever mode was chosen last', mode => {
        const own = draw(mode, mode, settings, options);
        for (const lastChosen of MODES) expect(draw(mode, lastChosen, settings, options) === own, `after choosing ${lastChosen}`).toBe(true);
    });
});

describe('what the other mode used to take from a timeline', () => {
    it('gives date-sorted Narrative one continuous segment while keeping the configured acts', () => {
        const svg = draw('narrative', 'progress', { sortByWhenDate: true, actCount: 3 });
        expect(svg).toContain('data-num-acts="3" data-segment-count="1"');
        expect(draw('narrative', 'chronologue', { actCount: 3 })).toContain('data-segment-count="3"');
    });
    it('keeps Chronologue in time order with its warning, beside Progress', () => {
        const svg = draw('chronologue', 'progress', {});
        expect(svg).toContain('rt-missing-when');
        expect(svg).toContain('CHRONOLOGUE');
        expect(svg).not.toContain('data-item-type="Beat"');
    });
    it('keeps Main Plot alone on the outer ring of Progress, beside Chronologue', () => {
        const svg = draw('progress', 'chronologue', {});
        expect(svg).not.toContain('rt-missing-when');
        expect(svg).not.toContain('data-outer-ring="true"');
        expect(svg).toContain('MAIN PLOT');
    });
    it('leaves the Gossamer lines to the Gossamer timeline', () => {
        expect(draw('gossamer', 'narrative', {})).toContain('rt-gossamer-layer');
        expect(draw('narrative', 'gossamer', {})).not.toContain('rt-gossamer-layer');
    });
    it.each(['narrative', 'progress', 'chronologue', 'gossamer'])('gives %s its own text curves and scene shapes when another timeline is open', mode => {
        const drawn = draw(mode, mode, { showCharacterLanes: true });
        const wheels = [ownWheelIds(drawn), ownWheelIds(drawn)];
        const ids = wheels.map(wheel => Array.from(wheel.matchAll(/\sid="([^"]+)"/g), match => match[1]));
        for (const [i, wheel] of wheels.entries()) {
            const shapes = Array.from(wheel.matchAll(/<textPath[^>]*?href="#([^"]+)"|<use href="#(scene-[^"]+)"|clip-path="url\(#([^)]+)\)"/g), m => m[1] ?? m[2] ?? m[3]);
            expect(shapes.length).toBeGreaterThan(20);
            // Every one is drawn in this wheel, and the other wheel has nothing by that name.
            expect(shapes.filter(id => !ids[i].includes(id) || ids[1 - i].includes(id))).toEqual([]);
            // Badges and title copies still name a scene of this wheel, and nothing but the names changed.
            expect(Array.from(wheel.matchAll(/data-scene-id="([^"]+)"/g), m => m[1]).filter(id => !ids[i].includes(id))).toEqual(
                Array.from(drawn.matchAll(/data-scene-id="([^"]+)"/g), m => m[1]).filter(id => !drawn.includes(` id="${id}"`)));
            expect(wheel.replace(/-wheel\d+/g, '')).toBe(drawn);
        }
        expect(wheels[0]).toContain('id="linearColors1"');
    });
    it.each(['narrative', 'progress', 'chronologue'])('leaves the beat positions Gossamer updates its lines from alone when %s draws', mode => {
        const plugin = open('gossamer', mode, { showCharacterLanes: true });
        createTimelineSVG(plugin, scenes, { doc, viewMode: 'gossamer' });
        const drawn = structuredClone([plugin._beatAngles, plugin._beatSlices]);
        expect(drawn[0]?.size).toBe(3);
        createTimelineSVG(plugin, scenes, { doc, viewMode: mode });
        expect([plugin._beatAngles, plugin._beatSlices]).toEqual(drawn);
    });
});
