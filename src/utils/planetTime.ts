/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * The layout of the Planet time window (modals/PlanetaryTimeModal): the span of a
 * book's scenes, the date marks on Earth's bar and a world's bar, one day at the
 * cursor with a lane for each time zone the book uses, and where night falls in
 * each lane. Every moment is real time, ms since 1970 UTC. Pure: it reads no notes.
 */

import type { PlanetaryProfile } from '../types';
import { getFormattingLocale, t } from '../i18n';
import { momentToWallClock, wallClockAsUtc, wallClockToMoment, type StoryZone, type WallClock } from './timeZones';
import { worldClockAt, worldDateParts, worldDayMs, worldDayNumber, type WorldClock } from './worldClock';
import { isNightAt, zoneCoordinates } from './worldMap';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A stretch of real time: `end` is not in it. */
export interface Span {
    start: number;
    end: number;
}

/** A mark on a bar or a lane: where it is, and what it says. */
export interface Mark {
    at: number;
    label: string;
    /** A new day in a day lane, or the first mark of a new year on a bar. */
    major?: boolean;
}

/** One time zone's lane in "One day at the cursor". */
export type PlanetLane =
    | { kind: 'earth'; name: string; zone: StoryZone; home: boolean }
    | { kind: 'world'; name: string; profile: PlanetaryProfile; clock: Pick<WorldClock, 'zone' | 'offsetMinutes'> };

/**
 * The span "The book's span" shows: from the book's first scene to its last, with
 * a margin each side so no scene sits on an edge, and at least two days wide.
 * A book with no scene in time shows a month around `fallback`.
 */
export function bookSpan(moments: readonly number[], fallback: number): Span {
    if (!moments.length) return { start: fallback - 15 * DAY_MS, end: fallback + 15 * DAY_MS };
    const first = Math.min(...moments);
    const last = Math.max(...moments);
    const middle = (first + last) / 2;
    const half = Math.max((last - first) / 2 * 1.08, DAY_MS);
    return { start: middle - half, end: middle + half };
}

/** The day "One day at the cursor" shows: twelve Earth hours each side of the cursor. */
export function dayAt(cursor: number): Span {
    return { start: cursor - 12 * HOUR_MS, end: cursor + 12 * HOUR_MS };
}

/** Where a moment falls across a span, from 0 at its start to 1 at its end. */
export function spanFraction(span: Span, moment: number): number {
    return (moment - span.start) / (span.end - span.start);
}

const EARTH_DAY_STEPS = [1, 2, 7, 14] as const;
const EARTH_MONTH_STEPS = [1, 2, 3, 6] as const;

function wallText(wall: WallClock, options: Intl.DateTimeFormatOptions): string {
    return new Intl.DateTimeFormat(getFormattingLocale(), { ...options, timeZone: 'UTC' }).format(new Date(wallClockAsUtc(wall)));
}

function dayStartWall(wall: WallClock): WallClock {
    return { ...wall, hour: 0, minute: 0, second: 0 };
}

/**
 * The dates marked on Earth's bar, read on `zone`'s clock: every day, every week
 * or two, or every month or few, so the bar carries about six marks. A mark is
 * where that day starts on the clock. A new year's first mark is major and names
 * the year.
 */
