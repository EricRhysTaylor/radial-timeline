import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { FLOATING_ZONE } from '../utils/timeZones';
import { MAP_HEIGHT, projectPoint } from '../utils/worldMap';
import { bookWorlds, pinLabelAbove } from './SceneWhenModal';

const mars: PlanetaryProfile = {
    id: 'mars', label: 'Mars', hoursPerDay: 24.66, daysPerWeek: 7, daysPerYear: 668, looksLike: 'desert',
    zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }, { name: 'Olympus Station', offsetMinutes: 250 }],
};
const ellar: PlanetaryProfile = {
    id: 'ellar', label: 'Ellar', hoursPerDay: 30, daysPerWeek: 6, daysPerYear: 400, linkedToEarth: false,
    zones: [{ name: 'Harbour', offsetMinutes: 0 }, { name: 'Highfort', offsetMinutes: 120 }],
};
const profiles = [mars, ellar];

function onMars(zone: string): TimelineItem {
    return {
        title: zone, itemType: 'Scene', moment: 0,
        clock: { zone: FLOATING_ZONE, source: 'scene', moment: 0, local: new Date(0), away: false, home: FLOATING_ZONE, world: { worldId: 'mars', world: 'Mars', zone, offsetMinutes: 0 } },
    } as unknown as TimelineItem;
}

function onEllar(zone: string): TimelineItem {
    return {
        title: zone, itemType: 'Scene',
        timeZoneProblem: { problem: 'unlinked-world', text: `Ellar / ${zone}`, source: 'scene', world: 'Ellar', worldZone: zone },
    } as unknown as TimelineItem;
}

describe('the worlds Scene time draws a map for', () => {
    it('lists each world the book has places on, with each zone once, at its offset', () => {
        const worlds = bookWorlds([onMars('Tharsis Gate'), onMars('Jezero Base'), onMars('tharsis gate'), onEllar('Highfort')], profiles);
        expect(worlds.map(world => [world.profile.id, world.linked, world.places])).toEqual([
            ['mars', true, [{ name: 'Tharsis Gate', offsetMinutes: -30 }, { name: 'Jezero Base', offsetMinutes: 0 }]],
            ['ellar', false, [{ name: 'Highfort', offsetMinutes: 120 }]],
        ]);
    });

    it('adds the zone this scene is being set to before it is saved', () => {
        const worlds = bookWorlds([onMars('Tharsis Gate')], profiles, { worldId: 'mars', zone: 'Olympus Station' });
        expect(worlds[0].places.map(place => place.name)).toEqual(['Tharsis Gate', 'Olympus Station']);
    });

    it('puts this scene’s place on its own world when two worlds share a name', () => {
        const copy: PlanetaryProfile = { ...mars, id: 'mars-copy' };
        const worlds = bookWorlds([], [mars, copy], { worldId: 'mars-copy', zone: 'Jezero Base' });
        expect(worlds.map(world => world.profile.id)).toEqual(['mars-copy']);
    });

    it('draws no world for a book set on Earth, and leaves off a zone the world doesn’t have set up or a day with no length', () => {
        expect(bookWorlds([], profiles)).toEqual([]);
        expect(bookWorlds([onEllar('Nowhere')], profiles)).toEqual([]);
        expect(bookWorlds([onMars('Tharsis Gate')], [])).toEqual([]);
        expect(bookWorlds([onMars('Tharsis Gate')], [{ ...mars, hoursPerDay: 0 }])).toEqual([]);
    });
});

describe('where a pin’s name and clock sit on the map', () => {
    it('gives London its turn above, so it doesn’t write over Rome below', () => {
        // Winter Letters: Minneapolis (home, 0), Rome (1), London (2). London's pin is at y 65.
        const [, londonY] = projectPoint(-0.13, 51.5);
        const [, romeY] = projectPoint(12.5, 41.9);
        expect(pinLabelAbove(romeY, 1, true)).toBe(false);
        expect(pinLabelAbove(londonY, 2, true)).toBe(true);
    });

    it('puts Dublin’s label below, where the top edge would push its clock onto the pin', () => {
        const [, dublinY] = projectPoint(-6.26, 53.35);
        expect(dublinY).toBeGreaterThanOrEqual(56);
        expect(dublinY).toBeLessThan(62);
        expect(pinLabelAbove(dublinY, 0, true)).toBe(false);
    });

    it('turns a label the other way only when it would leave the map', () => {
        expect(pinLabelAbove(40, 0, true)).toBe(false);
        expect(pinLabelAbove(MAP_HEIGHT - 20, 1, true)).toBe(true);
        expect(pinLabelAbove(200, 0, true)).toBe(true);
        expect(pinLabelAbove(200, 1, true)).toBe(false);
    });
});
