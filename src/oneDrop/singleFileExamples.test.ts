/*
 * Openings that a reader can't be sure of. For each: every word is in the
 * review, and what its row shows and how its switch starts. In Markdown, and in
 * a text file where the lines between two rules are never properties.
 */
import { describe, expect, it } from 'vitest';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { computerManuscript, readManuscript } from './readManuscript';

/** kind, on or off, the start of the text. A scene that needs no row has none. */
type Row = [string, 'on' | 'off', string];

const GUTENBERG = 'The Project Gutenberg eBook of A Tale\n\nThis eBook is for the use of anyone anywhere.\n\nTitle: A Tale\n\n';
const CONTACT = 'Ann Author, 12 Rose Lane, Portland, OR 97201, ann@example.com';

const EXAMPLES: Array<[name: string, text: string, md: Row[], txt?: Row[]]> = [
    ['a scene between two rules', '---\nShe had one rule: never go back.\n\n    The rain came.\n\n---\n\nHe left.', [['properties', 'off', 'She had one rule']], []],
    ['talk between two rules', '---\n\nJO: We have to leave.\n\nANN: Where?\n\n---\n\nShe ran.', [['properties', 'off', 'JO: We have to leave.']], []],
    ['a chapter between two rules', '---\n# One\n\nJO: Where?\nANN: Home.\nJO: Now?\n---\n\n# Two\n\nRain.', [['before', 'on', '---']]],
    ['properties with a comment after a blank line', '---\nprivate: family notes\n\n# draft\ntitle: Stories\n---\n\nShe left.\n\n# One\n\nRain.', [['properties', 'off', 'private: family notes'], ['before', 'on', 'She left.']], [['before', 'on', '---']]],
    ['properties and no other opening', '---\nprivate: family notes\n\n# draft\ntitle: Stories\n---\n\n# One\n\nRain.', [['properties', 'off', 'private: family notes']], [['before', 'on', '---']]],
    ['properties with an indented comment', '---\n  #draft\nprivate: family notes\n---\n\n# One\n\nRain.', [['properties', 'off', '#draft']], [['before', 'on', '---']]],
    ['properties with a comment like a chapter', '---\n# Jo\nprivate: family notes\n---\n\n# Jo\n\nRain.', [['properties', 'off', '# Jo']], [['before', 'on', '---'], ['repeat', 'on', 'private: family notes']]],
    ['properties as a flow mapping', '---\n{"private":"family notes"}\n---\n\nThis is my story.', [['properties', 'off', '{"private"']], []],
    ['properties with a rule inside a value', '---\nprivate: |\n  first line\n  ---\n  second line\n---\n\n# One\n\nRain.', [['properties', 'off', 'private: |']], [['before', 'on', '---']]],
    ['properties that hold a sentence', '---\nprivate: Do not share this.\n---\n\nThis is my story.', [['properties', 'off', 'private: Do not share this.']], []],
    ['a quoted Gutenberg book in the last chapter', '# One\n\nHe read aloud.\n\n*** START OF THE PROJECT GUTENBERG EBOOK A TALE ***\n\nThe boats.\n\n*** END OF THE PROJECT GUTENBERG EBOOK A TALE ***\n\nShe closed the book.', []],
    ['a submission page on one line, then prose', `MY NOVEL\n\n${CONTACT}\n\nIt was dark and she left home.\n\nChapter One\n\nRain.`, [['before', 'off', 'MY NOVEL']]],
    ['a submission page under a title that repeats', `# My Novel\n\n${CONTACT}\n\n# My Novel\n\nIt was dark and she left home.\n\nChapter One\n\nRain.`, [['repeat', 'off', 'Ann Author']]],
    ['a submission page under the first heading', `# My Novel\n\n${CONTACT}\n\n# One\n\nRain.`, [['first', 'off', 'Ann Author']]],
    ['a submission page with a phone number', 'MY NOVEL\nAnn Author\n12 Rose Lane\n(503) 555-0199\n\nChapter One\n\nRain.', [['before', 'off', 'MY NOVEL']]],
    ['a phone number in prose', 'She turned on the light.\n\nShe dialed 555-0199.\n\nNobody answered.\n\nChapter One\n\nRain.', [['before', 'on', 'She turned']]],
    ['a full phone number in prose', 'She dialed (503) 555-0199.\n\nNobody answered.\n\nChapter One\n\nRain.', [['before', 'on', 'She dialed']]],
    ['a long opening with an email address', `${'It rained all night. '.repeat(20)}He wrote to jo@example.com.\n\nChapter One\n\nRain.`, [['before', 'on', 'It rained']]],
    ['a page without a way to reach the author', 'MY NOVEL\n\nBy Ann Author\n\nChapter One\n\nRain.', [['before', 'on', 'MY NOVEL']]],
    ['short lines that are prose', 'She ran\nHe did too\nNo one saw\n\n# One\n\nRain.', [['before', 'on', 'She ran']]],
    ['a file without headings', 'Ann Author\n12 Rose Lane\nPortland, OR 97201\nann@example.com\n\nIt was dark.', []],
    ['nothing but a submission page before an empty chapter', `${CONTACT}\n\nChapter One`, [['before', 'on', 'Ann Author']]],
    ['a note in a Gutenberg header', `${GUTENBERG}[My reading notes]\nMy father read this to us after the war.\n\n*** START OF THE PROJECT GUTENBERG EBOOK A TALE ***\n\nThe boats.`, []],
    ['a book heading that repeats', 'BOOK I\n\nRun!\n\nHide!\n\nBOOK I\n\nChapter 1\n\nRun!\n\nChapter 2\n\nHide!\n\nThey were coming.', []],
    ['a contents list of two chapters', 'CONTENTS\n\nCHAPTER I.\nTHE HARBOR.\nCHAPTER II.\nTHE STORM.\n\nPREFACE\n\nI wrote this at sea.\n\nCHAPTER I.\n\nTHE HARBOR.\n\nThe boats were out.\n\nCHAPTER II.\n\nTHE STORM.\n\nThe boats came back.',
        [['before', 'on', 'CONTENTS'], ['repeat', 'on', 'THE HARBOR.'], ['repeat', 'on', 'THE STORM.']]],
    ['chapters named for who tells them', ['Rain fell.', 'Sun rose.', 'Snow came.', 'Rain fell. More.', 'Sun rose. More.', 'Snow came. More.'].map((line, i) => `# ${['Jo', 'Ann', 'Tom'][i % 3]}\n\n${line}`).join('\n\n'),
        [['repeat', 'on', 'Rain fell.'], ['repeat', 'on', 'Sun rose.'], ['repeat', 'on', 'Snow came.']]],
    ['chapter numbers that start again in each part', 'CONTENTS\n\nPart One: Home\nPart Two: Away\n\nPart One: Home\n\nChapter One\n\nChapter Two\n\nRain fell on the roof all night and she did not sleep.\n\nPart Two: Away\n\nChapter One\n\nSun rose.\n\nChapter Two\n\nSnow came.',
        [['before', 'on', 'CONTENTS'], ['repeat', 'on', 'Rain fell on the roof']]],
    ['chapters not written yet', 'Chapter 1\n\nTBD\n\nChapter 2\n\nTBD\n\nChapter 3\n\nRain fell all night.\n\nChapter 1\n\nTBD\n\nChapter 2\n\nTBD\n\nChapter 3\n\nTBD',
        [['repeat', 'on', 'TBD'], ['repeat', 'on', 'TBD'], ['repeat', 'on', 'Rain fell all night.']]],
    ['a first scene with a later one of its name empty', '# Jo\n\nRun!\n\n# Ann\n\n# Jo\n\n# Ann\n\nRun!\n\nThey were coming.', []],
];

const lettersOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}@]+/gu) ?? []; // SAFE: text without words has none

describe('openings nobody can be sure of', () => {
    for (const [name, text, md, txt] of EXAMPLES) {
        for (const [ext, rows] of [['md', md], ['txt', txt ?? md]] as const) {
            it(`shows ${name} (.${ext})`, async () => {
                const reading = await readManuscript(computerManuscript([{ path: `Book.${ext}`, file: new File([text], `Book.${ext}`) }]));
                if (reading.kind !== 'read') throw new Error(JSON.stringify(reading));
                expect(reading.doubts.map(doubt => [doubt.kind, doubt.startsOut ? 'off' : 'on', doubt.text.slice(0, 200)])).toEqual(rows.map(([kind, on, start]) => [kind, on, expect.stringMatching(new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))]));
                const scenes = flattenScenes(reading.model);
                const shown = new Set(lettersOf(scenes.map(scene => `${scene.title ?? ''} ${scene.rawText}`).join(' '))); // SAFE: a file without headings has no title to show
                // A heading with nothing under it has no scene. Every other word is in the review.
                const missing = lettersOf(text).filter(word => !shown.has(word) && !['chapter', 'one', 'part', 'ann', 'jo'].includes(word));
                expect(missing).toEqual([]);
                const out = new Set(reading.doubts.filter(doubt => doubt.startsOut).flatMap(doubt => doubt.scenes));
                expect(scenes.length).toBeGreaterThan(out.size);
            });
        }
    }
});