export function earthMarks(span: Span, zone: StoryZone): Mark[] {
    const days = (span.end - span.start) / DAY_MS;
    const marks: Mark[] = [];
    let lastYear: number | null = null;
    const push = (wall: WallClock, withYear: boolean): void => {
        const at = wallClockToMoment(wall, zone);
        if (at < span.start || at >= span.end) return;
        const newYear = lastYear !== null && wall.year !== lastYear;
        marks.push({
            at,
            label: wallText(wall, withYear || newYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' }),
            ...(newYear ? { major: true } : {}),
        });
        lastYear = wall.year;
    };
    const first = dayStartWall(momentToWallClock(span.start, zone));
    const dayStep = EARTH_DAY_STEPS.find(step => days / step <= 7);
    if (dayStep !== undefined) {
        // Weeks start on a Monday; a step of 1 or 2 days counts from the span's first day.
        const startDay = dayStep >= 7 ? first.day + ((8 - new Date(wallClockAsUtc(first)).getUTCDay()) % 7) : first.day;
        for (let day = startDay; ; day += dayStep) {
            const wall = { ...first, day };
            const normal = momentToWallClock(wallClockAsUtc(wall), { kind: 'floating' });
            if (!(wallClockToMoment(normal, zone) < span.end)) break;
            push(normal, marks.length === 0 && days > 60);
        }
        return marks;
    }
    const monthStep = EARTH_MONTH_STEPS.find(step => days / (step * 30.44) <= 7);
    if (monthStep !== undefined) {
        const startMonth = Math.ceil(first.monthIndex / monthStep) * monthStep;
        for (let month = startMonth; ; month += monthStep) {
            const normal = momentToWallClock(wallClockAsUtc({ ...first, monthIndex: month, day: 1 }), { kind: 'floating' });
            if (!(wallClockToMoment(normal, zone) < span.end)) break;
            if (wallClockToMoment(normal, zone) < span.start) continue;
            marks.push({
                at: wallClockToMoment(normal, zone),
                label: wallText(normal, normal.monthIndex === 0 || marks.length === 0 ? { month: 'short', year: 'numeric' } : { month: 'short' }),
                ...(normal.monthIndex === 0 && marks.length > 0 ? { major: true } : {}),
            });
        }
        return marks;
    }
    const years = days / 365.25;
    const yearStep = [1, 2, 5, 10, 20, 50, 100].find(step => years / step <= 7) ?? 100; // SAFE: a span over seven centuries is marked each century
    for (let year = Math.ceil(first.year / yearStep) * yearStep; ; year += yearStep) {
        const wall: WallClock = { year, monthIndex: 0, day: 1, hour: 0, minute: 0, second: 0 };
        const at = wallClockToMoment(wall, zone);
        if (!(at < span.end)) break; // an unreadable moment ends the marks too
        if (at >= span.start) marks.push({ at, label: String(year) });
    }
    return marks;
}

/** The real moment a world zone's day number `day` starts: the inverse of worldDayNumber. */
export function worldDayStart(day: number, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): number {
    const epochShift = (profile.epochOffsetDays ?? 0) * DAY_MS; // SAFE: a calendar with no epoch offset starts at Earth's 1970
    return day * worldDayMs(profile) - clock.offsetMinutes * MINUTE_MS - epochShift;
}

/** A world's date as the bar names it: `Aries 26`, or `month 3, day 26` on a calendar without month names. */
function worldDayLabel(moment: number, profile: PlanetaryProfile, clock: Pick<WorldClock, 'zone' | 'offsetMinutes'>, withYear: boolean): string | null {
    const reading = worldClockAt(moment, clock, profile);
    const parts = worldDateParts(moment, profile, clock);
    if (!reading || !parts) return null;
    const month = profile.monthNames?.[reading.localMonthIndex]?.trim();
    const day = month ? `${month} ${reading.localDayOfMonth}`
        : t('ui.sceneDetails.planetMonthDay', { month: reading.localMonthIndex + 1, day: reading.localDayOfMonth });
    if (!withYear) return day;
    const year = [profile.epochLabel?.trim(), t('ui.sceneDetails.planetYear', { year: reading.localYear })].filter(Boolean).join(' ');
    return `${day}, ${year}`;
}

const WORLD_DAY_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000] as const;

/**
 * The dates marked on a world's bar, read on one of its zones: every day, or
 * every few days counted from the calendar's start, so the bar carries about six
 * marks. A mark is where that day starts on the zone's clock. The first mark and
 * a new year's first mark name the year.
 */
