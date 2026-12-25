import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, splitTop } from '../../tests/helpers/cssCascade';

/**
 * Gossamer beat hover (Eric, 2026-12-15): every scene mutes to one level on both halves of
 * the wheel, other beats mute less than the scenes, and the scene number squares drawn over
 * a beat slice blend into it instead of turning into dark boxes.
 */

/** Every rule of a stylesheet as its selectors and its declarations (nested at-rule bodies are skipped). */
function rulesOf(file: string) {
    const css = readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
        selectors: splitTop(selectors, ',').map(s => s.trim().replace(/\s+/g, ' ')),
        declarations: Object.fromEntries(body.split(';').map(d => d.split(':').map(p => p.trim())).filter(([k, v]) => k && v)),
    }));
}

const rules = rulesOf('grid.css');
const allRules = readdirSync(__dirname).filter(file => file.endsWith('.css')).flatMap(rulesOf);

const HOVER = '.radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover';

/** The hovered beat's slice and name, or a group that holds them. */
const REACHES_SLICE = /\.rt-scene-group(?![\w-])|\.beats(?![\w-])|data-item-type="Beat"|\.rt-gossamer-hover|\.rt-storybeat-title|\.rt-scene-path|#timeline-(scene-layer|root)/;
/** The hovered beat's Gossamer marks, or the layer that holds them. */
const REACHES_MARKS = /#timeline-root|\.rt-gossamer-(layer|spokes?|dot|dot-center|dot-historical|score-text|beat-outline|range-segment|ideal-range)(?![\w-])/;

/** Whether a selector, active during a Gossamer hover, could reach the hovered beat or its marks. */
function fadesHoveredBeat(selector: string): boolean {
    const hover = /\.gossamer-hover(?![\w-])/.exec(selector);
    if (!hover) return false;
    const inside = selector.slice(hover.index + hover[0].length).trim();
    if (!inside) return true; // the whole wheel
    const sparesSlice = /:not\((\.rt-gossamer-hover|\[data-item-type="Beat"\])\)/.test(inside);
    const sparesMarks = /:not\(\.(rt-hover|rt-gossamer-spoke-hover)\)/.test(inside);
    return (REACHES_SLICE.test(inside) && !sparesSlice) || (REACHES_MARKS.test(inside) && !sparesMarks);
}

/** The value a rule with exactly this selector gives the property. */
function valueFor(selector: string, property: string): string | undefined {
    return rules.find(rule => rule.selectors.includes(selector) && property in rule.declarations)?.declarations[property];
}

