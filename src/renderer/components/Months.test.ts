import { readSceneTime } from '../../utils/sceneClock';
import { parseTimeZoneName } from '../../utils/timeZones';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { outerLabelArc, renderMonthLabelDefs } from './Months';
import { buildChronologueOuterLabels, fitChronologueLabels, renderOuterLabelTexts } from '../utils/Chronologue';

const parse = (d: string) => {
    const n = d.replace(/[MA]/g, ' ').trim().split(/\s+/).map(Number);
    return { startX: n[0], startY: n[1], sweep: n[6], endX: n[7], endY: n[8] };
};

// SVG y grows downward: +PI/2 is six o'clock, -PI/2 is twelve.
const sixOClock = { name: 'Nov 8', shortName: 'Nov 8', angle: Math.PI / 2 };
const twelveOClock = { name: 'Aug 30', shortName: 'Aug 30', angle: -Math.PI / 2 + 0.3 };

describe('outerLabelArc', () => {
    it('flips date labels below the wheel and keeps those above upright', () => {
        expect(outerLabelArc(sixOClock).flipped).toBe(true);
        expect(outerLabelArc(twelveOClock).flipped).toBe(false);
    });

    it('keeps the first and last dates clockwise', () => {
        expect(outerLabelArc({ ...sixOClock, isFirst: true }).flipped).toBe(false);
        expect(outerLabelArc({ ...sixOClock, isLast: true }).flipped).toBe(false);
    });

    it('places Chronologue boundary labels on opposite sides of twelve even when dated scenes are elsewhere', () => {
        const first = outerLabelArc({ ...sixOClock, isFirst: true, boundaryAtSeam: true });
        const last = outerLabelArc({ ...sixOClock, isLast: true, boundaryAtSeam: true });
        expect(first.startAngle).toBeCloseTo(-Math.PI / 2 + 0.01);
        expect(last.endAngle).toBeCloseTo(-Math.PI / 2 - 0.01);
        const { boundaryLabelsHtml } = renderOuterLabelTexts({ outerLabels: [
            { ...sixOClock, isFirst: true, boundaryAtSeam: true },
            { ...sixOClock, isLast: true, boundaryAtSeam: true },
        ], isChronologueMode: true, currentMonthIndex: 0 });
        expect(boundaryLabelsHtml).toContain('startOffset="0" text-anchor="start"');
        expect(boundaryLabelsHtml).toContain('startOffset="100%" text-anchor="end"');
    });
});

describe('renderMonthLabelDefs', () => {
    it('runs a flipped label path counter-clockwise back to its tick', () => {
        const defs = renderMonthLabelDefs({ months: [sixOClock, twelveOClock], monthLabelRadius: 500, chronologueDateRadius: 520 });
        const [flipped, upright] = [...defs.matchAll(/ d="([^"]+)"/g)].map(m => parse(m[1]));
        const { startAngle, endAngle } = outerLabelArc(sixOClock);
        expect(flipped.sweep).toBe(0);
        expect(Math.atan2(flipped.startY, flipped.startX)).toBeCloseTo(endAngle, 3);
        expect(Math.atan2(flipped.endY, flipped.endX)).toBeCloseTo(startAngle, 3);
        expect(upright.sweep).toBe(1);
    });
});

