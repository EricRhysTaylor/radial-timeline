import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import type { TFile, Vault } from 'obsidian';
import { assembleManuscript } from './manuscript';
import { normalizeBookProfile } from './books';
import { buildWordSceneHeading, buildWordSceneMarker, buildWordTitlePage, hasStoryChapters, isFramingChapterTitle, resolveWordSceneDivider, roundManuscriptWordCount, wordChapterMarkers } from './wordManuscriptBlocks';

function makeVault(contents: Record<string, string>): Vault {
    return { read: async (file: TFile) => contents[file.path] || '' } as unknown as Vault;
}

describe('buildWordSceneMarker', () => {
    it('writes a centered # with the scene ID hidden', () => {
        const marker = buildWordSceneMarker({ sceneBreak: true, sceneId: 'scn_ebbe96aa' });
        expect(marker).toContain('```{=openxml}');
        expect(marker).toContain('<w:pStyle w:val="SceneBreak"/>');
        expect(marker).toContain('<w:t xml:space="preserve">#</w:t>');
        expect(marker).toContain('<w:r><w:rPr><w:vanish/></w:rPr><w:t xml:space="preserve"> scn_ebbe96aa</w:t></w:r>');
    });

    it('hides the whole paragraph when a scene opens a chapter', () => {
        const marker = buildWordSceneMarker({ sceneBreak: false, sceneId: 'scn_ebbe96aa' });
        expect(marker).toContain('<w:pPr><w:pStyle w:val="SceneBreak"/><w:rPr><w:vanish/></w:rPr></w:pPr>');
        expect(marker).not.toContain('>#<');
    });

    it('writes only the # without an ID, and nothing at a chapter start', () => {
        expect(buildWordSceneMarker({ sceneBreak: true })).not.toContain('vanish');
        expect(buildWordSceneMarker({ sceneBreak: false })).toBe('');
    });
});

describe('roundManuscriptWordCount', () => {
    it.each([[116_637, 117_000], [116_300, 116_000], [15_499, 15_000], [640, 600], [30, 100], [0, 0]])('%i words → %i', (words, rounded) => {
        expect(roundManuscriptWordCount(words)).toBe(rounded);
    });
});

describe('buildWordTitlePage', () => {
    it('puts contact top left, word count top right, then title and byline', () => {
        const page = buildWordTitlePage({
            contactLines: ['Jane Author', '', '  jane@example.com  '],
            wordCount: 116_637,
            title: 'Shail & Trisan',
            author: 'Jane Author',
            pageBreak: true,
        });
        expect(page).toContain('<w:t xml:space="preserve">Jane Author</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t xml:space="preserve">About 117,000 words</w:t>');
        expect(page).toContain('<w:t xml:space="preserve">jane@example.com</w:t>');
        expect(page).toContain('Shail &amp; Trisan');
        expect(page).toContain('by Jane Author');
        expect(page).toContain('<w:type w:val="nextPage"/>');
        // Two contact lines (blank dropped), title, byline.
        expect(page.match(/<w:p>/g)).toHaveLength(4);
    });

    it('lets a following chapter heading start the next page', () => {
        const page = buildWordTitlePage({ contactLines: [], wordCount: 900, pageBreak: false });
        expect(page).toContain('<w:type w:val="continuous"/>');
        expect(page).toContain('About 900 words');
    });
});

