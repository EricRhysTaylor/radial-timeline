import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, modalChain, splitTop, type CascadeNode } from '../../tests/helpers/cssCascade';

/**
 * Scene pulse analysis shows a row of tiles, one per scene, each with the scene's number and title,
 * a grade badge once graded, and a faint icon behind. The text must read on every kind of tile:
 * still to come, current, passed; graded A, B or C; failed; and in summary mode waiting or done.
 *
 * In the light theme it must read as the author sees it, after the tile's fade: 4.5:1 on the tile
 * and where the text crosses the icon. The dark theme keeps its own colours and fade: a snapshot
 * pins every style this test reads there, taken from main before the light-theme fix.
 *
 * This works out the winning styles with the cascade helper and measures them in Obsidian's default
 * colours, read from Obsidian Test (Obsidian 1.15.1, 2026-12-07). The modal is taken as the page
 * background.
 */

type Rgb = [number, number, number];
type Theme = 'theme-light' | 'theme-dark';

const THEMES: Record<Theme, Record<string, string>> = {
    'theme-light': {
        '--background-primary': '#ffffff', '--text-normal': '#222222', '--text-muted': '#5c5c5c', '--text-error': '#e93147',
        '--color-green': '#08b94e', '--color-orange': '#ec7500', '--color-red': '#e93147',
    },
    'theme-dark': {
        '--background-primary': '#1c1c1c', '--text-normal': '#dadada', '--text-muted': '#b3b3b3', '--text-error': '#fb464c',
        '--color-green': '#44cf6e', '--color-orange': '#e9973f', '--color-red': '#fb464c',
    },
};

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

