import { describe, expect, it } from 'vitest';
import { FLOATING_ZONE, parseWorldZoneName } from './timeZones';
import { chooseSceneZone, homeZoneOf, isZoneProblem, readSceneTime } from './sceneClock';
import { zoneProblemMessage } from './sceneClockLabel';
import { createMarsPlanetaryProfile } from './planetaryMars';
import {
    cleanWorldZones, formatWorldZones, parseWorldZones, resolveWorldZone, worldClockAt, worldClockLine, worldClockMoment,
} from './worldClock';
import type { PlanetaryProfile } from '../types';

/** Mars as an author sets it up: Jezero Base on the main clock, Tharsis Gate 30 minutes behind. */
function mars(overrides: Partial<PlanetaryProfile> = {}): PlanetaryProfile {
    return {
        ...createMarsPlanetaryProfile(),
        zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }],
        ...overrides,
    };
}

const THARSIS = { name: 'Tharsis Gate', path: 'Place/Mars/Tharsis Gate.md', zoneText: 'Mars / Tharsis Gate' };

// Eric, 2026-12-11: a Place note's Time zone says which world the place is on; its folder never does.
describe('which world a Time zone is on', () => {
    it('reads World / Zone as another world', () => {
        expect(parseWorldZoneName('Mars / Tharsis Gate')).toEqual({ world: 'Mars', zone: 'Tharsis Gate' });
        expect(parseWorldZoneName('Kepler-442b/North Shelf')).toEqual({ world: 'Kepler-442b', zone: 'North Shelf' });
    });

    it('never takes a standard Earth zone, or a typo of one, for another world', () => {
        expect(parseWorldZoneName('Europe/London')).toBeNull();
        expect(parseWorldZoneName('Europe/Londn')).toBeNull();
        expect(parseWorldZoneName('America/Chicgo')).toBeNull();
        expect(parseWorldZoneName('CST')).toBeNull();
    });

    it('reads the world from the property alone: an Earth place in a Mars folder stays on Earth', () => {
        const choice = chooseSceneZone({
            sceneZone: undefined,
            places: [{ name: 'London', path: 'Place/Mars/London.md', zoneText: 'Europe/London' }],
            homeTimeZone: 'America/Chicago',
            worlds: [mars()],
        });
        expect(choice).toMatchObject({ zone: { kind: 'earth', id: 'Europe/London' }, source: 'place' });
    });
});

// Eric, 2026-12-14: "We determine the conversion back and forth between the planets and relative time zones."
describe('a scene on another world, linked to Earth', () => {
    it('reads its Earth-date When on the book’s home clock, so no existing scene moves', () => {
        const choice = chooseSceneZone({ sceneZone: undefined, places: [THARSIS], homeTimeZone: 'America/Chicago', worlds: [mars()] });
        expect(isZoneProblem(choice)).toBe(false);
        if (isZoneProblem(choice)) return;
        expect(choice).toMatchObject({
            zone: { kind: 'earth', id: 'America/Chicago' }, source: 'place', placeName: 'Tharsis Gate',
            world: { worldId: 'mars-template', world: 'Mars', zone: 'Tharsis Gate', offsetMinutes: -30 },
        });
        const read = readSceneTime('2025-12-11 08:00', choice, { kind: 'earth', id: 'America/Chicago' });
        // 8:00 AM in Chicago is 14:00 UTC.
        expect(read?.clock.moment).toBe(Date.UTC(2025, 11, 11, 14, 0));
        expect(read?.clock.world?.zone).toBe('Tharsis Gate');
        expect(read?.clock.away).toBe(false);
    });

    it('reads the When as written in a book with no Home time zone', () => {
        const choice = chooseSceneZone({ sceneZone: 'Mars / Jezero Base', places: [], homeTimeZone: undefined, worlds: [mars()] });
        expect(choice).toMatchObject({ zone: { kind: 'floating' }, source: 'scene', world: { zone: 'Jezero Base', offsetMinutes: 0 } });
    });

    it('matches the world and zone names without regard to case', () => {
        expect(resolveWorldZone({ world: 'mars', zone: 'tharsis gate' }, [mars()])).toMatchObject({ world: 'Mars', zone: 'Tharsis Gate' });
    });

    it('a Home time zone on another world reads the book’s Earth dates as written', () => {
        const choice = chooseSceneZone({ sceneZone: undefined, places: [], homeTimeZone: 'Mars / Jezero Base', worlds: [mars()] });
        expect(choice).toMatchObject({ zone: { kind: 'floating' }, source: 'home', world: { zone: 'Jezero Base' } });
    });
});

