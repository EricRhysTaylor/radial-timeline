/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * One When formatter
 * ------------------
 * The scene hover and the Timetable's hover show a scene's When the same way:
 * `Wed Jan 3, 2085 @ 2:20PM`. A date-only When shows no time, because
 * `parseWhenField` reads it as local noon and printing "@ Noon" would invent a
 * clock time the author never wrote. The title bar's scene-time badge keeps its
 * own compact clock format (`sceneTimeLabel`) for a When with a time, and uses
 * this formatter for a date-only When. The Timetable's cells use the short
 * forms at the end of this file: When, Duration and Due.
 */

import { getFormattingLocale } from '../i18n';
import { dateClock, formatStoryDate, isEnglishLocale, parseDurationDetail, splitWhenEra, type DurationUnitKey } from './date';

import { wallClockAsUtc, type WallClock } from './timeZones';

const ENGLISH_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ENGLISH_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** True when the author's When text names a clock time. A date-only When never does. */
export function whenTextHasClock(raw: string): boolean {
    return /\d{1,2}:\d{2}|\d\s*(?:am|pm)\b/i.test(raw);
}

/**
 * True unless the author's When names only a year (`2085`, `1184 BCE`), a year
 * and month (`2085-04`) or a month and year (`April 2085`). `parseWhenField`
 * reads those as the 1st of the period, so printing that day would invent a
 * date the author never wrote. Meaningful only for a When that `parseWhenField` reads.
 */
export function whenTextNamesDay(raw: string): boolean {
    const text = splitWhenEra(raw).body;
    return !/^\d{1,4}(?:[-/]\d{1,2})?$/.test(text) && !/^[A-Za-z]+\s*,?\s*\d{1,4}$/.test(text);
}

function englishClock({ hour: hours, minute: minutes }: WallClock): string {
    if (hours === 0 && minutes === 0) return 'Midnight';
    if (hours === 12 && minutes === 0) return 'Noon';
    const period = hours >= 12 ? 'PM' : 'AM';
    const displayHours = hours % 12 === 0 ? 12 : hours % 12;
    return minutes === 0 ? `${displayHours}${period}` : `${displayHours}:${String(minutes).padStart(2, '0')}${period}`;
}

/**
 * Format a scene's When for display. `hasClock` says whether the author's YAML
 * names a time; without one, only the date shows. Month and weekday names
 * follow Obsidian's language; English keeps RT's long-standing hover format.
 * A BCE year names its era: `Wed Jun 14, 1184 BCE`.
 */
export function formatSceneWhen(when: Date | WallClock, hasClock: boolean, locale: string = getFormattingLocale()): string {
    const wall = when instanceof Date ? dateClock(when) : when;
    const dateAtUtc = new Date(wallClockAsUtc(wall));
    if (!Number.isFinite(dateAtUtc.getTime())) throw new Error('formatSceneWhen requires a valid date');
    const options = { year: 'numeric', timeZone: 'UTC' } as const;
    if (isEnglishLocale(locale)) {
        const date = `${ENGLISH_WEEKDAYS[dateAtUtc.getUTCDay()]} ${ENGLISH_MONTHS[wall.monthIndex]} ${wall.day}, ${formatStoryDate(dateAtUtc, options, locale)}`;
        return hasClock ? `${date} @ ${englishClock(wall)}` : date;
    }
    const date = formatStoryDate(dateAtUtc, { ...options, weekday: 'short', month: 'short', day: 'numeric' }, locale);
    if (!hasClock) return date;
    const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(dateAtUtc);
    return `${date} @ ${clock}`;
}

/**
 * The Timetable's short When: `Fri Apr 6 · 7PM`, with the year only when the
 * table's rows span more than one (otherwise its header shows it once). A BCE
 * year names its era; `markCe` names it on CE years too, for rows that cross eras.
 */
export function formatTableWhen(when: Date | WallClock, hasClock: boolean, withYear: boolean, locale: string = getFormattingLocale(), markCe = false): string {
    const wall = when instanceof Date ? dateClock(when) : when;
    const dateAtUtc = new Date(wallClockAsUtc(wall));
    const year = withYear ? 'numeric' : undefined;
    const options = { year, timeZone: 'UTC' } as const;
    if (isEnglishLocale(locale)) {
        const date = `${ENGLISH_WEEKDAYS[dateAtUtc.getUTCDay()]} ${ENGLISH_MONTHS[wall.monthIndex]} ${wall.day}`;
        const full = withYear ? `${date}, ${formatStoryDate(dateAtUtc, options, locale, markCe)}` : date;
        return hasClock ? `${full} · ${englishClock(wall)}` : full;
    }
    const date = formatStoryDate(dateAtUtc, { ...options, weekday: 'short', month: 'short', day: 'numeric' }, locale, markCe);
    if (!hasClock) return date;
    const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(dateAtUtc);
    return `${date} · ${clock}`;
}

/** Intl's unit for each Duration unit. Months and years spell a short unit: a narrow `m` would read as minutes. */
const DURATION_UNITS: Record<DurationUnitKey, { unit: string; display: 'narrow' | 'short' }> = {
    seconds: { unit: 'second', display: 'narrow' },
    minutes: { unit: 'minute', display: 'narrow' },
    hours: { unit: 'hour', display: 'narrow' },
    days: { unit: 'day', display: 'narrow' },
    weeks: { unit: 'week', display: 'narrow' },
    months: { unit: 'month', display: 'short' },
    years: { unit: 'year', display: 'short' },
};

/** A Duration as written (`2 hours`, `45 min`) in its compact form (`2h`, `45m`); null when it doesn't parse. */
export function formatCompactDuration(duration: string, locale: string = getFormattingLocale()): string | null {
    const detail = parseDurationDetail(duration);
    if (!detail) return null;
    const { unit, display } = DURATION_UNITS[detail.unitKey];
    return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: display, maximumFractionDigits: 2 }).format(detail.value);
}

/** Within this many days, a Due date reads as relative time ("in 3 days"); beyond it, as a date. */
const RELATIVE_DUE_DAYS = 30;

/** A Due date for a table cell: relative time near today, the short date further off or once the scene is complete. */
export function formatDueLabel(
    due: { kind: 'done'; date: Date } | { kind: 'late' | 'soon' | 'later'; date: Date; days: number },
    today: Date,
    locale: string = getFormattingLocale()
): string {
    if (due.kind !== 'done' && Math.abs(due.days) <= RELATIVE_DUE_DAYS) {
        return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(due.days, 'day');
    }
    const year = due.date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined;
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year, calendar: 'gregory' }).format(due.date);
}

/** A calendar date in full, for hover: `Tue, Oct 20, 2026`. */
export function formatLongDate(date: Date, locale: string = getFormattingLocale()): string {
    return new Intl.DateTimeFormat(locale, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', calendar: 'gregory' }).format(date);
}
