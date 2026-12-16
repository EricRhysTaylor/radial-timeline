import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Narrative's character lanes step back with the muted scenes (Eric, 2026-12-16: on hover
 * the lanes stayed white after the muted scenes turned dark grey). Each way of muting the
 * scenes has its own colours, and the lanes take the colours of the one in force.
 */

/** Every rule of a stylesheet as its selectors and its declarations (nested at-rule bodies are skipped). */
function rulesOf(file: string) {
    const css = readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
        selectors: selectors.split(',').map(s => s.trim().replace(/\s+/g, ' ')),
        declarations: Object.fromEntries(body.split(';').map(d => d.split(':').map(p => p.trim())).filter(([k, v]) => k && v)) as Record<string, string>,
    }));
}

const lanes = rulesOf('character-lanes.css');

function declarationsFor(rules: ReturnType<typeof rulesOf>, selector: string) {
    const rule = rules.find(r => r.selectors.includes(selector));
    expect(rule, `no rule for ${selector}`).toBeDefined();
    return rule!.declarations;
}

describe('character lanes while a scene is hovered on the timeline', () => {
    // The scenes mute to the theme while a scene is hovered.
    const muted = declarationsFor(rulesOf('scenes.css'),
        '.radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment)');

    it('fill behind the lanes with the muted slice fill', () => {
        expect(declarationsFor(lanes, '.radial-timeline-svg.scene-hover .ert-character-lane-hover-backdrop').stroke).toBe(muted.fill);
    });

    it('draw the tracks and the other marks in the muted slice border', () => {
        expect(declarationsFor(lanes, '.radial-timeline-svg.scene-hover .ert-character-lane-track').stroke).toBe(muted.stroke);
        expect(declarationsFor(lanes, '.radial-timeline-svg.scene-hover .ert-character-lane-mark:not(:hover)').fill).toBe(muted.stroke);
    });

    it('never turn white', () => {
        const hoverRules = lanes.filter(r => r.selectors.some(s => /\.scene-hover(?![\w-])/.test(s)));
        expect(hoverRules.length).toBeGreaterThan(0);
        for (const rule of hoverRules) {
            for (const value of Object.values(rule.declarations)) {
                expect(value).not.toMatch(/white|#fff|--rt-color-empty-selected/i);
            }
        }
    });
});

describe('character lanes under a spotlight from another view', () => {
    // A Timetable row or canvas card mutes the scenes to near-white, with no theme rule.
    const spotlit = declarationsFor(rulesOf('base.css'),
        '.radial-timeline-container .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment)');

    it('step back to the spotlit slices, not to the hover colours', () => {
        expect(declarationsFor(lanes, '.radial-timeline-svg.ert-scene-spotlight .ert-character-lane-track').stroke).toBe(spotlit.fill);
        expect(declarationsFor(lanes, '.radial-timeline-svg.ert-scene-spotlight .ert-character-lane-mark').fill).toBe(spotlit.fill);
        expect(declarationsFor(lanes, '.radial-timeline-svg.ert-scene-spotlight .ert-character-lane-hover-backdrop').stroke).toBe('white');
    });
});
