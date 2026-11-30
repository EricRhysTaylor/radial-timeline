import { describe, expect, it } from 'vitest';
import { currentTick, railTicks, readerMarks } from './readerRail';

describe('scene reader rail', () => {
    it('marks each paragraph at its first character, and breaks after rules and at headings', () => {
        const text = 'First line.\n\n  Second.\n***\nAfter the break.\n## Part Two\nLast.';
        const marks = readerMarks(text);
        expect(marks.map(mark => mark.kind)).toEqual(['paragraph', 'paragraph', 'break', 'break', 'paragraph']);
        expect(marks.map(mark => text.slice(mark.offset, mark.offset + 4))).toEqual(['Firs', 'Seco', 'Afte', '## P', 'Last']);
        expect(marks[3].label).toBe('Part Two');
    });

    it('marks paragraphs that open with a quotation mark or dialogue dash as dialogue', () => {
        const text = '“Do you prefer reading to cards?” said he.\n"Yes."\n‘Quite.’\n«Oui.»\n— Hola.\n「はい」\nShe smiled.';
        expect(readerMarks(text).map(mark => mark.kind)).toEqual(['dialogue', 'dialogue', 'dialogue', 'dialogue', 'dialogue', 'dialogue', 'paragraph']);
    });

    it('keeps a heading a break even when it opens with a quotation mark', () => {
        expect(readerMarks('## “Part Two”\n***\n“Hello.”').map(mark => mark.kind)).toEqual(['break', 'break']);
    });

    it('treats the common scene-break lines as rules, not paragraphs', () => {
        for (const rule of ['***', '* * *', '---', '___', '#']) {
            expect(readerMarks(`One.\n${rule}\nTwo.`).map(mark => mark.kind)).toEqual(['paragraph', 'break']);
        }
    });

    it('shortens long labels at a word', () => {
        const label = readerMarks('The rain came down over the harbor all night while the boats knocked together.')[0].label;
        expect(label.endsWith('…')).toBe(true);
        expect(label.length).toBeLessThanOrEqual(49);
        expect(label).toBe('The rain came down over the harbor all night…');
    });

    it('places ticks in proportion and merges ones too close together, keeping a break', () => {
        const point = (y: number, kind: 'paragraph' | 'dialogue' | 'break' = 'paragraph') => ({ offset: y, kind, label: String(y), y });
        const ticks = railTicks([point(0), point(10, 'break'), point(500), point(990)], 1000, 100, 5);
        expect(ticks.map(tick => tick.at)).toEqual([0, 50, 97]);
        expect(ticks[0]).toMatchObject({ offset: 0, kind: 'break', label: '0' });
        expect(ticks[1].kind).toBe('paragraph');
    });

    it('makes a merged tick dialogue only when most of its paragraphs are dialogue', () => {
        const point = (y: number, kind: 'paragraph' | 'dialogue') => ({ offset: y, kind, label: String(y), y });
        const [mostlyTalk, half, alone] = railTicks([
            point(0, 'dialogue'), point(10, 'dialogue'), point(20, 'paragraph'),
            point(300, 'dialogue'), point(310, 'paragraph'),
            point(600, 'dialogue'),
        ], 1000, 100, 5);
        expect(mostlyTalk.kind).toBe('dialogue');
        expect(half.kind).toBe('paragraph');
        expect(alone.kind).toBe('dialogue');
    });

    it('marks the paragraph at the top of the view, and the last one at the end of the scene', () => {
        const ticks = [{ y: 0 }, { y: 300 }, { y: 600 }, { y: 900 }];
        expect(currentTick(ticks, 0, 200, 1000)).toBe(0);
        expect(currentTick(ticks, 292, 200, 1000)).toBe(1);
        expect(currentTick(ticks, 450, 200, 1000)).toBe(1);
        expect(currentTick(ticks, 800, 200, 1000)).toBe(3);
        expect(currentTick([], 0, 200, 1000)).toBe(-1);
    });
});