describe('assembleManuscript word-scene-break', () => {
    const files = [
        makeFile('Scenes/1 Training at Academy Field.md'),
        makeFile('Scenes/2 Murder.md'),
        makeFile('Scenes/3 Epilogue.md'),
    ];
    const vault = makeVault({
        [files[0].path]: '---\nClass: Scene\nid: scn_aaaa1111\n---\n\nOne two three.',
        [files[1].path]: '---\nClass: Scene\nid: scn_bbbb2222\n---\n\nFour five.',
        [files[2].path]: '---\nClass: Scene\nid: scn_cccc3333\n---\n\nSix.',
    });
    const chapter = (file: TFile, title: string) => ({
        sourcePath: file.path, sourceType: 'Scene' as const, title, resolvedScenePath: file.path, resolvedTimelinePosition: 1,
    });
    const chapterMarkersByScenePath = {
        [files[0].path]: [chapter(files[0], 'Chapter 1')],
        [files[2].path]: [chapter(files[2], 'Epilogue')],
    };

    it('drops file names, breaks between scenes and hides every scene ID', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false,
            { title: 'Shail + Trisan', author: 'Jane Author' }, undefined, {
                sceneHeadingRenderMode: 'word-scene-break',
                includeSceneIdInHeading: true,
                chapterMarkersByScenePath,
                wordTitlePage: { contactLines: ['Jane Author'] },
            });
        expect(result.text).not.toMatch(/^## /m);
        expect(result.text).not.toContain('Training at Academy Field');
        expect(result.text).not.toContain('Murder');
        expect(result.text).toContain('# Chapter 1');
        expect(result.text).toContain('# Epilogue');
        // One visible break: between scenes 1 and 2. Scenes 1 and 3 open chapters.
        expect(result.text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(1);
        for (const id of ['scn_aaaa1111', 'scn_bbbb2222', 'scn_cccc3333']) expect(result.text).toContain(id);
        // Title page first; the chapter heading starts page 2, so no extra break.
        expect(result.text.startsWith('```{=openxml}')).toBe(true);
        expect(result.text).toContain('About 100 words');
        expect(result.text).toContain('<w:type w:val="continuous"/>');
    });

    it('marks scenes the same way with a contents page: # between scenes, IDs hidden, no titles', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false, undefined, undefined, {
            documentContents: { format: 'docx', depth: 3, chapters: chapterMarkersByScenePath },
            sceneHeadingRenderMode: 'word-scene-break',
            includeSceneIdInHeading: true,
            includeSceneIdInToc: true,
            chapterMarkersByScenePath,
        });
        // Chapters stay headings, so Word's contents page lists them.
        expect(result.text).toContain('# Chapter 1');
        expect(result.text).toContain('# Epilogue');
        expect(result.text).not.toMatch(/^##+ /m);
        expect(result.text).not.toContain('Training at Academy Field');
        expect(result.text).not.toContain('Murder');
        expect(result.text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(1);
        // Every ID is there, only as hidden text.
        for (const id of ['scn_aaaa1111', 'scn_bbbb2222', 'scn_cccc3333']) {
            expect(result.text).toContain(id);
            expect(result.text).not.toContain(`\`${id}\``);
            expect(result.text).toMatch(new RegExp(`<w:rPr><w:vanish/></w:rPr><w:t xml:space="preserve"> ?${id}</w:t>`));
        }
    });

    it('writes plain # breaks and no IDs for a reading copy', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false, undefined, undefined, {
            sceneHeadingRenderMode: 'word-scene-break',
            includeSceneIdInHeading: false,
        });
        expect(result.text).not.toContain('scn_');
        expect(result.text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(2);
    });
});

