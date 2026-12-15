import { describe, expect, it } from 'vitest';
import { FLOATING_ZONE } from './timeZones';
import type { PlanetaryProfile } from '../types';
import { createMarsPlanetaryProfile } from './planetaryMars';
import {
    nowOn,
    bookSpan, dayAt, dayLengthDifferenceMinutes, earthMarks, laneMarks, laneReading, nightSpans, spanFraction,
    worldDayStart, worldMarks, type PlanetLane,
} from './planetTime';
import { momentToWallClock, wallClockToMoment, type StoryZone } from './timeZones';
import { worldClockAt, worldDayNumber } from './worldClock';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const chicago: StoryZone = { kind: 'earth', id: 'America/Chicago' };
const at = (text: string, zone: StoryZone = chicago): number => {
    const [date, time = '00:00'] = text.split(' ');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    return wallClockToMoment({ year, monthIndex: month - 1, day, hour, minute, second: 0 }, zone);
};

function mars(): PlanetaryProfile {
    return { ...createMarsPlanetaryProfile(), epochOffsetDays: -20000, zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }] };
}

describe('the book’s span', () => {
    it('runs from the first scene to the last with a margin each side', () => {
        const span = bookSpan([at('2025-12-09 16:00'), at('2026-01-08 16:00')], 0);
        expect(span.start).toBeLessThan(at('2025-12-09 16:00'));
        expect(span.end).toBeGreaterThan(at('2026-01-08 16:00'));
        expect(spanFraction(span, at('2025-12-24 16:00'))).toBeCloseTo(0.5, 5);
    });

    it('is two days wide around a single scene, and a month around the fallback with none', () => {
        const one = bookSpan([at('2025-12-09 16:00')], 0);
        expect(one.end - one.start).toBe(2 * DAY);
        const none = bookSpan([], at('2025-12-09 16:00'));
        expect(none.end - none.start).toBe(30 * DAY);
        expect(dayAt(at('2025-12-09 16:00'))).toEqual({ start: at('2025-12-09 04:00'), end: at('2025-12-10 04:00') });
    });
});

describe('Earth’s bar', () => {
    it('marks each Monday across seven weeks, naming the year where it changes', () => {
        const marks = earthMarks({ start: at('2025-12-01 00:00'), end: at('2026-01-20 00:00') }, chicago);
        expect(marks.map(mark => mark.label)).toEqual(['Dec 1', 'Dec 15', 'Dec 29', 'Jan 12, 2026']);
        expect(marks[0].at).toBe(at('2025-12-01 00:00'));
        expect(marks[3].major).toBe(true);
    });

    it('marks every other month across a year, counted from January', () => {
        const marks = earthMarks({ start: at('2025-03-10 00:00'), end: at('2026-02-10 00:00') }, chicago);
        expect(marks.map(mark => mark.label)).toEqual(['May 2025', 'Jul', 'Sep', 'Nov', 'Jan 2026']);
        expect(marks[4].major).toBe(true);
    });
});

