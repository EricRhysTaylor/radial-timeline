import { describe, expect, it } from 'vitest';
import { adjustBeatLabelsAfterRender, cascadeOrder, resizeGossamerNames, placedTextLength, type MeasurableLabelText } from './BeatLabelAdjuster';

/**
 * A label laid along an arc around the origin, the way a browser engine reports it.
 * Both engines place each letter after the one before it plus the letter spacing.
 * Chromium counts the spacing in its lengths; WebKit (iPad) leaves it out.
 */
function labelOnArc(options: { advances: number[]; spacing: number; radius: number; lengthsCountSpacing: boolean; startAngle?: number }): MeasurableLabelText {
    const { advances, spacing, radius, lengthsCountSpacing, startAngle = -2.5 } = options;
    const reported = (advance: number) => advance + (lengthsCountSpacing ? spacing : 0);
    const startOf = (index: number) => advances.slice(0, index).reduce((sum, advance) => sum + advance + spacing, 0);
    return {
        getComputedTextLength: () => advances.reduce((sum, advance) => sum + reported(advance), 0),
        getNumberOfChars: () => advances.length,
        getSubStringLength: (index: number, count: number) => advances.slice(index, index + count).reduce((sum, advance) => sum + reported(advance), 0),
        getStartPositionOfChar: (index: number) => {
            const angle = startAngle + startOf(index) / radius;
            // SAFE: the code under test reads x and y only
            return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) } as DOMPoint;
        },
    };
}

describe('placedTextLength', () => {
    // "The Case Arrives": 16 letters at 1.12px letter spacing, as measured on a real iPad.
    const advances = [9, 9.5, 8.8, 4, 9.6, 9.8, 8.9, 8.8, 4, 9.8, 9.3, 9.3, 4.2, 9.4, 8.8, 8.9];
    const spacing = 1.12;
    const radius = 690;
    const withSpacing = advances.reduce((sum, advance) => sum + advance + spacing, 0);

    it('is the engine\'s own length where that counts letter spacing (Mac)', () => {
        const label = labelOnArc({ advances, spacing, radius, lengthsCountSpacing: true });
        expect(label.getComputedTextLength()).toBeCloseTo(withSpacing, 6);
        expect(placedTextLength(label, radius)).toBeCloseTo(withSpacing, 6);
    });

    it('adds the letter spacing where the engine leaves it out (iPad), so the arc fits the last letter', () => {
        // Eric's iPad, 2026-12-21: "THE CASE ARRIVE" and "PRESSURE MOUNT" lost their last letter.
        const label = labelOnArc({ advances, spacing, radius, lengthsCountSpacing: false });
        const engineLength = label.getComputedTextLength();
        expect(engineLength).toBeCloseTo(withSpacing - advances.length * spacing, 6);
        // Everything up to the end of the last letter; the spacing after it carries no ink.
        expect(placedTextLength(label, radius)).toBeCloseTo(withSpacing - spacing, 6);
    });

    it('measures across the 9 o\'clock fold of atan2', () => {
        const label = labelOnArc({ advances, spacing, radius, lengthsCountSpacing: false, startAngle: Math.PI - 0.1 });
        expect(placedTextLength(label, radius)).toBeCloseTo(withSpacing - spacing, 6);
    });

    // A right-to-left name starts at the far end of its arc: each letter sits before the one it follows.
    it.each([['Mac', true], ['iPad', false]])('measures a Hebrew name the short way, not around the ring (%s)', (_device, lengthsCountSpacing) => {
        const widths: Record<string, number> = { ' ': 4, 'ו': 4.3, 'י': 4, 'ש': 11 };
        const hebrew = Array.from('שיא הסיפור', letter => widths[letter] ?? 8.5);
        const drawn = hebrew.reduce((sum, advance) => sum + advance + spacing, 0);
        for (const startAngle of [-2.5, Math.PI - 0.05]) {
            const leftToRight = labelOnArc({ advances: [...hebrew].reverse(), spacing, radius, lengthsCountSpacing, startAngle });
            const label: MeasurableLabelText = {
                ...leftToRight,
                getStartPositionOfChar: (index: number) => leftToRight.getStartPositionOfChar(hebrew.length - 1 - index),
                getSubStringLength: (index: number, count: number) => leftToRight.getSubStringLength(hebrew.length - index - count, count),
            };
            const length = placedTextLength(label, radius);
            expect(length).toBeGreaterThanOrEqual(drawn - spacing - 1e-6);
            expect(length).toBeLessThan(drawn + Math.max(...hebrew));
        }
    });

    it('leaves a one-letter or unmeasured label as the engine reports it', () => {
        expect(placedTextLength(labelOnArc({ advances: [9], spacing, radius, lengthsCountSpacing: false }), radius)).toBe(9);
        expect(placedTextLength(labelOnArc({ advances: [], spacing, radius, lengthsCountSpacing: false }), radius)).toBe(0);
    });
});