describe('renderOuterLabelTexts', () => {
    it('ends a flipped label at its tick and starts an upright one there', () => {
        const { labelsSvg } = renderOuterLabelTexts({ outerLabels: [sixOClock, twelveOClock], isChronologueMode: true, currentMonthIndex: 0 });
        const anchors = [...labelsSvg.matchAll(/<textPath href="#monthLabelPath-(\d)" ([^>]+)>/g)].map(m => m[2]);
        expect(anchors[0]).toBe('startOffset="100%" text-anchor="end"');
        expect(anchors[1]).toBe('startOffset="0" text-anchor="start"');
    });

    it('sets the start date close under its year, with the year line kept at the top edge', () => {
        const { boundaryLabelsHtml } = renderOuterLabelTexts({ outerLabels: [
            { ...twelveOClock, shortName: '2025\n28 Sep', isFirst: true, boundaryAtSeam: true },
        ], isChronologueMode: true, currentMonthIndex: 0 });
        const lines = [...boundaryLabelsHtml.matchAll(/<text [^>]*data-date-line="(\d)" dy="([^"]+)"[^>]*>\s*<textPath [^>]+>([^<]*)<\/textPath>/g)].map(m => [m[1], m[2], m[3]]);
        // 0.265em centers the line on its path, 1.5px of the 17px font keeps the year's top in place, 1.1em sets the date below.
        expect(lines).toEqual([['0', '0.353em', '2025'], ['1', '1.453em', '28 Sep']]);
    });

    it('draws curved date labels the way both browser engines place alike (iPad runs on WebKit)', () => {
        const { labelsSvg, boundaryLabelsHtml } = renderOuterLabelTexts({ outerLabels: [
            { ...twelveOClock, shortName: '2025\n28 Sep', isFirst: true, boundaryAtSeam: true },
            sixOClock,
        ], isChronologueMode: true, currentMonthIndex: 0 });
        // WebKit misplaces a <tspan x dy> inside a textPath and ignores dominant-baseline there.
        expect(labelsSvg + boundaryLabelsHtml).not.toMatch(/<tspan|dominant-baseline/);
        expect(labelsSvg).toMatch(/<text class="rt-month-label-outer" dy="0\.265em"/);
        const css = readFileSync('src/styles/timeline.css', 'utf8');
        const rule = css.match(/:is\(\.rt-month-label, \.rt-month-label-outer, \.rt-act-label\) \{[^}]*\}/)?.[0];
        expect(rule).toBeDefined();
        expect(rule).not.toContain('dominant-baseline');
    });

    it('keeps the start and end dates in their stage colors when their scenes are away from home', () => {
        const { labelsSvg, boundaryLabelsHtml } = renderOuterLabelTexts({ outerLabels: [
            { ...twelveOClock, shortName: '2025\n8 Dec', isFirst: true, boundaryAtSeam: true, away: true },
            { ...sixOClock, away: true },
            { ...twelveOClock, shortName: '2025\n10 Dec', isLast: true, boundaryAtSeam: true, away: true },
        ], isChronologueMode: true, currentMonthIndex: 0 });
        expect(boundaryLabelsHtml).toContain('class="rt-month-label-outer rt-date-boundary rt-date-first"');
        expect(boundaryLabelsHtml).toContain('class="rt-month-label-outer rt-date-boundary rt-date-last"');
        expect(boundaryLabelsHtml).not.toContain('rt-date-away');
        expect(labelsSvg).toContain('class="rt-month-label-outer rt-date-away"');
    });

    it('keeps a one-line start date, such as a year alone, off the top edge too', () => {
        const { boundaryLabelsHtml } = renderOuterLabelTexts({ outerLabels: [
            { ...twelveOClock, shortName: '2025', isFirst: true, boundaryAtSeam: true },
        ], isChronologueMode: true, currentMonthIndex: 0 });
        expect(boundaryLabelsHtml).toMatch(/data-date-line="0" dy="0\.353em"[^>]*>\s*<textPath [^>]+>2025<\/textPath>/);
        // The second line is drawn empty, so a swap to another calendar has a line to fill.
        expect(boundaryLabelsHtml).toMatch(/data-date-line="1" dy="1\.453em"[^>]*>\s*<textPath [^>]+><\/textPath>/);
    });
});

describe('perimeter label spacing', () => {
    it('reserves extra room for enlarged Chronologue dates', () => {
        const dates = [0, 0.12].map(angle => ({ name: 'Tuesday', shortName: 'Tuesday', angle, isMajor: true }));
        expect(fitChronologueLabels(dates, 800).filter(item => item.isMajor)).toHaveLength(2);
        expect(fitChronologueLabels(dates, 800, 1.15).filter(item => item.isMajor)).toHaveLength(1);
    });

    it('does not impose a fixed label count when all labels have room', () => {
        const labels = Array.from({ length: 30 }, (_, i) => ({ name: `${i}`, shortName: `${i}`, angle: -Math.PI / 2 + i * 2 * Math.PI / 30, isMajor: true }));
        expect(fitChronologueLabels(labels, 3000).filter(label => label.isMajor)).toHaveLength(30);
    });
    it('keeps boundary labels and suppresses overlapping dates', () => {
        const labels = [
            { name: 'Start', shortName: 'Start', angle: -Math.PI / 2, isMajor: true, isFirst: true },
            { name: 'A long date', shortName: 'A long date', angle: -Math.PI / 2 + 0.3, isMajor: true },
            { name: 'Another date', shortName: 'Another date', angle: -Math.PI / 2 + 0.31, isMajor: true },
            { name: 'End', shortName: 'End', angle: 4, isMajor: true, isLast: true },
        ];
        const fitted = fitChronologueLabels(labels, 760);
        expect(fitted[0].shortName).toBe('Start');
        expect(fitted[3].shortName).toBe('End');
        expect(fitted.slice(1, 3).filter(label => label.isMajor)).toHaveLength(1);
    });
});