/** A colour as these rules write it, with its alpha: hex, var(), color-mix() of two, or rgba() (also rgba(var(--x, r, g, b), a)). */
function paint(value: string, theme: Theme): { rgb: Rgb; alpha: number } {
    const text = value.trim();
    const variable = /^var\((--[\w-]+)\)$/.exec(text);
    if (variable && THEMES[theme][variable[1]]) return { rgb: hex(THEMES[theme][variable[1]]), alpha: 1 };
    if (/^#[0-9a-f]{6}$/i.test(text)) return { rgb: hex(text), alpha: 1 };
    if (/^#[0-9a-f]{3}$/i.test(text)) return { rgb: hex(`#${[...text.slice(1)].map(d => d + d).join('')}`), alpha: 1 };
    if (text === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
    const mixed = /^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/.exec(text);
    if (mixed) return { rgb: mix(paint(mixed[1], theme).rgb, paint(mixed[3], theme).rgb, Number(mixed[2]) / 100), alpha: 1 };
    const rgba = /^rgba\((?:var\(--[\w-]+,\s*)?(\d+),\s*(\d+),\s*(\d+)\)?,\s*([\d.]+)\)$/.exec(text);
    if (rgba) return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: Number(rgba[4]) };
    throw new Error(`can't measure the colour "${value}" in ${theme}`);
}

/** A colour laid over another. */
const layer = (value: string, base: Rgb, theme: Theme): Rgb => {
    const { rgb, alpha } = paint(value, theme);
    return mix(rgb, base, alpha);
};

/** The colours a background shows: each stop of a gradient, or the one colour. None: the base itself. */
function stops(value: string | undefined): string[] {
    if (!value || value === 'none') return [];
    const gradient = /^linear-gradient\((.*)\)$/.exec(value.trim());
    if (!gradient) return [value];
    // Each part after the angle is a stop: its colour, then an optional position.
    return splitTop(gradient[1], ',').slice(/^-?[\d.]+deg$|^to /.test(splitTop(gradient[1], ',')[0]) ? 1 : 0)
        .map(stop => stop.replace(/\s+-?[\d.]+%$/, '').trim());
}
const backdrops = (value: string | undefined, base: Rgb, theme: Theme): Rgb[] => {
    const list = stops(value);
    return list.length ? list.map(stop => layer(stop, base, theme)) : [base];
};

const TRACK = (theme: Theme, tile: string[]): CascadeNode[] => modalChain(theme, ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal'],
    ['ert-pulse-progress-body'], ['ert-pulse-progress-card', 'ert-glass-card'], ['ert-pulse-ruler-block'],
    ['ert-pulse-ruler-scroll', 'mod-styled-scrollbar'], ['ert-pulse-ruler-track'], tile);

type Text = 'ert-pulse-ruler-value' | 'ert-pulse-ruler-label' | 'grade badge';

/** The lowest contrast of one text on one tile: on the tile and where it crosses the icon, as seen and before the fade. */
function measure(theme: Theme, tile: string[], text: Text, badge?: string) {
    const page = hex(THEMES[theme]['--background-primary']);
    const tileChain = TRACK(theme, tile);
    const tileStyle = cascade(tileChain, ['background', 'opacity']);
    const holder = cascade([...tileChain, cascadeNode('div', 'ert-pulse-card-icon-bg')], ['opacity']);
    const icon = cascade([...tileChain, cascadeNode('div', 'ert-pulse-card-icon-bg'), cascadeNode('svg')], ['color', 'opacity']);
    const content = [...tileChain, cascadeNode('div', 'ert-pulse-card-content')];
    const textChain = text === 'grade badge'
        ? [...content, cascadeNode('div', 'ert-pulse-grade', `ert-pulse-grade-${badge}`)]
        : [...content, cascadeNode('span', text)];
    const textStyle = cascade(textChain, ['color', '-webkit-text-fill-color', 'background', 'text-shadow']);
    const fade = Number(tileStyle.won.opacity ?? 1);
    const iconStrength = Number(holder.won.opacity ?? 1) * Number(icon.won.opacity ?? 1);

    let worst = { seen: Infinity, full: Infinity };
    for (const ground of backdrops(tileStyle.won.background, page, theme)) {
        const grounds = [ground];
        if (icon.won.color && iconStrength > 0) grounds.push(mix(paint(icon.won.color, theme).rgb, ground, iconStrength));
        for (const under of grounds) {
            const behind = text === 'grade badge' ? backdrops(textStyle.won.background, under, theme) : [under];
            for (const back of behind) {
                const fill = textStyle.won['-webkit-text-fill-color'] ?? textStyle.won.color;
                // Text filled with transparent shows its own background, clipped to the letters.
                const inks = fill === 'transparent' ? stops(textStyle.won.background) : [fill];
                if (inks.length === 0 || !inks[0]) throw new Error(`no colour to measure for ${text} on ${tile.join('.')} in ${theme}`);
                for (const ink of inks) {
                    const letters = layer(ink, back, theme);
                    worst = {
                        seen: Math.min(worst.seen, contrast(mix(letters, page, fade), mix(back, page, fade))),
                        full: Math.min(worst.full, contrast(letters, back)),
                    };
                }
            }
        }
    }
    if (!Number.isFinite(worst.seen)) throw new Error(`nothing measured for ${text} on ${tile.join('.')} in ${theme}`);
    return {
        undecided: [...tileStyle.undecided, ...holder.undecided, ...icon.undecided, ...textStyle.undecided],
        color: textStyle.won.color,
        fill: textStyle.won['-webkit-text-fill-color'],
        opacity: tileStyle.won.opacity,
        /** Everything this test reads, to pin the dark theme. */
        styles: {
            tileBackground: tileStyle.won.background, opacity: tileStyle.won.opacity,
            iconColor: icon.won.color, iconOpacity: icon.won.opacity, iconHolderOpacity: holder.won.opacity,
            color: textStyle.won.color, fill: textStyle.won['-webkit-text-fill-color'],
            textBackground: textStyle.won.background, textShadow: textStyle.won['text-shadow'],
        },
        ...worst,
    };
}

const BASE = 'ert-pulse-ruler-item';
const PLACES = [['still to come', []], ['current', ['ert-is-active']], ['passed', ['ert-is-complete']]] as const;
/** Every kind of tile SceneAnalysisProcessingModal makes (applyQueueStatus), with its grade badge if it has one. */
const KINDS: { name: string; classes: string[]; badge?: string }[] = [
    { name: 'not yet run', classes: [] },
    { name: 'graded A', classes: ['ert-grade-a'], badge: 'a' },
    { name: 'graded B', classes: ['ert-grade-b'], badge: 'b' },
    { name: 'graded C', classes: ['ert-grade-c'], badge: 'c' },
    { name: 'failed', classes: ['ert-status-error'] },
    { name: 'summary waiting', classes: ['ert-synopsis-pending'] },
    { name: 'summary done', classes: ['ert-synopsis-complete'] },
];

// Some checks below measure a whole row of tiles: each measure works out the cascade four times, so
// give them time when the full suite runs alongside.
describe('Scene pulse analysis tiles: the text reads', { timeout: 60_000 }, () => {
    for (const kind of KINDS) {
        for (const [place, placeClasses] of PLACES) {
            const tile = [BASE, ...kind.classes, ...placeClasses];
            const texts: Text[] = ['ert-pulse-ruler-value', 'ert-pulse-ruler-label', ...(kind.badge ? ['grade badge' as const] : [])];
            for (const text of texts) {
                it(`${kind.name}, ${place}, ${text}: light theme as seen at least 4.5:1`, () => {
                    const result = measure('theme-light', tile, text, kind.badge);
                    expect(result.undecided, 'rules this check cannot decide').toEqual([]);
                    if (result.fill && result.fill !== 'transparent') expect(result.color, 'color and text fill agree').toBe(result.fill);
                    expect(result.seen).toBeGreaterThanOrEqual(4.5);
                });
            }
        }
    }

    it('the light theme takes its text colours from Obsidian, not fixed ones', () => {
        for (const kind of KINDS) {
            for (const text of ['ert-pulse-ruler-value', 'ert-pulse-ruler-label'] as const) {
                expect(measure('theme-light', [BASE, ...kind.classes], text).fill, `${kind.name} ${text}`).toMatch(/^(var|color-mix)\(/);
            }
            if (kind.badge) expect(measure('theme-light', [BASE, ...kind.classes], 'grade badge', kind.badge).color).toMatch(/^color-mix\(/);
        }
    });

    it('in both themes, the current tile is never faded, whatever its kind', () => {
        for (const theme of ['theme-light', 'theme-dark'] as const) {
            for (const kind of KINDS) {
                expect(measure(theme, [BASE, ...kind.classes, 'ert-is-active'], 'ert-pulse-ruler-value').opacity, `${theme} ${kind.name}`).toBe('1');
            }
        }
    });

    it('in both themes, plain and waiting tiles other than the current one are faded; graded and finished ones are not until passed', () => {
        for (const theme of ['theme-light', 'theme-dark'] as const) {
            for (const classes of [[], ['ert-synopsis-pending'], ['ert-status-error']]) {
                expect(Number(measure(theme, [BASE, ...classes], 'ert-pulse-ruler-value').opacity), `${theme} ${classes}`).toBeLessThan(1);
            }
            for (const classes of [['ert-grade-a'], ['ert-grade-b'], ['ert-grade-c'], ['ert-synopsis-complete']]) {
                expect(measure(theme, [BASE, ...classes], 'ert-pulse-ruler-value').opacity, `${theme} ${classes}`).toBe('1');
            }
            for (const kind of KINDS) {
                expect(Number(measure(theme, [BASE, ...kind.classes, 'ert-is-complete'], 'ert-pulse-ruler-value').opacity), `${theme} ${kind.name} passed`).toBeLessThan(1);
            }
        }
    });

    it('the dark theme keeps every colour, shadow and fade it had', () => {
        const pinned: Record<string, unknown> = {};
        for (const kind of KINDS) {
            for (const [place, placeClasses] of PLACES) {
                for (const text of ['ert-pulse-ruler-value', 'ert-pulse-ruler-label', ...(kind.badge ? ['grade badge' as const] : [])] as Text[]) {
                    pinned[`${kind.name}, ${place}, ${text}`] = measure('theme-dark', [BASE, ...kind.classes, ...placeClasses], text, kind.badge).styles;
                }
            }
        }
        expect(pinned).toMatchSnapshot();
    });

    it('the dark failed tile still reads at 4.5:1 before the fade', () => {
        for (const [place, placeClasses] of PLACES) {
            expect(measure('theme-dark', [BASE, 'ert-status-error', ...placeClasses], 'ert-pulse-ruler-value').full, place).toBeGreaterThanOrEqual(4.5);
        }
    });
});