describe('Word export without chapters and parts', () => {
    const files = [makeFile('Scenes/1 Opening.md'), makeFile('Scenes/2 Turn.md')];
    const vault = makeVault({
        [files[0].path]: '---\nClass: Scene\nPart: The Coast\nid: scn_aaaa1111\n---\n\nOne.',
        [files[1].path]: '---\nClass: Scene\nid: scn_bbbb2222\n---\n\nTwo.',
    });
    const assemble = (omitPartHeadings: boolean) => assembleManuscript(files, vault, undefined, false, undefined, false, undefined, undefined, {
        documentContents: { format: 'docx', depth: 3, chapters: {} },
        chapterMarkersByScenePath: {},
        omitPartHeadings,
        sceneHeadingRenderMode: 'word-scene-heading',
        sceneHeadingMode: 'scene-number',
    });
    const wordHeading = (level: number, text: string) =>
        `<w:pStyle w:val="Heading${level}"/>${level === 1 ? '<w:pageBreakBefore w:val="0"/>' : ''}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t>`;

    it('writes the part heading on the Word contents path by default, scenes one level under it', async () => {
        const text = (await assemble(false)).text;
        expect(text).toContain('# Part I: The Coast');
        expect(text).toContain(wordHeading(2, 'Scene 1'));
    });

    it('leaves the part heading out, and scenes move up a level', async () => {
        const text = (await assemble(true)).text;
        expect(text).not.toContain('The Coast');
        expect(text).toContain(wordHeading(1, 'Scene 1'));
        expect(text).toContain(wordHeading(1, 'Scene 2'));
    });

    it('keeps a Prologue and an Epilogue when chapters are left out', async () => {
        const markers = {
            'Scenes/1 Opening.md': [chapterAt('Scenes/1 Opening.md', 'Chapter 1')],
            'Scenes/2 Turn.md': [chapterAt('Scenes/2 Turn.md', 'Epilogue')],
        };
        expect(wordChapterMarkers(markers, false)).toBe(markers);
        const kept = wordChapterMarkers(markers, true);
        expect(kept).toEqual({ 'Scenes/2 Turn.md': [markers['Scenes/2 Turn.md'][0]] });
        expect(hasStoryChapters(kept)).toBe(false);

        const text = (await assembleManuscript(files, vault, undefined, false, undefined, false, undefined, undefined, {
            sceneHeadingRenderMode: 'word-scene-heading',
            sceneHeadingMode: 'scene-number',
            chapterMarkersByScenePath: kept,
            omitPartHeadings: true,
        })).text;
        expect(text).not.toContain('Chapter 1');
        expect(text).toContain('<w:pStyle w:val="Heading1"/><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t xml:space="preserve">Scene 1</w:t>');
        // The Epilogue heading names its scene, so no "Scene 2" under it.
        expect(text).toContain('# Epilogue');
        expect(text).not.toContain('Scene 2');
    });

    it('keeps only the choice to leave chapters out on the book', () => {
        const base = { id: 'b', title: 'Book', sourceFolder: 'Book' };
        expect(normalizeBookProfile({ ...base, wordOmitChapters: true }).wordOmitChapters).toBe(true);
        expect('wordOmitChapters' in normalizeBookProfile({ ...base, wordOmitChapters: 'yes' as unknown as true })).toBe(false);
    });
});

const chapterAt = (path: string, title: string) => ({
    sourcePath: path, sourceType: 'Scene' as const, title, resolvedScenePath: path, resolvedTimelinePosition: 1,
});

describe('Word scene choice', () => {
    it('counts a Prologue and an Epilogue as no chapters', () => {
        const framingOnly = { 'a.md': [chapterAt('a.md', 'Prologue')], 'z.md': [chapterAt('z.md', ' epilogue ')] };
        expect(hasStoryChapters({})).toBe(false);
        expect(hasStoryChapters(framingOnly)).toBe(false);
        expect(hasStoryChapters({ ...framingOnly, 'b.md': [chapterAt('b.md', 'Chapter 1')] })).toBe(true);
    });

    it('reads a Prologue or Epilogue title with more after it as framing', () => {
        for (const title of ['Epilogue: Home', 'EPILOGUE.', 'Prologue: 1888', 'Epilogue - After', 'Afterword']) {
            expect(isFramingChapterTitle(title)).toBe(true);
        }
        for (const title of ['Prologues and Ends', 'The Epilogue', 'Chapter 1', 'Interludes']) {
            expect(isFramingChapterTitle(title)).toBe(false);
        }
        expect(wordChapterMarkers({ 'z.md': [chapterAt('z.md', 'Epilogue: Home')] }, true))
            .toEqual({ 'z.md': [chapterAt('z.md', 'Epilogue: Home')] });
    });

    it('picks scene numbers without chapters and # with them, unless the author chose', () => {
        const chapters = { 'b.md': [chapterAt('b.md', 'The Storm')] };
        expect(resolveWordSceneDivider(undefined, {})).toBe('scene-number');
        expect(resolveWordSceneDivider(undefined, chapters)).toBe('scene-break');
        expect(resolveWordSceneDivider('title-only', chapters)).toBe('title-only');
        expect(resolveWordSceneDivider('scene-break', {})).toBe('scene-break');
    });
});

