import { describe, expect, it, vi } from 'vitest';
import { cascade, cascadeNode } from '../../../tests/helpers/cssCascade';
import { contrast, hex } from '../../../tests/helpers/colorContrast';
import { createSceneTitleInk } from './sceneTitleInk';
import { PULSE_GRADE_FILLS, PULSE_UNGRADED_FILL } from './SceneFill';

const tokens = cascade([cascadeNode('html')], [
    '--ert-color-white', '--ert-color-near-black', '--rt-legacy-black', '--rt-color-due',
    '--rt-grade-a-color', '--rt-grade-b-color', '--rt-grade-c-color', '--rt-grade-none-color',
]).won;

function palette(colors: Record<string, string>) {
    const getPropertyValue = vi.fn((name: string) => colors[name] ?? '');
    const getComputedStyle = vi.fn(() => ({ getPropertyValue }));
    const doc = { defaultView: { getComputedStyle }, body: {} } as unknown as Document; // SAFE: palette reads only computed properties
    return { doc, getComputedStyle, getPropertyValue };
}

describe('Scene title ink', () => {
    it('meets 4.5:1 for every gray and representative stage and subplot colors', () => {
        const ink = createSceneTitleInk();
        const grays = Array.from({ length: 256 }, (_, n) => '#' + n.toString(16).padStart(2, '0').repeat(3));
        for (const color of [...grays, '#ffdf81', '#28366a', '#98e6cd', '#ff0000', '#00f', '#0f0']) {
            const chosen = ink(color).slice(4, -1);
            const ratio = contrast(hex(tokens[chosen]), hex(color));
            expect(ratio, color).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('reads a token once per draw and follows new values across themes and windows', () => {
        const colors = { '--rt-color-working': '#ffeebb' };
        const { doc, getComputedStyle, getPropertyValue } = palette(colors);
        const ink = createSceneTitleInk(doc);
        expect(ink('#000')).toBe('var(--ert-color-white)');
        expect(getComputedStyle).not.toHaveBeenCalled();
        for (let i = 0; i < 500; i++) {
            expect(ink(i % 2 ? 'url(#plaidWorkingHouse)' : 'url(#plaidWorkingPress)')).toBe('var(--ert-color-near-black)');
        }
        expect(getPropertyValue).toHaveBeenCalledTimes(1);
        colors['--rt-color-working'] = '#102040';
        expect(createSceneTitleInk(doc)('url(#plaidWorkingPress)')).toBe('var(--ert-color-white)');
        const other = palette({ '--rt-color-working': '#fff' });
        expect(createSceneTitleInk(other.doc)('url(#plaidWorkingPress)')).toBe('var(--ert-color-near-black)');
    });

    it('shares resolved color decisions across separate redraws', () => {
        const createEl = vi.fn(() => ({ getContext: () => ({
            set fillStyle(value: string) { this.hex = value === 'rgb(249, 241, 228)' ? '#f9f1e4' : value; },
            get fillStyle() { return this.hex; },
            hex: '',
        }) }));
        const doc = { win: { createEl } } as unknown as Document; // SAFE: canvas stub for CSS color normalization
        for (let i = 0; i < 10; i++) {
            expect(createSceneTitleInk(doc)('rgb(249, 241, 228)')).toBe('var(--ert-color-near-black)');
        }
        expect(createEl).toHaveBeenCalledTimes(1);
    });

    it('uses the displayed grade or overdue color', () => {
        const { doc } = palette(tokens);
        const ink = createSceneTitleInk(doc);
        expect(ink(PULSE_GRADE_FILLS.A)).toBe('var(--ert-color-near-black)');
        expect(ink(PULSE_GRADE_FILLS.C)).toBe('var(--ert-color-white)');
        expect(ink('var(--rt-color-due, #000)')).toBe('var(--ert-color-near-black)');
    });

    it('gives heatmap titles the same ink before and after Obsidian adds the stylesheet', () => {
        const before = createSceneTitleInk(palette({}).doc);
        const after = createSceneTitleInk(palette(tokens).doc);
        for (const fill of [...Object.values(PULSE_GRADE_FILLS), PULSE_UNGRADED_FILL]) {
            expect(before(fill), fill).toBe(after(fill));
        }
        expect(before(PULSE_GRADE_FILLS.B)).toBe('var(--ert-color-near-black)');
    });

    it('leaves Gossamer scene titles white without consulting the palette', () => {
        const { doc, getComputedStyle } = palette(tokens);
        const ink = createSceneTitleInk(doc, 'gossamer');
        for (const paint of ['#efefef', '#111', 'url(#plaidWorkingPress)', 'var(--rt-grade-a-color)']) {
            expect(ink(paint)).toBe('var(--ert-color-white)');
        }
        expect(getComputedStyle).not.toHaveBeenCalled();
    });
});
