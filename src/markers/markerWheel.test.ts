import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import { buildStudioBook } from '../writingStudio/studioModel';
import { connectionArc, inBookOrder, markerColor, markerHue, placeDots, type ScenePlace } from './markerWheel';

function scene(path: string, title: string, actNumber = 1): TimelineItem {
    return { itemType: 'Scene', path, title, date: '', actNumber, subplot: 'Main Plot', rawFrontmatter: {} };
}

const marker = (id: string, sourceSceneId: string, createdAt = '2026-12-09T10:00:00Z') => ({ id, sourceSceneId, createdAt });

describe('Markers in book order', () => {
    it('follows the timeline\'s order, not the file names', () => {
        // File names sort a, b, c; the scene titles put c first.
        const book = buildStudioBook([
            scene('Book/a.md', '2 Arrival'),
            scene('Book/b.md', '3 Bargain'),
            scene('Book/c.md', '1 Crossing'),
        ]);
        const pathOf: Record<string, string> = { A: 'Book/a.md', B: 'Book/b.md', C: 'Book/c.md' };
        const place = (id: string): ScenePlace => book.scenes.find(item => item.path === pathOf[id])?.index ?? 'missing';
        const ordered = inBookOrder([marker('m-a', 'A'), marker('m-b', 'B'), marker('m-c', 'C')], place, book.scenes.length);
        expect(ordered.map(item => item.id)).toEqual(['m-c', 'm-a', 'm-b']);
    });

    it('puts Sketches and unplaced scenes after the book, and missing scenes last', () => {
        const places: Record<string, ScenePlace> = { S1: 0, S2: 1, Sketch: 'unplaced', Gone: 'missing' };
        const ordered = inBookOrder([
            marker('gone', 'Gone'), marker('sketch', 'Sketch'), marker('two', 'S2'), marker('one', 'S1'),
        ], id => places[id], 2);
        expect(ordered.map(item => item.id)).toEqual(['one', 'two', 'sketch', 'gone']);
    });

    it('keeps markers on one scene in the order they were made', () => {
        const ordered = inBookOrder([
            marker('later', 'S1', '2026-12-09T12:00:00Z'), marker('earlier', 'S1', '2026-12-09T09:00:00Z'),
        ], () => 0, 1);
        expect(ordered.map(item => item.id)).toEqual(['earlier', 'later']);
    });
});

