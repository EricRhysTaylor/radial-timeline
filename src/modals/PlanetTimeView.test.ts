import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { FLOATING_ZONE, type StoryZone } from '../utils/timeZones';
import { planetLanes, scenesInTime } from './PlanetTimeView';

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
