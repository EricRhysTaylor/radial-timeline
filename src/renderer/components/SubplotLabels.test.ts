import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderSubplotLabels } from './SubplotLabels';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { assignSubplotColors, subplotColorCss } from '../utils/subplotColors';

// SAFE: minimal test fixture; renderSubplotLabels only reads settings.currentMode via getSubplotLabelText
const plugin = { settings: { currentMode: 'narrative' } } as unknown as PluginRendererFacade;

function render(masterSubplotOrder: string[], own: Map<string, string> = new Map()): string {
    const NUM_RINGS = masterSubplotOrder.length;
    const colors = assignSubplotColors(masterSubplotOrder.filter(name => name !== 'Backdrop'), own);
    return renderSubplotLabels({
        NUM_RINGS,
        ringStartRadii: Array.from({ length: NUM_RINGS }, (_, i) => 100 + i * 40),
        ringWidths: Array.from({ length: NUM_RINGS }, () => 30),
        masterSubplotOrder,
        subplotColorFor: name => subplotColorCss(colors.get(name)!),
        plugin,
    });
}

describe('renderSubplotLabels', () => {
    it('stamps each ring with the color it paints, for the subplot ring key', () => {
        const svg = render(['Main Plot', 'Voyage Home', 'Suitors']);
        // Outer ring (offset 0) is the highest ring index; palette slots follow subplot order.
        expect(svg).toContain('data-subplot-index="0" data-subplot-name="Main Plot" data-ring="2" data-subplot-color="var(--rt-subplot-colors-0)"');
        expect(svg).toContain('data-subplot-index="1" data-subplot-name="Voyage Home" data-ring="1" data-subplot-color="var(--rt-subplot-colors-1)"');
        expect(svg).toContain('data-subplot-index="2" data-subplot-name="Suitors" data-ring="0" data-subplot-color="var(--rt-subplot-colors-2)"');
    });

    it('stamps a subplot that has its own color with that color', () => {
        const svg = render(['Main Plot', 'Voyage Home', 'Suitors'], new Map([['Voyage Home', '#e93147']]));
        expect(svg).toContain('data-subplot-name="Voyage Home" data-ring="1" data-subplot-color="#e93147"');
        expect(svg).toContain('data-subplot-name="Suitors" data-ring="0" data-subplot-color="var(--rt-subplot-colors-1)"');
    });

    it('skips virtual backdrop rings without shifting other rings\' colors', () => {
        const svg = render(['Main Plot', 'Backdrop', 'Suitors']);
        expect(svg).not.toContain('data-subplot-name="Backdrop"');
        expect(svg).toContain('data-subplot-index="2" data-subplot-name="Suitors" data-ring="0" data-subplot-color="var(--rt-subplot-colors-1)"');
    });

    it('draws each name the way both browser engines place alike (iPad runs on WebKit)', () => {
        // Eric, 2026-12-21, on a real iPad: the big ring names lost letters and sat outside their rings.
        // WebKit drops letters from a stretched name anchored at the end of its path,
        // and ignores dominant-baseline on text that follows a path.
        const svg = render(['Main Plot', 'Voyage Home', 'Suitors']);
        const names = svg.match(/<text class="rt-subplot-ring-label-text"[^>]*>\s*<textPath[^>]*>/g) ?? [];
        expect(names).toHaveLength(3);
        for (const name of names) {
            expect(name).not.toContain('text-anchor');
            expect(name).not.toContain('startOffset');
            expect(name).toContain('dy="0.35em"');
            expect(name).toContain('lengthAdjust="spacingAndGlyphs"');
        }
        // The stretch fills the whole quarter arc, so a name still ends at 12 o'clock.
        // Outer ring: radii 180 to 210, mid-ring 195, a quarter of its circle.
        expect(names[0]).toContain(`textLength="${(195 * Math.PI / 2).toFixed(2)}"`);

        const css = readFileSync(fileURLToPath(new URL('../../styles/timeline.css', import.meta.url)), 'utf8');
        const rule = css.slice(css.indexOf('\n.rt-subplot-ring-label-text {'));
        expect(rule.slice(0, rule.indexOf('}'))).not.toMatch(/^\s*dominant-baseline\s*:/m);
    });

    it('paints the headlines over the scene fill and under the number squares and scene titles', () => {
        // Eric, 2026-12-08: the large ring names covered the squares and their numbers.
        const source = readFileSync(fileURLToPath(new URL('../TimelineRenderer.ts', import.meta.url)), 'utf8');
        const headlines = source.indexOf('svg += renderSubplotLabels(');
        expect(headlines).toBeGreaterThan(source.indexOf('svg += renderRings(ringRenderContext)'));
        expect(headlines).toBeLessThan(source.indexOf('svg += renderNumberSquares(numberSquareContext)'));
        expect(headlines).toBeLessThan(source.indexOf('<g class="ert-scene-foreground">'));
    });
});
