/* One file that holds a whole book: no chapter and no line of it goes missing. */
import { describe, expect, it } from 'vitest';
import { flattenScenes } from './manuscriptModel';
import { readOneFile } from './oneFileReader';
import { isDivisionHeading } from './singleFileAdapter';

describe('one file that holds a whole book', () => {
    it('keeps every chapter when the numbers start again in each volume', () => {
        const chapters = ['Ice.', 'A storm.', 'The cottage.', 'A letter.'];
        const text = `VOLUME ONE\n\nCHAPTER I.\n\n${chapters[0]}\n\nCHAPTER II.\n\n${chapters[1]}\n\nVOLUME TWO\n\nCHAPTER I.\n\n${chapters[2]}\n\nCHAPTER II.\n\n${chapters[3]}`;
        const { model, doubts } = readOneFile('md', 'Book.txt', text);
        const kept = flattenScenes(model).filter((_, place) => !doubts.some(doubt => doubt.startsOut && doubt.scenes.includes(place)));
        for (const chapter of chapters) expect(kept.some(scene => scene.rawText.startsWith(chapter))).toBe(true);
    });

    it('keeps every line once and in order, whatever the headings are', () => {
        const lines = ['BOOK I', 'BOOK II', 'CHAPTER I.', 'CHAPTER II.', 'CHAPTER III.', '# Jo', '# Ann', 'CONTENTS', 'PREFACE', 'Run!', 'THE HARBOR.', 'She ran', 'The boats were out.', '12', 'ann@example.com'];
        let seed = 7;
        const next = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
        for (let run = 0; run < 3000; run += 1) {
            const text = Array.from({ length: 4 + next(16) }, (_, i) => {
                const line = lines[next(lines.length)];
                return isDivisionHeading(line) ? line : `${line} m${i}`;
            });
            const { model, doubts } = readOneFile('md', `Book.${next(2) ? 'md' : 'txt'}`, text.join('\n\n'));
            const scenes = flattenScenes(model);
            expect(scenes.flatMap(scene => scene.rawText.split('\n\n')).filter(Boolean)).toEqual(text.filter(line => !isDivisionHeading(line)));
            // Nothing starts left out unless the author has a switch for it, and the last chapter of a heading never does.
            const last = new Map(scenes.map((scene, place) => [scene.title, place]));
            for (const doubt of doubts) if (doubt.kind === 'repeat' || doubt.kind === 'contents') for (const place of doubt.scenes) expect(last.get(scenes[place].title)).toBeGreaterThan(place);
        }
    });

    it('reads very long runs of tabs and dots quickly', () => {
        const run = `a${'\t'.repeat(30000)}b\n${'. '.repeat(30000)}c`;
        const started = performance.now();
        readOneFile('md', 'Book.txt', `${run}\n\nChapter One\n\n${run}\n\nChapter Two\n\n${run}\n\nChapter One\n\nRain.\n\nChapter Two\n\nSun.`);
        expect(performance.now() - started).toBeLessThan(500);
    });
});
