/*
 * Zone math under the real-moment model: clock times a zone skips or repeats,
 * zone names, and BCE years. The scene-level cases are in realMoment.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parseWhenMoment } from './date';
import { FLOATING_ZONE, knownEarthZones, minuteStart, momentToWallClock, parseTimeZoneName, wallClockToMoment, zoneOffsetMs, type StoryZone } from './timeZones';
import { zoneCoordinates } from './worldMap';

const chicago = parseTimeZoneName('America/Chicago') as StoryZone;
const HOUR = 3600000;

describe('daylight saving', () => {
    it('reads a clock time the zone skips one hour on, and a repeated one as the first', () => {
        // 2:30 AM never happens on 2024-03-10 in Chicago: it reads as 3:30 AM CDT.
        expect(momentToWallClock(parseWhenMoment('2024-03-10 02:30', chicago)!, chicago)).toMatchObject({ hour: 3, minute: 30 });
        // 1:30 AM happens twice on 2024-11-03: the first is still daylight time (UTC−5).
        const repeated = parseWhenMoment('2024-11-03 01:30', chicago)!;
        expect(zoneOffsetMs(chicago, repeated)).toBe(-5 * HOUR);
    });
});

describe('clocks before standard time', () => {
    const london = parseTimeZoneName('Europe/London')!;

    it.each([
        ['America/New_York', -(4 * HOUR + 56 * 60000 + 2000)],
        ['America/Los_Angeles', -(7 * HOUR + 52 * 60000 + 58000)],
    ])('reads an 1875 When in %s on its mean time and back, to the second', (name, offset) => {
        const zone = parseTimeZoneName(name)!;
        const moment = parseWhenMoment('1875-02-13 20:00', zone)!;
        expect(zoneOffsetMs(zone, moment)).toBe(offset);
        expect(momentToWallClock(moment, zone)).toEqual({ year: 1875, monthIndex: 1, day: 13, hour: 20, minute: 0, second: 0 });
        // Its minute turns there, and seconds earlier or later on London's clock.
        expect(minuteStart(moment, zone)).toBe(moment);
        expect(minuteStart(moment + 59999, zone)).toBe(moment);
        expect(minuteStart(moment - 1, zone)).toBe(moment - 60000);
        expect(moment - minuteStart(moment, london)).toBe(((-offset % 60000) + 60000) % 60000);
    });

    it('turns the minute together on clocks whole minutes apart', () => {
        const moment = Date.parse('2024-03-05T12:00:45.500Z');
        for (const zone of [chicago, london, parseTimeZoneName('Asia/Kolkata')!, FLOATING_ZONE]) {
            expect(minuteStart(moment, zone)).toBe(Date.parse('2024-03-05T12:00:00Z'));
        }
    });
});

describe('zone names', () => {
    it('takes standard names in any letter case and refuses short codes', () => {
        expect(parseTimeZoneName('europe/london')).toEqual({ kind: 'earth', id: 'Europe/London' });
        expect(parseTimeZoneName('UTC')).toEqual({ kind: 'earth', id: 'UTC' });
        expect(parseTimeZoneName('CST')).toBeNull();
        expect(parseTimeZoneName('EST')).toBeNull();
        expect(parseTimeZoneName('Mars/Jezero Base')).toBeNull();
    });

    it('reads BCE years on a zone\'s clock and back', () => {
        const rome = parseTimeZoneName('Europe/Rome')!;
        const wall = { year: -43, monthIndex: 2, day: 15, hour: 11, minute: 0, second: 0 };
        expect(momentToWallClock(wallClockToMoment(wall, rome), rome)).toEqual(wall);
        expect(momentToWallClock(wallClockToMoment(wall, FLOATING_ZONE), FLOATING_ZONE)).toEqual(wall);
    });

    it('keeps a renamed zone\'s current name, which Intl reports by the old one', () => {
        expect(parseTimeZoneName('Europe/Kyiv')).toEqual({ kind: 'earth', id: 'Europe/Kyiv' });
        expect(parseTimeZoneName('Europe/Kiev')).toEqual({ kind: 'earth', id: 'Europe/Kyiv' });
        expect(parseTimeZoneName('Asia/Kolkata')).toEqual({ kind: 'earth', id: 'Asia/Kolkata' });
        expect(knownEarthZones()).toContain('Europe/Kyiv');
        expect(knownEarthZones()).not.toContain('Europe/Kiev');
        // The map has a pin for it.
        expect(zoneCoordinates(parseTimeZoneName('Asia/Kolkata')!)).not.toBeNull();
    });
});
