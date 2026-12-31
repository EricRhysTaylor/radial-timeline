import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import { computeCacheableValues } from './Precompute';
import { createSearchState } from '../../services/searchState';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { MIN_TIMELINE_RINGS, placeholderRingCount } from '../modules/ModeRenderingHelpers';
import { placeholderRingGeometry, renderPlaceholderRings } from '../components/PlaceholderRings';
import { INNER_RADIUS, SUBPLOT_OUTER_RADIUS_STANDARD } from '../layout/LayoutConstants';

function makePlugin() {
    return {
        settings: {
            publishStageColors: { Zero: '#9900ff', Author: '#3366ff', House: '#33aa44', Press: '#ffaa00' },
            subplotColors: ['#eeeeee'],
            enableAiSceneAnalysis: false,
            actCount: 3,
        },
        searchState: createSearchState(),
        openScenePaths: new Set<string>(),
        desaturateColor: (hex: string) => hex,
        calculateCompletionEstimate: () => null,
    };
}

function scene(n: number, subplot: string): TimelineItem {
    return { title: `${n} Scene ${n}`, path: `Book/${n}.md`, date: '', itemType: 'Scene', subplot, actNumber: 1 };
}

function book(subplots: string[]): TimelineItem[] {
    return subplots.map((subplot, i) => scene(i + 1, subplot));
}

function rings(mode: string, scenes: TimelineItem[], settings: Record<string, unknown> = {}) {
    const plugin = makePlugin();
    Object.assign(plugin.settings, settings);
    const values = computeCacheableValues(plugin as never, scenes, { viewMode: mode, ownSubplotColors: new Map(), palette: DEFAULT_SETTINGS.subplotColors });
    return { real: values.masterSubplotOrder.length, placeholders: values.placeholderRings.length, values };
}

const ALL_MODES = ['narrative', 'progress', 'chronologue', 'gossamer'];
const PADDED_MODES = ['narrative', 'progress', 'chronologue'];

describe('placeholderRingCount', () => {
    it('pads to three scene rings, and never pads a stack that already has three', () => {
        for (const mode of PADDED_MODES) {
            expect(placeholderRingCount(mode, 0)).toBe(MIN_TIMELINE_RINGS);
            expect(placeholderRingCount(mode, 1)).toBe(2);
            expect(placeholderRingCount(mode, 2)).toBe(1);
            expect(placeholderRingCount(mode, 3)).toBe(0);
            expect(placeholderRingCount(mode, 4)).toBe(0);
        }
    });

    it('never pads Gossamer, whose rings are only a background for the traces, except the zero state', () => {
        expect(placeholderRingCount('gossamer', 0)).toBe(MIN_TIMELINE_RINGS);
        expect(placeholderRingCount('gossamer', 1)).toBe(0);
        expect(placeholderRingCount('gossamer', 2)).toBe(0);
    });
});