export function worldMarks(span: Span, profile: PlanetaryProfile, clock: Pick<WorldClock, 'zone' | 'offsetMinutes'>): Mark[] {
    if (!(profile.hoursPerDay > 0)) return [];
    const days = (span.end - span.start) / worldDayMs(profile);
    const step = WORLD_DAY_STEPS.find(item => days / item <= 7) ?? WORLD_DAY_STEPS[WORLD_DAY_STEPS.length - 1]; // SAFE: the longest step marks any span a book has
    const firstDay = Math.ceil(worldDayNumber(span.start, clock, profile) / step) * step;
    const marks: Mark[] = [];
    let lastYear: number | null = null;
    for (let day = firstDay; ; day += step) {
        const at = worldDayStart(day, clock, profile);
        if (!(at < span.end)) break; // an unreadable moment ends the marks too
        if (at < span.start) continue;
        const year = worldClockAt(at + MINUTE_MS, clock, profile)?.localYear ?? null; // SAFE: a calendar that can't read the day leaves the year unmarked
        const newYear = lastYear !== null && year !== lastYear;
        const label = worldDayLabel(at + MINUTE_MS, profile, clock, lastYear === null || newYear);
        if (label) marks.push({ at, label, ...(newYear ? { major: true } : {}) });
        lastYear = year;
    }
    return marks;
}

function merged(segments: Span[]): Span[] {
    const out: Span[] = [];
    for (const segment of segments.sort((a, b) => a.start - b.start)) {
        const last = out[out.length - 1];
        if (last && segment.start <= last.end) last.end = Math.max(last.end, segment.end);
        else out.push({ ...segment });
    }
    return out;
}

/** Night on a world comes in the first and last quarter of each of its days: its calendar has no sunrise. */
export const WORLD_NIGHT_FRACTION = 0.25;

/**
 * Where night falls in a lane across a span. On Earth: while the sun is below the
 * horizon at the zone's main city, found to the five minutes. A zone with no city
 * (UTC, or a book with no time zone) has none. On a world: the first and last
 * quarter of each of its days.
 */
export function nightSpans(lane: PlanetLane, span: Span): Span[] {
    if (lane.kind === 'earth') {
        const place = zoneCoordinates(lane.zone);
        if (!place) return [];
        const step = 5 * MINUTE_MS;
        const out: Span[] = [];
        let open: number | null = null;
        for (let at = span.start; at <= span.end; at += step) {
            const night = isNightAt(place.lat, place.lon, at);
            if (night && open === null) open = at;
            if (!night && open !== null) {
                out.push({ start: open, end: at });
                open = null;
            }
        }
        if (open !== null) out.push({ start: open, end: span.end });
        return out;
    }
    const { profile, clock } = lane;
    if (!(profile.hoursPerDay > 0)) return [];
    const dayMs = worldDayMs(profile);
    const out: Span[] = [];
    for (let day = worldDayNumber(span.start, clock, profile) - 1; worldDayStart(day, clock, profile) < span.end; day++) {
        const start = worldDayStart(day, clock, profile);
        for (const night of [{ start, end: start + dayMs * WORLD_NIGHT_FRACTION }, { start: start + dayMs * (1 - WORLD_NIGHT_FRACTION), end: start + dayMs }]) {
            const from = Math.max(night.start, span.start);
            const to = Math.min(night.end, span.end);
            if (to > from) out.push({ start: from, end: to });
        }
    }
    return merged(out);
}