describe('Gossamer beat hover', () => {
    it('mutes every scene, empty cell and number square to one level, whichever side of the wheel it is on', () => {
        const scenes = valueFor(`${HOVER} .rt-scene-group:not([data-item-type="Beat"])`, 'opacity');
        expect(scenes).toBeDefined();
        expect(valueFor(`${HOVER} .rt-void-cell`, 'opacity')).toBe(scenes);
        expect(valueFor(`${HOVER} .rt-number-squares`, 'opacity')).toBe(scenes);
        expect(Number(scenes)).toBeLessThan(0.3);
    });

    it('mutes the act and subplot labels, act borders and spokes outside the hub with the scenes', () => {
        const scenes = valueFor(`${HOVER} .rt-scene-group:not([data-item-type="Beat"])`, 'opacity');
        for (const part of ['.rt-act-label', '.act-border', '.subplot-labels-fixed', '.rt-subplot-dominance-flags', '.rt-month-spoke-line:not(.rt-inner-calendar-spoke)']) {
            expect(valueFor(`${HOVER} ${part}`, 'opacity'), part).toBe(scenes);
        }
    });

    it('does not draw the preview half-disc that left the hovered half brighter', () => {
        expect(valueFor('.radial-timeline-container > .radial-timeline-svg[data-gossamer-mode="true"] ~ .ert-scene-details:not(.is-pinned)::before', 'display')).toBe('none');
    });

    it('mutes the other beats less than the scenes and keeps the hovered beat at full strength', () => {
        const scenes = Number(valueFor(`${HOVER} .rt-scene-group:not([data-item-type="Beat"])`, 'opacity'));
        const otherBeats = Number(valueFor(`${HOVER} .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover)`, 'opacity'));
        expect(otherBeats).toBeGreaterThan(scenes);
        expect(otherBeats).toBeLessThan(1);
        // No Gossamer hover rule in any stylesheet fades the hovered beat or its Gossamer marks.
        expect(allRules.flatMap(rule => 'opacity' in rule.declarations ? rule.selectors.filter(fadesHoveredBeat) : [])).toEqual([]);
    });

    it('the full-strength check catches a broad rule that would fade the hovered beat', () => {
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-group[data-item-type="Beat"]`)).toBe(true);
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-group.beats`)).toBe(true);
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-group`)).toBe(true);
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-path`)).toBe(true);
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-group:not(.rt-hover)`)).toBe(true);
        expect(fadesHoveredBeat(`${HOVER} #timeline-scene-layer`)).toBe(true);
        expect(fadesHoveredBeat(HOVER)).toBe(true);
        expect(fadesHoveredBeat('.radial-timeline-svg.gossamer-hover .rt-gossamer-score-text')).toBe(true);
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover)`)).toBe(false);
        expect(fadesHoveredBeat(`${HOVER} .rt-scene-group:not([data-item-type="Beat"])`)).toBe(false);
        expect(fadesHoveredBeat('.radial-timeline-svg.gossamer-hover .rt-gossamer-score-text:not(.rt-hover)')).toBe(false);
        expect(fadesHoveredBeat('.radial-timeline-svg.gossamer-hover .rt-gossamer-spoke:not(.rt-gossamer-spoke-hover)')).toBe(false);
    });

    it('takes the box off the number squares, so one over a beat slice blends into the slice', () => {
        expect(valueFor(`${HOVER} .rt-number-squares .rt-number-square`, 'fill-opacity')).toBe('0');
    });

    it('keeps the hovered beat visible in a light theme', () => {
        expect(valueFor(`.theme-light ${HOVER} .rt-gossamer-beat-outline.rt-hover`, 'stroke')).toBe('var(--rt-max-publish-stage-color)');
        expect(valueFor(`.theme-light ${HOVER} .rt-gossamer-spoke.rt-gossamer-spoke-hover`, 'stroke')).toBe('var(--text-normal)');
        expect(valueFor(`.theme-light ${HOVER} .rt-scene-group.rt-gossamer-hover .rt-storybeat-title`, 'fill')).toBe('var(--text-normal)');
    });
});

describe('Gossamer plot', () => {
    const layer = cascadeNode('g', 'rt-gossamer-layer');
    function paint(tag: string, classes: string[], active = true) {
        const svg = cascadeNode('svg', 'radial-timeline-svg', ...(active ? ['gossamer-hover'] : []));
        return cascade([svg, layer, cascadeNode(tag, ...classes)], [
            'opacity', 'stroke', 'stroke-width', 'pointer-events', 'font-size', 'fill',
        ]).won;
    }

    it('dims crowded score dots with the other unselected scores', () => {
        expect(paint('circle', ['ert-score-dot']).opacity).toBe('0.3');
    });

    it('fades both runs and their spread without losing the historical line width', () => {
        const history = ['rt-gossamer-line', 'rt-gossamer-overlay'];
        expect(paint('path', history, false).opacity).toBe('var(--rt-gossamer-line-historical-opacity)');
        expect(paint('path', history)).toMatchObject({
            opacity: '0.3', 'stroke-width': 'var(--rt-gossamer-line-historical-width)',
        });
        expect(paint('path', ['rt-gossamer-line'])).toMatchObject({
            opacity: '0.3', 'stroke-width': 'var(--rt-gossamer-line-width)',
        });
        expect(paint('path', ['rt-gossamer-band']).opacity).toBe('0.3');
    });

    it('highlights the active historical dots without taking input away from scores', () => {
        expect(cascade([layer], ['pointer-events']).won['pointer-events']).toBe('none');
        expect(paint('circle', ['rt-gossamer-dot-historical']).opacity).toBe('0.3');
        const dot = paint('circle', ['rt-gossamer-dot-historical', 'rt-hover']);
        expect(dot).toMatchObject({ stroke: 'var(--ert-color-white)', 'stroke-width': '3px' });
        expect(dot.opacity).toBeUndefined();
        expect(paint('text', ['rt-gossamer-score-text', 'rt-hover', 'rt-gossamer-missing-data'])).toMatchObject({
            'pointer-events': 'all', 'font-size': 'max(20px, calc(1.25 * var(--ert-score-size, 0px)))', fill: 'var(--rt-gossamer-error-color)',
        });
    });

    it('preserves active range colors and the two levels of range label emphasis', () => {
        expect(paint('line', ['rt-gossamer-ideal-range'], false)['stroke-width']).toBe('6px');
        for (const [state, stroke] of [['in', '#00AA00'], ['above', '#CC00CC'], ['below', '#AA0000']]) {
            const segment = ['rt-gossamer-range-segment', `rt-${state}-range`];
            expect(paint('line', segment).opacity).toBe('0.3');
            for (const line of [paint('line', segment, false), paint('line', [...segment, 'rt-hover'])]) {
                expect(line).toMatchObject({ stroke, 'stroke-width': '6px' });
                expect(line.opacity ?? '1').toBe('1');
            }
        }
        expect(paint('text', ['rt-gossamer-range-value']).opacity).toBe('0.3');
        expect(paint('text', ['rt-gossamer-range-value', 'ert-hidden']).opacity).toBe('0.7');
    });
});
