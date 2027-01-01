/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { getFormattingLocale, t, tCount } from '../i18n';
import { sceneMoment, utcWallClock, wallClockToMoment, type StoryZone, type WallClock } from './timeZones';

/**
 * Time span information for determining appropriate time labels
 */
export interface TimeSpanInfo {
    /** Total time span in milliseconds */
    totalMs: number;
    /** Time span in minutes */
    minutes: number;
    /** Time span in hours */
    hours: number;
    /** Time span in days */
    days: number;
    /** Time span in weeks */
    weeks: number;
    /** Time span in months (approximate) */
    months: number;
    /** Time span in years */
    years: number;
    /** Recommended time unit for labels */
    recommendedUnit: 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'years';
}

/**
 * Parse a When field string into a Date object
 * Supports ISO formats: YYYY-MM-DD, YYYY-MM-DDTHH:MM:SS, YYYY-MM-DD HH:MM
 */
/**
 * Parse When field from scene metadata
 * SINGLE SOURCE OF TRUTH for date parsing
 * Always interprets dates as LOCAL TIME (not UTC) to avoid timezone shifts
 * 
 * Supported formats (month and day can be single or double digit):
 * - YYYY-MM-DD or YYYY-M-D (date only, time defaults to 12:00:00 noon local)
 * - YYYY-MM-DD HH:MM or YYYY-M-D H:MM (date + time in local timezone)
 * - YYYY-MM-DD HH:MM:SS or YYYY-M-D H:MM:SS (date + time with seconds in local timezone)
 * - YYYY-MM-DDTHH:MM:SS or YYYY-M-DTHH:MM:SS (ISO 8601 format with T separator)
 * - YYYY-MM-DDTHH:MM or YYYY-M-DTHH:MM (ISO 8601 format with T separator, no seconds)
 * - YYYY-MM-DD h:mm am/pm or YYYY-M-D h:mm am/pm (12-hour clock with AM/PM)
 * - Any form followed by an era: `1184-06-14 BCE`, `June 14, 1184 BC`, `44 BCE`,
 *   `33 AD`. BCE years become astronomical years (1 BCE = 0); there is no year 0.
 *   Design: docs/engineering/plans/bce-scene-dates-plan.md
 *
 * Examples:
 * - 1812-9-17 → September 17, 1812 at noon
 * - 1812-09-17 → September 17, 1812 at noon
 * - 2024-3-5 14:30 → March 5, 2024 at 2:30 PM
 * - 2024-03-05T14:30:00 → March 5, 2024 at 2:30 PM
 * 
 * @param when - Date string from scene metadata
 * @returns Date object in local time, or null if invalid
 */
const MONTH_NAME_MAP: Record<string, number> = {
    january: 0, jan: 0,
    february: 1, feb: 1,
    march: 2, mar: 2,
    april: 3, apr: 3,
    may: 4,
    june: 5, jun: 5,
    july: 6, jul: 6,
    august: 7, aug: 7,
    september: 8, sept: 8, sep: 8,
    october: 9, oct: 9,
    november: 10, nov: 10,
    december: 11, dec: 11,
};

function parseMonthName(value: string): number | null {
    if (!value) return null;
    const key = value.toLowerCase().replace('.', '');
    return key in MONTH_NAME_MAP ? MONTH_NAME_MAP[key] : null;
}

/**
 * A local date from a calendar year that counts astronomically: 1 CE is 1,
 * 1 BCE is 0, 1184 BCE is -1183. `new Date(year, …)` reads years 0–99 as
 * 1900–1999, so those years and every BCE year go through `setFullYear`.
 * Years from 100 on take the same `new Date(year, …)` path as always.
 */
export function createLocalDate(year: number, monthIndex: number, day: number, hour = 12, minute = 0, second = 0): Date | null {
    let date: Date;
    if (year >= 100) {
        date = new Date(year, monthIndex, day, hour, minute, second, 0);
    } else {
        // Avoid dummy year 2000's host DST spring-forward rule shifting ancient/BCE hours.
        date = new Date(0);
        date.setFullYear(year, monthIndex, day);
        date.setHours(hour, minute, second, 0);
    }
    return isNaN(date.getTime()) ? null : date;
}

/** A date's local calendar day as UTC midnight. `setUTCFullYear` keeps years 0–99 and BCE years; `Date.UTC` reads 0–99 as 19xx. */
function utcCalendarDay(date: Date): number {
    const day = new Date(0);
    day.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    return day.getTime();
}

/**
 * Whole calendar days from one date to another, ignoring time of day:
 * 23:00 to 08:00 the next morning is one day, not the nine hours it spans.
 */
export function calendarDayDelta(from: Date, to: Date): number {
    return Math.round((utcCalendarDay(to) - utcCalendarDay(from)) / 86400000);
}

