/*
 * The night side on the popover's world map, for known moments.
 */
import { describe, expect, it } from 'vitest';
import { isNightAt, MAP_HEIGHT, nightPath, nightPathFor, projectPoint, subsolarPoint } from './worldMap';
import { LAND_RINGS } from '../data/worldLand';

const minneapolis = { lat: 44.98, lon: -93.27 };
const rome = { lat: 41.9, lon: 12.5 };

describe('night side', () => {
    it('puts the sun over the Tropic of Cancer at the June solstice', () => {
        // 2024-06-20 20:51 UTC.
        const sun = subsolarPoint(Date.UTC(2024, 5, 20, 20, 51));
        expect(sun.lat).toBeCloseTo(23.44, 1);
    });

    it('puts the sun over the Greenwich meridian near noon UTC', () => {
        // On 2024-03-20 the equation of time is about −7.5 minutes: the sun crosses 0° at 12:07 UTC.
        const sun = subsolarPoint(Date.UTC(2024, 2, 20, 12, 7));
        expect(Math.abs(sun.lon)).toBeLessThan(0.5);
        expect(Math.abs(sun.lat)).toBeLessThan(0.5);
    });

    it('has Rome in the dark and Minneapolis in daylight at noon in Minneapolis', () => {
        // 2024-12-11 18:00 UTC: 12:00 PM in Minneapolis, 7:00 PM in Rome.
        const moment = Date.UTC(2024, 11, 11, 18, 0);
        expect(isNightAt(minneapolis.lat, minneapolis.lon, moment)).toBe(false);
        expect(isNightAt(rome.lat, rome.lon, moment)).toBe(true);
    });

    it('closes the night over the north pole in December and the south pole in June', () => {
        // The path runs along the dark pole's edge: the top of the map in December, the bottom in June.
        const ys = (path: string) => [...path.matchAll(/[ML]\s*-?[\d.]+ (-?[\d.]+)/g)].map(match => Number(match[1]));
        const december = ys(nightPath(Date.UTC(2024, 11, 11, 18, 0)));
        expect(december.filter(y => y === 0).length).toBeGreaterThanOrEqual(2);
        expect(december).not.toContain(MAP_HEIGHT);
        const june = ys(nightPath(Date.UTC(2024, 5, 21, 18, 0)));
        expect(june.filter(y => y === MAP_HEIGHT).length).toBeGreaterThanOrEqual(2);
        expect(june).not.toContain(0);
    });
});

describe('land outlines', () => {
    it('never jump across the 180° line, which a flat map draws as a line across the world', () => {
        const jumps: number[] = [];
        LAND_RINGS.forEach((ring, index) => {
            let lon = 0, lat = 0;
            for (let i = 0; i < ring.length; i += 2) {
                const next = lon + ring[i], nextLat = lat + ring[i + 1];
                // Along a pole is the map's own edge (Antarctica closes there).
                const alongPole = Math.abs(lat) === 900 && lat === nextLat;
                if (i > 0 && Math.abs(next - lon) > 1800 && !alongPole) jumps.push(index);
                lon = next; lat = nextLat;
                expect(Math.abs(lon)).toBeLessThanOrEqual(1800);
            }
        });
        expect(jumps).toEqual([]);
    });
});

/** Even-odd test of a point against a path made only of M, L and Z. */
function insidePath(d: string, [x, y]: [number, number]): boolean {
    const points = [...d.matchAll(/[ML]\s*(-?[\d.]+)[ ,](-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]);
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i], [xj, yj] = points[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

describe('the night shape on the map', () => {
    it('covers the Pacific on both edges when night crosses the 180° line', () => {
        // 3:00 PM in London on 2025-12-09: night is centred over the western Pacific.
        const moment = Date.UTC(2025, 11, 9, 15, 0);
        const d = nightPath(moment);
        for (const [lon, lat] of [[-175, 0], [175, 10], [-178, -40], [140, 35]]) {
            expect(isNightAt(lat, lon, moment)).toBe(true);
            expect(insidePath(d, projectPoint(lon, lat))).toBe(true);
        }
        expect(insidePath(d, projectPoint(0, 51.5))).toBe(false);
    });
});

describe('the night shape with the sun over the equator', () => {
    it('is the half of the globe between the two meridians 90° from the sun, pole to pole', () => {
        // A world with no seasons, or Earth at an equinox. The sun is over 0°.
        const d = nightPathFor({ lat: 0, lon: 0 });
        for (const [lon, lat] of [[95, 0], [-95, 0], [179, 60], [-179, -60], [120, 85], [-120, -85]]) {
            expect(insidePath(d, projectPoint(lon, lat)), `night at ${lon}, ${lat}`).toBe(true);
        }
        // Day reaches the meridians 90° each side at every latitude, not a narrower strip.
        for (const [lon, lat] of [[60, 0], [-60, 0], [85, 0], [-85, 0], [80, 45], [0, 85]]) {
            expect(insidePath(d, projectPoint(lon, lat)), `day at ${lon}, ${lat}`).toBe(false);
        }
    });

    it('matches the sun from the spring equinox round the year, everywhere but right at the night’s edge', () => {
        // 2025-03-20 09:01 UTC: the sun crosses the equator. Then the days after, as it climbs, and the solstices and autumn equinox.
        for (const days of [0, 0.5, 1, 2, 4, 7, 45, 92, 183, 275]) {
            const moment = Date.UTC(2025, 2, 20, 9, 1) + days * 86_400_000;
            const d = nightPath(moment);
            const sun = subsolarPoint(moment);
            for (let lon = -175; lon <= 175; lon += 10) {
                for (const lat of [-70, -40, 0, 40, 70]) {
                    const fromEdge = Math.abs(Math.abs(((lon - sun.lon + 540) % 360) - 180) - 90);
                    if (fromEdge < 6) continue;
                    expect(insidePath(d, projectPoint(lon, lat)), `day ${days}: ${lon}, ${lat}`).toBe(isNightAt(lat, lon, moment));
                }
            }
        }
    });

    it('stays in one piece when the night side doesn’t cross the map’s edge', () => {
        const d = nightPathFor({ lat: 0, lon: 90 });
        expect(d.match(/M/g)).toHaveLength(1);
        expect(insidePath(d, projectPoint(-90, 0))).toBe(true);
        expect(insidePath(d, projectPoint(90, 0))).toBe(false);
    });
});
