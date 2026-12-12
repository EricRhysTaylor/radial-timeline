import { describe, expect, it } from 'vitest';
import { parseWorldZoneName } from './timeZones';
import { chooseSceneZone, isZoneProblem } from './sceneClock';
import { zoneProblemMessage } from './sceneClockLabel';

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

    it('does not place a scene on another world as if it were on Earth', () => {
        const choice = chooseSceneZone({
            sceneZone: undefined,
            places: [{ name: 'Tharsis Gate', path: 'Place/Mars/Tharsis Gate.md', zoneText: 'Mars / Tharsis Gate' }],
            homeTimeZone: 'America/Chicago',
        });
        expect(isZoneProblem(choice)).toBe(true);
        if (!isZoneProblem(choice)) return;
        expect(choice).toMatchObject({ problem: 'other-world', world: 'Mars', source: 'place' });
        expect(zoneProblemMessage(choice)).toContain('Mars');
    });

    it('reads the world from the property alone: an Earth place in a Mars folder stays on Earth', () => {
        const choice = chooseSceneZone({
            sceneZone: undefined,
            places: [{ name: 'London', path: 'Place/Mars/London.md', zoneText: 'Europe/London' }],
            homeTimeZone: 'America/Chicago',
        });
        expect(choice).toMatchObject({ zone: { kind: 'earth', id: 'Europe/London' }, source: 'place' });
    });

    it('says a scene’s own Time zone on another world is not placed yet', () => {
        const choice = chooseSceneZone({ sceneZone: 'Mars / Jezero Base', places: [], homeTimeZone: 'America/Chicago' });
        expect(choice).toMatchObject({ problem: 'other-world', world: 'Mars', source: 'scene' });
    });
});
