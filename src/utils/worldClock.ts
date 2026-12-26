/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * Clocks on other worlds. Each world in Planetary time has a main clock, linked
 * to Earth by its epoch offset, and time zones ahead of or behind it (Tharsis Gate
 * 30 minutes behind Jezero Base). Every conversion goes through the real moment:
 * a world zone's clock reading to a moment and back, with nothing lost.
 *
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md,
 * "Other worlds". Eric, 2026-12-14: "then everything becomes a conversion."
 */

import type { PlanetaryProfile, WorldZoneSetting } from '../types';
import { t } from '../i18n';
import {
    convertFromEarth, convertToEarth, planetaryWeekdayToken, type PlanetaryConversionResult, type PlanetaryDateTimeInput,
} from './planetaryTime';
import type { WorldZoneName } from './timeZones';

const MINUTE_MS = 60_000;

/** A scene's clock on another world: which world, which of its zones, and that zone's offset. */
export interface WorldClock {
    worldId: string;
    /** The world's name, as Planetary time spells it. */
    world: string;
    /** The zone's name, as the world's settings spell it. */
    zone: string;
    offsetMinutes: number;
}

/**
 * Why a world zone can't be read:
 * - `unknown-world`: no world by that name in Planetary time;
 * - `unlinked-world`: the world has no link to Earth;
 * - `unknown-world-zone`: the world has no zone by that name.
 */
export type WorldProblem = 'unknown-world' | 'unlinked-world' | 'unknown-world-zone';

