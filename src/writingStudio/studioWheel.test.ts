import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import { buildStudioBook } from './studioModel';
import { chapterSpan, studioDenseBand, studioDensity, studioWindow, wheelAngles, wheelPaddingRings, wheelSubplotOrder } from './studioWheel';

function scene(path: string, title: string, actNumber: number, subplot: string): TimelineItem {
    return { itemType: 'Scene', path, title, date: '', actNumber, subplot, rawFrontmatter: {} };
}

describe('Writing Studio wheel', () => {
    const book = buildStudioBook([
        scene('S/1.md', '1 A', 1, 'Main Plot'),
        scene('S/2.md', '2 B', 1, 'Main Plot'),
        scene('S/3.md', '3 C', 1, 'Smugglers'),
        scene('S/4.md', '4 D', 2, 'Main Plot'),
        scene('S/5.md', '5 E', 2, 'Main Plot'),
        scene('S/6.md', '6 F', 2, 'Smugglers'),
    ]);

    it('keeps a one-scene chapter visible even at 1000 scenes', () => {
        const step = 2 * Math.PI / 1000;
        const short = chapterSpan(0, step);
        expect(short.end - short.start).toBeCloseTo(0.76 * step, 6);
        expect(chapterSpan(0, 1)).toEqual({ start: 0.015, end: 0.985 });
    });

    it('paints one continuous dense band with a separate target for every scene', () => {
        const angles = Array.from({ length: 100 }, (_, i) => ({ start: i / 100, end: (i + 1) / 100 }));
        const indices = [0, 2, 4, 6, 8];
        const { cells, runs } = studioDenseBand(indices, angles, { start: 0, end: 1 }, 80);
        expect(runs).toHaveLength(1);
        expect(cells[0].start).toBe(0);
        expect(cells).toHaveLength(indices.length);
        cells.forEach((cell, i) => {
            expect(cell.start).toBeLessThanOrEqual(angles[indices[i]].start);
            expect(cell.end).toBeGreaterThanOrEqual(angles[indices[i]].end);
            if (i) expect(cell.start).toBe(cells[i - 1].end);
        });
        expect(runs[0].end).toBe(cells[4].end);
    });

    it('leaves larger subplot voids open and clips dense targets at the act spokes', () => {
        const angles = [{ start: 1, end: 1.005 }, { start: 1.995, end: 2 }];
        const bounds = { start: 1, end: 2 };
        const { cells, runs } = studioDenseBand([0, 1], angles, bounds, 30);
        expect(runs).toEqual(cells);
        expect(cells[0].start).toBe(1);
        expect(cells[1].end).toBe(2);
        expect(cells[0].end).toBeLessThan(cells[1].start);
        expect(studioDenseBand([], angles, bounds, 30)).toEqual({ cells: [], runs: [] });
    });

    it('keeps the pointer inside its own slot and every expanded neighbor within the act', () => {
        const dense = buildStudioBook(Array.from({ length: 1000 }, (_, i) =>
            scene('S/' + i + '.md', (i + 1) + ' X', 1 + Math.floor(i / 334), 'Main Plot')));
        const angles = wheelAngles(dense);
        for (const act of dense.acts) {
            const members = dense.scenes.filter(s => s.act === act).map(s => s.index);
            members.forEach((index, position) => {
                const slots = studioWindow(members, position, angles);
                expect(slots).toHaveLength(5);
                expect(slots[0].start).toBeGreaterThanOrEqual(angles[members[0]].start - 1e-8);
                expect(slots[4].end).toBeLessThanOrEqual(angles[members[members.length - 1]].end + 1e-8);
                const target = slots.find(s => s.index === index)!;
                expect(target.start).toBeLessThanOrEqual(angles[index].start + 1e-8);
                expect(target.end).toBeGreaterThanOrEqual(angles[index].end - 1e-8);
            });
        }
    });

    it('expands the shared scene in each ring’s own order and follows an inner neighbor', () => {
        const act = Array.from({ length: 334 }, (_, i) => i + 666);
        const angles = Array.from({ length: 1000 }, (_, i) => ({ start: i * 0.006, end: (i + 1) * 0.006 }));
        const subplot = act.filter(i => i % 5 === 1);
        const outer = studioWindow(act, act.indexOf(886), angles);
        const inner = studioWindow(subplot, subplot.indexOf(886), angles, act, { maxWidth: 0.28 });
        expect(outer.map(slot => slot.index + 1)).toEqual([885, 886, 887, 888, 889]);
        expect(inner.map(slot => slot.index + 1)).toEqual([877, 882, 887, 892, 897]);
        const next = inner[3];
        const anchor = (next.start + next.end) / 2;
        const linked = studioWindow(act, act.indexOf(next.index), angles, act, { anchor });
        expect(linked.map(slot => slot.index + 1)).toEqual([890, 891, 892, 893, 894]);
        expect((linked[2].start + linked[2].end) / 2).toBeCloseTo(anchor);
    });

    it('keeps the full dense hit area inside the focused slot near either spoke', () => {
        const act = Array.from({ length: 334 }, (_, i) => i);
        const angles = act.map(i => ({ start: i * 0.0063, end: (i + 1) * 0.0063 }));
        const bounds = { start: 0, end: angles[333].end };
        const indices = act.filter(i => i % 5 === 0);
        const { cells } = studioDenseBand(indices, angles, bounds, 30);
        cells.forEach((hit, position) => {
            const slots = studioWindow(indices, position, angles, act, { hit, maxWidth: 0.28 });
            const focused = slots.find(slot => slot.index === indices[position])!;
            expect(slots).toHaveLength(5);
            expect(focused.start).toBeLessThanOrEqual(hit.start + 1e-8);
            expect(focused.end).toBeGreaterThanOrEqual(hit.end - 1e-8);
        });
    });

    it('uses only available subplot scenes and respects both spokes', () => {
        const act = Array.from({ length: 300 }, (_, i) => i);
        const angles = act.map(i => ({ start: i / 150, end: (i + 1) / 150 }));
        const subplot = [0, 58, 87, 123, 152, 220, 299];
        const first = studioWindow(subplot, 0, angles, act);
        const last = studioWindow(subplot, 6, angles, act);
        expect(first.map(s => s.index)).toEqual(subplot.slice(0, 5));
        expect(first[0].start).toBeCloseTo(0);
        expect(last.map(s => s.index)).toEqual(subplot.slice(-5));
        expect(last[4].end).toBeCloseTo(2);
        expect(studioWindow([123, 152], 0, angles, act).map(s => s.index)).toEqual([123, 152]);
    });

    it('adapts hover to the rendered arc width of each act', () => {
        const density = (scenes: number, diameter: number) =>
            studioDensity(2 * Math.PI / 3 / scenes, 83.5, 83.5, diameter);
        expect(density(20, 275).expand).toBe(false);
        expect(density(20, 110).expand).toBe(true);
        expect(density(50, 275).expand).toBe(true);
        expect([30, 120, 30].map(n => density(n, 275).expand)).toEqual([false, true, false]);
        expect([30, 120, 30].map(n => density(n, 110).expand)).toEqual([true, true, true]);
        expect(density(50, 275).stroke).toBeGreaterThan(0);
        expect(density(50, 275).stroke).toBeLessThan(density(20, 275).stroke);
        expect(density(50, 110).stroke).toBe(0);
        expect(density(72, 275).stroke - density(73, 275).stroke).toBeLessThan(0.03);
    });

    it('thins borders and shares narrow gaps progressively toward the hub', () => {
        const pitches = [60, 150, 216, 219, 300, 600, 1000].map(n =>
            studioDensity(2 * Math.PI / n, 83.5, 31, 275));
        for (let i = 1; i < pitches.length; i++) {
            expect(pitches[i].stroke).toBeLessThanOrEqual(pitches[i - 1].stroke);
            expect(pitches[i].join).toBeGreaterThanOrEqual(pitches[i - 1].join);
        }
        const step = 2 * Math.PI / 150;
        const outer = studioDensity(step, 83.5, 83.5, 275);
        const inner = studioDensity(step, 83.5, 31, 275);
        expect(inner.join).toBeGreaterThan(outer.join);
        expect(inner.stroke).toBeLessThan(outer.stroke);
        expect(inner.slot).toBeGreaterThan(outer.slot);
        expect(studioDensity(step, 83.5, 83.5, 110).slot).toBeGreaterThan(outer.slot);
    });

    it('never draws fewer than three rings: All Scenes, then subplots or empty rings', () => {
        // Two subplots: All Scenes + Smugglers, and one empty ring.
        expect(wheelSubplotOrder(book).length + wheelPaddingRings(book)).toBe(3);
        expect(wheelPaddingRings(book)).toBe(1);
        // One subplot: All Scenes and two empty rings.
        const single = buildStudioBook([scene('S/1.md', '1 A', 1, 'Main Plot')]);
        expect(wheelPaddingRings(single)).toBe(2);
        // Four subplots: no padding.
        const many = buildStudioBook(['Main Plot', 'B', 'C', 'D'].map((subplot, i) => scene(`S/${i}.md`, `${i + 1} X`, 1, subplot)));
        expect(wheelPaddingRings(many)).toBe(0);
    });

    it('gives acts equal shares of the circle and scenes equal shares of their act', () => {
        const angles = wheelAngles(book);
        expect(angles[0].start).toBeCloseTo(-Math.PI / 2);
        expect(angles[3].start).toBeCloseTo(Math.PI / 2);
        expect(angles[5].end).toBeCloseTo(Math.PI * 1.5);
    });
});
