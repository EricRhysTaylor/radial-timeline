import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { getEmbeddedAssetBytes } from './embeddedAssets';
import { markdownToWord, wordRuns } from './markdownToWord';

const STYLE_FILE = getEmbeddedAssetBytes('pandoc/reference-manuscript.docx');
const parts = (markdown: string) => unzipSync(markdownToWord(markdown, STYLE_FILE));
const documentXml = (markdown: string) => strFromU8(parts(markdown)['word/document.xml']);

/** Each paragraph as its style and its text, with ⏎ for a line break and ‹rule› for a scene break. */
function paragraphs(markdown: string): string[] {
    return [...documentXml(markdown).matchAll(/<w:p>(.*?)<\/w:p>/gs)].map(([, p]) => {
        if (p.includes('<v:rect')) return '‹rule›';
        const text = [...p.matchAll(/<w:br\/>|<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m => m[1] ?? '⏎').join('');
        return `${/<w:pStyle w:val="(\w+)"/.exec(p)?.[1]}: ${text}`;
    });
}

/** Runs written as `text` or `bold+italic(text)`. */
const marked = (markdown: string) => wordRuns(markdown).map(run =>
    run === 'break' ? '⏎' : run.marks.size ? `${[...run.marks].sort().join('+')}(${run.text})` : run.text).join('|');

describe('scene prose as a Word document', () => {
    it.each([
        ['She said *no* and **never**.', 'She said |italic(no)| and |bold(never)|.'],
        ['***Both*** at once', 'bold+italic(Both)| at once'],
        ['*A word with **strong** inside*', 'italic(A word with )|bold+italic(strong)|italic( inside)'],
        ['"*Really?*" she said', '"|italic(Really?)|" she said'],
        ['snake_case_name and 5 * 3 * 2', 'snake_case_name and 5 * 3 * 2'],
        ['_Under_ and ~~out~~', 'italic(Under)| and |strike(out)'],
        ['An escaped \\*star\\* and an unclosed *star', 'An escaped *star* and an unclosed *star'],
        ['`code *here*`', 'code(code *here*)'],
        ['Fish &amp; chips &unknown; now', 'Fish & chips &unknown; now'],
        ['one  \ntwo\\\nthree<br>four\nfive', 'one|⏎|two|⏎|three|⏎|four five'],
        ['one<BR>two<br clear="all">three<Br />four', 'one|⏎|two|⏎|three|⏎|four'],
        ['a <I>word</I> and <Span class="ink">more</SPAN>', 'a word and more'],
        ['a <u>marked</u> word, 2 < 3 > 1', 'a marked word, 2 < 3 > 1'],
        ['<span class="red ink">Red</span> and <font color=blue>blue</font>', 'Red and blue'],
        ['"<Come here, now.>" he signed. <Stay>', '"<Come here, now.>" he signed. <Stay>'],
        ['<a whisper> and <i think so> and <time>', '<a whisper> and <i think so> and <time>'],
        ['If $x<y + z>0$ then $a<b>c$ and $a*b*c_1$', 'If $x<y + z>0$ then $a<b>c$ and $a*b*c_1$'],
        ['$$a<b>c$$', '$$a<b>c$$'],
        ['It cost $5, *not* $6', 'It cost $5, |italic(not)| $6'],
    ])('reads %s', (markdown, expected) => expect(marked(markdown)).toBe(expected));

    it('keeps paragraphs, headings, scene breaks, quotes and lists', () => {
        expect(paragraphs('# Scene 1 · scn_a\n\nFirst\nline.\n\n***\n\n## Later\n> Quoted\n\n- one\n- two\n\n3. three\n4. four\n\nEnd')).toEqual([
            'Heading1: Scene 1 · scn_a', 'BodyText: First line.', '‹rule›', 'Heading2: Later', 'BlockText: Quoted',
            'BodyText: one', 'BodyText: two', 'BodyText: three', 'BodyText: four', 'BodyText: End',
        ]);
    });

    it('starts each numbered list at its own first number', () => {
        const markdown = '3. three\n4. four\n\nText\n\n1. one';
        expect(documentXml(markdown).match(/<w:numId w:val="\d+"\/>/g)).toEqual(['<w:numId w:val="2"/>', '<w:numId w:val="2"/>', '<w:numId w:val="3"/>']);
        const numbering = strFromU8(parts(markdown)['word/numbering.xml']);
        expect(numbering).toMatch(/w:numId="2".*?<w:startOverride w:val="3"\/>/s);
        expect(numbering).toMatch(/w:numId="3".*?<w:startOverride w:val="1"\/>/s);
    });

    it('never drops words it has no Word form for', () => {
        expect(paragraphs('| A | B |\n|---|---|\n| 1 | 2 |')).toEqual(['BodyText: | A | B |⏎|---|---|⏎| 1 | 2 |']);
        expect(paragraphs('A note.[^1]\n\n[^1]: The footnote.')).toEqual(['BodyText: A note.[^1]', 'BodyText: [^1]: The footnote.']);
        expect(paragraphs('```\nnever closed')).toEqual(['BodyText: ``` never closed']);
    });

    it('escapes what XML reserves and leaves out characters Word refuses', () => {
        expect(paragraphs('A < B & C\u0001\u000b > D')).toEqual(['BodyText: A &lt; B &amp; C &gt; D']);
    });

    it('keeps the bundled styles, page setup and empty comments, and drops the style file’s own details', () => {
        const original = unzipSync(STYLE_FILE);
        const made = parts('Text');
        expect(Object.keys(made).sort()).toEqual(Object.keys(original).sort());
        for (const name of ['word/styles.xml', 'word/comments.xml', 'word/header-rt.xml', '[Content_Types].xml']) {
            expect(made[name]).toEqual(original[name]);
        }
        const setup = (xml: Uint8Array) => strFromU8(xml).slice(strFromU8(xml).lastIndexOf('<w:sectPr'));
        expect(setup(made['word/document.xml'])).toBe(setup(original['word/document.xml']));
        expect(strFromU8(made['docProps/core.xml'])).not.toMatch(/>(Title|Author)</);
    });
});
