import { describe, expect, it } from 'vitest';
import { badgeNow, pinBesideBadge, sceneNavigation, previewBox, previewHintArc, previewSection, previewWedgeSide, previewBoxSide } from './sceneNavigation';

describe('pin placement beside the number square', () => {
    it('clears the fitted badge and the double arrow at Happy Marriages', () => {
        const start = 4.609385942562076;
        const pin = pinBesideBadge(start, 1.5 * Math.PI, 665, 750, 22, 18);
        expect(pin).toMatchObject({ radius: 707.5, scale: 1 });
        if (!pin) throw Error('missing pin');
        expect((pin.angle - start) * pin.radius).toBeGreaterThan(22);
        // The arrow sits 15 units above the inner edge and grows by 35% on hover.
        expect(pin.radius - 10).toBeGreaterThan(665 + 15 + 13.5);
    });

    it('uses badge height on a vertical tangent and width on a horizontal tangent', () => {
        const top = pinBesideBadge(-Math.PI / 2, 0, 400, 500, 38, 20);
        const side = pinBesideBadge(0, Math.PI / 2, 400, 500, 38, 20);
        if (!top || !side) throw Error('missing pin');
        expect((top.angle + Math.PI / 2) * top.radius).toBeCloseTo(33);
        expect(side.angle * side.radius).toBeCloseTo(24);
    });

    it('spans narrow neighbours on both rings without shifting the pinned scene', () => {
        const start = -Math.PI / 2;
        for (const radius of [350, 700]) {
            const span = Math.PI * 2 / 1000;
            const pin = pinBesideBadge(start, start + span, radius - 45, radius + 45, 38, 18);
            if (!pin) throw Error('missing pin');
            expect(pin.angle).toBeCloseTo(start + span / 2, 8);
            expect(pin.scale).toBeGreaterThan(1.5);
            expect(pin.radius - pin.scale * 10).toBeGreaterThan(radius + 9);
            expect(pin.radius + pin.scale * 10).toBeLessThanOrEqual(radius + 45);
        }
    });

    it('moves outside the badge in a crowded slice and avoids invalid geometry', () => {
        const pin = pinBesideBadge(0, 0.04, 665, 750, 22, 18);
        expect(pin).toMatchObject({ angle: 0.02, radius: 735.25, scale: 1.475 });
        expect(pinBesideBadge(0, 0, 665, 750, 22, 18)).toBeUndefined();
    });
});

describe('the number square, read where it sits now', () => {
    it('reads the square\'s spoke and drawn size from its transform', () => {
        expect(badgeNow('translate(0, -500)', 22, 18)).toEqual({ start: -Math.PI / 2, width: 22, height: 18 });
        // A hovered title squeezes the act: the square moves and is drawn smaller.
        const squeezed = badgeNow('translate(300, 400) scale(0.5)', 30, 20);
        expect(squeezed).toEqual({ start: Math.atan2(400, 300), width: 15, height: 10 });
    });

    it('has no answer for a square with no place', () => {
        expect(badgeNow(null, 22, 18)).toBeUndefined();
        expect(badgeNow('', 22, 18)).toBeUndefined();
        expect(badgeNow('scale(2)', 22, 18)).toBeUndefined();
    });

    it('puts a Narrative or Progress pin beside the square, on the square\'s track', () => {
        const badge = badgeNow('translate(0, -600)', 22, 18);
        if (!badge) throw Error('missing badge');
        const pin = pinBesideBadge(badge.start, badge.start + 0.4, 550, 650, badge.width, badge.height);
        if (!pin) throw Error('missing pin');
        expect(pin.radius).toBe(600);
        // Past the square's half width (11) with a gap, and inside the scene.
        expect((pin.angle - badge.start) * pin.radius).toBeGreaterThan(11 + 4);
        expect(pin.angle).toBeLessThan(badge.start + 0.4);
    });
});

describe('pinned scene navigation', () => {
    const paths = ['one', 'two', 'three', 'four'];
    const hits = new Map([['one', true], ['four', true], ['beat', true]]);
    it('holds an unmatched scene between its previous and next matches', () => {
        expect(sceneNavigation(paths, 'two', hits)).toEqual({ previous: 'one', next: 'four', total: 2, index: -1 });
        expect(sceneNavigation(paths, 'two', new Map())).toEqual({ previous: undefined, next: undefined, total: 0, index: -1 });
    });
    it('recomputes the index in the active order without wrapping', () => {
        expect(sceneNavigation(paths, 'four', hits)).toMatchObject({ previous: 'one', next: undefined, index: 1 });
        expect(sceneNavigation([...paths].reverse(), 'four')).toMatchObject({ previous: undefined, next: 'three', index: 0 });
    });
});

