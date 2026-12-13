import { getFormattingLocale, t } from '../i18n';
import { dateClock, formatStoryDate } from '../utils/date';
import { wallClockAsUtc } from '../utils/timeZones';
import type { ChronologueLabel } from '../renderer/utils/Chronologue';

/**
 * Use the last visible label as context; never imply precision the author did not supply. Returns plain text: the
 * renderer escapes it once, as it draws.
 */
export function contextualChronologueLabels(labels: ChronologueLabel[]): ChronologueLabel[] {
    const locale = getFormattingLocale();
    // English uses day-month order to keep the day and year visually distinct.
    const dateLocale = /^en(?:-|$)/i.test(locale) ? 'en-GB' : locale;
    const dated = labels.filter(label => label.isMajor && label.earthDate && label.precision)
        .map(label => ({ label, date: new Date(wallClockAsUtc(label.wall ?? dateClock(new Date(label.earthDate!)))) }))
        .filter(item => Number.isFinite(item.date.getTime()))
        .sort((a, b) => (a.label.moment ?? a.date.getTime()) - (b.label.moment ?? b.date.getTime()));
    const markCe = dated.some(item => item.date.getUTCFullYear() <= 0) && dated.some(item => item.date.getUTCFullYear() > 0);
    const replacements = new Map<ChronologueLabel, ChronologueLabel>();
    let previous: { date: Date; precision: NonNullable<ChronologueLabel['precision']>; moment?: number } | undefined;
    let reportedMonth: number | undefined;
    let reportedWeekday: number | undefined;
    for (const { label, date } of dated) {
        const precision = label.precision!;
        const boundary = !!(label.isFirst || label.isLast);
        const yearChanged = !previous || date.getUTCFullYear() !== previous.date.getUTCFullYear();
        const sameDay = !!previous && date.getUTCFullYear() === previous.date.getUTCFullYear() && date.getUTCMonth() === previous.date.getUTCMonth() && date.getUTCDate() === previous.date.getUTCDate();
        const sameRealMoment = label.moment === undefined || previous?.moment === undefined || label.moment === previous.moment;
        const sameInstant = sameDay && precision === 'time' && previous?.precision === 'time' && date.getTime() === previous.date.getTime() && sameRealMoment;
        const sameKnownDate = sameDay && precision === 'day' && (previous?.precision === 'day' || previous?.precision === 'time');
        const sameKnownMonth = precision === 'month' && !!previous && !yearChanged && date.getUTCMonth() === previous.date.getUTCMonth() && previous.precision !== 'year';
        const sameKnownYear = precision === 'year' && !!previous && !yearChanged;
        if (!boundary && (sameInstant || sameKnownDate || sameKnownMonth || sameKnownYear)) {
            replacements.set(label, { ...label, name: '', shortName: '', isMajor: false, earthDate: undefined });
            continue;
        }
        const calendar = { timeZone: 'UTC', calendar: 'gregory' } as const;
        const year = formatStoryDate(date, { year: 'numeric', ...calendar }, locale, markCe);
        const month = new Intl.DateTimeFormat(dateLocale, { month: 'short', ...calendar }).format(date);
        const day = new Intl.DateTimeFormat(dateLocale, { day: 'numeric', month: 'short', ...calendar }).format(date);
        const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', ...calendar }).format(date);
        const time = date.getUTCHours() === 12 && date.getUTCMinutes() === 0 ? t('ui.date.noon')
            : date.getUTCHours() === 0 && date.getUTCMinutes() === 0 ? t('ui.date.midnight')
            : new Intl.DateTimeFormat(locale, { hour: 'numeric', ...(date.getUTCMinutes() ? { minute: '2-digit' as const } : {}), timeZone: 'UTC' }).format(date);
        let text: string;
        let kind: NonNullable<ChronologueLabel['labelKind']>;
        if (boundary) {
            const detail = precision === 'year' ? '' : precision === 'month' ? month : day;
            text = detail ? `${year}\n${detail}` : year;
            kind = precision === 'time' ? 'day' : precision;
            if (precision !== 'year') reportedMonth = date.getUTCMonth();
        } else if (precision === 'year') {
            text = year; kind = 'year'; reportedMonth = undefined;
        } else if (precision === 'month') {
            text = `${month}${yearChanged ? ` ${year}` : ''}`; kind = 'month';
            reportedMonth = date.getUTCMonth();
        } else {
            // A less precise preceding label cannot establish a particular day.
            const showDay = !sameDay || previous?.precision === 'year' || previous?.precision === 'month';
            const showDate = showDay || precision === 'day';
            const showMonth = reportedMonth !== date.getUTCMonth() || yearChanged;
            const showWeekday = reportedWeekday !== date.getUTCDay();
            const dayOnly = new Intl.DateTimeFormat(dateLocale, { day: 'numeric', ...calendar }).format(date);
            const dateText = showDate ? [showWeekday ? weekday : '', showMonth ? day : dayOnly, yearChanged ? year : ''].filter(Boolean).join(' ') : '';
            text = [dateText, precision === 'time' ? time : ''].filter(Boolean).join(' · ');
            kind = precision === 'time' ? (dateText ? 'datetime' : 'time') : 'day';
            if (showDate) {
                if (showWeekday) reportedWeekday = date.getUTCDay();
                if (showMonth) reportedMonth = date.getUTCMonth();
            }
        }
        replacements.set(label, { ...label, name: text, shortName: text, labelKind: kind });
        previous = { date, precision, moment: label.moment };
    }
    return labels.map(label => replacements.get(label) ?? label);
}