describe('Markers wheel', () => {
    it('gives each of the first eight markers its own color, then repeats', () => {
        const hues = Array.from({ length: 8 }, (_, index) => markerHue(index + 1));
        expect(new Set(hues).size).toBe(8);
        expect(markerHue(9)).toBe(markerHue(1));
    });

    it('colors every marker until one is selected; then only that one', () => {
        expect(markerColor(3, false, false)).toBe(markerHue(3));
        expect(markerColor(3, false, true)).toBeNull();
        expect(markerColor(3, true, true)).toBe(markerHue(3));
    });

    const evenSpans = (count: number) => Array.from({ length: count }, (_, index) => ({
        start: index * Math.PI * 2 / count, end: (index + 1) * Math.PI * 2 / count,
    }));
    const point = (spot: { lane: number; angle: number }) => {
        const radius = 108.5 + spot.lane * 16.5;
        return { x: radius * Math.cos(spot.angle), y: radius * Math.sin(spot.angle) };
    };
    const clear = (spots: { lane: number; angle: number }[]) => spots.every((spot, index) => spots.slice(index + 1)
        .every(other => Math.hypot(point(spot).x - point(other).x, point(spot).y - point(other).y) >= 16.49));

    it('sets the dots on a wide scene side by side, centered on the scene', () => {
        const spans = evenSpans(14);
        const middle = (spans[2].start + spans[2].end) / 2;
        const spots = placeDots(spans, [2, 2, 2]);
        expect(spots.map(spot => spot.lane)).toEqual([0, 0, 0]);
        expect(spots[1].angle).toBeCloseTo(middle);
        expect(spots[0].angle + spots[2].angle).toBeCloseTo(2 * middle);
        expect(clear(spots)).toBe(true);
    });

    it('stacks the dots on a narrow scene outward, and moves a crowded neighbor aside', () => {
        const spans = evenSpans(60);
        const spots = placeDots(spans, [10, 10, 11]);
        // Two on scene 10 don't fit across it: one by the rim, one a step out, at its middle.
        expect(spots.slice(0, 2).map(spot => spot.lane)).toEqual([0, 1]);
        expect(spots[0].angle).toBeCloseTo(spots[1].angle);
        // Scene 11 is boxed in: its dot still clears both.
        expect(clear(spots)).toBe(true);
    });

    it('keeps every dot clear in a crowded book', () => {
        const scenes = [0, 0, 0, 1, 1, 2, 3, 3, 3, 3, 4, 13, 13, 12, 7, 7];
        expect(clear(placeDots(evenSpans(14), scenes))).toBe(true);
    });

    // From the 8.10.0 release review: in books of 50 to 120 scenes, dots landed on top of each other.
    it('keeps every dot clear and near its scene in long books', () => {
        let seed = 810;
        const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
        // Past its scene's edge, in dots' widths: a crowded stretch grows outward instead.
        const drift = (spans: { start: number; end: number }[], scene: number, spot: { lane: number; angle: number }) => {
            const half = (spans[scene].end - spans[scene].start) / 2;
            const off = Math.max(0, Math.abs(spot.angle - (spans[scene].start + spans[scene].end) / 2) - half);
            return off * (108.5 + spot.lane * 16.5) / 16.5;
        };
        const books: { scenes: number; ends: number[] }[] = [
            { scenes: 60, ends: [20, 20, 21, 21, 22, 22, 23, 23, 24, 24, 25, 25] },
            { scenes: 100, ends: [40, 40, 40, 41, 41, 41, 42, 42, 42, 43, 43, 43, 44, 44, 44] },
        ];
        for (let book = 0; book < 200; book++) {
            const scenes = 50 + Math.floor(random() * 71);
            const markers = 20 + Math.floor(random() * 11);
            const ends: number[] = [];
            for (let index = 0; index < markers; index++) {
                ends.push(Math.floor(random() * scenes));
                if (random() < 0.7) ends.push(Math.floor(random() * scenes));
            }
            books.push({ scenes, ends });
        }
        let worst = 0;
        for (const book of books) {
            const spans = evenSpans(book.scenes);
            const spots = placeDots(spans, book.ends);
            expect(clear(spots)).toBe(true);
            for (const [index, spot] of spots.entries()) worst = Math.max(worst, drift(spans, book.ends[index], spot));
        }
        expect(worst).toBeLessThanOrEqual(3);
    });

    it('draws a link from the first scene to the last almost all the way round', () => {
        const book = buildStudioBook(Array.from({ length: 14 }, (_, index) => scene(`S/${index + 1}.md`, `${index + 1} Scene`)));
        // Large-arc flag set: the arc runs clockwise through every scene between them.
        expect(connectionArc(book, 0, 13)).toMatch(/ A \d+ \d+ 0 1 1 /);
        // A link backward in the book draws the same arc.
        expect(connectionArc(book, 13, 0)).toBe(connectionArc(book, 0, 13));
        // Neighboring scenes: a short arc.
        expect(connectionArc(book, 2, 3)).toMatch(/ A \d+ \d+ 0 0 1 /);
    });

    it('measures the arc by angle when act numbers and book order disagree', () => {
        // Book order puts an Act 2 scene first, so it sits after the Act 1 scenes on the wheel.
        const book = buildStudioBook([
            scene('S/1.md', '1 Prologue', 2),
            scene('S/2.md', '2 Early', 1),
            scene('S/3.md', '3 Middle', 1),
            scene('S/4.md', '4 Late', 1),
        ]);
        // Scene 1 fills Act 2, the left half, so its middle is at 9 o'clock; scene 4
        // ends Act 1, at about 4 o'clock. Clockwise from 9 over the top to 4 is
        // two thirds of the circle, the long way.
        expect(connectionArc(book, 0, 3)).toMatch(/ A \d+ \d+ 0 1 1 /);
    });
});
