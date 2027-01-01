import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Drawn timeline content takes its colour from the timeline: the subplot
 * palette, the chapter-marker colour, the placeholder grays. It never takes
 * the Obsidian theme accent (Eric, 2026-11-26). Standard controls (buttons,
 * toggles, borders) may keep the accent, so this counts only SVG paint:
 * `fill` and `stroke` declarations that name `--interactive-accent` or
 * `--text-accent`.
 *
 * The numbers below are the uses that existed on 2026-12-24. A new one fails
 * this test. Paint it with the variable the main timeline uses for the same
 * thing. When you remove a use, lower its number here.
 */
const ACCENT_PAINT_ALLOWED: Record<string, number> = {
    'book-designer.css': 1,
    'chronologue-base.css': 1,
    'drag.css': 7,
    'indicators.css': 1,
    'inquiry.css': 1,
    'scene-when.css': 2,
    'scenes.css': 1,
    'timeline.css': 5,
    'timetable.css': 1,
};

const STYLES = join(__dirname, '..', 'src', 'styles');
const ACCENT_PAINT = /(?:^|[\s;{])(?:fill|stroke)\s*:[^;}]*--(?:interactive|text)-accent/g;

function stylesheets(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return stylesheets(path);
        return entry.name.endsWith('.css') ? [path] : [];
    });
}

function accentPaintCount(css: string): number {
    return css.replace(/\/\*[\s\S]*?\*\//g, '').match(ACCENT_PAINT)?.length ?? 0; // SAFE: no match means no accent paint
}

describe('timeline paint and the theme accent', () => {
    it('counts fill and stroke that name the accent, and nothing else', () => {
        expect(accentPaintCount('.a { fill: var(--interactive-accent); }')).toBe(1);
        expect(accentPaintCount('.a {\n  stroke: var(--rt-x, var(--text-accent));\n  fill: none;\n}')).toBe(1);
        expect(accentPaintCount('.a{fill:color-mix(in srgb, var(--interactive-accent) 8%, white)}')).toBe(1);
        expect(accentPaintCount('.a { color: var(--text-accent); border-color: var(--interactive-accent); }')).toBe(0);
        expect(accentPaintCount('.a { fill: var(--rt-placeholder-fill); background: var(--interactive-accent); }')).toBe(0);
        expect(accentPaintCount('/* fill: var(--interactive-accent); */ .a { fill: none; }')).toBe(0);
    });

    it('no stylesheet paints more with the theme accent than it did on 2026-12-24', () => {
        const found: Record<string, number> = {};
        for (const path of stylesheets(STYLES)) {
            const count = accentPaintCount(readFileSync(path, 'utf8'));
            if (count > 0) found[relative(STYLES, path)] = count;
        }
        expect(found).toEqual(ACCENT_PAINT_ALLOWED);
    });
});
