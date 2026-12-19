import { formatWhenClock, parseDuration, parseWhenClock } from './date';
import { getFormattingLocale, t } from '../i18n';
import { utcWallClock, wallClockAsUtc } from './timeZones';
import { formatSceneWhen, whenTextHasClock, whenTextNamesDay } from './whenFormat';

/** The author's When and Duration, in the parts the title bar draws. */
export interface SceneTimeLabel {
    /** A When with a time reads as a clock (`8:00 PM`); a date-only When as the shared scene date (`Wed Oct 9, 1811`); a year or month stays as written. */
    when: string;
    /** The start weekday beside a clock time (`Wed`); empty without one. */
    day: string;
    /** Start and planned end in minutes after the When day's midnight, for the 24-hour dial. Null without a clock time; the two are equal without a Duration. */
    dial: { start: number; end: number } | null;
    /** The Duration as the author wrote it; empty when not set. */
    duration: string;
    /** The planned end's clock time, with its date when it falls on another day; empty without a clock time or a readable Duration. */
    end: string;
    description: string;
}

/** Display author timing without inventing a clock time for partial dates. */
export function sceneTimeLabel(when: unknown, duration: unknown): SceneTimeLabel {
    const rawWhen = typeof when === 'string' ? when.trim() : '';
    const rawDuration = typeof duration === 'string' || typeof duration === 'number'
        ? String(duration).trim() : '';
    const wall = parseWhenClock(rawWhen);
    const start = wall && whenTextHasClock(rawWhen) ? new Date(wallClockAsUtc(wall)) : null;
    const locale = getFormattingLocale();
    const clock = (date: Date): string => date.toLocaleTimeString(locale, {
        hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
        ...(date.getUTCSeconds() ? { second: '2-digit' as const } : {})
    });
    const label: SceneTimeLabel = { when: rawWhen || t('sceneTime.label.whenNotSet'), day: '', dial: null, duration: rawDuration, end: '',
        description: t('sceneTime.label.description', { when: rawWhen || t('sceneTime.label.notSet'), duration: rawDuration || t('sceneTime.label.notSet') }) };
    if (!start) {
        if (wall && whenTextNamesDay(rawWhen)) label.when = formatSceneWhen(wall, false);
        return label;
    }
    const startMinutes = start.getUTCHours() * 60 + start.getUTCMinutes();
    label.when = clock(start);
    label.day = start.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC', calendar: 'gregory' });
    label.dial = { start: startMinutes, end: startMinutes };
    label.description += ` · ${t('sceneTime.label.dial')}`;
    const durationMs = parseDuration(rawDuration);
    if (durationMs === null || !Number.isFinite(durationMs)) return label;
    const end = new Date(start.getTime() + durationMs);
    if (!Number.isFinite(end.getTime())) return label;
    const endDay = formatWhenClock(utcWallClock(end.getTime()), 'day');
    label.end = `${clock(end)}${wall && endDay !== formatWhenClock(wall, 'day') ? ` (${endDay})` : ''}`;
    label.dial.end = startMinutes + durationMs / 60000;
    return label;
}