describe('Chronologue marks with no scene borders', () => {
    it('keeps a mark whole on its side and splits one across the centre line', () => {
        expect(previewBoxSide({ x: -300, width: 40 })).toBe('left');
        expect(previewBoxSide({ x: -40, width: 40.3 })).toBe('left');
        expect(previewBoxSide({ x: 0.2, width: 40 })).toBe('right');
        expect(previewBoxSide({ x: -20, width: 40 })).toBe('split');
        expect(previewBoxSide({ x: 0, width: 0 })).toBeUndefined();
    });
});


describe('Narrative preview boundaries', () => {
    const bottom = Math.PI / 2;
    it('leaves each crossing cell whole and mutes only up to its reading-side edge', () => {
        for (const width of [0.06, 0.1, 0.4]) {
            expect(previewWedgeSide(0, bottom - width)).toBe('right');
            expect(previewWedgeSide(bottom - width, bottom + width / 2)).toBeUndefined();
            expect(previewWedgeSide(bottom + width / 2, Math.PI)).toBe('left');
        }
    });
    it('respects exact seams despite floating point drift and follows a crossing beat caption', () => {
        expect(previewWedgeSide(-bottom, bottom + 1e-14)).toBe('right');
        expect(previewWedgeSide(bottom - 1e-14, 3 * bottom)).toBe('left');
        expect(previewWedgeSide(bottom - 0.01, bottom + 0.01, true)).toBe('left');
    });
});

describe('curved hover sections', () => {
    it('keeps the full section between rim and hub on both sides', () => {
        for (const radius of [160, 360, 640]) for (const right of [true, false]) {
            const hub = radius * 0.27;
            const box = previewBox(radius, right);
            for (const height of [18, 72, 150]) {
                for (let top = box.y; top < box.y + box.height; top += 10) {
                    const bottom = Math.min(top + height, box.y + box.height);
                    const section = previewSection(radius, hub, right, top, bottom);
                    const x = box.x + section.left;
                    expect(section.width).toBeGreaterThan(0);
                    for (const edge of [x, x + section.width]) {
                        expect(Math.hypot(edge, Math.max(top, Math.min(0, bottom)))).toBeGreaterThan(hub);
                        expect(Math.hypot(edge, top)).toBeLessThan(radius);
                        expect(Math.hypot(edge, bottom)).toBeLessThan(radius);
                    }
                }
            }
        }
    });
    it('steps outwards toward the equator and mirrors a shared category indent', () => {
        const title = previewSection(400, 105, false, -250, -215);
        const clock = previewSection(400, 105, false, -205, -160);
        const other = previewSection(400, 105, true, -205, -160);
        expect(title.left).toBeGreaterThan(clock.left);
        expect(clock.left + clock.width + other.left).toBeCloseTo(400);
        expect(previewSection(400, 105, false, 160, 205)).toEqual(clock);
    });
});

describe('pin shortcut on the upper rim', () => {
    const parts = [
        { kind: 'word', width: 14 }, { kind: 'word', width: 18 },
        { kind: 'symbol', width: 16 }, { kind: 'word', width: 9 },
        { kind: 'symbol', width: 10 }, { kind: 'label', width: 47 }
    ];
    it('keeps the shortcut on one track on either side, clear of the outer number squares', () => {
        const upper = previewHintArc(500, true, parts);
        const other = previewHintArc(500, false, parts);
        expect(upper.track).toBe(other.track);
        expect(upper.track).toBeLessThan(450);
    });
    it('mirrors the arc while keeping the instruction in reading order and above the title', () => {
        for (const right of [false, true]) {
            const { track, angles } = previewHintArc(400, right, parts);
            expect(angles).toHaveLength(parts.length);
            let edge = -Infinity;
            angles.forEach((angle, index) => {
                expect(angle).not.toBeNull();
                const half = parts[index].width / (2 * track);
                expect(angle! - half).toBeGreaterThan(edge);
                edge = angle! + half;
                for (const a of [angle! - half, edge]) {
                    expect(Math.sign(a)).toBe(right ? 1 : -1);
                    expect(-Math.cos(a) * track + 9).toBeLessThan(previewBox(400, right).y);
                }
            });
        }
    });
    it('keeps the key and mouse visible across split sizes and long translations', () => {
        const visible = (radius: number, scale = 1) => previewHintArc(radius, true,
            parts.map(part => ({ ...part, width: part.width * scale }))).angles.map(angle => angle !== null);
        expect(visible(220)).toEqual([true, true, true, true, true, false]);
        expect(visible(160, 1.3)).toEqual([false, false, true, false, true, false]);
        expect(visible(400)).toEqual([true, true, true, true, true, true]);
    });
});
