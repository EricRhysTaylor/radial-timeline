import { formatWhenClock, parseDuration, parseWhenClock } from './date';
import { getFormattingLocale, t } from '../i18n';
import { utcWallClock, wallClockAsUtc } from './timeZones';
import { formatSceneWhen, whenTextHasClock, whenTextNamesDay } from './whenFormat';

/**
 * Display author timing without inventing a clock time for partial dates.
 * A When with a time reads as a clock (`☾ 8:00 PM Wed`); a date-only When reads
 * as the shared scene date (`Wed Oct 9, 1811`); a year or month stays as written.
 * An empty Duration is left out of the bar; the hover description still names it.
 */
export function sceneTimeLabel(when: unknown, duration: unknown): { text: string; description: string } {
    const rawWhen = typeof when === 'string' ? when.trim() : '';
    const rawDuration = typeof duration === 'string' || typeof duration === 'number'
        ? String(duration).trim() : '';
    const wall = parseWhenClock(rawWhen);
    const start = wall ? new Date(wallClockAsUtc(wall)) : null;
    const hasClock = whenTextHasClock(rawWhen);
    const locale = getFormattingLocale();
    const clock = (date: Date): string => date.toLocaleTimeString(locale, {
        hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
        ...(date.getUTCSeconds() ? { second: '2-digit' as const } : {})
    });
    const parts: string[] = [];
    let description = t('sceneTime.label.description', { when: rawWhen || t('sceneTime.label.notSet'), duration: rawDuration || t('sceneTime.label.notSet') });
    if (start && hasClock) {
        const isDay = start.getUTCHours() >= 6 && start.getUTCHours() < 18;
        parts.push(`${isDay ? '☀' : '☾'} ${clock(start)} ${start.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC', calendar: 'gregory' })}`);
        description += ` · ${t('sceneTime.label.sunMoon')}`;
    } else if (wall && whenTextNamesDay(rawWhen)) {
        parts.push(formatSceneWhen(wall, false));
    } else {
        parts.push(rawWhen || t('sceneTime.label.whenNotSet'));
    }
    if (rawDuration) parts.push(rawDuration);
    const durationMs = parseDuration(rawDuration);
    if (start && hasClock && durationMs !== null && Number.isFinite(durationMs)) {
        const end = new Date(start.getTime() + durationMs);
        if (Number.isFinite(end.getTime())) {
            const endDay = formatWhenClock(utcWallClock(end.getTime()), 'day');
            const endDate = wall && endDay !== formatWhenClock(wall, 'day') ? ` (${endDay})` : '';
            parts[parts.length - 1] += ` → ${clock(end)}${endDate}`;
        }
    }
    return { text: parts.join(' · '), description };
}
