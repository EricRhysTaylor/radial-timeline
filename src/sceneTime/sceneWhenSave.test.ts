import { describe, expect, it } from 'vitest';
import { dateFieldText, parseClockTime, partialWhenToPreserve, timeFieldText, timeZoneToSave } from './SceneWhenModal';
import { parseWhenClock } from '../utils/date';
import { homeDateToSceneWhen } from '../utils/sceneClock';
import { FLOATING_ZONE, parseTimeZoneName, type StoryZone } from '../utils/timeZones';

const zone = (name: string): StoryZone => parseTimeZoneName(name) as StoryZone;
const rome = zone('Europe/Rome');
const london = zone('Europe/London');
const chicago = zone('America/Chicago');

describe('what Scene time saves in Time zone', () => {
    it('leaves Time zone alone when the scene reads its Place note and nothing was picked', () => {
        expect(timeZoneToSave({ whereEmpty: false, ownTimeZone: null, zone: rome, fallbackZone: rome })).toBeUndefined();
    });

    it('writes the zone picked when it is not the one the scene reads anyway', () => {
        expect(timeZoneToSave({ whereEmpty: false, ownTimeZone: null, zone: london, fallbackZone: rome })).toBe('Europe/London');
    });

    it('empties the scene’s own Time zone when Where is cleared, so it reads its Place note again', () => {
        expect(timeZoneToSave({ whereEmpty: true, ownTimeZone: 'Europe/London', zone: rome, fallbackZone: rome })).toBe('');
    });

    it('empties a Time zone that names no zone when Where is left empty', () => {
        expect(timeZoneToSave({ whereEmpty: true, ownTimeZone: 'CST', zone: chicago, fallbackZone: chicago })).toBe('');
    });

    it('writes nothing for an empty Where on a scene with no Time zone', () => {
        expect(timeZoneToSave({ whereEmpty: true, ownTimeZone: null, zone: FLOATING_ZONE, fallbackZone: FLOATING_ZONE })).toBeUndefined();
    });

    it('preserves a Time zone on a world that can’t be placed when Where is left empty', () => {
        expect(timeZoneToSave({
            whereEmpty: true,
            ownTimeZone: 'Mars / Tharsis Gate',
            zone: chicago,
            fallbackZone: chicago,
            preserveOwnZone: true,
        })).toBeUndefined();
    });

    const tharsis = { worldId: 'mars-template', world: 'Mars', zone: 'Tharsis Gate', offsetMinutes: -30 };

    it('keeps a scene on Mars on Mars: Save never writes the home zone over its world zone', () => {
        expect(timeZoneToSave({ whereEmpty: false, ownTimeZone: 'Mars / Tharsis Gate', zone: chicago, fallbackZone: chicago, world: tharsis })).toBeUndefined();
    });

    it('writes a world zone the author typed in Where as World / Zone', () => {
        expect(timeZoneToSave({ whereEmpty: false, ownTimeZone: null, zone: chicago, fallbackZone: chicago, pickedWorld: tharsis })).toBe('Mars / Tharsis Gate');
    });
});

describe('partial When precision in Scene time', () => {
    it('shows and preserves partial dates when no day or clock time is added', () => {
        for (const raw of ['2026-03', '2026', 'April 2085', '1184 BCE']) {
            expect(dateFieldText(raw, parseWhenClock(raw))).toBe(raw);
            expect(partialWhenToPreserve(raw, false)).toBe(raw);
            expect(partialWhenToPreserve(raw, true)).toBeUndefined();
        }
        expect(dateFieldText('Spring 2026', null)).toBe('');
        expect(partialWhenToPreserve('2026-03-15', false)).toBeUndefined();
    });
});

describe('reading the Time field', () => {
    it('reads 12-hour and 24-hour times', () => {
        expect(parseClockTime('3:00 PM')).toEqual({ hour: 15, minute: 0, second: 0 });
        expect(parseClockTime('21:15')).toEqual({ hour: 21, minute: 15, second: 0 });
        expect(parseClockTime('12 am')).toEqual({ hour: 0, minute: 0, second: 0 });
        expect(parseClockTime('25:00')).toBeNull();
    });

    it('fills the Time field in a form it reads back, in either clock style', () => {
        const times = [{ hour: 0, minute: 5, second: 0 }, { hour: 12, minute: 0, second: 0 }, { hour: 22, minute: 15, second: 30 }];
        expect(times.map(time => timeFieldText(time, true))).toEqual(['12:05 AM', '12:00 PM', '10:15:30 PM']);
        expect(times.map(time => timeFieldText(time, false))).toEqual(['00:05', '12:00', '22:15:30']);
        for (const time of times) {
            expect(parseClockTime(timeFieldText(time, true))).toEqual(time);
            expect(parseClockTime(timeFieldText(time, false))).toEqual(time);
        }
    });
});

describe('a scene dropped on the Chronologue', () => {
    it('writes the home time it lands at on its own clock, with or without a When', () => {
        // Placed at 3:00 PM in Chicago; the scene is read in Rome, so it writes 10:00 PM.
        const landed = new Date(2025, 11, 9, 15, 0);
        const written = homeDateToSceneWhen(landed, { zone: rome, home: chicago, away: true });
        expect([written.getHours(), written.getMinutes(), written.getDate()]).toEqual([22, 0, 9]);
    });

    it('writes the home time unchanged for a scene at home', () => {
        const landed = new Date(2025, 11, 9, 15, 0);
        expect(homeDateToSceneWhen(landed, { zone: chicago, home: chicago, away: false })).toBe(landed);
    });
});