function sameName(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The world a `World / Zone` name is on: the Planetary time profile with that name. */
export function findWorld(profiles: readonly PlanetaryProfile[] | undefined, world: string): PlanetaryProfile | undefined {
    return (profiles ?? []).find(profile => !!profile.label && sameName(profile.label, world)); // SAFE: a vault with no profiles has no worlds
}

/** A world zone's clock, or why it can't be read. */
export function resolveWorldZone(name: WorldZoneName, profiles: readonly PlanetaryProfile[] | undefined): WorldClock | { problem: WorldProblem } {
    const profile = findWorld(profiles, name.world);
    if (!profile) return { problem: 'unknown-world' };
    if (profile.linkedToEarth === false) return { problem: 'unlinked-world' };
    const zone = profile.zones?.find(item => sameName(item.name, name.zone));
    if (!zone) return { problem: 'unknown-world-zone' };
    return { worldId: profile.id, world: profile.label.trim(), zone: zone.name.trim(), offsetMinutes: zone.offsetMinutes };
}

/** The profile a world clock belongs to, as the settings hold it now. */
export function worldProfile(profiles: readonly PlanetaryProfile[] | undefined, clock: Pick<WorldClock, 'worldId'>): PlanetaryProfile | undefined {
    return (profiles ?? []).find(profile => profile.id === clock.worldId); // SAFE: a vault with no profiles has no worlds
}

/** What a world zone's clock reads at a real moment. */
export function worldClockAt(moment: number, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): PlanetaryConversionResult | null {
    return convertFromEarth(new Date(moment + clock.offsetMinutes * MINUTE_MS), profile);
}

/** One day of `profile`'s calendar in milliseconds: a sol on Mars. */
export function worldDayMs(profile: PlanetaryProfile): number {
    return profile.hoursPerDay * 60 * MINUTE_MS;
}

/**
 * Which day of `profile`'s calendar a world zone's clock reads at a moment, counted
 * from the calendar's start (the same count `convertFromEarth` reads its date from).
 * Two moments' numbers differ by the whole days between them on that clock.
 */
export function worldDayNumber(moment: number, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): number {
    const epochShift = (profile.epochOffsetDays ?? 0) * 24 * 60 * MINUTE_MS; // SAFE: a calendar with no epoch offset starts at Earth's 1970
    // Rounded the way worldWhenAt writes it: half a minute forward.
    return Math.floor((moment + 30_000 + clock.offsetMinutes * MINUTE_MS + epochShift) / worldDayMs(profile));
}

/** The real moment a world zone's clock reads `input`. Null for a reading the calendar doesn't have. */
export function worldClockMoment(input: PlanetaryDateTimeInput, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): number | null {
    const earth = convertToEarth(input, profile);
    return earth ? earth.earthDate.getTime() - clock.offsetMinutes * MINUTE_MS : null;
}

/**
 * The real moment a When on a world's calendar is placed at. A date with no time is
 * carried by the middle of its day, as an Earth date with no time is read at noon.
 * Every reader of a world When places it here.
 */
export function worldWhenMoment(reading: PlanetaryDateTimeInput & { hasTime: boolean }, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): number | null {
    const start = worldClockMoment(reading, clock, profile);
    if (start === null) return null;
    return reading.hasTime ? start : start + worldDayMs(profile) / 2;
}

/**
 * A moment on a world's clock as words anyone can read: the world's name (with
 * the zone, for a world clock), and the date. A calendar without month names
 * spells out month and day. Null when the calendar can't read the moment.
 */
export function worldDateParts(moment: number, profile: PlanetaryProfile, world?: Pick<WorldClock, 'zone' | 'offsetMinutes'>): { label: string; date: string } | null {
    const c = world ? worldClockAt(moment, world, profile) : convertFromEarth(new Date(moment), profile);
    if (!c) return null;
    const pad = (n: number) => String(n).padStart(2, '0');
    const month = profile.monthNames?.[c.localMonthIndex]?.trim();
    const weekday = planetaryWeekdayToken(profile, c.localWeekdayIndex);
    const day = month ? `${month} ${c.localDayOfMonth}`
        : t('ui.sceneDetails.planetMonthDay', { month: c.localMonthIndex + 1, day: c.localDayOfMonth });
    const year = [profile.epochLabel?.trim(), t('ui.sceneDetails.planetYear', { year: c.localYear })].filter(Boolean).join(' ');
    const name = profile.label?.trim() || t('ui.sceneDetails.planet');
    return {
        label: world ? `${name} · ${world.zone}` : name,
        date: t('ui.sceneDetails.planetDate', { year, date: weekday ? `${weekday} ${day}` : day, time: `${pad(c.localHours)}:${pad(c.localMinutes)}` }),
    };
}

/** A world clock at a moment in one line: `Mars · Tharsis Gate · Sol Year 61, Mithuna 2, 14:00`. */
export function worldClockLine(moment: number, world: WorldClock, profiles: readonly PlanetaryProfile[] | undefined): string | null {
    const profile = worldProfile(profiles, world);
    const parts = profile ? worldDateParts(moment, profile, world) : null;
    return parts ? `${parts.label} · ${parts.date}` : null;
}

/** An offset as the settings write it: `+4:10`, `-0:30`. The main clock has none. */
function offsetText(minutes: number): string {
    const sign = minutes < 0 ? '-' : '+';
    const whole = Math.abs(minutes);
    return `${sign}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A world's zones as the settings field shows them, one per line. */
export function formatWorldZones(zones: readonly WorldZoneSetting[] | undefined): string {
    return (zones ?? []).map(zone => zone.offsetMinutes ? `${zone.name} ${offsetText(zone.offsetMinutes)}` : zone.name).join('\n'); // SAFE: a world with no zones shows an empty field
}

export type WorldZonesReading =
    | { zones: WorldZoneSetting[] }
    | { error: 'format' | 'duplicate' | 'offset'; line: string };

/**
 * Read the settings field: one zone per line, a name, then how far it is ahead
 * of (+) or behind (−) the main clock in hours and minutes. A line with no
 * offset is on the main clock. `Tharsis Gate -0:30`, `Olympus Station +4:10`.
 */
export function parseWorldZones(text: string, hoursPerDay: number): WorldZonesReading {
    const zones: WorldZoneSetting[] = [];
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const match = /^(.*?)(?:\s+([+\-−])(\d{1,3})(?::(\d{2}))?)?$/.exec(line);
        const name = match?.[1]?.trim();
        if (!match || !name || name.includes('/')) return { error: 'format', line };
        const minutes = match[2] ? (Number(match[3]) * 60 + Number(match[4] ?? 0)) * (match[2] === '+' ? 1 : -1) : 0; // SAFE: no minutes written means whole hours
        if (match[4] !== undefined && Number(match[4]) > 59) return { error: 'format', line };
        if (Math.abs(minutes) >= hoursPerDay * 60) return { error: 'offset', line };
        if (zones.some(zone => sameName(zone.name, name))) return { error: 'duplicate', line };
        zones.push({ name, offsetMinutes: minutes });
    }
    return { zones };
}

/** Zones as saved settings hold them, keeping only well-formed ones. */
export function cleanWorldZones(value: unknown): WorldZoneSetting[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const zones = value.filter((zone): zone is WorldZoneSetting =>
        !!zone && typeof zone === 'object'
        && typeof (zone as WorldZoneSetting).name === 'string' && !!(zone as WorldZoneSetting).name.trim()
        && Number.isFinite((zone as WorldZoneSetting).offsetMinutes));
    return zones.length ? zones.map(zone => ({ name: zone.name.trim(), offsetMinutes: Math.round(zone.offsetMinutes) })) : undefined;
}

/*
 * A When written on a world's own calendar (part 2; Eric, 2026-12-14: "We determine
 * the conversoin back and forth between the planets and relative time zones").
 * The form is the hover's: `Sol Year 30, Mesha 1, 14:55`, or `Year 30, month 5,
 * day 20, 14:55` on a calendar with no month names. The epoch label and a weekday
 * before the month may be left out; the time may be left out for a whole day. It is
 * a property's text, so its words stay English in every language, like `2025-12-09`.
 */

/** A world-calendar reading: the date and time on one of the world's clocks, and whether a time was written. */
export interface WorldWhen extends PlanetaryDateTimeInput {
    hasTime: boolean;
}

/** Read a When written on `profile`'s calendar. Null when it isn't one, or names a date the calendar doesn't have. */
export function parseWorldWhen(text: string, profile: PlanetaryProfile): WorldWhen | null {
    const parts = text.split(',').map(part => part.trim());
    const [yearPart, monthPart, dayPart] = [parts[0], parts[1], parts[2]].map(part => part ?? ''); // SAFE: a missing part matches nothing below
    const year = /^(?:(.+?)\s+)?year\s+(-?\d+)$/i.exec(yearPart);
    if (!year) return null;
    if (year[1] && !sameName(year[1], profile.epochLabel ?? '')) return null; // SAFE: a calendar with no epoch label takes no word before Year
    let monthIndex: number;
    let day: number;
    let rest: string[];
    const monthNumber = /^month\s+(\d+)$/i.exec(monthPart);
    const dayNumber = /^day\s+(\d+)$/i.exec(dayPart);
    if (monthNumber && dayNumber) {
        monthIndex = Number(monthNumber[1]) - 1;
        day = Number(dayNumber[1]);
        rest = parts.slice(3);
    } else {
        const named = /^(.*\S)\s+(\d+)$/.exec(monthPart);
        if (!named) return null;
        const names = (profile.monthNames ?? []).map(name => name.trim()); // SAFE: a calendar with no month names has none to match
        const words = named[1].split(/\s+/);
        const find = (candidate: string) => names.findIndex(name => !!name && sameName(name, candidate));
        monthIndex = find(named[1]);
        // A weekday may come first, as the hover writes it: `LUN Mesha 1`.
        if (monthIndex < 0 && words.length > 1 && isWeekdayWord(words[0], profile)) monthIndex = find(words.slice(1).join(' '));
        if (monthIndex < 0) return null;
        day = Number(named[2]);
        rest = parts.slice(2);
    }
    if (rest.length > 1) return null;
    const time = rest.length ? /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(rest[0]) : null;
    if (rest.length && !time) return null;
    const reading: WorldWhen = {
        localYear: Number(year[2]), localMonthIndex: monthIndex, localDayOfMonth: day,
        localHours: time ? Number(time[1]) : 0, localMinutes: time ? Number(time[2]) : 0, localSeconds: time?.[3] ? Number(time[3]) : 0,
        hasTime: !!time,
    };
    // The calendar says which dates and times exist: Mesha 70, or 26:00 in a 25-hour sol, is no reading.
    return convertToEarth(reading, profile) ? reading : null;
}

/** A weekday of `profile`'s week, by name or by the abbreviation the hover shows. */
function isWeekdayWord(word: string, profile: PlanetaryProfile): boolean {
    return (profile.weekdayNames ?? []).some((name, index) => { // SAFE: a calendar with no week names has no weekday to skip
        const token = planetaryWeekdayToken(profile, index);
        return sameName(name.trim(), word) || (!!token && sameName(token, word));
    });
}

/** A world-calendar reading as a When writes it: `Sol Year 30, Mesha 1, 14:55`. */
export function formatWorldWhen(reading: WorldWhen, profile: PlanetaryProfile): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = [profile.epochLabel?.trim(), `Year ${reading.localYear}`].filter(Boolean).join(' ');
    const month = profile.monthNames?.[reading.localMonthIndex]?.trim();
    const day = month ? `${month} ${reading.localDayOfMonth}` : `month ${reading.localMonthIndex + 1}, day ${reading.localDayOfMonth}`;
    if (!reading.hasTime) return `${year}, ${day}`;
    const seconds = reading.localSeconds ? `:${pad(reading.localSeconds)}` : '';
    return `${year}, ${day}, ${pad(reading.localHours)}:${pad(reading.localMinutes)}${seconds}`;
}

/**
 * A world zone's clock at a real moment, as a reading a When can write, to the
 * nearest minute. A calendar whose day isn't a whole number of Earth minutes
 * (a 24.66-hour sol) puts its minutes between Earth's, so the written time can
 * be up to 30 seconds from the moment.
 */
export function worldWhenAt(moment: number, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile, hasTime = true): WorldWhen | null {
    // Half a minute forward rounds to the nearest minute, and keeps a moment a few ms short of
    // midnight (a sol that isn't a whole number of seconds) on the day it ends.
    const c = worldClockAt(moment + 30_000, clock, profile);
    if (!c) return null;
    return {
        localYear: c.localYear, localMonthIndex: c.localMonthIndex, localDayOfMonth: c.localDayOfMonth,
        localHours: hasTime ? c.localHours : 0, localMinutes: hasTime ? c.localMinutes : 0, localSeconds: 0,
        hasTime,
    };
}
/** The When text for a real moment on a world zone's clock, in the world-calendar form. Null when the world is gone or can't read it. */
export function worldWhenTextAt(moment: number, world: WorldClock, profiles: readonly PlanetaryProfile[] | undefined, hasTime = true): string | null {
    const profile = worldProfile(profiles, world);
    const reading = profile ? worldWhenAt(moment, world, profile, hasTime) : null;
    if (!reading || !profile) return null;
    const text = formatWorldWhen(reading, profile);
    // A month name or epoch label with a comma, or two months named alike, would read back as another date: write nothing.
    const back = parseWorldWhen(text, profile);
    const same = back && back.localYear === reading.localYear && back.localMonthIndex === reading.localMonthIndex
        && back.localDayOfMonth === reading.localDayOfMonth && back.localHours === reading.localHours && back.localMinutes === reading.localMinutes;
    return same ? text : null;
}
