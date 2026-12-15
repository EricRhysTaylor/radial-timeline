import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile } from '../types';
import { isWorldNightAt, planetLookOf, worldMapShapes, worldSunAt, worldZoneLongitude } from './planetLook';
import { nightSpans } from './planetTime';
import { worldClockMoment } from './worldClock';

const mars: PlanetaryProfile = {
    id: 'mars', label: 'Mars', hoursPerDay: 24.66, daysPerWeek: 7, daysPerYear: 668, epochOffsetDays: 0,
    zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }, { name: 'Olympus Station', offsetMinutes: 250 }],
};

/** The moment Jezero Base's clock reads `hours`:`minutes` on the first day of year 1. */
function onMainClock(hours: number, minutes = 0): number {
    const moment = worldClockMoment({ localYear: 1, localMonthIndex: 0, localDayOfMonth: 1, localHours: hours, localMinutes: minutes, localSeconds: 0 }, { offsetMinutes: 0 }, mars);
    if (moment === null) throw new Error('unreadable');
    return moment;
}

describe('a world’s look', () => {
    it('reads a look it draws, and draws a world plain when none is picked or the setting is unknown', () => {
        expect(planetLookOf({ looksLike: 'desert' })).toBe('desert');
        expect(planetLookOf({})).toBeNull();
        expect(planetLookOf({ looksLike: 'volcano' as never })).toBeNull();
    });

    it('gives the same world the same map every time, and different worlds different maps', () => {
        expect(worldMapShapes('desert', 'mars')).toEqual(worldMapShapes('desert', 'mars'));
        expect(worldMapShapes('desert', 'mars')).not.toEqual(worldMapShapes('desert', 'ellar'));
        expect(worldMapShapes(null, 'mars')).toEqual([]);
    });

    it('draws each look from its own shapes', () => {
        const kinds = (look: Parameters<typeof worldMapShapes>[0]) => [...new Set(worldMapShapes(look, 'x').map(shape => shape.kind))].sort();
        expect(kinds('desert')).toEqual(['cap', 'patch']);
        expect(kinds('airless-moon')).toEqual(['crater', 'patch']);
        expect(kinds('water')).toEqual(['ripple']);
        expect(kinds('gas-giant')).toEqual(['band']);
        expect(kinds('lava')).toEqual(['crack', 'patch']);
    });
});

describe('where a world’s places sit', () => {
    it('puts each zone at the longitude its offset gives it, the main clock at 0°', () => {
        expect(worldZoneLongitude(0, mars)).toBe(0);
        // Tharsis Gate: 30 minutes behind on a 24.66-hour sol is 7.3° west.
        expect(worldZoneLongitude(-30, mars)).toBeCloseTo(-7.3, 1);
        // Olympus Station: 4 h 10 m ahead is 60.8° east.
        expect(worldZoneLongitude(250, mars)).toBeCloseTo(60.8, 1);
        // Half a sol ahead or behind is the far side.
        expect(Math.abs(worldZoneLongitude(24.66 * 30, mars))).toBeCloseTo(180, 5);
    });
});

describe('a world’s sun', () => {
    it('is overhead at the main clock halfway through its day, and 90° west of it three quarters through', () => {
        // A 24.66-hour sol: its clock runs to 24:39, so midday is 12:19:48 and dusk 18:29:42.
        expect(worldSunAt(onMainClock(12, 19.8), mars).lon).toBeCloseTo(0, 1);
        expect(worldSunAt(onMainClock(18, 29.7), mars).lon).toBeCloseTo(-90, 0);
        expect(worldSunAt(onMainClock(12), mars).lat).toBe(0);
    });

    it('makes the same nights the Planet time lanes shade', () => {
        const day = { start: onMainClock(0), end: onMainClock(0) + 24.66 * 3_600_000 };
        for (const zone of mars.zones ?? []) {
            const lane = { kind: 'world' as const, name: zone.name, profile: mars, clock: { zone: zone.name, offsetMinutes: zone.offsetMinutes } };
            const nights = nightSpans(lane, day);
            const lon = worldZoneLongitude(zone.offsetMinutes, mars);
            for (let moment = day.start + 60_000; moment < day.end; moment += 17 * 60_000) {
                const inShadedNight = nights.some(night => moment >= night.start && moment < night.end);
                const nearEdge = nights.some(night => Math.abs(moment - night.start) < 120_000 || Math.abs(moment - night.end) < 120_000);
                if (!nearEdge) expect(isWorldNightAt(lon, moment, mars), `${zone.name} at ${moment}`).toBe(inShadedNight);
            }
        }
    });
});
