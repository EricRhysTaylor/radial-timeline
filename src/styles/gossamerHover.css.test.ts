import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Gossamer beat hover (Eric, 2026-12-15): every scene mutes to one level on both halves of
 * the wheel, other beats mute less than the scenes, and the scene number squares drawn over
 * a beat slice blend into it instead of turning into dark boxes.
 */

/** Every rule of a stylesheet as its selectors and its declarations (nested at-rule bodies are skipped). */
function rulesOf(file: string) {
    const css = readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
        selectors: selectors.split(',').map(s => s.trim().replace(/\s+/g, ' ')),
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