describe('measuring the labels on the ring', () => {
    it('puts every label on a long arc before it reads where the letters sit, so a short first arc never cuts one off', () => {
        const events: string[] = [];
        // Two labels as the renderer draws them: a short arc each, here 0.01 of a turn.
        const parts = ['a', 'b'].map((id, i) => {
            const attributes: Record<string, string> = { d: `M ${600 * Math.cos(i)} ${600 * Math.sin(i)} A 600 600 0 0 1 ${600 * Math.cos(i + 0.06)} ${600 * Math.sin(i + 0.06)}` };
            const path = {
                getAttribute: (name: string) => attributes[name] ?? null,
                setAttribute: (name: string, value: string) => { attributes[name] = value; if (name === 'd') events.push(`arc ${id}`); },
            };
            const textPath = {
                getAttribute: () => `#${id}`,
                getComputedTextLength: () => 80, getNumberOfChars: () => 8, getSubStringLength: () => 10,
                getStartPositionOfChar: (index: number) => { events.push(`measure ${id}`); return { x: 600 * Math.cos(i + index / 60), y: 600 * Math.sin(i + index / 60) }; },
            };
            return { path, label: { querySelector: () => textPath, getAttribute: () => null, style: { setProperty: () => undefined, removeProperty: () => undefined } }, textPath };
        });
        const container = {
            isConnected: true,
            ownerDocument: { visibilityState: 'visible' },
            querySelectorAll: (selector: string) => (selector.endsWith('textPath') ? parts.map(part => part.textPath) : parts.map(part => part.label)),
            querySelector: (selector: string) => (selector === 'svg.radial-timeline-svg' ? { getBoundingClientRect: () => ({ width: 800 }) }
                : selector === '#a' ? parts[0].path : selector === '#b' ? parts[1].path : null),
        };
        // SAFE: only the parts of the page that the measuring reads
        adjustBeatLabelsAfterRender(container as unknown as HTMLElement);
        const firstMeasure = events.findIndex(event => event.startsWith('measure'));
        expect(events.slice(0, firstMeasure)).toEqual(['arc a', 'arc b']);
        // Then each gets the arc that fits its name.
        expect(events.slice(-2)).toEqual(['arc a', 'arc b']);
    });
});