describe('buildWordSceneHeading', () => {
    it('puts the hidden scene ID in its own paragraph before a visible heading', () => {
        const heading = buildWordSceneHeading({ text: 'Scene 12', level: 1, sceneId: 'scn_ebbe96aa' });
        const [idBlock, headingBlock] = heading.split('```{=openxml}').filter(Boolean);
        expect(idBlock).toContain('<w:vanish/>');
        expect(idBlock).toContain('scn_ebbe96aa');
        expect(headingBlock).toContain('<w:pStyle w:val="Heading1"/><w:pageBreakBefore w:val="0"/>');
        expect(headingBlock).toContain('<w:t xml:space="preserve">Scene 12</w:t>');
        expect(headingBlock).not.toContain('vanish');
        expect(headingBlock).not.toContain('scn_');
    });

    it('sits under a chapter at level 2 and writes no ID paragraph without an ID', () => {
        const heading = buildWordSceneHeading({ text: 'Scene 3', level: 2 });
        expect(heading).toContain('<w:pStyle w:val="Heading2"/></w:pPr>');
        expect(heading).not.toContain('pageBreakBefore');
        expect(heading.match(/```\{=openxml\}/g)).toHaveLength(1);
    });
});

describe('assembleManuscript word-scene-heading', () => {
    const files = [
        makeFile('Scenes/1 Training at Academy Field.md'),
        makeFile('Scenes/2 Murder.md'),
        makeFile('Scenes/4 The Return.md'),
        makeFile('Scenes/Untitled draft.md'),
        makeFile('Scenes/5 Last Light.md'),
    ];
    const vault = makeVault(Object.fromEntries(files.map((file, index) => [
        file.path, `---\nClass: Scene\nid: scn_0000000${index}\n---\n\nWords for scene ${index}.`,
    ])));
    const epilogue = { [files[4].path]: [chapterAt(files[4].path, 'Epilogue')] };

    it('numbers scenes from their filenames in a book without chapters', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false,
            { title: 'Book', author: 'Jane Author' }, undefined, {
                sceneHeadingRenderMode: 'word-scene-heading',
                sceneHeadingMode: 'scene-number',
                includeSceneIdInHeading: true,
                chapterMarkersByScenePath: epilogue,
                wordTitlePage: { contactLines: [] },
            });
        const text = result.text;
        for (const heading of ['Scene 1', 'Scene 2', 'Scene 4']) {
            expect(text).toContain(`<w:pStyle w:val="Heading1"/><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t xml:space="preserve">${heading}</w:t>`);
        }
        // Filenames stay out; the number gap (no scene 3) is kept, never renumbered.
        expect(text).not.toContain('Training at Academy Field');
        expect(text).not.toContain('Scene 3');
        // The unnumbered scene gets a # rather than an invented number.
        expect(text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(1);
        // The Epilogue heading names its scene; no "Scene 5" under it.
        expect(text).toContain('# Epilogue');
        expect(text).not.toContain('Scene 5');
        for (let index = 0; index < files.length; index++) expect(text).toContain(`scn_0000000${index}`);
        // The first scene heading does not start a page, so the title page ends with one.
        expect(text).toContain('<w:type w:val="nextPage"/>');
    });

    it('puts scene headings under chapters at level 2', async () => {
        const result = await assembleManuscript(files.slice(0, 2), vault, undefined, false, undefined, false, undefined, undefined, {
            sceneHeadingRenderMode: 'word-scene-heading',
            sceneHeadingMode: 'scene-number',
            chapterMarkersByScenePath: { [files[0].path]: [chapterAt(files[0].path, 'Chapter 1')] },
        });
        expect(result.text).toContain('# Chapter 1');
        expect(result.text).toContain('<w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">Scene 1</w:t>');
        expect(result.text).not.toContain('Heading1');
    });

    it('with a contents page, numbers scenes from filenames and never makes a number up', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false, undefined, undefined, {
            documentContents: { format: 'docx', depth: 3, chapters: epilogue },
            sceneHeadingRenderMode: 'word-scene-heading',
            sceneHeadingMode: 'scene-number',
            includeSceneIdInHeading: true,
            chapterMarkersByScenePath: epilogue,
        });
        const text = result.text;
        for (const heading of ['Scene 1', 'Scene 2', 'Scene 4']) {
            expect(text).toContain(`<w:pStyle w:val="Heading1"/><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t xml:space="preserve">${heading}</w:t>`);
        }
        expect(text).not.toContain('Scene 3');
        expect(text).not.toContain('Scene 5');
        expect(text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(1);
        expect(text).not.toContain('Training at Academy Field');
    });

    it('shows the scene title when the author picks titles', async () => {
        const result = await assembleManuscript(files.slice(0, 1), vault, undefined, false, undefined, false, undefined, undefined, {
            sceneHeadingRenderMode: 'word-scene-heading',
            sceneHeadingMode: 'title-only',
        });
        expect(result.text).toContain('<w:t xml:space="preserve">Training at Academy Field</w:t>');
    });
});
