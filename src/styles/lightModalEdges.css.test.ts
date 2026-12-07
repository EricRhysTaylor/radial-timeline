import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Modal sections, badges, chips and inputs draw their edge in translucent white. That reads as a
 * light gray line in the dark theme and disappears in the light theme, so everything floats. Each
 * such edge needs a light-theme rule that uses Obsidian's border colour (see "Light theme: section
 * edges in modals" in modal.css). The few exceptions are listed below with what they are.
 */
const FILES = ['modal.css', 'pulse.css', 'book-designer.css', 'rt-ui.css', 'inquiry.css'];

/** Translucent white edges that stay as they are, with the reason. */
const KEEP_WHITE_EDGE: Record<string, string> = {
    '.ert-manuscript-range-handle': 'slider knob: a near-black circle, so it shows in both themes',
};

const BLOCK_START = '/* Light theme: section edges in modals.';
const BLOCK_END = '/* End light theme: section edges in modals. */';

type Side = 'top' | 'right' | 'bottom' | 'left';
const ALL_SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

/** border, border-color, border-top, border-top-color … but not a custom property such as --x-border. */
const BORDER_DECL = /(?<![-\w])border(?:-(top|right|bottom|left))?(-color)?\s*:\s*([^;]*)/g;
const LIGHT_COLOR = /^var\(--background-modifier-border(?:-hover|-focus)?\)$/;

interface Rule { file: string; selectors: string[]; body: string }

function stripComments(css: string): string {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function rulesOf(file: string, css: string): Rule[] {
    return [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
        file,
        selectors: match[1].split(',').map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean),
        body: match[2],
    }));
}

function read(file: string): string {
    return readFileSync(resolve(__dirname, file), 'utf8');
}

function sidesWhere(body: string, test: (value: string, isColorOnly: boolean) => boolean): Set<Side> {
    const sides = new Set<Side>();
    for (const [, side, colorOnly, value] of body.matchAll(BORDER_DECL)) {
        if (!test(value.trim(), Boolean(colorOnly))) continue;
        for (const s of side ? [side as Side] : ALL_SIDES) sides.add(s);
    }
    return sides;
}

/** Selectors outside a modal (the settings pane) are not part of this fix. */
const inModal = (selector: string): boolean => !selector.includes('ert-scope--settings');

/** `.theme-light X:not(:focus)` covers X: the :not() only leaves a focus or error colour alone. */
const baseOf = (lightSelector: string): string =>
    lightSelector.slice('.theme-light '.length).replace(/:not\([^()]*\)/g, '');

function whiteEdges(): Map<string, { file: string; sides: Set<Side> }> {
    const edges = new Map<string, { file: string; sides: Set<Side> }>();
    for (const file of FILES) {
        for (const rule of rulesOf(file, read(file))) {
            const sides = sidesWhere(rule.body, value => /rgba\(255,\s*255,\s*255/.test(value));
            if (sides.size === 0) continue;
            for (const selector of rule.selectors.filter(inModal)) {
                const known = edges.get(selector);
                edges.set(selector, { file, sides: new Set([...(known?.sides ?? []), ...sides]) });
            }
        }
    }
    return edges;
}

/** The fenced light block in modal.css, or '' when it is missing (the last test then fails). */
function lightBlock(): string {
    const css = read('modal.css');
    const start = css.indexOf(BLOCK_START);
    const end = css.indexOf(BLOCK_END);
    return start >= 0 && end > start ? css.slice(start, end) : '';
}

function lightEdges(): Map<string, Set<Side>> {
    const edges = new Map<string, Set<Side>>();
    for (const rule of rulesOf('modal.css', lightBlock())) {
        const sides = sidesWhere(rule.body, (value, isColorOnly) => isColorOnly && LIGHT_COLOR.test(value));
        for (const selector of rule.selectors) {
            const base = baseOf(selector);
            edges.set(base, new Set([...(edges.get(base) ?? []), ...sides]));
        }
    }
    return edges;
}

describe('Modal edges show in the light theme', () => {
    it('every translucent white edge has a light-theme edge in Obsidian\'s border colour, on every side it draws', () => {
        const light = lightEdges();
        const missing = [...whiteEdges()]
            .filter(([selector]) => !(selector in KEEP_WHITE_EDGE))
            .flatMap(([selector, { file, sides }]) => {
                const covered = light.get(selector) ?? new Set<Side>();
                const uncovered = [...sides].filter(side => !covered.has(side));
                return uncovered.length ? [`${file}: ${selector} (${uncovered.join(', ')})`] : [];
            });
        expect(missing).toEqual([]);
    });

    it('every light-theme edge belongs to a translucent white edge that still exists', () => {
        const white = whiteEdges();
        const orphans = [...lightEdges().keys()].filter(selector => !white.has(selector));
        expect(orphans).toEqual([]);
        const staleKeeps = Object.keys(KEEP_WHITE_EDGE).filter(selector => !white.has(selector));
        expect(staleKeeps).toEqual([]);
    });

    it('the light edges use Obsidian\'s colours only and touch nothing in the dark theme', () => {
        const block = lightBlock();
        expect(block, 'the fenced light block in modal.css').not.toBe('');
        const selectors = [...stripComments(block).matchAll(/([^{}]+)\{/g)]
            .flatMap(match => match[1].split(',').map(part => part.trim()).filter(Boolean));
        expect(selectors.length).toBeGreaterThan(0);
        expect(selectors.filter(selector => !selector.startsWith('.theme-light '))).toEqual([]);
        expect(stripComments(block)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    });

    it('loads before the files whose state colours must still win', () => {
        const bundle = read('../../scripts/bundle-css.mjs');
        const at = (file: string): number => bundle.indexOf(`'${file}'`);
        expect(at('modal.css')).toBeGreaterThanOrEqual(0);
        for (const later of ['rt-ui.css', 'inquiry.css', 'pulse.css', 'book-designer.css']) {
            expect(at(later), later).toBeGreaterThan(at('modal.css'));
        }
    });
});