describe('compressed Chronologue boundary dates', () => {
    it('retains the 1813 transition in clustered scenes separated by long gaps', () => {
        const dates = ['1811-01-01T09:00:00','1811-01-01T11:00:00','1811-01-01T14:00:00','1811-01-01T18:00:00','1811-01-02T03:00:00',
            '1812-12-31T09:00:00','1812-12-31T11:00:00','1812-12-31T14:00:00','1812-12-31T18:00:00','1813-01-01T03:00:00',
            '1817-12-30T09:00:00','1817-12-30T11:00:00','1817-12-30T14:00:00','1817-12-30T18:00:00','1817-12-31T03:00:00'];
        const scenes = dates.map((text, i) => ({ path: `${i}.md`, title: `${i}`, itemType: 'Scene' as const, date: '', when: new Date(text), whenHasClock: true, rawFrontmatter: { When: text } }));
        const labels = buildChronologueOuterLabels({ settings: {} } as never, scenes, 700, 760, true);
        expect(labels.some(label => label.isMajor && label.shortName.includes('1813'))).toBe(true);
    });
    it.each([true, false])('keeps boundary labels at the seam with an interior missing date of %s', missing => {
        const scenes = Array.from({ length: 15 }, (_, index) => {
            if (missing && index === 7) return { path: '7.md', title: '7 Scene', itemType: 'Scene' as const, date: '' };
            const when = new Date(1811, 0, 1 + index * 7, 9);
            return { path: `${index}.md`, title: `${index} Scene`, itemType: 'Scene' as const, date: '', when, whenHasClock: true,
                rawFrontmatter: { When: `${when.getFullYear()}-${String(when.getMonth()+1).padStart(2,'0')}-${String(when.getDate()).padStart(2,'0')} 09:00` } };
        });
        const labels = buildChronologueOuterLabels({ settings: {} } as never, scenes, 700, 760, true);
        const first = labels.find(label => label.isFirst)!;
        const last = labels.find(label => label.isLast)!;
        expect(first.boundaryAtSeam).toBe(true);
        expect(last.boundaryAtSeam).toBe(true);
        expect(outerLabelArc(first).startAngle).toBeGreaterThan(-Math.PI / 2);
        expect(outerLabelArc(last).endAngle).toBeLessThan(-Math.PI / 2);
    });
});

