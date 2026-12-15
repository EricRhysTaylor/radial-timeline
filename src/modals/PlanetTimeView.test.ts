import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { FLOATING_ZONE, type StoryZone } from '../utils/timeZones';
import { planetLanes, previewScenes, scenesInTime, timeBarClocks } from './PlanetTimeView';
import { laneClock } from '../utils/planetTime';

const chicago: StoryZone = { kind: 'earth', id: 'America/Chicago' };
const rome: StoryZone = { kind: 'earth', id: 'Europe/Rome' };
const mars: PlanetaryProfile = {
    id: 'mars', label: 'Mars', hoursPerDay: 24.66, daysPerWeek: 7, daysPerYear: 668,
    zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }, { name: 'Olympus', offsetMinutes: 60 }],
};

function scene(title: string, zone: StoryZone, world?: string): TimelineItem {
    return {
        title, itemType: 'Scene', moment: 0,
        clock: {
            zone, source: 'scene', moment: 0, local: new Date(0), away: false, home: chicago,
            ...(world ? { world: { worldId: 'mars', world: 'Mars', zone: world, offsetMinutes: 0 } } : {}),
        },
    } as unknown as TimelineItem;
}

describe('the lanes of one day at the cursor', () => {
    it('shows home first, then each Earth zone and each Mars zone the book uses', () => {
        const lanes = planetLanes([scene('A', chicago), scene('B', rome), scene('C', chicago, 'Tharsis Gate'), scene('D', chicago, 'Jezero Base')], chicago, mars);
        expect(lanes.map(lane => [lane.kind, lane.name])).toEqual([
            ['earth', 'Chicago'], ['earth', 'Rome'], ['world', 'Jezero Base'], ['world', 'Tharsis Gate'],
        ]);
    });

    it('shows the world’s first zone when no scene is on it, and the book’s clock for a book with no home', () => {
        const lanes = planetLanes([scene('A', FLOATING_ZONE)], FLOATING_ZONE, mars);
        expect(lanes.map(lane => [lane.kind, lane.name])).toEqual([['earth', 'The book’s clock'], ['world', 'Jezero Base']]);
    });
});

describe('the scenes Planet time draws', () => {
    it('draws a scene in two subplots once, and leaves out scenes with no moment', () => {
        const items = [
            { title: 'A', path: 'a.md', itemType: 'Scene', moment: 1, subplot: 'Main Plot' },
            { title: 'A', path: 'a.md', itemType: 'Scene', moment: 1, subplot: 'B' },
            { title: 'B', path: 'b.md', itemType: 'Scene' },
            { title: 'Beat', path: 'c.md', itemType: 'Beat', moment: 2 },
        ] as unknown as TimelineItem[];
        expect(scenesInTime(items).map(item => item.title)).toEqual(['A']);
    });
});

describe('the clocks at the time bar', () => {
    const desertMars = { ...mars, looksLike: 'desert' as const };

    it('tags each lane with its time, and gives one date for Earth and one for the world', () => {
        const lanes = planetLanes([scene('A', chicago), scene('B', rome), scene('C', chicago, 'Tharsis Gate')], chicago, desertMars);
        const clocks = timeBarClocks(lanes, Date.UTC(2025, 11, 8, 18, 0));
        expect(clocks.tags.slice(0, 2)).toEqual([{ time: '12:00 PM', day: null }, { time: '7:00 PM', day: null }]);
        expect(clocks.tags[2]?.time).toMatch(/^\d{2}:\d{2}$/);
        expect(clocks.tags[2]?.day).toBeNull();
        expect(clocks.dates.map(entry => [entry.look, entry.world])).toEqual([['earth-like', 'Earth'], ['desert', 'Mars']]);
        expect(clocks.dates[0].date).toBe('Mon, Dec 8, 2025');
        expect(clocks.dates[1].date).toMatch(/, Year \d+$/);
    });

    it('adds the day to a tag when that lane is on another day than the date line', () => {
        const lanes = planetLanes([scene('A', chicago), scene('B', rome)], chicago, mars);
        const clocks = timeBarClocks(lanes, Date.UTC(2025, 11, 9, 3, 0));
        expect(clocks.dates[0].date).toBe('Mon, Dec 8, 2025');
        expect(clocks.tags.slice(0, 2)).toEqual([{ time: '9:00 PM', day: null }, { time: '4:00 AM', day: 'Tue' }]);
    });

    it('adds the day on a world too, read against the world’s first lane', () => {
        const lanes = planetLanes([scene('A', chicago), scene('C', chicago, 'Jezero Base'), scene('D', chicago, 'Olympus')], chicago, mars);
        const [, jezero, olympus] = lanes;
        // Find an hour when Olympus, an hour ahead, has passed midnight and Jezero Base hasn't.
        const start = Date.UTC(2025, 11, 8, 0, 0);
        let moment = start;
        while (laneClock(jezero, moment)?.date === laneClock(olympus, moment)?.date && moment < start + 2 * 86_400_000) moment += 15 * 60_000;
        expect(laneClock(olympus, moment)?.date).not.toBe(laneClock(jezero, moment)?.date);
        const clocks = timeBarClocks(lanes, moment);
        expect(clocks.tags[1]?.day).toBeNull();
        expect(clocks.tags[2]?.day).toBe(laneClock(olympus, moment)?.day);
        expect(clocks.dates[1].date).toBe(laneClock(jezero, moment)?.date);
    });

    it('draws a world with no look picked plain', () => {
        const clocks = timeBarClocks(planetLanes([scene('C', chicago, 'Tharsis Gate')], chicago, mars), 0);
        expect(clocks.dates.find(entry => entry.world === 'Mars')?.look).toBeNull();
    });
});

describe('the bars while the Link panel proposes a link', () => {
    const DAY = 86_400_000;
    it('moves each Mars-calendar scene to its moment under the new link, and leaves the rest', () => {
        const items = [
            { title: 'Earth', path: 'e.md', itemType: 'Scene', moment: 5 * DAY },
            { title: 'Mars calendar', path: 'm.md', itemType: 'Scene', moment: 1 * DAY },
            { title: 'Mars, not placed yet', path: 'u.md', itemType: 'Scene' },
            { title: 'Mars, Earth date', path: 'd.md', itemType: 'Scene', moment: 7 * DAY },
        ] as unknown as TimelineItem[];
        const preview = {
            worldId: 'mars', epochOffsetDays: 100, link: {} as never,
            worldScenes: [{ path: 'm.md', title: 'Mars calendar', when: '', moment: 110 * DAY }, { path: 'u.md', title: 'Mars, not placed yet', when: '', moment: 103 * DAY }],
        };
        expect(previewScenes(items, preview).map(item => [item.title, (item.moment as number) / DAY])).toEqual([
            ['Earth', 5], ['Mars calendar', 10], ['Mars, not placed yet', 3], ['Mars, Earth date', 7],
        ]);
    });
});
