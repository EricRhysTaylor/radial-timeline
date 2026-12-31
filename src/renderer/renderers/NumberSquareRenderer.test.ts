import { describe, expect, it, vi } from 'vitest';
import type { TimelineItem } from '../../types';
import type { SceneNumberInfo } from '../../utils/constants';
import { createSearchState } from '../../services/searchState';
import { computeCacheableValues } from '../utils/Precompute';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { renderNumberSquares } from './NumberSquareRenderer';

// Square width comes from glyphs measured in a live SVG; the Node test env has
// no DOM, and placement (what this file checks) does not depend on width.
vi.mock('../utils/FontMetricsCache', () => ({
    getNumberSquareWidthFromCache: (num: string) => num.length * 8,
}));

function makePlugin(settingsOverrides: Record<string, unknown> = {}) {
    return {
        settings: {
            publishStageColors: { Zero: '#9900ff', Author: '#3366ff', House: '#33aa44', Press: '#ffaa00' },
            subplotColors: ['#eeeeee'],
            enableAiSceneAnalysis: false,
            actCount: 1,
            ...settingsOverrides,
        },
        searchState: createSearchState(),
        openScenePaths: new Set<string>(),
        desaturateColor: (hex: string) => hex,
        calculateCompletionEstimate: () => null,
    };
}

function scene(number: number, subplot: string): TimelineItem {
    return {
        title: `${number} Scene ${number}`,
        path: `Book/${number} Scene ${number}.md`,
        date: '',
        subplot,
        actNumber: 1,
    };
}

/** Every number square in the SVG, as its label and distance from the center. */
function readSquares(svg: string): Array<{ number: string; radius: number }> {
    const pattern = /<g class="number-square-group"[^>]*transform="translate\(([-\d.e]+), ([-\d.e]+)\)">[\s\S]*?>(\d+)<\/text>/g;
    return Array.from(svg.matchAll(pattern), m => ({
        number: m[3],
        radius: Math.hypot(Number(m[1]), Number(m[2])),
    }));
}

describe('renderNumberSquares — All Scenes outer ring', () => {
    // Regression: the inner-ring pass skipped only a subplot literally named
    // 'Main Plot'. When the busiest subplot had any other name it took the
    // outer ring (compareSubplotOrder) yet was still squared again at that
    // ring's radius with its own Fill spacing, interleaving duplicate numbers
    // ("16 2 17 4 18 6 …") around the all-scenes ring.
    const cases = [
        { outerSubplot: 'Main Plot', alignment: 'fill' },
        { outerSubplot: "Ulysses's Homecoming", alignment: 'fill' },
        { outerSubplot: "Ulysses's Homecoming", alignment: 'sequence' },
    ];

    it.each(cases)('squares each scene once on the outer ring when it is "$outerSubplot" ($alignment)', ({ outerSubplot, alignment }) => {
        const plugin = makePlugin({ subplotAlignment: alignment });
        const scenes = [
            scene(1, outerSubplot),
            scene(2, 'Voyage'),
            scene(3, outerSubplot),
            scene(4, 'Voyage'),
            scene(5, outerSubplot),
            scene(6, outerSubplot),
        ];

        const values = computeCacheableValues(plugin as never, scenes, { viewMode: 'narrative', ownSubplotColors: new Map(), palette: DEFAULT_SETTINGS.subplotColors });
        expect(values.masterSubplotOrder).toEqual([outerSubplot, 'Voyage']);

        const svg = renderNumberSquares({
            plugin: plugin as never,
            viewMode: 'narrative',
            scenes,
            scenesByActAndSubplot: values.scenesByActAndSubplot,
            masterSubplotOrder: values.masterSubplotOrder,
            ringStartRadii: values.ringStartRadii,
            ringWidths: values.ringWidths,
            sceneGrades: new Map<string, string>(),
            sceneNumbersMap: new Map<string, SceneNumberInfo>(),
            numberSquareVisualResolver: null,
            shouldApplyNumberSquareColors: false,
        });

        const outerRing = values.masterSubplotOrder.length - 1;
        const outerRadius = values.ringStartRadii[outerRing] + values.ringWidths[outerRing] / 2;
        const squares = readSquares(svg);
        const onOuterRing = squares
            .filter(s => Math.abs(s.radius - outerRadius) < 0.5)
            .map(s => s.number)
            .sort((a, b) => Number(a) - Number(b));

        expect(onOuterRing).toEqual(['1', '2', '3', '4', '5', '6']);
        // Outer-subplot scenes live only on the outer ring; the other
        // subplot's scenes are squared there and again on their own ring.
        expect(squares).toHaveLength(scenes.length + 2);
    });

    it('carries each scene’s subplot color on its square, so drag outlines and lit squares wear it', () => {
        const plugin = makePlugin({ subplotAlignment: 'fill' });
        const scenes = [scene(1, 'Main Plot'), scene(2, 'Voyage')];
        const values = computeCacheableValues(plugin as never, scenes, { viewMode: 'narrative', ownSubplotColors: new Map([['Voyage', '#e93147']]), palette: DEFAULT_SETTINGS.subplotColors });
        expect(values.subplotColors.get('Voyage')).toEqual({ kind: 'own', color: '#e93147' });
        const svg = renderNumberSquares({
            plugin: plugin as never,
            viewMode: 'narrative',
            scenes,
            scenesByActAndSubplot: values.scenesByActAndSubplot,
            masterSubplotOrder: values.masterSubplotOrder,
            ringStartRadii: values.ringStartRadii,
            ringWidths: values.ringWidths,
            sceneGrades: new Map<string, string>(),
            sceneNumbersMap: new Map<string, SceneNumberInfo>(),
            numberSquareVisualResolver: item => ({ subplotColor: item.subplot === 'Voyage' ? '#e93147' : 'var(--rt-subplot-colors-0)' }),
            shouldApplyNumberSquareColors: true,
        });
        expect(svg).toContain('style="--rt-number-stroke-color: #e93147"'); // SAFE: inline style used for the square's subplot color variable the render emits
        expect(svg).not.toContain('data-subplot-idx');
    });
});

