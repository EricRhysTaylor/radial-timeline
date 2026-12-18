import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitTop } from '../../tests/helpers/cssCascade';

/**
 * Translucent white edges (`rgba(255, 255, 255, ...)`) read as a faint gray line
 * in dark mode and vanish in light mode. Under the Instrument Panel modal system,
 * modal borders must use theme-native Obsidian tokens (`--background-modifier-border`,
 * etc.) directly so dark and light themes work without a `.theme-light` patch block.
 */
const FILES = ['modal.css', 'pulse.css', 'book-designer.css', 'rt-ui.css', 'inquiry.css'];

/** Translucent white edges that stay as they are, with the reason. */
const KEEP_WHITE_EDGE: Record<string, string> = {
    '.ert-manuscript-range-handle': 'slider knob: a near-black circle, so it shows in both themes',
};

type Side = 'top' | 'right' | 'bottom' | 'left';
const ALL_SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

/** border, border-color, border-top, border-top-color … but not a custom property such as --x-border. */
const BORDER_DECL = /(?<![-\w])border(?:-(top|right|bottom|left))?(-color)?\s*:\s*([^;]*)/g;

interface Rule { file: string; selectors: string[]; body: string }

function stripComments(css: string): string {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function rulesOf(file: string, css: string): Rule[] {
    return [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
        file,
        selectors: splitTop(match[1], ',').map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean),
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

/** A shared :is() rule still applies to the dialog. */
const inModal = (selector: string): boolean =>
    selector.includes('ert-scope--modal') || !selector.includes('ert-scope--settings');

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

describe('Modal edges use theme-native borders (no translucent white)', () => {
    it('no modal border draws in translucent white except explicit dark-fill exceptions', () => {
        const offending = [...whiteEdges()]
            .filter(([selector]) => !(selector in KEEP_WHITE_EDGE))
            .map(([selector, { file, sides }]) => `${file}: ${selector} (${[...sides].join(', ')})`);
        expect(offending).toEqual([]);
    });

    it('every kept exception still exists', () => {
        const white = whiteEdges();
        const staleKeeps = Object.keys(KEEP_WHITE_EDGE).filter(selector => !white.has(selector));
        expect(staleKeeps).toEqual([]);
    });
});
