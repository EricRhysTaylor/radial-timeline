import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Gossamer beat hover (Eric, 2026-12-15): every scene mutes to one level on both halves of
 * the wheel, other beats mute less than the scenes, and the scene number squares drawn over
 * a beat slice blend into it instead of turning into dark boxes.
 */

const css = readFileSync(resolve(__dirname, 'grid.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule as its selectors and its declarations. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
    selectors: selectors.split(',').map(s => s.trim().replace(/\s+/g, ' ')),
    declarations: Object.fromEntries(body.split(';').map(d => d.split(':').map(p => p.trim())).filter(([k, v]) => k && v)),
}));

const HOVER = '.radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover';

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

    it('does not draw the preview half-disc that left the hovered half brighter', () => {
        expect(valueFor('.radial-timeline-container:has(> .radial-timeline-svg[data-gossamer-mode="true"]) > .ert-scene-details:not(.is-pinned)::before', 'display')).toBe('none');
    });

    it('mutes the other beats less than the scenes and keeps the hovered beat at full strength', () => {
        const scenes = Number(valueFor(`${HOVER} .rt-scene-group:not([data-item-type="Beat"])`, 'opacity'));
        const otherBeats = Number(valueFor(`${HOVER} .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover)`, 'opacity'));
        expect(otherBeats).toBeGreaterThan(scenes);
        expect(otherBeats).toBeLessThan(1);
        // No Gossamer hover rule fades the hovered beat itself.
        const fadesHovered = rules.some(rule => rule.selectors.some(s => s.startsWith(HOVER) && /\.rt-gossamer-hover(?![\w-])/.test(s) && !s.includes(':not(.rt-gossamer-hover)')) && 'opacity' in rule.declarations);
        expect(fadesHovered).toBe(false);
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