describe('renderNumberSquares — grade fill, Missing When and size', () => {
    function render(viewMode: string, scenes: TimelineItem[]) {
        const plugin = makePlugin({ subplotAlignment: 'fill' });
        const values = computeCacheableValues(plugin as never, scenes, { viewMode, ownSubplotColors: new Map(), palette: DEFAULT_SETTINGS.subplotColors });
        return renderNumberSquares({
            plugin: plugin as never,
            viewMode,
            scenes,
            scenesByActAndSubplot: values.scenesByActAndSubplot,
            masterSubplotOrder: values.masterSubplotOrder,
            ringStartRadii: values.ringStartRadii,
            ringWidths: values.ringWidths,
            sceneGrades: new Map<string, string>(),
            sceneNumbersMap: new Map<string, SceneNumberInfo>(),
            numberSquareVisualResolver: null,
            shouldApplyNumberSquareColors: false,
        });
    }

    /** The class of each square's rect, keyed by its number. */
    function squareClasses(svg: string): Map<string, string> {
        const pattern = /<rect[\s\S]*?class="([^"]*)"[\s\S]*?<text[\s\S]*?>(\d+)<\/text>/g;
        return new Map(Array.from(svg.matchAll(pattern), m => [m[2], m[1]]));
    }

    it('puts the Pulse grade on the square, so the square takes the grade fill', () => {
        const graded = { ...scene(1, 'Main Plot'), currentSceneAnalysis: '1 B / Tension sags midway' };
        const svg = render('narrative', [graded, scene(2, 'Main Plot'), scene(3, 'Voyage')]);
        const classes = squareClasses(svg);
        expect(classes.get('1')).toContain('rt-grade-B');
        expect(classes.get('2')).not.toContain('rt-grade-');
    });

    it('leaves the red Missing When fill off the square outside Chronologue', () => {
        const missing = { ...scene(1, 'Main Plot'), missingWhen: true, status: 'Working' };
        for (const mode of ['narrative', 'progress', 'gossamer']) {
            const svg = render(mode, [missing, scene(2, 'Main Plot'), scene(3, 'Voyage')]);
            expect(svg).toContain('>1</text>');
            expect(svg).not.toContain('rt-missing-when');
        }
    });

    it('grows the squares on a book with few, wide rings', () => {
        const svg = render('narrative', [scene(1, 'Main Plot'), scene(2, 'Voyage'), scene(3, 'Main Plot')]);
        expect(svg).toMatch(/--rt-number-square-scale: (1\.\d+|2)"/);
        const heights = Array.from(svg.matchAll(/height="([\d.]+)"/g), m => Number(m[1]));
        expect(Math.max(...heights)).toBeGreaterThan(18);
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(18);
    });
});

describe('renderNumberSquares — a crowded book', () => {
    function render(count: number) {
        const plugin = makePlugin({ subplotAlignment: 'fill' });
        const scenes = Array.from({ length: count }, (_, i) => scene(i + 1, i % 2 ? 'Voyage' : 'Main Plot'));
        const values = computeCacheableValues(plugin as never, scenes, { viewMode: 'narrative', ownSubplotColors: new Map(), palette: DEFAULT_SETTINGS.subplotColors });
        return renderNumberSquares({
            plugin: plugin as never,
            viewMode: 'narrative',
            scenes,
            scenesByActAndSubplot: values.scenesByActAndSubplot,
            masterSubplotOrder: values.masterSubplotOrder,
            ringStartRadii: values.ringStartRadii,
            ringWidths: values.ringWidths,
            sceneGrades: new Map<string, string>(),
            sceneNumbersMap: new Map<string, SceneNumberInfo>(),
            numberSquareVisualResolver: null,
            shouldApplyNumberSquareColors: false,
        });
    }
    const squares = (svg: string) => Array.from(svg.matchAll(/<rect[^>]*class="(rt-number-square[^"]*)"[^>]*>/g), m => m[1]);
    const marks = (svg: string) => Array.from(svg.matchAll(/class="ert-scene-mark[ "]/g));

    it('gives every scene a mark on each of its rings and hides most numbers without removing them', () => {
        const svg = render(1000);
        const all = squares(svg);
        expect(all).toHaveLength(1500);
        expect(marks(svg)).toHaveLength(1500);
        const shown = all.filter(classes => !classes.includes('ert-number-thinned'));
        expect(shown.length).toBeGreaterThan(10);
        expect(shown.length).toBeLessThan(150);
        // Hidden squares are drawn last, so one that shows on hover sits on top.
        expect(all.slice(0, shown.length)).toEqual(shown);
    });

    it('draws an ordinary book with every number and no marks', () => {
        const svg = render(61);
        expect(squares(svg)).toHaveLength(91);
        expect(svg).not.toContain('ert-number-thinned');
        expect(svg).not.toContain('ert-scene-marks');
    });
});
