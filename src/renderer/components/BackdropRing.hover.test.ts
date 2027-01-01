import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleFiles, splitTop } from '../../../tests/helpers/cssCascade';

// While a scene is hovered, the backdrop ring mutes like the scenes around it
// (Eric, 2026-12-14: "make it dark gray like the scenes").
function rules(): Array<{ selector: string; body: string }> {
    const css = bundleFiles()
        .map(file => readFileSync(resolve(__dirname, '../../styles', file), 'utf8'))
        .join('\n')
        .replace(/\/\*[\s\S]*?\*\//g, '');
    const out: Array<{ selector: string; body: string }> = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(css)) !== null) {
        for (const selector of splitTop(m[1], ',')) out.push({ selector: selector.trim(), body: m[2] });
    }
    return out;
}

// Rules for the plain Chronologue wheel during a scene hover (Shift and Alien have their own).
const hoverRules = () => rules().filter(r => r.selector.includes('.scene-hover') && !r.selector.includes('[data-shift-mode="'));

describe('Backdrop ring at rest', () => {
    it('keeps the white label on a muted, lightness-limited version of the hover colour', () => {
        const all = rules();
        const band = all.find(r => r.selector === '.radial-timeline-container .rt-backdrop-segment');
        expect(band?.body).toContain('fill: oklch(from var(--rt-max-publish-stage-color) min(0.49, calc(l * 0.8)) calc(c * 0.72) h)');
        expect(band?.body).toContain('fill-opacity: 1');
        expect(all.find(r => r.selector === '.rt-backdrop-label')?.body).toContain('fill: white');
        for (const state of [':hover', '.rt-selected']) {
            const active = all.find(r => r.selector === '.radial-timeline-container .rt-backdrop-segment' + state);
            expect(active?.body).toContain('fill: var(--rt-max-publish-stage-color)');
            expect(active?.body).toContain('fill-opacity: 0.8');
        }
    });

    it('keeps the track and border theme colours with or without a scene hover', () => {
        const plain = rules().filter(r => r.selector.startsWith('.radial-timeline-svg:not([data-shift-mode]) '));
        expect(plain.find(r => r.selector.endsWith('.rt-backdrop-ring-background'))?.body).toContain('stroke: var(--background-secondary)');
        expect(plain.find(r => r.selector.endsWith('.rt-backdrop-border'))?.body).toContain('stroke: var(--background-modifier-border)');
    });
});

describe('Backdrop ring during a scene hover', () => {
    it('fills the backdrops that are not hovered with the same gray as the muted scenes', () => {
        const segment = hoverRules().filter(r => /\.rt-backdrop-segment:not\(:hover\)$/.test(r.selector));
        expect(segment.length).toBeGreaterThan(0);
        for (const r of segment) {
            expect(r.body).toContain('fill: var(--background-secondary)');
            expect(r.body).toContain('stroke: var(--background-modifier-border)');
        }
    });

    it('hides the overlap stripes and mutes the names of the backdrops not hovered', () => {
        expect(hoverRules().find(r => r.selector.endsWith('.rt-backdrop-overlap'))?.body).toContain('opacity: 0');
        expect(hoverRules().find(r => r.selector.endsWith(':not(:hover) .rt-backdrop-label'))?.body).toContain('fill: var(--text-muted)');
    });

    it('keeps the hovered backdrop\'s name white on its coloured band', () => {
        const hovered = hoverRules().filter(r => /\.rt-scene-group\[data-item-type="Backdrop"\]:hover \.rt-backdrop-label$/.test(r.selector));
        expect(hovered.map(r => r.body.includes('fill: var(--rt-color-empty)'))).toEqual([true]);
    });

    it('never paints a backdrop near-white while a scene is hovered', () => {
        const muted = hoverRules().filter(r => r.selector.includes('rt-backdrop') && !r.selector.includes(':hover .rt-backdrop-label'));
        expect(muted.filter(r => /--rt-color-empty(-selected)?\b|#(?:fff|efefef|cccccc)\b/i.test(r.body))).toEqual([]);
    });
});