describe('Beat names that grow with the text size', () => {
    // Ten names around the ring. The length is measured at the size the renderer drew.
    const ring = (normalLength: number, labelScale: number, zoom = 1, mode = 'gossamer') => {
        const radius = 600;
        const names = Array.from({ length: 10 }, (_, i) => {
            const angle = -Math.PI / 2 + i * 2 * Math.PI / 10;
            const attributes: Record<string, string> = { d: `M ${(radius * Math.cos(angle)).toFixed(3)} ${(radius * Math.sin(angle)).toFixed(3)} A ${radius} ${radius} 0 0 1 0 0` };
            const style = new Map<string, string>();
            const group = { crowded: false, classList: { toggle: (_name: string, on: boolean) => { group.crowded = on; } } };
            const length = () => normalLength * labelScale * (parseFloat(style.get('font-size') ?? '') || 20 * labelScale) / (20 * labelScale);
            const textPath = {
                getAttribute: () => `#n${i}`, getComputedTextLength: length, getNumberOfChars: () => 1,
            };
            return {
                group, style, textPath,
                path: { getAttribute: (name: string) => attributes[name] ?? null, setAttribute: (name: string, value: string) => { attributes[name] = value; } },
                querySelector: () => textPath,
                getAttribute: (name: string) => name === 'font-size' ? String(20 * labelScale) : null,
                closest: () => group,
            };
        });
        const labels = names.map(name => ({ ...name, style: {
            setProperty: (key: string, value: string) => name.style.set(key, value),
            removeProperty: (key: string) => name.style.delete(key),
        } }));
        const svg = {
            dataset: { mode }, style: { getPropertyValue: () => String(labelScale) },
            getBoundingClientRect: () => ({ width: 800 }), getScreenCTM: () => ({ a: 1 / zoom, b: 0 }),
            ownerDocument: { win: { electronWindow: { webContents: { getZoomFactor: () => zoom } } } },
        } as unknown as SVGSVGElement; // SAFE: the fit reads the mode, the label scale, the transform and the zoom
        const container = {
            isConnected: true,
            ownerDocument: { visibilityState: 'visible' },
            querySelectorAll: (selector: string) => (selector.endsWith('textPath') ? names.map(name => name.textPath) : labels),
            querySelector: (selector: string) => (selector === 'svg.radial-timeline-svg' ? svg
                : names.find((_, i) => selector === `#n${i}`)?.path ?? null),
        };
        // SAFE: only the parts of the page that the measuring reads
        adjustBeatLabelsAfterRender(container as unknown as HTMLElement);
        return { svg, hidden: () => names.filter(name => name.group.crowded).length,
            sizes: () => new Set(names.map(name => Math.round(parseFloat(name.style.get('font-size') ?? '0')))) };
    };
    // The space from one beat to the next is 377 units.

    it('draws the larger names where they all fit', () => {
        const names = ring(200, 1.15);
        expect(names.hidden()).toBe(0);
        expect(names.sizes()).toEqual(new Set([23]));
    });

    it('keeps the normal size when larger names would drop one', () => {
        const names = ring(350, 1.15);
        expect(names.hidden()).toBe(0);
        expect(names.sizes()).toEqual(new Set([20]));
    });

    it('keeps Narrative names, In This Book names included, from running past a full turn', () => {
        expect(ring(200, 1.15, 1, 'narrative').sizes()).toEqual(new Set([23]));
        expect(ring(350, 1.15, 1, 'narrative').sizes()).toEqual(new Set([20]));
    });

    it('hides no more names when zoomed in', () => {
        // On a small wheel these names only just clear each other at the normal size.
        const small = 0.12;
        for (const zoom of [1, 1.2, 1.728]) {
            const names = ring(325, 1, zoom);
            resizeGossamerNames(names.svg, small / zoom);
            expect(names.hidden()).toBe(0);
        }
        const names = ring(325, 1);
        resizeGossamerNames(names.svg, small / 1.728);
        expect(names.hidden()).toBeGreaterThan(0);
    });

    it('decides again when the wheel changes size', () => {
        const names = ring(310, 1.15);
        expect(names.sizes()).toEqual(new Set([23]));
        resizeGossamerNames(names.svg, 0.12);
        expect(names.sizes()).toEqual(new Set([20]));
        expect(names.hidden()).toBe(0);
        resizeGossamerNames(names.svg, 1);
        expect(names.sizes()).toEqual(new Set([23]));
    });
});

const at = (pathId: string, fractionOfRing: number) => ({
    pathId,
    // Same convention as the renderer: 0 at 12 o'clock, clockwise, folded by atan2.
    originalStartAngle: Math.atan2(
        Math.sin(-Math.PI / 2 + 2 * Math.PI * fractionOfRing),
        Math.cos(-Math.PI / 2 + 2 * Math.PI * fractionOfRing)
    )
});

describe('cascadeOrder', () => {
    it('starts after the widest empty stretch of ring, so 9 o\'clock neighbours cascade', () => {
        // All Is Lost (75%) and Dark Night (77%) straddle 9 o'clock, where a
        // fixed seam split them; the widest gap is Midpoint (50%) to All Is Lost.
        const order = cascadeOrder([
            at('opening', 0), at('catalyst', 0.10), at('fun', 0.30), at('midpoint', 0.50),
            at('all-is-lost', 0.75), at('dark-night', 0.77), at('final', 0.98)
        ]).map((label) => label.pathId);
        expect(order).toEqual(['all-is-lost', 'dark-night', 'final', 'opening', 'catalyst', 'fun', 'midpoint']);
    });

    it('keeps every label exactly once', () => {
        expect(cascadeOrder([at('only', 0.4)]).map((label) => label.pathId)).toEqual(['only']);
        expect(cascadeOrder([])).toEqual([]);
    });
});