function clockText(wall: Pick<WallClock, 'hour' | 'minute'>): string {
    return new Intl.DateTimeFormat(getFormattingLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
        .format(new Date(Date.UTC(2000, 0, 1, wall.hour, wall.minute)));
}

/**
 * The hours marked in a day lane: every sixth hour on the lane's own clock, and
 * each new day, which is major and names the day. An hour mark closer than two
 * hours to the next day is left out, so it never covers that day's name.
 */
export function laneMarks(lane: PlanetLane, span: Span): Mark[] {
    const marks: Mark[] = [];
    if (lane.kind === 'earth') {
        const first = momentToWallClock(span.start, lane.zone);
        for (let hour = Math.ceil((first.hour + (first.minute || first.second ? 1 : 0)) / 6) * 6; ; hour += 6) {
            const normal = momentToWallClock(wallClockAsUtc({ ...first, hour, minute: 0, second: 0 }), { kind: 'floating' });
            const at = wallClockToMoment(normal, lane.zone);
            if (!(at < span.end)) break; // an unreadable moment ends the marks too
            if (at < span.start) continue;
            marks.push(normal.hour === 0
                ? { at, label: wallText(normal, { weekday: 'short', month: 'short', day: 'numeric' }), major: true }
                : { at, label: clockText(normal) });
        }
        return marks;
    }
    const { profile, clock } = lane;
    if (!(profile.hoursPerDay > 0)) return [];
    for (let day = worldDayNumber(span.start, clock, profile) - 1; worldDayStart(day, clock, profile) < span.end; day++) {
        const start = worldDayStart(day, clock, profile);
        // An hour mark within two hours of the next day's start would sit on its name: Mars's 24:00.
        for (let hour = 0; hour === 0 || hour <= profile.hoursPerDay - 2; hour += 6) {
            const at = start + hour * HOUR_MS;
            if (at < span.start || at >= span.end) continue;
            const label = hour === 0 ? worldDayLabel(at + MINUTE_MS, profile, clock, false) : `${String(hour).padStart(2, '0')}:00`;
            if (label) marks.push({ at, label, ...(hour === 0 ? { major: true } : {}) });
        }
    }
    return marks;
}

/**
 * The moment a clock reads now. On an Earth zone, now. On the floating clock (a
 * book with no Home time zone) this computer's clock as written, because a
 * floating When is the clock as written.
 */
export function nowOn(zone: StoryZone, now: Date = new Date()): number {
    if (zone.kind !== 'floating') return now.getTime();
    return wallClockAsUtc({
        year: now.getFullYear(), monthIndex: now.getMonth(), day: now.getDate(),
        hour: now.getHours(), minute: now.getMinutes(), second: now.getSeconds(),
    });
}

/** A date on a zone's clock: `Dec 1, 2025`. */
export function earthDateText(moment: number, zone: StoryZone): string {
    return wallText(momentToWallClock(moment, zone), { month: 'short', day: 'numeric', year: 'numeric' });
}

/** What a lane's clock reads at a moment: `Tue, Dec 9, 2025, 4:00 PM` on Earth, `Sol Year 30, SAT Aries 27, 16:00` on a world. */
export function laneReading(lane: PlanetLane, moment: number): string | null {
    if (lane.kind === 'earth') {
        const wall = momentToWallClock(moment, lane.zone);
        return `${wallText(wall, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}, ${clockText(wall)}`;
    }
    return worldDateParts(moment, lane.profile, lane.clock)?.date ?? null; // SAFE: a calendar that can't read the moment shows no reading
}

/**
 * A lane's clock at a moment, in parts: its time (`1:00 PM`, `16:00`), its day
 * (`Tue`, `Aries 27`) and its full date (`Mon, Dec 8, 2025`, `Aries 26, Sol Year 30`).
 * Null when a world's calendar can't read the moment.
 */
export function laneClock(lane: PlanetLane, moment: number): { time: string; day: string; date: string } | null {
    if (lane.kind === 'earth') {
        const wall = momentToWallClock(moment, lane.zone);
        return {
            time: clockText(wall),
            day: wallText(wall, { weekday: 'short' }),
            date: wallText(wall, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
        };
    }
    const reading = worldClockAt(moment, lane.clock, lane.profile);
    const day = worldDayLabel(moment, lane.profile, lane.clock, false);
    const date = worldDayLabel(moment, lane.profile, lane.clock, true);
    if (!reading || !day || !date) return null;
    return { time: `${String(reading.localHours).padStart(2, '0')}:${String(reading.localMinutes).padStart(2, '0')}`, day, date };
}

/**
 * How a world's day compares with Earth's, in whole minutes: positive when it is
 * longer. Mars's sol: 40 (24 h 39 min 35 s).
 */
export function dayLengthDifferenceMinutes(profile: PlanetaryProfile): number {
    return Math.round((worldDayMs(profile) - DAY_MS) / MINUTE_MS);
}
