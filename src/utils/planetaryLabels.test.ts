import { describe, expect, it } from 'vitest';
import { convertFromEarth, formatPlanetaryDateAdaptive, formatPlanetaryPrecisionRange } from './planetaryTime';
import { createMarsPlanetaryProfile } from './planetaryMars';
import { FLOATING_ZONE, parseTimeZoneName, periodMoments } from './timeZones';

describe('planetary perimeter labels', () => {
    const conversion = convertFromEarth(new Date(2085, 2, 15, 12), createMarsPlanetaryProfile())!;

    it('uses explicit precision, independent of translated text', () => {
        expect(formatPlanetaryDateAdaptive(conversion, 'time')).toMatch(/^\d{2}:\d{2}$/);
        expect(formatPlanetaryDateAdaptive(conversion, 'day')).not.toMatch(/\d{2}:\d{2}/);
        expect(formatPlanetaryDateAdaptive(conversion, 'year')).toBe(`Yr ${conversion.localYear}`);
        expect(formatPlanetaryDateAdaptive(conversion, 'datetime')).toMatch(/\d{2}:\d{2}/);
    });

    it('identifies planetary year transitions even for time labels', () => {
        expect(formatPlanetaryDateAdaptive(conversion, 'time', true)).toContain(`Yr ${conversion.localYear}`);
    });

    it('represents the full possible planetary range for an imprecise Earth date', () => {
        const rapid = { ...createMarsPlanetaryProfile(), hoursPerDay: 1 };
        const wall = { year: 2085, monthIndex: 2, day: 15, hour: 12, minute: 0, second: 0 };
        expect(formatPlanetaryPrecisionRange(periodMoments(wall, FLOATING_ZONE, 'day'), rapid, 'day')).toContain('–');
        expect(formatPlanetaryPrecisionRange(periodMoments(wall, FLOATING_ZONE, 'year'), rapid, 'year')).toMatch(/^Yr .+–.+$/);
    });

    it('converts a year in Auckland from its own New Year, not the UTC one', () => {
        // A calendar whose year is exactly one Earth day, starting at midnight UTC on 1 January 2026.
        const daily = { ...createMarsPlanetaryProfile(), hoursPerDay: 24, daysPerYear: 1, epochOffsetDays: Date.UTC(2026, 0, 1) / 86400000 };
        const auckland = parseTimeZoneName('Pacific/Auckland')!;
        const wall = { year: 2026, monthIndex: 0, day: 1, hour: 12, minute: 0, second: 0 };
        const auck = formatPlanetaryPrecisionRange(periodMoments(wall, auckland, 'day'), daily, 'day')!;
        const utc = formatPlanetaryPrecisionRange(periodMoments(wall, FLOATING_ZONE, 'day'), daily, 'day')!;
        // Auckland's 1 January starts 13 hours before UTC's, back in the calendar's year 0.
        expect(auck).not.toBe(utc);
        expect(auck).toMatch(/–/);
    });
});
