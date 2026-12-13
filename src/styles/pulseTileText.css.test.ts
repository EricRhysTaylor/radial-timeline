import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, modalChain, type CascadeNode } from '../../tests/helpers/cssCascade';

// Use Obsidian Test's default theme colours. Grade backgrounds and ink come
// from the same CSS as the scene hover. Test the winning styles for both
// the small queue buttons and the larger result, including the scene number.
type Rgb = [number, number, number];
type Theme = 'theme-light' | 'theme-dark';

const THEMES: Record<Theme, Record<string, string>> = {
    'theme-light': {
        '--background-secondary': '#f6f6f6', '--text-normal': '#222222', '--text-muted': '#5c5c5c',
    },
    'theme-dark': {
        '--background-secondary': '#262626', '--text-normal': '#dadada', '--text-muted': '#b3b3b3',
    },
};

const hex = (value: string): Rgb => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) as Rgb;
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

const tokens = cascade([cascadeNode('html')], [
    '--rt-grade-a-color', '--rt-grade-b-color', '--rt-grade-c-color', '--rt-legacy-black', '--rt-color-empty'
]).won;

function paint(value: string, theme: Theme): Rgb {
    const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    const rgb = name ? THEMES[theme][name] ?? tokens[name] : value;
    if (!/^#[0-9a-f]{6}$/i.test(rgb)) throw new Error('Unresolved paint ' + value);
    return hex(rgb);
}

function styles(chain: CascadeNode[], properties: string[]) {
    const result = cascade(chain, properties);
    expect(result.undecided).toEqual([]);
    expect(Number(result.won.opacity ?? 1)).toBe(1);
    return result.won;
}

describe.each(['theme-light', 'theme-dark'] as const)('Scene queue in %s', theme => {
    const card = modalChain(theme, ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal'],
        ['ert-pulse-progress-body'], ['ert-pulse-progress-card', 'ert-glass-card']);
    const track = [...card, cascadeNode('div', 'ert-pulse-ruler-track', 'mod-styled-scrollbar')];
    const tile = [...track, cascadeNode('div', 'ert-pulse-ruler-item')];

    it.each([false, true])('scene numbers are legible (active %s)', active => {
        const chain = active ? [...track, cascadeNode('div', 'ert-pulse-ruler-item', 'ert-is-active')] : tile;
        const base = styles(chain, ['background', 'color', 'opacity']);
        const number = styles([...chain, cascadeNode('span', 'ert-pulse-ruler-value')], ['color', 'opacity']);
        expect(contrast(paint(number.color ?? base.color, theme), paint(base.background, theme))).toBeGreaterThanOrEqual(4.5);
    });

    it.each(['A', 'B', 'C'])('grade %s uses the heat map colour with legible text', grade => {
        const attributes = { 'data-symbol': grade };
        const badge = { ...cascadeNode('button', 'ert-pulse-symbol', 'ert-pulse-mark'), attributes };
        const large = { ...cascadeNode('span', 'ert-pulse-symbol'), attributes };
        for (const chain of [[...tile, badge], [...card, cascadeNode('div', 'ert-pulse-result'), large]]) {
            const mark = styles(chain, ['color', 'background', 'opacity']);
            expect(mark['background']).toBe(`var(--rt-grade-${grade.toLowerCase()}-color)`);
            expect(contrast(paint(mark.color, theme), paint(mark['background'], theme))).toBeGreaterThanOrEqual(4.5);
        }
    });
});