describe('Chronologue rim clock', () => {
    it("prints the scene's 02:30 even when the computer skipped that time", () => {
        const home = parseTimeZoneName('America/Chicago')!;
        const zone = parseTimeZoneName('Europe/Rome')!;
        const scenes = ['00:30', '02:30', '04:30'].map((time, index) => {
            const written = '2026-03-08 ' + time;
            const value = readSceneTime(written, { zone, source: 'scene' }, home)!;
            return {
                ...value, moment: value.clock.moment, path: String(index) + '.md', date: written,
                itemType: 'Scene' as const, whenHasClock: true, rawFrontmatter: { When: written },
            };
        });
        const labels = buildChronologueOuterLabels({ settings: { chronologueClock: 'local' } } as never, scenes, 700, 760);
        expect(labels.find(label => label.moment === scenes[1].moment)?.shortName).toMatch(/2:30/);
    });

    it('keeps a partial year in an away zone on its authored year in Home clock mode', () => {
        const home = parseTimeZoneName('America/Los_Angeles')!;
        const tokyo = parseTimeZoneName('Asia/Tokyo')!;
        const first = readSceneTime('2026', { zone: tokyo, source: 'scene' }, home)!;
        const second = readSceneTime('2027', { zone: tokyo, source: 'scene' }, home)!;
        const scenes = [
            { ...first, moment: first.clock.moment, path: '1.md', title: '1', date: '2026', itemType: 'Scene' as const, whenHasClock: false, rawFrontmatter: { When: '2026' } },
            { ...second, moment: second.clock.moment, path: '2.md', title: '2', date: '2027', itemType: 'Scene' as const, whenHasClock: false, rawFrontmatter: { When: '2027' } },
        ];
        const labels = buildChronologueOuterLabels({ settings: { chronologueClock: 'home' } } as never, scenes, 700, 760);
        expect(labels.find(label => label.isFirst)?.shortName).toContain('2026');
        expect(labels.find(label => label.isFirst)?.shortName).not.toContain('2025');
    });

    it('spans a year-only When over that year on the scene\'s own clock, east of UTC+12 too', () => {
        const home = parseTimeZoneName('America/Los_Angeles')!;
        const auckland = parseTimeZoneName('Pacific/Auckland')!;
        const first = readSceneTime('2026', { zone: auckland, source: 'scene' }, home)!;
        const second = readSceneTime('2027', { zone: auckland, source: 'scene' }, home)!;
        const scenes = [
            { ...first, moment: first.clock.moment, path: '1.md', title: '1', date: '2026', itemType: 'Scene' as const, whenHasClock: false, rawFrontmatter: { When: '2026' } },
            { ...second, moment: second.clock.moment, path: '2.md', title: '2', date: '2027', itemType: 'Scene' as const, whenHasClock: false, rawFrontmatter: { When: '2027' } },
        ];
        const labels = buildChronologueOuterLabels({ settings: { chronologueClock: 'home' } } as never, scenes, 700, 760);
        const label = labels.find(item => item.isFirst)!;
        // Auckland is 13 hours ahead in January: its 2026 starts at 11:00 UTC on 31 December 2025.
        expect(new Date(label.earthPeriod!.start).toISOString()).toBe('2025-12-31T11:00:00.000Z');
        expect(new Date(label.earthPeriod!.end).toISOString()).toBe('2026-12-31T11:00:00.000Z');
        const { boundaryLabelsHtml } = renderOuterLabelTexts({ outerLabels: [label], isChronologueMode: true, currentMonthIndex: 0 });
        expect(boundaryLabelsHtml).toContain(`data-earth-period-start="${label.earthPeriod!.start}"`);
        expect(boundaryLabelsHtml).toContain(`data-earth-period-end="${label.earthPeriod!.end}"`);
    });

    it('keeps distinct real moments in Local clock mode even when their wall clocks match', () => {
        const home = parseTimeZoneName('UTC')!;
        const london = parseTimeZoneName('Europe/London')!;
        const ny = parseTimeZoneName('America/New_York')!;
        const s1 = readSceneTime('2026-06-10 15:00', { zone: london, source: 'scene' }, home)!;
        const s2 = readSceneTime('2026-06-10 15:00', { zone: ny, source: 'scene' }, home)!;
        const s3 = readSceneTime('2026-06-11 15:00', { zone: ny, source: 'scene' }, home)!;
        const scenes = [
            { ...s1, moment: s1.clock.moment, path: '1.md', title: '1', date: '2026-06-10 15:00', itemType: 'Scene' as const, whenHasClock: true, rawFrontmatter: { When: '2026-06-10 15:00' } },
            { ...s2, moment: s2.clock.moment, path: '2.md', title: '2', date: '2026-06-10 15:00', itemType: 'Scene' as const, whenHasClock: true, rawFrontmatter: { When: '2026-06-10 15:00' } },
            { ...s3, moment: s3.clock.moment, path: '3.md', title: '3', date: '2026-06-11 15:00', itemType: 'Scene' as const, whenHasClock: true, rawFrontmatter: { When: '2026-06-11 15:00' } },
        ];
        const labels = buildChronologueOuterLabels({ settings: { chronologueClock: 'local' } } as never, scenes, 700, 760);
        expect(labels.find(label => label.moment === s2.clock.moment)?.isMajor).toBe(true);
    });
});