describe('a world’s bar and lanes', () => {
    const profile = mars();
    const base = { zone: 'Jezero Base', offsetMinutes: 0 };
    const gate = { zone: 'Tharsis Gate', offsetMinutes: -30 };

    it('finds where a world day starts, the inverse of its day number', () => {
        const day = worldDayNumber(at('2025-12-09 16:00'), base, profile);
        const start = worldDayStart(day, base, profile);
        expect(worldDayNumber(start, base, profile)).toBe(day);
        expect(worldClockAt(start, base, profile)).toMatchObject({ localHours: 0, localMinutes: 0 });
        expect(worldDayStart(day, gate, profile) - start).toBe(30 * 60_000);
    });

    it('marks every few sols with Mars month names and the year at the start', () => {
        const marks = worldMarks({ start: at('2025-12-01 00:00'), end: at('2026-01-20 00:00') }, profile, base);
        expect(marks.length).toBeGreaterThanOrEqual(4);
        expect(marks.length).toBeLessThanOrEqual(7);
        expect(marks[0].label).toMatch(/^[A-Z][a-z]+ \d+, Sol Year \d+$/);
        expect(marks[1].label).toMatch(/^[A-Z][a-z]+ \d+$/);
        for (const mark of marks) expect(worldClockAt(mark.at, base, profile)).toMatchObject({ localHours: 0, localMinutes: 0 });
    });

    it('shades the first and last quarter of each sol as night', () => {
        const lane: PlanetLane = { kind: 'world', name: 'Jezero Base', profile, clock: base };
        const day = worldDayNumber(at('2025-12-09 16:00'), base, profile);
        const start = worldDayStart(day, base, profile);
        const nights = nightSpans(lane, { start: start + HOUR, end: start + 25 * HOUR });
        expect(nights).toEqual([
            { start: start + HOUR, end: start + 6.25 * HOUR },
            { start: start + 18.75 * HOUR, end: start + 25 * HOUR },
        ]);
    });

    it('leaves out an hour mark that would cover the next sol’s name', () => {
        const lane: PlanetLane = { kind: 'world', name: 'Jezero Base', profile, clock: base };
        const day = worldDayNumber(at('2025-12-09 16:00'), base, profile);
        const start = worldDayStart(day, base, profile);
        const marks = laneMarks(lane, { start: start + 12 * HOUR + 1, end: start + 36 * HOUR });
        expect(marks.map(mark => mark.label).slice(0, 2)).toEqual(['18:00', marks[1].label]);
        expect(marks[1]).toMatchObject({ at: start + 25 * HOUR, major: true });
        expect(marks.map(mark => mark.label)).not.toContain('24:00');
        expect(marks[2]).toMatchObject({ at: start + 31 * HOUR, label: '06:00' });
        expect(dayLengthDifferenceMinutes(profile)).toBe(60);
    });
});

describe('an Earth lane', () => {
    const lane: PlanetLane = { kind: 'earth', name: 'Chicago', zone: chicago, home: true };

    it('shades the hours the sun is down in its city', () => {
        const nights = nightSpans(lane, dayAt(at('2025-12-09 16:00')));
        const inNight = (moment: number) => nights.some(night => night.start <= moment && moment < night.end);
        expect(inNight(at('2025-12-09 20:00'))).toBe(true);
        expect(inNight(at('2025-12-10 03:00'))).toBe(true);
        expect(inNight(at('2025-12-09 12:00'))).toBe(false);
        expect(nightSpans({ kind: 'earth', name: 'No time zone', zone: { kind: 'floating' }, home: true }, dayAt(0))).toEqual([]);
    });

    it('marks every sixth hour on its own clock and names the new day', () => {
        const marks = laneMarks(lane, dayAt(at('2025-12-09 16:00')));
        expect(marks.map(mark => mark.label)).toEqual(['6:00 AM', '12:00 PM', '6:00 PM', 'Wed, Dec 10']);
        expect(marks[3]).toMatchObject({ at: at('2025-12-10 00:00'), major: true });
        expect(momentToWallClock(marks[0].at, chicago).hour).toBe(6);
    });

    it('reads its clock at the cursor', () => {
        expect(laneReading(lane, at('2025-12-09 16:00'))).toBe('Tue, Dec 9, 2025, 4:00 PM');
        const rome: PlanetLane = { kind: 'earth', name: 'Rome', zone: { kind: 'earth', id: 'Europe/Rome' }, home: false };
        expect(laneReading(rome, at('2025-12-09 16:00'))).toBe('Tue, Dec 9, 2025, 11:00 PM');
    });
});

describe('now on a book’s clock', () => {
    it('is this computer’s clock as written for a book with no Home time zone, and now for a zone', () => {
        const now = new Date(2025, 11, 9, 10, 30);
        expect(nowOn(FLOATING_ZONE, now)).toBe(Date.UTC(2025, 11, 9, 10, 30));
        expect(nowOn({ kind: 'earth', id: 'Asia/Tokyo' }, now)).toBe(now.getTime());
    });

    it('stops the marks for a span it can’t read', () => {
        expect(earthMarks({ start: Number.NaN, end: Number.NaN }, FLOATING_ZONE)).toEqual([]);
    });
});
