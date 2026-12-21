import { describe, expect, it } from 'vitest';
import { cascadeOrder, placedTextLength, type MeasurableLabelText } from './BeatLabelAdjuster';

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

    it('leaves a one-letter or unmeasured label as the engine reports it', () => {
        expect(placedTextLength(labelOnArc({ advances: [9], spacing, radius, lengthsCountSpacing: false }), radius)).toBe(9);
        expect(placedTextLength(labelOnArc({ advances: [], spacing, radius, lengthsCountSpacing: false }), radius)).toBe(0);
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
