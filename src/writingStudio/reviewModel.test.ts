import { describe, expect, it } from 'vitest';
import { reviewReference, destination, inMarginWindow, locate, passage, readReviewBook } from './reviewModel';

describe('Studio review', () => {
    it('keeps a multi-paragraph quote intact across an earlier insertion', () => {
        const text = 'Earlier. ' + 'Long passage '.repeat(22) + '\n\nAfter the door shuts.';
        const anchor = passage(text, 8, text.length)!;
        expect(anchor.quote.length).toBeGreaterThan(200);
        expect(locate('Preface. ' + text, anchor)).toBe(18);
        expect(locate(text.replace('door', 'gate'), anchor)).toBeNull();
    });
    it('keeps the correct repeated passage and refuses ambiguous matches', () => {
        const text = 'A first line. Hi! A second line. Hi! End.';
        const i = text.lastIndexOf('Hi!');
        const anchor = passage(text, i, i + 3)!;
        expect(locate(text, anchor)).toBe(i);
        expect(locate(text + text, anchor)).toBeNull();
        expect(locate('Hi! Nothing else.', anchor)).toBeNull();
    });
    it('separates private references, directives and operations', () => {
        expect(destination('reference')).toBe('private');
        expect(destination('question')).toBe('file');
        expect(destination('expand')).toBe('batch');
        expect(destination('edit')).toBe('batch');
    });
    it('refuses to overwrite another book or an unsupported schema', () => {
        const data = { schemaVersion: 1, bookId: 'a', current: 'p', passes: [{ id: 'p', title: 'One', author: 'A', marks: [] }] };
        expect(readReviewBook(JSON.stringify(data), 'a')).toEqual(data);
        expect(() => readReviewBook(JSON.stringify(data), 'b')).toThrow();
        expect(() => readReviewBook(JSON.stringify({ ...data, schemaVersion: 2 }), 'a')).toThrow();
    });
    it('limits a 61-scene book to the visible neighborhood and skips hidden margins', () => {
        const indices = Array.from({ length: 61 }, (_, i) => i);
        expect(indices.filter(i => inMarginWindow(i, 0, 1336))).toEqual([0, 1]);
        expect(indices.filter(i => inMarginWindow(i, 40, 720))).toEqual([39, 40, 41]);
        expect(indices.filter(i => inMarginWindow(i, 40, 719))).toEqual([]);
    });
});

describe('Studio reference labels', () => {
    it.each([
        ['[[3 First Ball]]', '3 First Ball', '3 First Ball'],
        ['[[Book/3 First Ball#Arrival|The ball]]', 'Book/3 First Ball#Arrival', 'The ball'],
        ['[[Book/3 First Ball.md#Arrival]]', 'Book/3 First Ball.md#Arrival', '3 First Ball · Arrival'],
        ['3 First Ball', '3 First Ball', '3 First Ball'],
    ])('separates the visible name from the destination for %s', (note, target, label) => {
        expect(reviewReference(note)).toEqual({ target, label });
    });
});
