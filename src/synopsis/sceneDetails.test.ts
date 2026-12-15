import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { formatSceneDetailDate, planetaryLineFor, planetaryParts, sceneClocks } from './sceneDetails';
import { createMarsPlanetaryProfile } from '../utils/planetaryMars';
import { gossamerScores } from '../utils/gossamer';
import { drawnProperties } from './SceneDetailsPanel';

const scene = { title: '1 The Warning', date: '', path: 'Book/1 The Warning.md', when: new Date(1888, 0, 7, 9) } as TimelineItem;
const kepler: PlanetaryProfile = { id: 'kepler', label: 'Kepler-22b', hoursPerDay: 30, daysPerWeek: 0, daysPerYear: 290, epochLabel: 'KY' };

describe('planet line', () => {
    it('spells out month and day when the calendar has no month names', () => {
        const parts = planetaryParts(scene, kepler);
        expect(parts?.label).toBe('Kepler-22b');
        expect(parts?.date).toMatch(/^KY Year -?\d+, month \d+, day \d+, \d\d:\d\d$/);
        expect(parts?.date).not.toContain('☉');
    });

    it('names the month when the calendar does, and keeps the planet name as written', () => {
        const mars: PlanetaryProfile = { id: 'mars', label: 'Mars', hoursPerDay: 24.66, daysPerWeek: 0, daysPerYear: 668,
            monthNames: Array.from({ length: 12 }, (_, i) => `Month${i + 1}`) };
        const parts = planetaryParts(scene, mars);
        expect(parts?.date).toMatch(/^Year -?\d+, Month\d+ \d+, \d\d:\d\d$/);
        expect(planetaryLineFor(scene, mars)).toBe(`Mars · ${parts?.date}`);
    });

    it('calls an unnamed planet Planet', () => {
        expect(planetaryParts(scene, { ...kepler, label: ' ' })?.label).toBe('Planet');
    });

    // Eric, 2026-12-14: both clocks, the scene's world in its own zone and Earth.
    it('shows a scene on Mars on its own zone’s clock, beside its Earth time', () => {
        const mars: PlanetaryProfile = { ...createMarsPlanetaryProfile(), zones: [{ name: 'Tharsis Gate', offsetMinutes: -30 }] };
        const moment = Date.UTC(2025, 11, 11, 14, 0);
        const world = { worldId: mars.id, world: 'Mars', zone: 'Tharsis Gate', offsetMinutes: -30 };
        const home = { kind: 'earth', id: 'America/Chicago' } as const;
        const onMars = {
            ...scene, when: new Date(moment), moment, whenHasClock: true, rawFrontmatter: { When: '2025-12-11 08:00' },
            clock: { zone: home, home, source: 'place', placeName: 'Tharsis Gate', moment, local: new Date(moment), away: false, world },
        } as TimelineItem;
        // The active planet is another one: the scene still shows Mars, in Tharsis Gate.
        const parts = planetaryParts(onMars, kepler, [kepler, mars]);
        expect(parts?.label).toBe('Mars · Tharsis Gate');
        const mainClock = planetaryParts({ ...onMars, clock: undefined }, mars);
        expect(parts?.date).not.toBe(mainClock?.date);
        // The When row is Earth time in the book's home city, never at the Place note on Mars.
        const rows = sceneClocks(onMars);
        expect(rows).toHaveLength(1);
        expect(rows[0].clock?.place).toBe('Chicago');
    });
});

describe('beat Gossamer runs', () => {
    it('carries every run, not only the first five', () => {
        expect(gossamerScores({ Gossamer1: 40, Gossamer6: 81, Gossamer30: 12, Gossamer31: 5 }))
            .toEqual({ Gossamer1: 40, Gossamer6: 81, Gossamer30: 12 });
    });
});

describe('pinned details', () => {
    it('notice an edit to a property the wheel never draws', () => {
        const before = [{ ...scene, rawFrontmatter: { 'Pending Edits': 'Cut the recap.' } }];
        const after = [{ ...scene, rawFrontmatter: { 'Pending Edits': 'Cut the recap and the shotgun.' } }];
        expect(drawnProperties(after, scene.path)).not.toBe(drawnProperties(before, scene.path));
        expect(drawnProperties(before, scene.path)).toBe(drawnProperties([...before], scene.path));
    });
});

describe('Scene Details property dates', () => {
    it('keeps the written clock through the Pacific daylight-saving gap', () => {
        expect(formatSceneDetailDate('2026-03-08 02:30', true)).toBe('Sun Mar 8, 2026 · 2:30AM');
    });

    it('keeps partial and unreadable dates as written', () => {
        expect(formatSceneDetailDate('2026-03', true)).toBe('2026-03');
        expect(formatSceneDetailDate('2026', true)).toBe('2026');
        expect(formatSceneDetailDate('after the storm', true)).toBe('after the storm');
    });
});
