/* The three ways to spread scenes. The numbers are the ones Community's drop page tests, so both give the same acts. */
import { describe, expect, it } from 'vitest';
import { spreadActs, SPREADS } from './spreadActs';

const scenes = (lengths: number[], chapters: string[] = []) => lengths.map((words, index) => ({ words, chapter: chapters[index] ?? '' }));
const BOOK = scenes([400, 100, 100, 100, 100, 100, 100, 200]);

describe('spreading scenes over acts', () => {
    it('gives each act about the same length', () => {
        expect(spreadActs(BOOK, 3, 'length')).toEqual([1, 2, 2, 2, 2, 3, 3, 3]);
    });

    it('gives each act the same number of scenes', () => {
        expect(spreadActs(BOOK, 4, 'scenes')).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    });

    it('makes the first and last act half as long as the others', () => {
        expect(spreadActs(BOOK, 3, 'middle')).toEqual([1, 2, 2, 2, 2, 2, 3, 3]);
    });

    it('fills every act, however uneven the scenes', () => {
        for (const spread of SPREADS) for (const count of [3, 4, 5, 6]) {
            for (const book of [BOOK, scenes([9000, 1, 1, 1, 1, 1]), scenes([0, 0, 0, 0, 0, 0])]) {
                expect(new Set(spreadActs(book, count, spread)).size).toBe(count);
            }
        }
    });

    it('keeps chapters whole when there are enough of them', () => {
        const chapters = ['', 'One', '', '', 'Two', '', 'Three', ''];
        expect(spreadActs(scenes(BOOK.map(() => 10), chapters), 3, 'scenes')).toEqual([1, 1, 1, 1, 2, 2, 3, 3]);
        expect(spreadActs(scenes(BOOK.map(() => 10), ['One', '', '', '', '', '', '', 'Two']), 4, 'scenes')).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    });

    it('takes the same chapter title on every scene as one chapter', () => {
        const titles = ['One', 'One', 'One', 'Two', 'Two', 'Three', 'Three', 'Three'];
        expect(spreadActs(scenes(BOOK.map(() => 10), titles), 3, 'length')).toEqual([1, 1, 1, 2, 2, 3, 3, 3]);
    });

    it('leaves the last acts empty in a book with fewer scenes than acts', () => {
        expect(spreadActs(scenes([10, 10]), 3, 'length')).toEqual([1, 2]);
        expect(spreadActs([], 3, 'length')).toEqual([]);
    });
});
