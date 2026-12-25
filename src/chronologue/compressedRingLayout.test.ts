import { sceneMoment } from '../utils/timeZones';
import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import { placeTimeReferences } from './timeReferences/layout';
import { buildBackdropRingLayout } from '../renderer/components/BackdropRing';
import { buildBackdropMicroRingLayout } from '../renderer/components/BackdropMicroRings';
import { compressedRingLayout } from './compressedRingLayout';

const scene = (path: string, when?: string): TimelineItem => ({
    path, title: path, date: '', itemType: 'Scene',
    when: when ? new Date(`${when}T12:00:00`) : undefined,
    whenHasClock: true, rawFrontmatter: when ? { When: `${when} 12:00` } : {},
});

describe('compressed interactive ring geometry', () => {
    it('keeps busy clusters readable when several long gaps separate them', () => {
        const dates = ['1811-01-01T09:00:00','1811-01-01T11:00:00','1811-01-01T14:00:00','1811-01-02T03:00:00',
            '1812-12-31T09:00:00','1812-12-31T11:00:00','1812-12-31T18:00:00','1813-01-01T03:00:00',
            '1817-12-30T09:00:00','1817-12-30T11:00:00','1817-12-30T18:00:00'];
        const items = dates.map((date, i) => ({ ...scene(String(i)), when: new Date(date), rawFrontmatter: { When: date } }));
        const layout = compressedRingLayout(items, -Math.PI / 2, 3 * Math.PI / 2)!;
        const gaps = layout.scale.segments.filter(segment => segment.compressed);
        expect(gaps).toHaveLength(2);
        const proportionalGap = gaps.reduce((sum, gap) => sum + gap.endAngle - gap.startAngle, 0);
        expect(proportionalGap / (2 * Math.PI)).toBeLessThan(0.34);
        expect(layout.positions.get(0)!.angularSize).toBeGreaterThan(0.05);
        expect(layout.positions.get(3)!.angularSize).toBeGreaterThan(layout.positions.get(0)!.angularSize);
    });
    it('assigns a long gap to the scene before it, not the following scene', () => {
        const dates = ['2080-09-03T14:40:00', '2085-03-31T19:00:00', '2085-03-31T21:00:00', '2085-04-01T08:00:00', '2085-04-20T08:00:00'];
        const items = dates.map((date, i) => ({ ...scene(String(i)), when: new Date(date), rawFrontmatter: { When: date } }));
        const layout = compressedRingLayout(items, -Math.PI / 2, 3 * Math.PI / 2)!;
        const p = items.map((_, i) => layout.positions.get(i)!);
        expect(p[0].angularSize).toBeGreaterThan(p[1].angularSize * 5);
        expect(p[1].angularSize).toBeLessThan(p[2].angularSize);
        expect(layout.angleAt(sceneMoment(items[1])!)).toBeCloseTo(p[1].startAngle, 5);
        expect(layout.angleAt(sceneMoment(items[2])!)).toBeCloseTo(p[2].startAngle, 5);
        p.forEach(position => expect(position.angularSize).toBeGreaterThan(0));
    });
    it('retains all scenes, including equal dates and undated scenes', () => {
        const items = [scene('a', '2000-01-01'), scene('b', '2000-01-01'), scene('c', '2100-01-01'), scene('d')];
        const layout = compressedRingLayout(items, -Math.PI / 2, 3 * Math.PI / 2)!;
        expect(layout.positions.size).toBe(4);
        expect(layout.undatedCount).toBe(1);
        const p = items.map((_, i) => layout.positions.get(i)!);
        p.forEach(position => expect(position.angularSize).toBeGreaterThan(0));
        expect(p[0].endAngle).toBeCloseTo(p[1].startAngle);
        expect(p[2].endAngle).toBeCloseTo(p[3].startAngle);
        expect(p[3].endAngle).toBeCloseTo(3 * Math.PI / 2);
        expect(layout.scale.segments.some(segment => segment.compressed)).toBe(true);
        expect(Math.min(...p.slice(0, 3).map(position => position.angularSize))).toBeGreaterThan(0.02);
        const startTime = layout.scale.segments[0].startMs;
        const endTime = layout.scale.segments.at(-1)!.endMs;
        expect(layout.angleAt(startTime)).toBeGreaterThanOrEqual(p[0].startAngle);
        expect(layout.angleAt(startTime)).toBeLessThanOrEqual(p[1].endAngle);
        expect(layout.angleAt(endTime)).toBeCloseTo(p[2].startAngle, 7);
        expect(layout.angleAt(startTime)).toBeLessThan(layout.angleAt(endTime));
    });
    it('keeps 970 beside 969 and ends the 1,000-scene ring at twelve despite ten missing dates', () => {
        const items = Array.from({ length: 1000 }, (_, i) => {
            const n = i + 1;
            const when = new Date(1911, 2, n, 9);
            return n % 97 === 0 ? scene(String(n)) : {
                ...scene(String(n)), when, rawFrontmatter: { When: when.toISOString() }
            };
        });
        const top = 3 * Math.PI / 2;
        const layout = compressedRingLayout(items, -Math.PI / 2, top)!;
        expect(layout.undatedCount).toBe(10);
        expect(layout.scale.ranges).toHaveLength(990);
        let edge = -Math.PI / 2;
        items.forEach((item, index) => {
            const p = layout.positions.get(index)!;
            expect(p.startAngle).toBeCloseTo(edge, 10);
            expect(p.angularSize).toBeGreaterThan(0);
            const moment = sceneMoment(item);
            if (moment !== null) expect(layout.angleAt(moment)).toBeCloseTo(p.startAngle, 8);
            edge = p.endAngle;
        });
        expect(edge).toBe(top);
        expect(items[969].when).toBeUndefined();
    });

    it('keeps leading, consecutive and trailing undated slots in place around simultaneous scenes', () => {
        const items = [scene('a'), scene('b', '2000-01-01'), scene('c'), scene('d'),
            scene('e', '2000-01-01'), scene('f', '2000-01-02'), scene('g')];
        const layout = compressedRingLayout(items, -1, 1)!;
        const p = items.map((_, i) => layout.positions.get(i)!);
        expect(p[0].startAngle).toBe(-1);
        expect(p.at(-1)!.endAngle).toBe(1);
        p.slice(1).forEach((position, i) => expect(position.startAngle).toBeCloseTo(p[i].endAngle, 10));
        expect(layout.angleAt(sceneMoment(items[1])!)).toBeCloseTo(p[1].startAngle, 9);
        expect(layout.angleAt(sceneMoment(items[5])!)).toBeCloseTo(p[5].startAngle, 9);
    });

    it('lays references, backdrops, and configured ranges on the same scale as scene dates', () => {
        const start = -Math.PI / 2;
        const end = 3 * Math.PI / 2;
        const day = '2026-12-12';
        const items = [
            { ...scene('early.md', day), when: new Date(day + 'T09:00:00'), rawFrontmatter: {
                When: day + ' 09:00', 'Time References': [{ When: day + ' 15:00', Label: 'Midpoint', Kind: 'mention' }],
            } },
            { ...scene('late.md', day), when: new Date(day + 'T21:00:00'), rawFrontmatter: { When: day + ' 21:00' } },
        ];
        const backdrop: TimelineItem = { itemType: 'Backdrop', date: '', when: new Date(day + 'T15:00:00'), Duration: '1 hour' };
        const layout = compressedRingLayout(items, start, end)!;
        const references = placeTimeReferences(items, layout.positions, 100, 180, start, end, undefined, layout.angleAt);
        const [reference] = references.slots;
        const [backdropSegment] = buildBackdropRingLayout([...items, backdrop], layout.angleAt).segments;
        const [micro] = buildBackdropMicroRingLayout({
            scenes: items, configs: [{ title: 'Micro', color: '#fff', range: day + ' 15:00 – ' + day + ' 16:00' }], compressedAngleAt: layout.angleAt,
        }).segments;
        expect(reference.angle).toBeCloseTo(start + (end - start) / 2, 1);
        expect(backdropSegment.startAngle).toBeCloseTo(reference.angle);
        expect(backdropSegment.endAngle - backdropSegment.startAngle).toBeGreaterThan(0.4);
        expect(micro.startAngle).toBeCloseTo(backdropSegment.startAngle);
        expect(micro.endAngle).toBeCloseTo(backdropSegment.endAngle);
    });
    it('falls back when there is no usable temporal span', () => {
        expect(compressedRingLayout([scene('a'), scene('b')], -1, 1)).toBeNull();
        expect(compressedRingLayout([scene('a', '2000-01-01'), scene('b', '2000-01-01')], -1, 1)).toBeNull();
    });
});