describe('a scene on a world that can’t be placed', () => {
    it('says in one short line when the world has no link to Earth', () => {
        const choice = chooseSceneZone({ sceneZone: 'Ellar / Low Town', places: [], homeTimeZone: 'America/Chicago',
            worlds: [mars({ id: 'ellar', label: 'Ellar', linkedToEarth: false, zones: [{ name: 'Low Town', offsetMinutes: 0 }] })] });
        expect(choice).toMatchObject({ problem: 'unlinked-world', world: 'Ellar', worldZone: 'Low Town', source: 'scene' });
        if (!isZoneProblem(choice)) return;
        expect(zoneProblemMessage(choice)).toBe('Can’t be placed: Ellar has no link to Earth. Set one in Planetary time.');
    });

    it('says so when the world is not in Planetary time', () => {
        const choice = chooseSceneZone({ sceneZone: undefined, places: [THARSIS], homeTimeZone: 'America/Chicago', worlds: [] });
        expect(choice).toMatchObject({ problem: 'unknown-world', world: 'Mars', source: 'place' });
        if (!isZoneProblem(choice)) return;
        expect(zoneProblemMessage(choice)).toBe('Can’t be placed: Mars is not in Planetary time. Add it there.');
    });

    it('reads a Home time zone on another world only when that world is set up and linked', () => {
        expect(homeZoneOf('Mars / Jezero Base', [mars()])).toEqual(FLOATING_ZONE);
        // A home that names no world in Planetary time, a mistyped Earth zone, or an unlinked world names no clock.
        expect(homeZoneOf('Mars / Jezero Base', [])).toBeNull();
        expect(homeZoneOf('Amerca/Chicago', [mars()])).toBeNull();
        expect(homeZoneOf('Mars / Jezero Base', [mars({ linkedToEarth: false })])).toBeNull();
    });

    it('says so when the world has no zone by that name', () => {
        const choice = chooseSceneZone({ sceneZone: 'Mars / Olympus Station', places: [], homeTimeZone: 'America/Chicago', worlds: [mars()] });
        expect(choice).toMatchObject({ problem: 'unknown-world-zone', world: 'Mars', worldZone: 'Olympus Station' });
        if (!isZoneProblem(choice)) return;
        expect(zoneProblemMessage(choice)).toBe('Can’t be placed: Mars has no time zone named Olympus Station. Add it in Planetary time.');
    });
});

describe('the world clock', () => {
    const profile = mars();
    const [jezero, tharsis] = [
        resolveWorldZone({ world: 'Mars', zone: 'Jezero Base' }, [profile]),
        resolveWorldZone({ world: 'Mars', zone: 'Tharsis Gate' }, [profile]),
    ];
    if ('problem' in jezero || 'problem' in tharsis) throw new Error('Mars zones not set up');

    it('goes from Earth to Mars and back with no drift', () => {
        const moments = [Date.UTC(2025, 11, 11, 14, 0, 0), Date.UTC(1999, 0, 1, 0, 0, 1), Date.UTC(2087, 6, 4, 23, 59, 59)];
        for (const moment of moments) {
            for (const zone of [jezero, tharsis]) {
                const clock = worldClockAt(moment, zone, profile);
                expect(clock).not.toBeNull();
                if (!clock) continue;
                const back = worldClockMoment({
                    localYear: clock.localYear, localMonthIndex: clock.localMonthIndex, localDayOfMonth: clock.localDayOfMonth,
                    localHours: clock.localHours, localMinutes: clock.localMinutes, localSeconds: clock.localSeconds,
                }, zone, profile);
                expect(back).toBe(moment);
            }
        }
    });

    it('reads Tharsis Gate 30 minutes behind Jezero Base at the same moment', () => {
        const moment = Date.UTC(2025, 11, 11, 14, 0, 0);
        const atJezero = worldClockAt(moment, jezero, profile);
        const atTharsis = worldClockAt(moment, tharsis, profile);
        if (!atJezero || !atTharsis) throw new Error('no reading');
        const minutes = (c: typeof atJezero) => (c.localYear * profile.daysPerYear + c.localDayOfYear) * 25 * 60 + c.localHours * 60 + c.localMinutes;
        expect(minutes(atJezero) - minutes(atTharsis)).toBe(30);
        // The same clock reading at Tharsis Gate is a moment 30 minutes later.
        const reading = { localYear: 30, localMonthIndex: 13, localDayOfMonth: 2, localHours: 14, localMinutes: 0 };
        expect(worldClockMoment(reading, tharsis, profile)! - worldClockMoment(reading, jezero, profile)!).toBe(30 * 60_000);
    });

    it('prints the world, the zone and the date in one line', () => {
        const line = worldClockLine(Date.UTC(2025, 11, 11, 14, 0, 0), tharsis, [profile]);
        expect(line).toMatch(/^Mars · Tharsis Gate · Sol Year \d+, \w+ \w+ \d+, \d\d:\d\d$/);
    });
});

describe('the Time zones setting', () => {
    it('reads a name and an offset per line, and writes them back the same way', () => {
        const read = parseWorldZones('Jezero Base\nTharsis Gate -0:30\n\nOlympus Station +4:10\nHellas −2', 25);
        expect(read).toEqual({ zones: [
            { name: 'Jezero Base', offsetMinutes: 0 },
            { name: 'Tharsis Gate', offsetMinutes: -30 },
            { name: 'Olympus Station', offsetMinutes: 250 },
            { name: 'Hellas', offsetMinutes: -120 },
        ] });
        if ('error' in read) return;
        expect(formatWorldZones(read.zones)).toBe('Jezero Base\nTharsis Gate -0:30\nOlympus Station +4:10\nHellas -2:00');
    });

    it('refuses a line it can’t read, a name used twice, and an offset of a day or more', () => {
        expect(parseWorldZones('Tharsis Gate -0:75', 25)).toEqual({ error: 'format', line: 'Tharsis Gate -0:75' });
        expect(parseWorldZones('Mars / Jezero', 25)).toEqual({ error: 'format', line: 'Mars / Jezero' });
        expect(parseWorldZones('Jezero\njezero +1', 25)).toEqual({ error: 'duplicate', line: 'jezero +1' });
        expect(parseWorldZones('Far Side +25', 25)).toEqual({ error: 'offset', line: 'Far Side +25' });
    });

    it('keeps only well-formed zones from saved settings', () => {
        expect(cleanWorldZones([{ name: ' Jezero ', offsetMinutes: 0 }, { name: '', offsetMinutes: 1 }, { name: 'X', offsetMinutes: 'a' }, null]))
            .toEqual([{ name: 'Jezero', offsetMinutes: 0 }]);
        expect(cleanWorldZones('Jezero')).toBeUndefined();
        expect(cleanWorldZones([])).toBeUndefined();
    });
});
