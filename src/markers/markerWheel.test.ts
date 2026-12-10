import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import { buildStudioBook } from '../writingStudio/studioModel';
import { connectionArc, dotLanes, inBookOrder, markerColor, markerHue, type ScenePlace } from './markerWheel';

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

    it('colors every marker up to eight; past eight, only the selected one', () => {
        expect(markerColor(3, 8, false)).toBe(markerHue(3));
        expect(markerColor(3, 9, false)).toBeNull();
        expect(markerColor(3, 9, true)).toBe(markerHue(3));
    });

    it('steps a dot outward when it would cover another', () => {
        const step = Math.PI * 2 / 60;
        // Two markers on one scene, then a neighbor in a 60-scene book, then a scene far away.
        expect(dotLanes([0, 0, step, Math.PI])).toEqual([0, 1, 1, 0]);
        // Scenes far apart all sit on the first lane.
        expect(dotLanes([0, Math.PI / 2, Math.PI])).toEqual([0, 0, 0]);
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