/** True when a day exists in the calendar (no Feb 30): `year` counts astronomically, `month` from 1. */
export function isCalendarDay(year: number, month: number, day: number): boolean {
    const date = createLocalDate(year, month - 1, day);
    return date !== null && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** An era as an author writes one: `BCE`, `BC`, `B.C.E.`, `B.C.`, `CE`, `C.E.`, `AD`, `A.D.` (match it case-insensitively). */
const ERA_TOKEN = String.raw`B\.?C\.?(?:E\.?)?|C\.?E\.?|A\.?D\.?`;

/** The era after a When. */
const WHEN_ERA_SUFFIX = new RegExp(String.raw`\s+(${ERA_TOKEN})$`, 'i');

/**
 * For date cues found in scene text: a year (four digits, or fewer when an era
 * follows), then the era if one is written, which the pattern captures. Without
 * an era this matches exactly the four-digit years the cues always read.
 */
export const PROSE_YEAR_SOURCE = String.raw`(\d{4}|\d{1,3}(?=\s+(?:${ERA_TOKEN})(?![A-Za-z])))\b`;
export const PROSE_ERA_SOURCE = String.raw`(?:\s+(${ERA_TOKEN})(?![A-Za-z]))?`;

/** A When for a date found in scene text: `2085-04-01`, `1184-06-14 BCE`. */
export function proseDateWhen(year: string, month: string, day: string, era: string | undefined): string {
    const text = `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    return era && /^B/i.test(era) ? `${text} BCE` : text;
}

export type WhenEra = 'BCE' | 'CE';

/** Split a trailing era from a When: `1184-06-14 BCE` → `1184-06-14` and `BCE`. A When without one has no era. */
export function splitWhenEra(raw: string): { body: string; era: WhenEra | null } {
    const text = raw.trim();
    const match = WHEN_ERA_SUFFIX.exec(text);
    if (!match) return { body: text, era: null };
    return { body: text.slice(0, match.index).trim(), era: /^B/i.test(match[1]) ? 'BCE' : 'CE' };
}

interface WhenParts {
    /** The year as written, counted within its era (never 0). */
    year: number;
    /** How many digits the author wrote for the year. */
    yearDigits: number;
    monthIndex: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}

function to24Hour(hour: number, ampm: string | undefined): number {
    const period = ampm?.toLowerCase();
    if (period === 'pm' && hour < 12) return hour + 12;
    if (period === 'am' && hour === 12) return 0;
    return hour;
}

function whenParts(yearText: string, monthIndex: number, day: number, hour = 12, minute = 0, second = 0): WhenParts {
    return { year: parseInt(yearText, 10), yearDigits: yearText.length, monthIndex, day, hour, minute, second };
}

const int = (text: string | undefined, fallback = 0): number => text === undefined ? fallback : parseInt(text, 10);

/**
 * Each When form the parser reads, in the order it tries them. A form whose
 * month name is unknown reads nothing and the next form is tried.
 *
 * Year-first numeric forms (`1184-06-14`, `1184-06`) always take a four-digit
 * year, as ISO does: `0044-03-15 BCE`. A year that stands alone or comes last
 * (`44 BCE`, `March 15, 44 BCE`, `3/15/44 BC`) may be shorter, but only when an
 * era is written; without one it takes four digits, exactly as before.
 */
const WHEN_FORMS: Array<{ regex: RegExp; read: (m: RegExpExecArray) => WhenParts | null }> = [
    { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, read: m => whenParts(m[1], int(m[2]) - 1, int(m[3])) },
    { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{1,2}):(\d{1,2})$/, read: m => whenParts(m[1], int(m[2]) - 1, int(m[3]), int(m[4]), int(m[5]), int(m[6])) },
    { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{1,2})$/, read: m => whenParts(m[1], int(m[2]) - 1, int(m[3]), int(m[4]), int(m[5])) },
    { regex: /^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{1,2}):(\d{1,2})$/, read: m => whenParts(m[1], int(m[2]) - 1, int(m[3]), int(m[4]), int(m[5]), int(m[6])) },
    { regex: /^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{1,2})$/, read: m => whenParts(m[1], int(m[2]) - 1, int(m[3]), int(m[4]), int(m[5])) },
    { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i, read: m => whenParts(m[1], int(m[2]) - 1, int(m[3]), to24Hour(int(m[4]), m[6]), int(m[5])) },
    { regex: /^(\d{1,2})-(\d{1,2})-(\d{1,4})(?:\s+(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?)?\s*(am|pm)?$/i, read: m => whenParts(m[3], int(m[1]) - 1, int(m[2]), to24Hour(int(m[4], 12), m[7]), int(m[5]), int(m[6])) },
    { regex: /^(\d{4})-(\d{1,2})$/, read: m => whenParts(m[1], int(m[2]) - 1, 1) },
    { regex: /^(\d{1,4})$/, read: m => whenParts(m[1], 0, 1) },
    { regex: /^([A-Za-z]+)\s*,?\s*(\d{1,4})$/, read: m => { const month = parseMonthName(m[1]); return month === null ? null : whenParts(m[2], month, 1); } },
    { regex: /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,)?\s+(\d{1,4})$/, read: m => { const month = parseMonthName(m[1]); return month === null ? null : whenParts(m[3], month, int(m[2])); } },
    { regex: /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:,)?\s+(\d{1,4})$/, read: m => { const month = parseMonthName(m[2]); return month === null ? null : whenParts(m[3], month, int(m[1])); } },
];

/**
 * A When's year as an astronomical year: `1184 BCE` → -1183, `1 BCE` → 0,
 * `33 CE` and `33` → 33. Null for year 0, which neither era has.
 */
function astronomicalYear(year: number, era: WhenEra | null): number | null {
    if (year < 1) return null;
    return era === 'BCE' ? 1 - year : year;
}

/**
 * What a When's clock reads, field by field, with no zone and no computer clock
 * involved. The one parser behind `parseWhenField` and `parseWhenMoment`.
 * Null for a When the parser can't read, or a day the calendar doesn't have.
 */
export function parseWhenClock(when: string, strict = false): WallClock | null {
    if (!when || typeof when !== 'string') return null;

    // Support both dashes and slashes as date separators.
    const { body, era } = splitWhenEra(when);
    const text = body.replace(/\//g, '-');

    if (strict) {
        const numeric = /^(\d{1,2})-(\d{1,2})-\d{1,4}\b/.exec(text);
        if (numeric && numeric[1] !== numeric[2] && Number(numeric[1]) <= 12 && Number(numeric[2]) <= 12) return null;
        const ampm = /\b(\d{1,2})(?::\d{2})?(?::\d{2})?\s*(?:am|pm)$/i.exec(text);
        if (ampm && (Number(ampm[1]) < 1 || Number(ampm[1]) > 12)) return null;
    }
    for (const form of WHEN_FORMS) {
        const match = form.regex.exec(text);
        if (!match) continue;
        const parts = form.read(match);
        if (!parts) continue;
        // Without an era, a year takes four digits, as it always has.
        if (era === null && parts.yearDigits !== 4) continue;
        const year = astronomicalYear(parts.year, era);
        if (year === null) return null;
        // Out-of-range fields roll over the way Date always rolled them (Feb 30 → Mar 1),
        // so the clock is read back from a UTC date built from them.
        const rolled = new Date(0);
        rolled.setUTCFullYear(year, parts.monthIndex, parts.day);
        rolled.setUTCHours(parts.hour, parts.minute, parts.second, 0);
        if (isNaN(rolled.getTime())) return null;
        if (strict && (year !== rolled.getUTCFullYear() || parts.monthIndex !== rolled.getUTCMonth() ||
            parts.day !== rolled.getUTCDate() || parts.hour !== rolled.getUTCHours() ||
            parts.minute !== rolled.getUTCMinutes() || parts.second !== rolled.getUTCSeconds())) return null;
        return utcWallClock(rolled.getTime());
    }

    return null;
}

export function parseWhenField(when: string): Date | null {
    const wall = parseWhenClock(when);
    return wall ? clockDate(wall) : null;
}

/**
 * A clock reading as a local Date whose fields show it: the form every label in
 * the plugin reads (`getHours()`, Intl without a zone). Its `getTime()` is not a
 * real moment; order and elapsed time come from `parseWhenMoment`.
 */
export function clockDate(wall: WallClock): Date | null {
    return createLocalDate(wall.year, wall.monthIndex, wall.day, wall.hour, wall.minute, wall.second);
}

/** A local Date's fields as a clock reading: the inverse of `clockDate`. */
export function dateClock(date: Date): WallClock {
    return {
        year: date.getFullYear(),
        monthIndex: date.getMonth(),
        day: date.getDate(),
        hour: date.getHours(),
        minute: date.getMinutes(),
        second: date.getSeconds(),
    };
}

/**
 * The real moment a When names, read on a zone's clock: milliseconds since
 * 1970 UTC. SINGLE SOURCE OF TRUTH for the order of scenes and the time between
 * them. A floating zone (a book with no home time zone) reads the When as
 * written, with no daylight saving.
 */
export function parseWhenMoment(when: string, zone: StoryZone): number | null {
    const wall = parseWhenClock(when);
    return wall ? wallClockToMoment(wall, zone) : null;
}

/**
 * Format a Date into the canonical `When` frontmatter form.
 * SINGLE SOURCE OF TRUTH for When serialization — the inverse of parseWhenField.
 *
 * Precision is MINUTES: seconds and milliseconds are discarded. Callers that
 * compare a candidate date against ordering bounds must compare the round-tripped
 * value (`parseWhenField(formatWhenForYaml(d))`), not the input Date — a value
 * 30 seconds inside a bound formats to a value exactly ON it.
 */
/**
 * The author's local calendar day as YYYY-MM-DD. Never UTC: a session saved
 * at 6pm Pacific is "today" for the author even though UTC has rolled over.
 */
export function formatLocalDateKey(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/** Parse a YYYY-MM-DD key as local midnight. Null for anything else; never today's date as a stand-in. */
export function parseLocalDateKey(value: string | undefined): Date | null {
    if (!value) return null;
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * A date's year within its era: 1184 BCE → `{ year: 1184, era: 'BCE' }`,
 * 2024 → `{ year: 2024, era: 'CE' }`. `getFullYear()` counts astronomically,
 * so 0 is 1 BCE.
 */
export function eraYearOf(date: Date): { year: number; era: WhenEra } {
    const year = date.getFullYear();
    return year <= 0 ? { year: 1 - year, era: 'BCE' } : { year, era: 'CE' };
}

/** Format a When from calendar fields, independent of the computer's time zone. */
export function formatWhenClock(wall: WallClock, precision: 'day' | 'minute' | 'second'): string {
    const year = wall.year <= 0 ? 1 - wall.year : wall.year;
    const pad = (part: number) => String(part).padStart(2, '0');
    const date = `${String(year).padStart(4, '0')}-${pad(wall.monthIndex + 1)}-${pad(wall.day)}`;
    const time = precision === 'day' ? '' : ` ${pad(wall.hour)}:${pad(wall.minute)}`;
    const seconds = precision === 'second' ? `:${pad(wall.second)}` : '';
    return `${date}${time}${seconds}${wall.year <= 0 ? ' BCE' : ''}`;
}

/** A When's date in the author's form, without a clock: `2024-03-05`, `1184-06-14 BCE`. */
export function formatWhenDate(date: Date): string {
    return formatWhenClock(dateClock(date), 'day');
}

/** The canonical minute-precision When for frontmatter. */
export function formatWhenForYaml(date: Date): string {
    return formatWhenClock(dateClock(date), 'minute');
}

/**
 * A frontmatter `When` as text, trimmed; null when the property is absent or
 * blank. A number (`When: 1811`) is its digits. Every reader that compares one When with another goes through this,
 * so a value read when a review opens matches the same value read at write time.
 */
export function toRawWhenValue(value: unknown): string | null {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
    if (value instanceof Date && !Number.isNaN(value.getTime())) return formatWhenClock(dateClock(value), value.getSeconds() ? 'second' : 'minute');
    // `When: 1811` is a YAML number. It is still the author's When.
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return null;
}

const ENGLISH_LOCALE = /^en(?:-|$)/i;

/** True for English and its regional forms (`en`, `en-GB`). */
export function isEnglishLocale(locale: string): boolean {
    return ENGLISH_LOCALE.test(locale);
}

/** True when a set of story dates runs from BCE into CE. Only then does a CE year name its era. */
export function datesSpanEras(dates: readonly Date[]): boolean {
    let bce = false;
    let ce = false;
    for (const date of dates) {
        if (date.getFullYear() <= 0) bce = true;
        else ce = true;
        if (bce && ce) return true;
    }
    return false;
}

/**
 * Format a story date with Intl. A BCE date names its era (`Jun 14, 1184 BCE`),
 * and so does a CE date when `markCe` says the dates around it cross eras
 * (`Apr 3, 33 CE`). English reads BCE and CE; other languages use their own
 * era names from Intl (`v. Chr.`, `av. J.-C.`, `紀元前`). Any other date, and
 * any format without a year, comes out exactly as Intl has always made it.
 */
export function formatStoryDate(
    date: Date,
    options: Intl.DateTimeFormatOptions,
    locale: string = getFormattingLocale(),
    markCe = false
): string {
    const base: Intl.DateTimeFormatOptions = { ...options, calendar: 'gregory' };
    const bce = (options.timeZone === 'UTC' ? date.getUTCFullYear() : date.getFullYear()) <= 0;
    if (!options.year || (!bce && !markCe)) return new Intl.DateTimeFormat(locale, base).format(date);
    const parts = new Intl.DateTimeFormat(locale, { ...base, era: 'short' }).formatToParts(date);
    if (!isEnglishLocale(locale)) return parts.map(part => part.value).join('');
    const era = bce ? t('ui.date.eraBce') : t('ui.date.eraCe');
    return parts.map(part => part.type === 'era' ? era : part.value).join('');
}

/** A story year on its own: `1811`, `1184 BCE`; `33 CE` when `markCe` (a span that crosses eras). */
export function formatStoryYear(date: Date, locale: string = getFormattingLocale(), markCe = false): string {
    return formatStoryDate(date, { year: 'numeric' }, locale, markCe);
}

export function parseDateRangeInput(value: string): { start: Date | null; end: Date | null } | null {
    const parts = splitDateRangeInput(value);
    return parts ? { start: parseWhenField(parts[0]), end: parseWhenField(parts[1]) } : null;
}

export function splitDateRangeInput(value: string): [string, string] | null {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;

    let parts: string[] | null = null;
    if (/\s+to\s+/i.test(trimmed)) {
        parts = trimmed.split(/\s+to\s+/i);
    } else if (/\s[-–—]\s/.test(trimmed)) {
        parts = trimmed.split(/\s[-–—]\s/);
    } else {
        const slashRangeMatch = /^(\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)?)\s*[-–—]\s*(\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)?)$/i.exec(trimmed);
        if (slashRangeMatch) {
            parts = [slashRangeMatch[1], slashRangeMatch[2]];
        }
    }

    if (!parts || parts.length < 2) return null;
    return [parts[0].trim(), parts[1].trim()];
}

/**
 * Calculate time span information from an array of dates
 */
export function calculateTimeSpan(dates: Date[]): TimeSpanInfo {
    if (dates.length === 0) {
        return {
            totalMs: 0,
            minutes: 0,
            hours: 0,
            days: 0,
            weeks: 0,
            months: 0,
            years: 0,
            recommendedUnit: 'days'
        };
    }

    const sortedDates = dates.slice().sort((a, b) => a.getTime() - b.getTime());
    const earliest = sortedDates[0];
    const latest = sortedDates[sortedDates.length - 1];
    const totalMs = latest.getTime() - earliest.getTime();

    const minutes = totalMs / (1000 * 60);
    const hours = minutes / 60;
    const days = hours / 24;
    const weeks = days / 7;
    const months = days / 30.44; // Average days per month
    const years = days / 365.25; // Account for leap years

    // Determine recommended unit based on span
    let recommendedUnit: TimeSpanInfo['recommendedUnit'];
    if (hours <= 3) {
        // Less than or equal to 3 hours - use minutes (good for heists, action sequences, etc.)
        recommendedUnit = 'minutes';
    } else if (hours <= 48) {
        // 3-48 hours - use hours
        recommendedUnit = 'hours';
    } else if (days <= 14) {
        // 2-14 days - use days
        recommendedUnit = 'days';
    } else if (weeks <= 8) {
        // 2-8 weeks - use weeks
        recommendedUnit = 'weeks';
    } else if (months <= 24) {
        // 2-24 months - use months
        recommendedUnit = 'months';
    } else {
        // 24+ months - use years, starting at 2 years and up
        recommendedUnit = 'years';
    }

    return {
        totalMs,
        minutes,
        hours,
        days,
        weeks,
        months,
        years,
        recommendedUnit
    };
}

/**
 * Format elapsed time with click-to-cycle units
 * Intelligently degrades fractional spans into smaller units (e.g., 4 months + 3 days)
 */
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const MS_PER_WEEK = 7 * MS_PER_DAY;
const MS_PER_MONTH = 30.44 * MS_PER_DAY; // Average month
const MS_PER_YEAR = 365.25 * MS_PER_DAY; // Average year

type ElapsedDisplayUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

/** "3 days", "1 hour" — the counted phrase for an elapsed unit in the current language. */
function formatUnitCount(unit: ElapsedDisplayUnit, value: number): string {
    switch (unit) {
        case 'second': return tCount('second', value);
        case 'minute': return tCount('minute', value);
        case 'hour': return tCount('hour', value);
        case 'day': return tCount('day', value);
        case 'week': return tCount('week', value);
        case 'month': return tCount('month', value);
        case 'year': return tCount('year', value);
    }
}

const ELAPSED_UNIT_SEQUENCE: Record<ElapsedDisplayUnit, { ms: number; next?: ElapsedDisplayUnit }> = {
    year: { ms: MS_PER_YEAR, next: 'month' },
    month: { ms: MS_PER_MONTH, next: 'day' },
    week: { ms: MS_PER_WEEK, next: 'day' },
    day: { ms: MS_PER_DAY, next: 'hour' },
    hour: { ms: MS_PER_HOUR, next: 'minute' },
    minute: { ms: MS_PER_MINUTE, next: 'second' },
    second: { ms: MS_PER_SECOND },
};

interface ElapsedPrimaryPart {
    text: string;
    remainderMs: number;
    usedUnit: ElapsedDisplayUnit;
}

function buildPrimaryComponent(ms: number, requestedUnit: ElapsedDisplayUnit): ElapsedPrimaryPart {
    const unitDef = ELAPSED_UNIT_SEQUENCE[requestedUnit];
    if (!unitDef || ms <= 0) {
        return {
            text: formatUnitCount(requestedUnit, 0),
            remainderMs: 0,
            usedUnit: requestedUnit
        };
    }

    const wholeValue = Math.floor(ms / unitDef.ms);
    if (wholeValue <= 0) {
        if (unitDef.next) {
            return buildPrimaryComponent(ms, unitDef.next);
        }
        const secondsValue = Math.max(1, Math.round(ms / MS_PER_SECOND));
        return {
            text: formatUnitCount('second', secondsValue),
            remainderMs: 0,
            usedUnit: 'second'
        };
    }

    const consumed = wholeValue * unitDef.ms;
    return {
        text: formatUnitCount(requestedUnit, wholeValue),
        remainderMs: Math.max(0, ms - consumed),
        usedUnit: requestedUnit
    };
}

function buildSecondaryComponent(remainderMs: number, startUnit?: ElapsedDisplayUnit): { text: string; usedUnit: ElapsedDisplayUnit } | null {
    if (!startUnit || remainderMs <= 0) return null;
    const unitDef = ELAPSED_UNIT_SEQUENCE[startUnit];
    if (!unitDef) return null;

    const wholeValue = Math.floor(remainderMs / unitDef.ms);
    if (wholeValue > 0) {
        return {
            text: formatUnitCount(startUnit, wholeValue),
            usedUnit: startUnit
        };
    }
    if (unitDef.next) {
        return buildSecondaryComponent(remainderMs, unitDef.next);
    }

    const secondsValue = Math.round(remainderMs / MS_PER_SECOND);
    if (secondsValue > 0) {
        return {
            text: formatUnitCount('second', secondsValue),
            usedUnit: 'second'
        };
    }
    return null;
}

function formatCompositeDuration(ms: number, primaryUnit: ElapsedDisplayUnit): string {
    const positiveMs = Math.max(0, ms);
    const primary = buildPrimaryComponent(positiveMs, primaryUnit);
    const parts = [primary.text];

    const nextUnit = ELAPSED_UNIT_SEQUENCE[primary.usedUnit]?.next;
    const secondary = buildSecondaryComponent(primary.remainderMs, nextUnit);
    if (secondary) {
        parts.push(secondary.text);
    }

    return parts.join(' + ');
}

function pickAutoElapsedUnit(ms: number): ElapsedDisplayUnit {
    if (ms < MS_PER_MINUTE) {
        return 'second';
    }
    if (ms < MS_PER_HOUR) {
        return 'minute';
    }
    if (ms < MS_PER_DAY) {
        return 'hour';
    }
    if (ms < MS_PER_WEEK) {
        return 'day';
    }
    if (ms < MS_PER_WEEK * 8) {
        return 'week';
    }
    if (ms < MS_PER_MONTH * 24) {
        return 'month';
    }
    return 'year';
}

export function formatElapsedTime(ms: number, clickCount: number = 0): string {
    if (!Number.isFinite(ms)) {
        return formatUnitCount('minute', 0);
    }

    const safeMs = Math.max(0, Math.abs(ms));
    if (safeMs === 0) {
        return formatUnitCount('minute', 0);
    }

    const unitIndex = ((clickCount % 5) + 5) % 5;
    let unit: ElapsedDisplayUnit;

    switch (unitIndex) {
        case 0:
            unit = pickAutoElapsedUnit(safeMs);
            break;
        case 1:
            unit = 'hour';
            break;
        case 2:
            unit = 'day';
            break;
        case 3:
            unit = 'week';
            break;
        case 4:
        default:
            unit = 'month';
            break;
    }

    return formatCompositeDuration(safeMs, unit);
}

export function dateToAngle(date: Date): number {
    const startOfYear = new Date(date.getFullYear(), 0, 1);
    const dayOfYear = (date.getTime() - startOfYear.getTime()) / (1000 * 60 * 60 * 24);
    const daysInYear =
        (new Date(date.getFullYear(), 11, 31).getTime() - startOfYear.getTime()) /
        (1000 * 60 * 60 * 24) +
        1;
    const progress = dayOfYear / daysInYear;
    return progress * 2 * Math.PI - Math.PI / 2;
}

// Parses YYYY-MM-DD and checks if strictly before today (local date)
export function isOverdueDateString(dueString?: string, today: Date = new Date()): boolean {
    if (!dueString || typeof dueString !== 'string') return false;
    const parts = dueString.split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => isNaN(n))) return false;
    const [dueYear, dueMonth1, dueDay] = parts;
    const dueMonth = dueMonth1 - 1;
    const todayY = today.getFullYear();
    const todayM = today.getMonth();
    const todayD = today.getDate();
    if (dueYear < todayY) return true;
    if (dueYear > todayY) return false;
    if (dueMonth < todayM) return true;
    if (dueMonth > todayM) return false;
    return dueDay < todayD; // strictly before today
}

interface DurationUnitDefinition {
    key: 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'years';
    aliases: string[];
    multiplier: number;
    singular: string;
    plural: string;
}

const DURATION_UNIT_DEFINITIONS: DurationUnitDefinition[] = [
    { key: 'seconds', aliases: ['s', 'sec', 'secs', 'second', 'seconds'], multiplier: MS_PER_SECOND, singular: 'second', plural: 'seconds' },
    { key: 'minutes', aliases: ['m', 'min', 'mins', 'minute', 'minutes'], multiplier: MS_PER_MINUTE, singular: 'minute', plural: 'minutes' },
    { key: 'hours', aliases: ['h', 'hr', 'hrs', 'hour', 'hours'], multiplier: MS_PER_HOUR, singular: 'hour', plural: 'hours' },
    { key: 'days', aliases: ['d', 'day', 'days'], multiplier: MS_PER_DAY, singular: 'day', plural: 'days' },
    { key: 'weeks', aliases: ['w', 'wk', 'wks', 'week', 'weeks'], multiplier: MS_PER_WEEK, singular: 'week', plural: 'weeks' },
    { key: 'months', aliases: ['mo', 'mon', 'mos', 'month', 'months'], multiplier: MS_PER_MONTH, singular: 'month', plural: 'months' },
    { key: 'years', aliases: ['y', 'yr', 'yrs', 'year', 'years'], multiplier: MS_PER_YEAR, singular: 'year', plural: 'years' },
];

const DURATION_UNIT_ALIAS_MAP: Map<string, DurationUnitDefinition> = new Map();
DURATION_UNIT_DEFINITIONS.forEach(def => {
    def.aliases.forEach(alias => DURATION_UNIT_ALIAS_MAP.set(alias, def));
});

function formatDurationValue(value: number): string {
    if (Number.isNaN(value)) return '';
    if (Number.isInteger(value)) return value.toString();
    return value.toFixed(2).replace(/\.?0+$/, '');
}

interface InternalDurationMatch {
    value: number;
    valueText: string;
    unit: DurationUnitDefinition;
}

function matchDurationDetail(duration: string | undefined): InternalDurationMatch | null {
    if (!duration || typeof duration !== 'string') return null;
    const trimmed = duration.trim().toLowerCase();
    if (!trimmed) return null;
    const match = trimmed.match(/^([\d.]+)\s*([a-z]+)$/);
    if (!match) return null;
    const numeric = parseFloat(match[1]);
    if (!Number.isFinite(numeric) || numeric < 0) return null;
    const unitAlias = match[2];
    const unitDef = DURATION_UNIT_ALIAS_MAP.get(unitAlias);
    if (!unitDef) return null;
    return { value: numeric, valueText: match[1], unit: unitDef };
}

/**
 * Parse a Duration field into milliseconds
 * Supports flexible formats:
 * - "2 hours", "2h", "2 hr", "2.5 hours"
 * - "3 days", "3d", "3 day"
 * - "1 week", "1w", "1.5 weeks"
 * - "2 months", "2mo", "2 month"
 * - "1 year", "1y", "1 yr"
 * - "30 minutes", "30m", "30min"
 * - "45 seconds", "45s", "45sec"
 */
export function parseDuration(duration: string | undefined): number | null {
    if (!duration || typeof duration !== 'string') return null;

    const trimmed = duration.trim().toLowerCase();
    if (trimmed === '' || trimmed === '0') return 0;

    const match = matchDurationDetail(duration);
    if (!match) return null;
    if (match.value === 0) return 0;
    return match.value * match.unit.multiplier;
}

export type DurationUnitKey = DurationUnitDefinition['key'];

export interface ParsedDurationDetail {
    value: number;
    valueText: string;
    unitKey: DurationUnitKey;
    unitSingular: string;
    unitPlural: string;
    ms: number;
}

export function parseDurationDetail(duration: string | undefined): ParsedDurationDetail | null {
    const match = matchDurationDetail(duration);
    if (!match) return null;
    if (match.value <= 0) return null;
    return {
        value: match.value,
        valueText: formatDurationValue(match.value),
        unitKey: match.unit.key,
        unitSingular: match.unit.singular,
        unitPlural: match.unit.plural,
        ms: match.value * match.unit.multiplier,
    };
}

export function durationSelectionToMs(selection: string | undefined): number | null {
    if (!selection || selection === 'auto') return null;
    const [valuePart, unitKey] = selection.split('|');
    if (!valuePart || !unitKey) return null;
    const value = parseFloat(valuePart);
    if (!Number.isFinite(value) || value <= 0) return null;
    const unitDef = DURATION_UNIT_DEFINITIONS.find(def => def.key === unitKey);
    if (!unitDef) return null;
    return value * unitDef.multiplier;
}

export function formatDurationSelectionLabel(selection: string | undefined): string | null {
    if (!selection || selection === 'auto') return null;
    const [valuePart, unitKey] = selection.split('|');
    if (!valuePart || !unitKey) return null;
    const value = parseFloat(valuePart);
    if (!Number.isFinite(value) || value <= 0) return null;
    const unitDef = DURATION_UNIT_DEFINITIONS.find(def => def.key === unitKey);
    if (!unitDef) return null;
    const formattedValue = formatDurationValue(value);
    const unitLabel = value === 1 ? unitDef.singular : unitDef.plural;
    return `${formattedValue} ${unitLabel}`;
}

/**
 * Filter and deduplicate scenes for discontinuity detection
 * SINGLE SOURCE OF TRUTH for scene filtering logic used in both settings display and rendering
 * 
 * This ensures the discontinuity threshold shown in settings matches the actual calculation.
 * 
 * Rules:
 * 1. Only include Scene items (exclude Plot/Beat)
 * 2. Deduplicate by path/title (same scene appearing multiple times)
 * 3. Only include scenes with valid When dates
 * 4. Return sorted chronologically
 * 
 * @param scenes - Raw scene array from timeline data
 * @returns Filtered, deduplicated, sorted array of scenes with when dates
 */
export function prepareScenesForDiscontinuityDetection(
    scenes: { when?: Date; moment?: number; itemType?: string; path?: string; title?: string }[]
): { when: Date; moment: number }[] {
    // Filter to only Scene items (not Plot/Beat) with valid dates
    const uniqueScenesMap = new Map<string, { when: Date; moment: number }>();
    scenes.forEach(scene => {
        if (scene.itemType !== 'Scene') return;
        if (!(scene.when instanceof Date)) return;
        const moment = sceneMoment(scene);
        if (moment === null) return;
        const key = scene.path || `title:${scene.title || ''}`;
        if (!uniqueScenesMap.has(key)) {
            uniqueScenesMap.set(key, { when: scene.when, moment });
        }
    });

    // Sort by the real moment
    const uniqueScenes = Array.from(uniqueScenesMap.values());
    return uniqueScenes.sort((a, b) => a.moment - b.moment);
}

/**
 * Calculate auto discontinuity threshold (3× median gap between scenes)
 * SINGLE SOURCE OF TRUTH for auto-threshold calculation
 * 
 * @param scenes - Raw scene array (will be filtered/deduplicated internally)
 * @returns Threshold in milliseconds, or null if cannot be calculated
 */
export function calculateAutoDiscontinuityThreshold(
    scenes: { when?: Date; moment?: number; itemType?: string; path?: string; title?: string }[]
): number | null {
    const preparedScenes = prepareScenesForDiscontinuityDetection(scenes);

    if (preparedScenes.length < 3) {
        return null;
    }

    // Calculate gaps between consecutive scenes
    const gaps: number[] = [];
    for (let i = 1; i < preparedScenes.length; i++) {
        const gap = preparedScenes[i].moment - preparedScenes[i - 1].moment;
        if (gap >= 0) {
            gaps.push(gap);
        }
    }

    if (gaps.length === 0) {
        return null;
    }

    // Calculate median gap
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const medianIndex = Math.floor(sortedGaps.length / 2);
    const medianGap = sortedGaps[medianIndex];

    // If median gap is 0 or very small, many scenes have identical/close timestamps
    // In this case, use the median of NON-ZERO gaps to find the typical meaningful gap
    if (medianGap === 0) {
        const nonZeroGaps = sortedGaps.filter(g => g > 0);
        if (nonZeroGaps.length === 0) {
            // All gaps are 0 - all scenes have the same timestamp
            return null;
        }
        // Use the median of non-zero gaps instead of the overall median
        const nonZeroMedianIndex = Math.floor(nonZeroGaps.length / 2);
        const nonZeroMedian = nonZeroGaps[nonZeroMedianIndex];
        return nonZeroMedian * 3;
    }

    // Return 3× median
    return medianGap * 3;
}

/**
 * Detect discontinuities in scene timeline
 * Returns indices of scenes that have unusually large time gaps before them
 * 
 * @param scenes - Array of scenes with When dates (sorted chronologically)
 * @param thresholdMs - Absolute threshold in milliseconds. Gaps larger than this are considered discontinuities.
 * @returns Array of scene indices with large gaps before them
 */
export function detectDiscontinuities(
    scenes: { when?: Date; moment?: number }[],
    thresholdMs: number
): number[] {
    if (scenes.length < 3) {
        return [];
    }

    if (!thresholdMs || thresholdMs <= 0) {
        return [];
    }

    // Find scenes with gaps >= threshold
    const discontinuityIndices: number[] = [];

    for (let i = 1; i < scenes.length; i++) {
        const prev = sceneMoment(scenes[i - 1]);
        const curr = sceneMoment(scenes[i]);

        if (prev !== null && curr !== null) {
            const gap = curr - prev;
            if (gap >= 0 && gap >= thresholdMs) {
                discontinuityIndices.push(i);
            }
        }
    }

    return discontinuityIndices;
}

/**
 * Detect scene overlaps in timeline
 * Returns indices of scenes that temporally overlap with the next scene
 * (scene.When + scene.Duration > nextScene.When)
 * 
 * @param scenes - Array of scenes with When dates and Duration fields (sorted chronologically)
 * @returns Set of scene indices that have temporal overlaps
 */
export function detectSceneOverlaps(scenes: { when?: Date; moment?: number; Duration?: string }[]): Set<number> {
    const overlaps = new Set<number>();

    for (let i = 0; i < scenes.length - 1; i++) {
        const current = scenes[i];
        const next = scenes[i + 1];

        const start = sceneMoment(current);
        const nextStart = sceneMoment(next);
        if (start === null || nextStart === null) continue;

        const durationMs = parseDuration(current.Duration);
        if (durationMs === null || durationMs === 0) continue;

        const currentEnd = start + durationMs;

        if (currentEnd > nextStart) {
            overlaps.add(i); // Mark current scene as overlapping
        }
    }

    return overlaps;
}

/**
 * Tick information for rendering timeline marks
 * Compatible with existing month rendering infrastructure
 */
export interface ChronologicalTickInfo {
    angle: number;      // Radians (0 = top, clockwise)
    name: string;       // Full label: "Day 1", "Week 2", "January", "Year 1"
    shortName: string;  // Short label: "D1", "W2", "Jan", "Y1"
    isMajor?: boolean;  // Optional: true for solid lines, false/undefined for dotted
    isFirst?: boolean;  // Optional: true for first scene label (beginning date)
    isLast?: boolean;   // Optional: true for last scene label (ending date)
    sceneIndex?: number; // Optional: sorted scene index for matching with elapsed markers
    earthDate?: string; // Optional: ISO date string for alien mode conversion
    precision?: 'year' | 'month' | 'day' | 'time';
    labelKind?: 'year' | 'month' | 'day' | 'time' | 'datetime';
}

/**
 * Generate chronological ticks based on actual scene time distribution
 * Returns ticks in same format as calendar months for compatibility
 * 
 * @param scenes - Array of scenes with When dates
 * @returns Array of tick info matching month format { angle, name, shortName }
 */
/**
 * Generate chronological ticks aligned to actual scene positions
 * Returns ticks in same format as calendar months for compatibility
 * 
 * @param scenes - Array of scenes with When dates (already sorted chronologically)
 * @param sceneStartAngles - Optional array of scene start angles (beginning of each scene's angular slice)
 * @param sceneAngularSize - Optional angular size of each scene (for calculating end angles when needed)
 * @returns Array of tick info matching month format { angle, name, shortName }
 */
export function generateChronologicalTicks(
    scenes: { when?: Date; whenPrecision?: 'year' | 'month' | 'day' | 'time' }[],
    sceneStartAngles?: number[],
    sceneAngularSize?: number,
    timeSpan?: TimeSpanInfo
): ChronologicalTickInfo[] {
    // Filter scenes with valid dates, preserving chronological order
    const validScenes: Array<{ date: Date; sortedIndex: number; precision: 'year' | 'month' | 'day' | 'time' }> = [];
    scenes.forEach((s, idx) => {
        if (s.when && !isNaN(s.when.getTime())) {
            validScenes.push({ date: s.when, sortedIndex: idx, precision: s.whenPrecision ?? 'time' }); // SAFE: a When without a recorded precision was parsed as a full date and time
        }
    });

    if (validScenes.length === 0) {
        // No valid dates - return empty
        return [];
    }

    // Calculate time span if not provided (for intelligent labeling)
    const validDates = validScenes.map(s => s.date);
    const span = timeSpan || calculateTimeSpan(validDates);
    // A book that runs from BCE into CE names the era on its CE years too.
    const markCe = datesSpanEras(validDates);
    const datesSpanYears = validDates.some(date => date.getFullYear() !== validDates[0].getFullYear());

    // Special case: Only one scene - just show that date at the top
    if (validScenes.length === 1) {
        const singleDate = validScenes[0].date;
        // Use local time methods to ensure consistency with parsing
        const precision = validScenes[0].precision;
        let dateLabel = precision === 'year' ? formatStoryYear(singleDate) : formatStoryDate(singleDate, { month: 'short', ...(precision !== 'month' ? { day: 'numeric' as const } : {}), year: 'numeric' });
        if (scenes[validScenes[0].sortedIndex].whenPrecision === 'time') dateLabel += ` ${singleDate.toLocaleTimeString(getFormattingLocale(), { hour: 'numeric', minute: '2-digit' })}`;

        return [{
            angle: -Math.PI / 2, // Top of circle
            name: dateLabel,
            shortName: dateLabel,
            isMajor: true,
            sceneIndex: validScenes[0].sortedIndex,
            earthDate: singleDate.toISOString(), precision,
            labelKind: precision === 'time' ? 'datetime' : precision
        }];
    }

    const ticks: ChronologicalTickInfo[] = [];
    const numScenes = validScenes.length;

    // Get scene start angle - use provided start angles (aligned to scene beginnings)
    const getSceneStartAngle = (sortedIndex: number): number => {
        if (sceneStartAngles && sceneStartAngles[sortedIndex] !== undefined) {
            return sceneStartAngles[sortedIndex];
        }
        // Fallback: equal spacing around circle (0 = top, clockwise)
        const anglePerScene = (2 * Math.PI) / numScenes;
        return -Math.PI / 2 + (sortedIndex * anglePerScene);
    };

    // Since scenes are already sorted chronologically, first and last are at indices 0 and numScenes - 1
    const firstScene = validScenes[0];
    const lastScene = validScenes[numScenes - 1];
    const firstAngle = getSceneStartAngle(firstScene.sortedIndex);
    const lastAngle = getSceneStartAngle(lastScene.sortedIndex);

    // Every dated scene is a candidate. The renderer suppresses only labels
    // that cannot fit, preferring changes of year and month when space is tight.
    const promoteSet = new Set(validScenes.map((_, index) => index));

    // Check if first and last would overlap (they're at the same or very close angles)
    // This happens when timeline wraps around a full circle
    const angleDiff = Math.abs(lastAngle - firstAngle);
    const normalizedDiff = Math.min(angleDiff, Math.abs(angleDiff - 2 * Math.PI));
    const wouldOverlap = normalizedDiff < 0.01 || normalizedDiff > (2 * Math.PI - 0.01);

    // Calculate gaps between consecutive scenes for per-scene label adaptation
    const sceneGaps: number[] = []; // Gap in milliseconds before each scene
    for (let i = 0; i < validScenes.length; i++) {
        if (i === 0) {
            sceneGaps.push(0); // First scene has no gap
        } else {
            const gapMs = validScenes[i].date.getTime() - validScenes[i - 1].date.getTime();
            sceneGaps.push(gapMs);
        }
    }

    let lastLabeledSceneDate: Date | null = null;
    // Helper function to generate intelligent labels based on gap size
    const generateLabel = (sceneDate: Date, sceneIndex: number, isFirst: boolean, isLast: boolean): { name: string; shortName: string } => {
        const formatTime = (date: Date): string => {
            const hour = date.getHours();
            const minute = date.getMinutes();

            // Special cases for noon and midnight (elegant, matches synopsis treatment)
            if (hour === 12 && minute === 0) {
                return t('ui.date.noon');
            } else if (hour === 0 && minute === 0) {
                return t('ui.date.midnight');
            }

            return date.toLocaleTimeString(getFormattingLocale(), { hour: 'numeric', minute: '2-digit' });
        };

        const precision = validScenes[sceneIndex].precision;
        const dateStr = sceneDate.toLocaleDateString(getFormattingLocale(), {
            month: 'short', day: 'numeric', calendar: 'gregory',
        });
        const year = formatStoryYear(sceneDate, getFormattingLocale(), markCe);
        const timeStr = formatTime(sceneDate);
        if (precision === 'year') return { name: year, shortName: year };
        if (precision === 'month') {
            const month = sceneDate.toLocaleDateString(getFormattingLocale(), { month: 'short', calendar: 'gregory' });
            const text = isFirst || isLast || !lastLabeledSceneDate || sceneDate.getFullYear() !== lastLabeledSceneDate.getFullYear() ? `${month} ${year}` : month;
            return { name: text, shortName: text };
        }

        // Analyze gap before this scene to determine label type
        const gapMs = sceneGaps[sceneIndex];
        const gapHours = gapMs / (1000 * 60 * 60);

        // First scene: Always anchor with full context
        if (isFirst) {
            // Check if overall timeline is short (time-based) or long (date-based)
            const totalSpanHours = span.hours;
            if (totalSpanHours < 48 && precision === 'time' && !datesSpanYears) {
                // Short timeline: show date + time
                return { name: `${dateStr}\n${timeStr}`, shortName: `${dateStr}\n${timeStr}` };
            } else if (totalSpanHours < 48 && precision === 'time') {
                return { name: `${year}\n${dateStr} ${timeStr}`, shortName: `${year}\n${dateStr} ${timeStr}` };
            } else {
                // Long timeline: show year + date
                return { name: `${year}\n${dateStr}`, shortName: `${year}\n${dateStr}` };
            }
        }

        // Last scene: Match the format of the first scene for consistency
        if (isLast) {
            const totalSpanHours = span.hours;
            if (totalSpanHours < 48 && precision === 'time' && !datesSpanYears) {
                // Short timeline: show date + time (matching first scene)
                return { name: `${dateStr}\n${timeStr}`, shortName: `${dateStr}\n${timeStr}` };
            } else if (totalSpanHours < 48 && precision === 'time') {
                return { name: `${year}\n${dateStr} ${timeStr}`, shortName: `${year}\n${dateStr} ${timeStr}` };
            } else {
                // Long timeline: show year + date (matching first scene)
                return { name: `${year}\n${dateStr}`, shortName: `${year}\n${dateStr}` };
            }
        }

        // Intermediate scenes: Adaptive labels based on gap before this scene
        if (lastLabeledSceneDate && sceneDate.getFullYear() !== lastLabeledSceneDate.getFullYear()) {
            const text = `${dateStr} ${year}${precision === 'time' && gapHours < 48 ? ` ${timeStr}` : ''}`;
            return { name: text, shortName: text };
        }
        if (precision !== 'time') return { name: dateStr, shortName: dateStr };
        if (gapHours < 6 && lastLabeledSceneDate && sceneDate.toDateString() === lastLabeledSceneDate.toDateString()) {
            // Gap < 6 hours: Show TIME only
            return { name: timeStr, shortName: timeStr };
        } else if (gapHours < 48) {
            // Gap 6-48 hours: Show DATE + TIME
            return { name: `${dateStr}\n${timeStr}`, shortName: `${dateStr}\n${timeStr}` };
        } else {
            // Gap > 48 hours: Show DATE only
            return { name: dateStr, shortName: dateStr };
        }
    };

    // Generate ticks aligned to scene starts (not centers)

    for (let i = 0; i < numScenes; i++) {
        const scene = validScenes[i];
        const sceneStartAngle = getSceneStartAngle(scene.sortedIndex);

        // Calculate gap from the last LABELED scene, not just the previous scene
        let gapFromLastLabel = 0;
        if (lastLabeledSceneDate !== null) {
            gapFromLastLabel = scene.date.getTime() - lastLabeledSceneDate.getTime();
        }

        // Store the gap in sceneGaps for generateLabel to use
        if (i === 0) {
            sceneGaps[i] = 0; // First scene has no gap
        } else if (lastLabeledSceneDate === null) {
            sceneGaps[i] = 0; // No previous label yet
        } else {
            sceneGaps[i] = gapFromLastLabel; // Gap from last labeled scene
        }

        if (i === 0) {
            // First scene: intelligent label with context
            const labels = generateLabel(scene.date, i, true, false);
            ticks.push({
                angle: sceneStartAngle,
                name: labels.name,
                shortName: labels.shortName,
                isMajor: true,
                isFirst: true,
                sceneIndex: scene.sortedIndex,
                earthDate: scene.date.toISOString(), precision: scene.precision,
                labelKind: scene.precision === 'time' && span.hours < 48 ? 'datetime' : scene.precision === 'time' ? 'day' : scene.precision
            });
            lastLabeledSceneDate = scene.date; // Update last labeled scene
        } else if (i === numScenes - 1) {
            // Last scene: intelligent label with context
            let tickAngle = sceneStartAngle;
            if (wouldOverlap && sceneAngularSize !== undefined) {
                // Offset last scene tick slightly to avoid overlap
                // Move it to the end of the last scene (start + angular size)
                tickAngle = sceneStartAngle + sceneAngularSize;
                // Normalize to [-π, π] range for display
                if (tickAngle > Math.PI) tickAngle -= 2 * Math.PI;
            }
            const labels = generateLabel(scene.date, i, false, true);
            ticks.push({
                angle: tickAngle,
                name: labels.name,
                shortName: labels.shortName,
                isMajor: true,
                isLast: true,
                sceneIndex: scene.sortedIndex,
                earthDate: scene.date.toISOString(), precision: scene.precision,
                labelKind: scene.precision === 'time' && span.hours < 48 ? 'datetime' : scene.precision === 'time' ? 'day' : scene.precision
            });
            lastLabeledSceneDate = scene.date; // Update last labeled scene
        } else if (promoteSet.has(i)) {
            // Promoted scenes: intelligent abbreviated label
            const labels = generateLabel(scene.date, i, false, false);
            ticks.push({
                angle: sceneStartAngle,
                name: labels.name,
                shortName: labels.shortName,
                isMajor: true,
                sceneIndex: scene.sortedIndex,
                earthDate: scene.date.toISOString(), precision: scene.precision,
                labelKind: scene.precision === 'time' ? (gapFromLastLabel < 6 * 3600000 && lastLabeledSceneDate?.toDateString() === scene.date.toDateString() ? 'time' : gapFromLastLabel < 48 * 3600000 ? 'datetime' : 'day') : scene.precision
            });
            lastLabeledSceneDate = scene.date; // Update last labeled scene
        } else {
            // Minor scenes: tick mark without label (don't update lastLabeledSceneDate)
            ticks.push({
                angle: sceneStartAngle,
                name: '',
                shortName: '',
                isMajor: false,
                sceneIndex: scene.sortedIndex
            });
        }
    }
    // If every scene was promoted (no small ticks), synthesize minor ticks to maintain visual rhythm
    const hasMinorTicks = ticks.some(tick => tick.isMajor === false);
    if (!hasMinorTicks && ticks.length > 1) {
        const SYNTHETIC_INTERVAL = Math.PI / 24; // ~7.5° between minor ticks
        const MAX_SYNTHETIC_PER_GAP = 12;
        const majorTicks = ticks
            .filter(tick => tick.isMajor !== false)
            .map(tick => ({
                tick,
                positiveAngle: normalizeAnglePositive(tick.angle)
            }))
            .sort((a, b) => a.positiveAngle - b.positiveAngle);

        const syntheticTicks: ChronologicalTickInfo[] = [];
        for (let i = 0; i < majorTicks.length; i++) {
            const current = majorTicks[i];
            const next = majorTicks[(i + 1) % majorTicks.length];

            let start = current.positiveAngle;
            let end = next.positiveAngle;

            if (i === majorTicks.length - 1 || end <= start) {
                end += Math.PI * 2; // wrap around for final segment or unordered angles
            }

            const gap = end - start;
            const subdivisions = Math.min(MAX_SYNTHETIC_PER_GAP + 1, Math.floor(gap / SYNTHETIC_INTERVAL));

            for (let step = 1; step < subdivisions; step++) {
                const anglePositive = start + (gap * step) / subdivisions;
                let angle = normalizeAngleCanonical(anglePositive);

                // Skip if this synthetic tick would overlap a major tick
                if (Math.abs(angle - current.tick.angle) < 1e-3 || Math.abs(angle - next.tick.angle) < 1e-3) {
                    continue;
                }

                syntheticTicks.push({
                    angle,
                    name: '',
                    shortName: '',
                    isMajor: false
                });
            }
        }

        if (syntheticTicks.length > 0) {
            ticks.push(...syntheticTicks);
            ticks.sort((a, b) => normalizeAngleCanonical(a.angle) - normalizeAngleCanonical(b.angle));
        }
    }

    return ticks;
}

/**
 * Normalize angle to the range [-π, π]
 */
function normalizeAngleCanonical(angle: number): number {
    const twoPi = Math.PI * 2;
    let normalized = angle % twoPi;
    if (normalized <= -Math.PI) {
        normalized += twoPi;
    } else if (normalized > Math.PI) {
        normalized -= twoPi;
    }
    return normalized;
}

/**
 * Normalize angle to the range [0, 2π)
 */
function normalizeAnglePositive(angle: number): number {
    const twoPi = Math.PI * 2;
    let normalized = angle % twoPi;
    if (normalized < 0) {
        normalized += twoPi;
    }
    return normalized;
}
