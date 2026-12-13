import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { formatSceneDetailDate, planetaryLineFor, planetaryParts } from './sceneDetails';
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
