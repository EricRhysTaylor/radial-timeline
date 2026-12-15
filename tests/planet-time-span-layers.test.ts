import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * Planet time's "The book's span" (modals/PlanetTimeView): the dashed link line
 * between the two link scenes is drawn after the row that holds its pill, and
 * the time bar is drawn after everything. Without a layer of their own, both
 * lines cross the pill's words and the link scenes' names. And the time bar ran
 * down through the world's dates and its link scene's name under the bar.
 */

const css = readFileSync(new URL('../src/styles/planet-time.css', import.meta.url), 'utf8');

/** Every declaration of the rules whose selector list holds exactly `selector`, later rules winning. */
function declarations(selector: string): Record<string, string> {
    const found: Record<string, string> = {};
    for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = match[1].split(',').map(part => part.trim());
        if (!selectors.includes(selector)) continue;
        for (const line of match[2].split(';')) {
            const at = line.indexOf(':');
            if (at > 0) found[line.slice(0, at).trim()] = line.slice(at + 1).trim();
        }
    }
    return found;
}

function zIndex(selector: string): number {
    const value = declarations(selector)['z-index'];
    return value === undefined ? 0 : Number(value);
}

describe('Planet time: the book\'s span keeps its words clear of its lines', () => {
    it('draws the link pill above the dashed link line and the time bar', () => {
        expect(zIndex('.ert-planet-time__pill')).toBeGreaterThan(zIndex('.ert-planet-time__link'));
        expect(zIndex('.ert-planet-time__pill')).toBeGreaterThan(zIndex('.ert-planet-time__cursor'));
        expect(declarations('.ert-planet-time__pill').background).toBeDefined();
    });

    it('draws each link scene\'s name above both lines, on the panel\'s colour', () => {
        expect(zIndex('.ert-planet-time__dot-label')).toBeGreaterThan(zIndex('.ert-planet-time__link'));
        expect(zIndex('.ert-planet-time__dot-label')).toBeGreaterThan(zIndex('.ert-planet-time__cursor'));
        expect(declarations('.ert-planet-time__dot-label').background).toBe('var(--background-secondary)');
    });

    it('ends the time bar at the bottom of the world\'s bar, above the world\'s dates and its link scene\'s name', () => {
        const stage = declarations('.ert-planet-time__stage');
        // Earth's dates, Earth's bar, the middle row and the world's bar: the rows above the world's dates.
        const rows = stage['grid-template-rows'].split(/\s+/).map(row => Number.parseFloat(row));
        const bars = rows.slice(0, 4).reduce((sum, row) => sum + row, 0);
        expect(stage['--ert-planet-time-bars']).toBe(`${bars}px`);
        const cursor = declarations('.ert-planet-time__stage .ert-planet-time__cursor');
        expect(cursor.bottom).toBe('auto');
        expect(cursor.height).toBe('var(--ert-planet-time-bars)');
        expect(declarations('.ert-planet-time__link').height).toBe('var(--ert-planet-time-bars)');
    });
});
