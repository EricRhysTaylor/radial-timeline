import { describe, expect, it } from 'vitest';
import { MAP_HEIGHT, MAP_WIDTH, projectPoint } from '../utils/worldMap';
import { estimateTextWidth, layoutPinLabels, pinHitRadii, PIN_CLOCK_SIZE, PIN_NAME_SIZE, type LabelBox, type PinLabelInput, type PinLabelPlacement } from './pinLabels';
import { pinLabelScale } from './SceneWhenModal';

function pinAt(name: string, lon: number, lat: number, clock = '11:45 PM Tue'): PinLabelInput & { name: string } {
    const [x, y] = projectPoint(lon, lat);
    return { name, x, y, nameWidth: estimateTextWidth(name, PIN_NAME_SIZE), clockWidth: clock ? estimateTextWidth(clock, PIN_CLOCK_SIZE) : 0 };
}

const overlaps = (a: LabelBox, b: LabelBox): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function distanceToBox(x: number, y: number, box: LabelBox): number {
    return Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
}

/**
 * No label covers another label or any pin, no label sits against another
 * place's pin (where it would read as that pin's), and every label stays on the map.
 */
function expectClear(pins: readonly PinLabelInput[], labels: readonly PinLabelPlacement[]): void {
    labels.forEach((label, i) => {
        const box = label.box;
        if (!box) return;
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(MAP_WIDTH);
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(MAP_HEIGHT);
        labels.forEach((other, j) => { if (j > i && other.box) expect(overlaps(box, other.box)).toBe(false); });
        pins.forEach((pin, j) => expect(distanceToBox(pin.x, pin.y, box)).toBeGreaterThanOrEqual(j === i ? 9 : 20));
    });
}

describe('Scene time map labels', () => {
    // The places a 9.0.0 check found piled up: Chicago at home, then six cities close together in Europe.
    const europe = [
        pinAt('Chicago', -87.63, 41.88, '4:45 PM Tue'),
        pinAt('London', -0.13, 51.5),
        pinAt('Dublin', -6.26, 53.35, '10:45 PM Tue'),
        pinAt('Paris', 2.35, 48.86),
        pinAt('Brussels', 4.35, 50.85),
        pinAt('Hamburg', 9.99, 53.55),
        pinAt('Rome', 12.5, 41.9),
    ];

    it('gives London, Dublin, Paris, Brussels, Hamburg and Rome each a label that covers no other', () => {
        const labels = layoutPinLabels(europe);
        expect(labels).toHaveLength(europe.length);
        expectClear(europe, labels);
        // Six cities this close still all show their name and clock, some on short leader lines.
        expect(labels.map(label => label.shows)).toEqual(Array(europe.length).fill('full'));
        expect(labels.some(label => label.leader)).toBe(true);
    });

    it('keeps every pin when there is no room, and keeps the clock for hover', () => {
        // Twenty places on one spot: some labels can't fit.
        const crowd = Array.from({ length: 20 }, (_, i) => pinAt(`Place ${i + 1}`, 2 + (i % 4) * 0.5, 48 + Math.floor(i / 4) * 0.5));
        const labels = layoutPinLabels(crowd);
        expect(labels).toHaveLength(20);
        expectClear(crowd, labels);
        expect(labels.some(label => label.shows !== 'full')).toBe(true);
        for (const label of labels) if (label.shows === 'none') expect(label.box).toBeNull();
    });

    it('draws two or three pins far apart as before: no leaders, above, or below by turns', () => {
        // Winter Letters: Minneapolis (home), Rome, London.
        const pins = [pinAt('Minneapolis', -93.27, 44.98, '4:45 PM Tue'), pinAt('Rome', 12.5, 41.9), pinAt('London', -0.13, 51.5, '10:45 PM Tue')];
        const labels = layoutPinLabels(pins);
        expectClear(pins, labels);
        expect(labels.every(label => label.shows === 'full' && !label.leader)).toBe(true);
        const above = labels.map((label, i) => label.y < pins[i].y);
        expect(above).toEqual([true, false, true]);
        // Straight above or below its pin, as the labels always sat.
        labels.forEach((label, i) => expect(label.x).toBe(pins[i].x));
    });

    it('puts Dublin’s label below, where the top edge would push its clock onto the pin', () => {
        const dublin = pinAt('Dublin', -6.26, 53.35);
        const [label] = layoutPinLabels([dublin]);
        expect(label.y).toBeGreaterThan(dublin.y);
    });

    it('turns a label the other way when it would leave the map', () => {
        const low = { x: 500, y: MAP_HEIGHT - 20, nameWidth: 80, clockWidth: 120 };
        const high = { x: 500, y: 40, nameWidth: 80, clockWidth: 120 };
        const [lowLabel] = layoutPinLabels([low]);
        const [highLabel] = layoutPinLabels([high]);
        expect(lowLabel.y).toBeLessThan(low.y);
        expect(highLabel.y).toBeGreaterThan(high.y);
    });

    it('draws labels larger on a narrow map and still keeps the six cities clear', () => {
        // At 390 px the map is about 270 px wide: labels drawn 1.68 times larger stay about 10 px tall.
        expect(pinLabelScale(538)).toBe(1);
        expect(pinLabelScale(270)).toBeCloseTo(1.685, 2);
        expect(pinLabelScale(120)).toBe(1.8);
        expect(pinLabelScale(0)).toBe(1);
        const scale = pinLabelScale(270);
        const big = europe.map(pin => ({ ...pin, nameWidth: pin.nameWidth * scale, clockWidth: pin.clockWidth * scale }));
        const labels = layoutPinLabels(big, scale);
        expectClear(big, labels);
        expect(labels.every(label => label.shows !== 'none')).toBe(true);
        // The bigger labels are as tall as the scale makes them.
        for (const label of labels) if (label.shows === 'full' && label.box) expect(label.box.bottom - label.box.top).toBeCloseTo(46 * scale, 5);
    });
});

describe('Scene time map pin hover areas', () => {
    // London and Brussels sit about 10 map units apart: hovering London must never give Brussels' clock.
    const pins = [pinAt('London', -0.13, 51.5), pinAt('Brussels', 4.35, 50.85), pinAt('Chicago', -87.63, 41.88)];

    it('gives each point the nearest pin: no two hover areas overlap', () => {
        for (const scale of [1, pinLabelScale(270)]) {
            const radii = pinHitRadii(pins, scale);
            const covering = (x: number, y: number): number[] => pins.flatMap((pin, i) => Math.hypot(pin.x - x, pin.y - y) < radii[i] ? [i] : []);
            // On London's dot, and just past it towards Brussels, only London's area answers.
            const [london, brussels] = pins;
            expect(covering(london.x, london.y)).toEqual([0]);
            expect(covering(london.x + (brussels.x - london.x) * 0.4, london.y + (brussels.y - london.y) * 0.4)).toEqual([0]);
            expect(covering(brussels.x, brussels.y)).toEqual([1]);
            pins.forEach((a, i) => pins.forEach((b, j) => {
                if (i < j) expect(radii[i] + radii[j]).toBeLessThanOrEqual(Math.hypot(a.x - b.x, a.y - b.y) + 1e-9);
            }));
            // A pin with room keeps the full ring.
            expect(radii[2]).toBe(20 * scale);
        }
    });
});