describe('the timeline ring stack, in all four modes', () => {
    it('0 scenes: three placeholders in every mode', () => {
        for (const mode of ALL_MODES) {
            const { real, placeholders } = rings(mode, []);
            expect({ mode, real, placeholders }).toEqual({ mode, real: 0, placeholders: 3 });
        }
    });

    it('Main Plot only: one real ring (the outer ring) plus two placeholders, except Gossamer', () => {
        for (const mode of PADDED_MODES) {
            const { real, placeholders } = rings(mode, book(['Main Plot', 'Main Plot']));
            expect({ mode, real, placeholders }).toEqual({ mode, real: 1, placeholders: 2 });
        }
        expect(rings('gossamer', book(['Main Plot']))).toMatchObject({ real: 1, placeholders: 0 });
    });

    it('two subplots: two rings plus one placeholder, except Gossamer', () => {
        // The outer ring sits in Main Plot's slot: every scene in Narrative
        // and Chronologue, Main Plot alone in Progress.
        for (const mode of PADDED_MODES) {
            const { real, placeholders } = rings(mode, book(['Main Plot', 'Thread']));
            expect({ mode, real, placeholders }).toEqual({ mode, real: 2, placeholders: 1 });
        }
        expect(rings('gossamer', book(['Main Plot', 'Thread']))).toMatchObject({ real: 2, placeholders: 0 });
    });

    const backdrop: TimelineItem = {
        title: 'Storm season', path: 'Book/Backdrop.md', date: '2024-01-01', itemType: 'Backdrop',
        when: new Date('2024-01-01T00:00:00Z'), End: '2024-02-01'
    } as TimelineItem;
    const datedMainPlot = [
        { ...scene(1, 'Main Plot'), when: new Date('2024-01-05T00:00:00Z') },
        { ...scene(2, 'Main Plot'), when: new Date('2024-01-20T00:00:00Z') }
    ];

    it('Chronologue backdrop bands do not count as rings', () => {
        const { values, placeholders } = rings('chronologue', [...datedMainPlot, backdrop]);
        expect(values.masterSubplotOrder).toContain('Backdrop');
        expect(placeholders).toBe(2);
    });

    it('Chronologue micro backdrop band does not count as a ring either', () => {
        const microRings = { chronologueBackdropMicroRings: [{ title: 'Drought', range: '2024-01-06 to 2024-01-18', color: '#aa8844' }] };
        const { values, placeholders } = rings('chronologue', [...datedMainPlot, backdrop], microRings);
        expect(values.masterSubplotOrder).toEqual(['Main Plot', 'Backdrop', 'MicroBackdrop']);
        expect(placeholders).toBe(2);
    });

    it('Chronologue with backdrops and no scenes: three empty rings inside the backdrop band', () => {
        const { values, placeholders } = rings('chronologue', [backdrop]);
        expect(values.masterSubplotOrder).toEqual(['Backdrop']);
        expect(placeholders).toBe(3);
    });

    it('a subplot the author named "Backdrop" is a ring like any other', () => {
        for (const mode of ['narrative', 'progress']) {
            const { real, placeholders } = rings(mode, book(['Main Plot', 'Backdrop', 'Thread']));
            expect({ mode, real, placeholders }).toEqual({ mode, real: 3, placeholders: 0 });
        }
    });

    it('four subplots: no placeholders', () => {
        for (const mode of ALL_MODES) {
            expect(rings(mode, book(['Main Plot', 'A', 'B', 'C']))).toMatchObject({ real: 4, placeholders: 0 });
        }
    });

    it('placeholders take the innermost bands and the first scene lands without the rings moving', () => {
        const empty = rings('narrative', []).values;
        const one = rings('narrative', book(['Main Plot'])).values;
        const outerBand = empty.placeholderRings[2];
        expect(empty.placeholderRings[0].innerR).toBe(INNER_RADIUS);
        expect(empty.placeholderRings[2].outerR).toBeCloseTo(SUBPLOT_OUTER_RADIUS_STANDARD, 6);
        // The real ring keeps index 0 in ringStartRadii and sits where the outermost placeholder was.
        expect(one.ringStartRadii[0]).toBeCloseTo(outerBand.innerR, 6);
        expect(one.ringStartRadii[0] + one.ringWidths[0]).toBeCloseTo(outerBand.outerR, 6);
        expect(one.placeholderRings.map(r => r.innerR)).toEqual(empty.placeholderRings.slice(0, 2).map(r => r.innerR));
    });

    it('a full book is laid out exactly as before', () => {
        const values = rings('narrative', book(['Main Plot', 'A', 'B'])).values;
        expect(values.placeholderRings).toEqual([]);
        expect(values.ringStartRadii[0]).toBe(INNER_RADIUS);
    });
});

describe('renderPlaceholderRings', () => {
    it('draws an outline and an inset band in the Community proportions, with no cells', () => {
        const g = placeholderRingGeometry({ innerR: 200, outerR: 388 });
        expect(g.outlineInnerR).toBe(208);
        expect(g.outlineOuterR).toBe(380);
        expect(g.bandInnerR).toBeCloseTo(200 + 188 * 0.24, 6);
        expect(g.bandOuterR).toBeCloseTo(388 - 188 * 0.24, 6);

        const svg = renderPlaceholderRings([{ innerR: 200, outerR: 388 }]);
        expect(svg).toContain('ert-placeholder-ring-outline');
        expect(svg).toContain('ert-placeholder-ring-band');
        expect(svg).toContain('pointer-events="none"');
        expect(svg).not.toContain('rt-void-cell');
        expect(svg).not.toContain('rt-scene');
        expect(svg).not.toContain('data-ring');
        expect(renderPlaceholderRings([])).toBe('');
    });

    it('is display only as rendered, and carries each ring\'s radii for the view\'s Create subplot control', () => {
        const svg = renderPlaceholderRings([{ innerR: 200, outerR: 388 }, { innerR: 388, outerR: 576 }]);
        // An exported image gets this markup as is: no control, no plus, not in the accessibility tree.
        expect(svg).toContain('aria-hidden="true"');
        expect(svg).toContain('pointer-events="none"');
        expect(svg).not.toContain('tabindex');
        expect(svg).not.toContain('ert-placeholder-ring-plus');
        expect(svg).toContain('data-inner-r="200" data-outer-r="388"');
        expect(svg).toContain('data-inner-r="388" data-outer-r="576"');
    });
});
