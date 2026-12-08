import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, modalChain, type CascadeNode } from '../../tests/helpers/cssCascade';

/**
 * In Scene pulse analysis, a scene that fails turns its tile pink and writes the scene's name and
 * title on it. The text must read on that tile in both themes: 4.5:1 on every failed tile's own
 * background, the current one and the others, and where it crosses the tile's x icon. The other tiles
 * are then faded the same way in both themes, to keep the eye on the current scene. After that fade
 * the light theme reads weaker than the dark one (about 2:1 against 3:1 for a scene still to come):
 * fading toward white loses more than fading toward black. This works out the winning colours with
 * the cascade helper and measures them in Obsidian's default theme colours.
 */

type Rgb = [number, number, number];

/** Obsidian's default theme: the colours these rules use (also read from Obsidian Test, 2026-12-07). */
const THEMES = {
    'theme-dark': { '--background-primary': '#1e1e1e', '--text-normal': '#dadada', '--text-error': '#fb464c' },
    'theme-light': { '--background-primary': '#ffffff', '--text-normal': '#222222', '--text-error': '#e93147' },
} as const;
type Theme = keyof typeof THEMES;

const hex = (value: string): Rgb => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, part: number): Rgb => a.map((v, i) => v * part + b[i] * (1 - part)) as Rgb;
const luminance = (c: Rgb): number => {
    const [r, g, b] = c.map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

/** A colour as these rules write it: a hex, a theme variable, or color-mix of two of them. */
function resolveColor(value: string, theme: Theme): Rgb {
    const vars: Record<string, string> = THEMES[theme];
    const one = (part: string): Rgb => {
        const variable = /^var\((--[\w-]+)\)$/.exec(part.trim());
        if (variable && vars[variable[1]]) return hex(vars[variable[1]]);
        if (/^#[0-9a-f]{6}$/i.test(part.trim())) return hex(part.trim());
        throw new Error(`can't measure the colour "${part}" in ${theme}`);
    };
    const mixed = /^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/.exec(value.trim());
    return mixed ? mix(one(mixed[1]), one(mixed[3]), Number(mixed[2]) / 100) : one(value);
}

/** rgba(r, g, b, a) laid over a colour. */
function over(value: string, base: Rgb): Rgb {
    const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value.trim());
    if (!rgba) throw new Error(`can't measure the tile background "${value}"`);
    return mix([Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], base, Number(rgba[4]));
}

function tileChain(theme: Theme, tile: string[]): CascadeNode[] {
    return modalChain(theme, ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal'],
        ['ert-pulse-progress-body'], ['ert-pulse-progress-card', 'ert-glass-card'], ['ert-pulse-ruler-block'],
        ['ert-pulse-ruler-scroll', 'mod-styled-scrollbar'], ['ert-pulse-ruler-track'], tile);
}

/**
 * The text on its tile's own background (the tile over the modal background), before any fade; the
 * same where the text crosses the failed tile's x icon; and both after the tile's fade.
 */
function measure(theme: Theme, tile: string[], text: 'ert-pulse-ruler-value' | 'ert-pulse-ruler-label') {
    const tileStyle = cascade(tileChain(theme, tile), ['background', 'opacity']);
    const chain = [...tileChain(theme, tile), cascadeNode('div', 'ert-pulse-card-content'), cascadeNode('span', text)];
    const textStyle = cascade(chain, ['color', '-webkit-text-fill-color']);
    const iconHolder = cascade([...tileChain(theme, tile), cascadeNode('div', 'ert-pulse-card-icon-bg')], ['opacity']);
    const icon = cascade([...tileChain(theme, tile), cascadeNode('div', 'ert-pulse-card-icon-bg'), cascadeNode('svg')], ['color', 'opacity']);
    const page = hex(THEMES[theme]['--background-primary']);
    const fill = textStyle.won['-webkit-text-fill-color'];
    const ink = resolveColor(fill, theme);
    const plain = over(tileStyle.won.background, page);
    const iconStrength = Number(iconHolder.won.opacity ?? 1) * Number(icon.won.opacity ?? 1);
    const onIcon = mix(resolveColor(icon.won.color, theme), plain, iconStrength);
    const fade = Number(tileStyle.won.opacity ?? 1);
    return {
        undecided: [...tileStyle.undecided, ...textStyle.undecided, ...iconHolder.undecided, ...icon.undecided],
        color: textStyle.won.color,
        fill,
        opacity: tileStyle.won.opacity,
        ratio: contrast(ink, plain),
        overIcon: contrast(ink, onIcon),
        faded: contrast(mix(ink, page, fade), mix(plain, page, fade)),
    };
}

const CURRENT = ['ert-pulse-ruler-item', 'ert-status-error', 'ert-is-active'];
const FADED = ['ert-pulse-ruler-item', 'ert-status-error'];
const FADED_DONE = ['ert-pulse-ruler-item', 'ert-status-error', 'ert-is-complete'];

describe('A failed scene tile\'s text reads in both themes', () => {
    for (const text of ['ert-pulse-ruler-value', 'ert-pulse-ruler-label'] as const) {
        for (const theme of Object.keys(THEMES) as Theme[]) {
            for (const [name, tile] of [['current', CURRENT], ['still to come', FADED], ['passed', FADED_DONE]] as const) {
                it(`${text} on a ${name} failed tile, ${theme}: at least 4.5:1 before the fade, on the tile and over its icon`, () => {
                    const result = measure(theme, [...tile], text);
                    expect(result.undecided, 'rules this check cannot decide').toEqual([]);
                    expect(result.color, 'color and text fill agree').toBe(result.fill);
                    expect(result.ratio, 'on the tile').toBeGreaterThanOrEqual(4.5);
                    expect(result.overIcon, 'over the x icon').toBeGreaterThanOrEqual(4.5);
                });
            }
        }

        it(`${text} in the light theme comes from Obsidian's colours, not a fixed one`, () => {
            expect(measure('theme-light', CURRENT, text).fill).toMatch(/^(var|color-mix)\(/);
        });
    }

    it('the tiles other than the current one fade the same way in both themes', () => {
        for (const tile of [CURRENT, FADED, FADED_DONE]) {
            expect(measure('theme-light', tile, 'ert-pulse-ruler-value').opacity).toBe(measure('theme-dark', tile, 'ert-pulse-ruler-value').opacity);
        }
    });

    it('the dark theme keeps its pale pink text', () => {
        expect(measure('theme-dark', CURRENT, 'ert-pulse-ruler-value').fill).toBe('#ffe0e5');
    });
});
