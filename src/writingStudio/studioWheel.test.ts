import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import { buildStudioBook } from './studioModel';
import { chapterSpan, studioHitWidth, studioWindow, wheelAngles, wheelPaddingRings, wheelSubplotOrder, wheelVoidRuns } from './studioWheel';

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

    it('borrows only empty space from both sides of a subplot wedge', () => {
        const span = { start: 0.1, end: 0.106 };
        expect(studioHitWidth(span, 0.09, 0.15, 30)).toBeCloseTo(0.3);
        expect(studioHitWidth(span, 0.1, 0.15, 30)).toBe(0);
        expect(studioHitWidth(span, 0, 0.106, 30)).toBe(0);
        expect(studioHitWidth(span, 0, 1, 30)).toBe(1.2);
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

    it('merges a subplot ring\'s empty scenes into one void cell per run, split at acts', () => {
        expect(wheelVoidRuns(book, 'Smugglers')).toEqual([{ first: 0, last: 1 }, { first: 3, last: 4 }]);
        expect(wheelVoidRuns(book, 'Main Plot')).toEqual([{ first: 2, last: 2 }, { first: 5, last: 5 }]);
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
