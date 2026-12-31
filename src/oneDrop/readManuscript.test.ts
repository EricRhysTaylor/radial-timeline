/* What each kind of drop becomes: a manuscript, or a plain reason and what to do. */
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { TFile, TFolder, type App } from 'obsidian';
import { computerManuscript, readManuscript, titleFromSource, vaultChoice } from './readManuscript';

const drop = (files: Record<string, string | Uint8Array<ArrayBuffer>>, project = false) =>
    computerManuscript(Object.entries(files).map(([path, content]) => ({ path, file: new File([content], path.slice(path.lastIndexOf('/') + 1)) })), project);

async function scenesOf(files: Record<string, string | Uint8Array<ArrayBuffer>>) {
    const reading = await readManuscript(drop(files));
    if (reading.kind !== 'read') throw new Error(JSON.stringify(reading));
    return { ...reading, titles: flattenScenes(reading.model).map(scene => scene.title) };
}

async function reasonFor(files: Record<string, string>, project = false) {
    const reading = await readManuscript(drop(files, project));
    if (reading.kind !== 'stopped') throw new Error(reading.kind);
    return reading;
}

/**
 * Every "… Notes" and "… MetaData" folder the reviews raised: files in, chapters out. `was` is what version 9.6.0 reads
 * from the same folder, found by running it. Where the two differ, `why` says so. STOP: it says what to do instead.
 */
const NOTES_CASES: Array<{ files: string[]; toc?: string[]; outline?: string[]; reads: string[] | 'STOP'; was?: string[] | 'STOP'; why?: string }> = [
    // Text files are Scrivener's.
    { files: ['1 One.txt', '1 One Notes.txt', '1 One MetaData.txt', '2 Two.txt'], reads: ['One', 'Two'] },
    { files: ['01 Opening.txt', '02 Art Notes.txt', '03 Ending.txt'], reads: ['Opening', 'Ending'] },
    { files: ['1 One.txt', '2 Two.txt', '3 Art Notes.txt'], outline: ['One', 'Two'], reads: ['One', 'Two'] },
    { files: ['01 Art Notes.txt'], reads: 'STOP' },
    { files: ['1 One.txt', '1 One Notes.md', '2 Two.txt'], reads: ['One', 'Two'] },
    { files: ['1 One.txt', '2 Field Notes.md', '3 Three.txt'], reads: ['One', 'Three'] },
    // Beside its own scene.
    { files: ['1 One.md', '1 One Notes.md', '2 Two.md', '2 Two Notes.md'], reads: ['One', 'Two'], was: ['One Notes', 'One', 'Two Notes', 'Two'], why: 'private notes came in as scenes' },
    { files: ['1 One.md', '1 One Notes.md', '1 One MetaData.txt', '2 Two.md', '2 Two Notes.md'], reads: ['One', 'Two'], was: ['One Notes', 'One', 'Two Notes', 'Two'], why: 'the same' },
    { files: ['1 One.md', '1 One Notes.MD', '2 Two.md', '2 Two Notes.txt'], reads: ['One', 'Two'] },
    { files: ['1 One.md', '1 One MetaData.md', '2 Two.md', '2 Two Notes.txt'], reads: ['One', 'Two'], was: ['One MetaData', 'One', 'Two'], why: 'metadata came in as a scene' },
    { files: ['1 One.md', '2 Two.md', '3 Map MetaData.md'], reads: ['One', 'Two'], was: ['One', 'Two', 'Map MetaData'], why: 'a document without text still has metadata' },
    { files: ['Opening.md', 'Ending.md', 'Opening Notes.md', 'Ending Notes.txt'], toc: ['Opening', 'Ending'], reads: ['Opening', 'Ending'], was: 'STOP', why: 'the order is clear without the notes' },
    { files: ['1 One.md', '1 One Notes.md', '2 Two.md', 'One Snapshots/TOC.md: 1 One Notes', 'Research/TOC.md: 1 One Notes'], reads: ['One', 'Two'], was: ['One Notes', 'One', 'Two'], why: 'a contents list speaks for its own folder' },
    // With a place of its own: a chapter.
    { files: ['01 Opening.md', '02 Field Notes.md', '03 Ending.md'], reads: ['Opening', 'Field Notes', 'Ending'] },
    { files: ['01 Field Notes.md', '02 Travel Notes.md'], reads: ['Field Notes', 'Travel Notes'], was: 'STOP', why: 'both are chapters' },
    { files: ['01 Field Notes.md', '02 Travel Notes.md', 'Author Notes.txt'], reads: ['Field Notes', 'Travel Notes'], was: 'STOP', why: 'both are chapters' },
    { files: ['01 Opening.md', '02 Field Notes.md'], reads: ['Opening', 'Field Notes'], was: ['Opening'], why: 'the second chapter was lost' },
    { files: ['01 Field.md', '02 Field Notes.md'], reads: ['Field', 'Field Notes'], was: ['Field'], why: 'the second chapter was lost' },
    { files: ['Field Notes.md'], reads: ['Field Notes'], was: 'STOP', why: 'it is the whole book' },
    { files: ['Field Notes.md'], toc: ['Field Notes'], reads: ['Field Notes'], was: 'STOP', why: 'it is the whole book' },
    { files: ['Art Notes.md'], reads: ['Art Notes'], was: 'STOP', why: 'nothing tells it from a book, and the author sees it before importing' },
    // Without a place: left out, and named.
    { files: ['01 Opening.md', '02 Ending.md', 'Story Notes.md'], reads: ['Opening', 'Ending'], was: 'STOP', why: 'the numbered files are in order' },
    { files: ['1 One.md', '2 Two.md', '2 Two Notes.txt', 'Author Notes.md'], reads: ['One', 'Two'], was: 'STOP', why: 'the same' },
    { files: ['My Novel.md', 'Character Notes.md'], reads: ['My Novel'] },
    { files: ['My Novel.txt', 'Character Notes.md'], reads: ['My Novel'] },
    { files: ['Opening.md', 'Field Notes.md', 'Ending.md'], reads: 'STOP' },
    // TOC.md names it.
    { files: ['Opening.md', 'Field Notes.md', 'Ending.md', 'Opening Notes.txt'], toc: ['Opening', 'Field Notes', 'Ending'], reads: ['Opening', 'Field Notes', 'Ending'] },
    { files: ['Opening.md', 'Field Notes.md', 'Opening Notes.txt'], toc: ['Opening', 'Field Notes'], reads: ['Opening', 'Field Notes'], was: ['Opening'], why: 'the second chapter was lost' },
    { files: ['Winter.md', 'Winter Notes.md', 'Spring.md'], toc: ['Winter', 'Winter Notes', 'Spring'], reads: ['Winter', 'Winter Notes', 'Spring'] },
    // An outline makes it Scrivener's export.
    { files: ['1 One.md', '2 Two.md', '3 Art Notes.md'], outline: ['One', 'Two', 'Art'], reads: ['One', 'Two'] },
    { files: ['1 One.md', '2 Two.md', '3 Art Notes.md'], outline: ['One', 'Two'], reads: ['One', 'Two'] },
    { files: ['1 One.md', '2 Field Notes.md'], outline: ['One', 'Field Notes'], reads: ['One'] },
];

describe('reading a dropped manuscript', () => {
    it('reads the chapters and names what is left out, for every kind of “… Notes” folder', async () => {
        for (const { files, toc, outline, reads, was, why } of NOTES_CASES) {
            // Each file says its own name, so what is read tells which files were.
            const folder = Object.fromEntries(files.map(name => name.includes(': ') ? [`Book/${name.split(': ')[0]}`, `- [[${name.split(': ')[1]}]]`] : [`Book/${name}`, name]));
            if (toc) folder['Book/TOC.md'] = toc.map(name => `- [[${name}]]`).join('\n');
            if (outline) folder['Book/Book.csv'] = ['Title,Synopsis', ...outline.map(name => `${name},It rains.`)].join('\n');
            const reading = await readManuscript(drop(folder));
            const found = reading.kind === 'read' ? flattenScenes(reading.model).map(scene => scene.rawText.trim()) : [];
            const named = files.join(', ');
            expect(reading.kind === 'read' ? found.map(name => name.replace(/^\d+ |\.\w+$/g, '')) : 'STOP', named).toEqual(reads);
            if (reading.kind === 'read') for (const name of files.filter(name => !name.includes(': ') && !found.includes(name))) expect(reading.warnings.join(), named).toContain(name);
            expect(was === undefined, `${named}: say why it differs from 9.6.0`).toBe(why === undefined);
        }
    });

    it('takes a document chosen by itself for the book, and nothing from beside a Word file', async () => {
        const book = '# One\n\na\n\n# Two\n\nb';
        for (const name of ['Field Notes.md', 'Field Notes.txt', 'Salt MetaData.txt']) expect((await scenesOf({ [name]: book })).titles).toEqual(['One', 'Two']);
        for (const toc of [{}, { 'Field Notes/TOC.md': '- [[Field Notes]]' }]) expect((await scenesOf({ 'Field Notes/Field Notes.md': book, ...toc })).titles).toEqual(['One', 'Two']);
        expect((await reasonFor({ 'Export/01 Art Notes.txt': 'Draw a ship.' })).message).toContain('01 Art Notes.txt');
        const page = await scenesOf({ 'Novel/Novel.html': '<h1>One</h1><p>a</p>', 'Novel/Character Notes.md': 'n', 'Novel/TOC.md': '- [[Novel]]\n- [[Character Notes]]' });
        expect([page.titles.length, page.warnings.join().includes('Character Notes.md')]).toEqual([1, true]);
    });

    it('reads a Scrivener export in number order, folders and all, with its outline beside it', async () => {
        const read = await scenesOf({
            'Draft/2 Part Two/3 Pemberley.txt': 'She walks.', 'Draft/1 Part One/1 Bingley Arrives.txt': 'News.', 'Draft/1 Part One/2 First Ball.txt': 'They dance.',
            'Outline.csv': 'Title,Synopsis\nBingley Arrives,A neighbor\nFirst Ball,A slight\nPemberley,A house',
        });
        expect(read.titles).toEqual(['Bingley Arrives', 'First Ball', 'Pemberley']);
        expect(read.fromScrivener).toBe(true);
        expect(read.outlineName).toBe('Outline.csv');
        expect(drop({ 'Outline.csv': '', 'Draft/1 One.txt': '' }).name).toBe('Draft');
    });

    it('leaves Scrivener snapshots out', async () => {
        const read = await scenesOf({ 'Draft/1 One.txt': 'a', 'Draft/2 Two.txt': 'b', 'Draft/One Snapshots/1 Old.txt': 'c' });
        expect(read.titles).toEqual(['One', 'Two']);
    });

    it('gives loose files beside act folders no act of their own', async () => {
        const read = await scenesOf({ 'ACT 1/1 Opening.txt': 'a', 'ACT 2/2 Climax.txt': 'b', '3 Epilogue.txt': 'c' });
        expect(flattenScenes(read.model).map(scene => scene.sourceAct)).toEqual([1, 2, undefined]);
    });

    describe('text the author decides on', () => {
        const doubtsOf = async (content: string, name = 'Book.md') => {
            const { doubts, model } = await scenesOf({ [name]: content });
            const scenes = flattenScenes(model);
            return { scenes: scenes.map(({ title, rawText }) => [title, rawText]), doubts: doubts.map(({ kind, heading, scenes: ids }) => [kind, heading, ids]) };
        };

        it('is the text above the first heading, broken scenes and all', async () => {
            expect(await doubtsOf('By Ada.\n\n***\n\nIt rained.\n\n# One\n\nShe left.')).toEqual({
                scenes: [[expect.stringContaining('Opening'), 'By Ada.'], [expect.stringContaining('Opening'), 'It rained.'], ['One', 'She left.']],
                doubts: [['before', '', [0, 1]]],
            });
        });

        it('is the first text under a heading that repeats, in its own place', async () => {
            expect(await doubtsOf('# Jane\n\nMorning.\n\n# Mark\n\nNoon.\n\n# Jane\n\nNight.')).toEqual({
                scenes: [['Jane', 'Morning.'], ['Mark', 'Noon.'], ['Jane', 'Night.']],
                doubts: [['repeat', 'Jane', [0]]],
            });
        });

        it('takes a contents list for one thing', async () => {
            const list = ['The arrival', 'The ball', 'The letter'].map((line, i) => `CHAPTER ${i + 1}\n${line}`).join('\n');
            const book = ['She came.', 'They danced.', 'He wrote.'].map((line, i) => `CHAPTER ${i + 1}\n\n${line}`).join('\n\n');
            const { doubts, scenes } = await doubtsOf(`${list}\n${book}`, 'Book.txt');
            expect(doubts).toEqual([['contents', '', [0, 1, 2]]]);
            expect(scenes).toHaveLength(6);
        });

        it('is a Markdown file’s properties, whose # is no heading', async () => {
            expect(await doubtsOf('---\n# notes to self\nMood: calm\n---\n\n# One\n\nShe left.')).toEqual({
                scenes: [['Properties', '# notes to self\nMood: calm'], ['One', 'She left.']],
                doubts: [['properties', '', [0]]],
            });
            expect((await doubtsOf('---\n---\nShe left.')).scenes).toEqual([[null, 'She left.']]);
            // Lines between two rules in a text file, or that are no properties, are the author's words.
            expect((await doubtsOf('---\nMood: calm\n---\n# One\n\nShe left.', 'Book.txt')).doubts).toEqual([['before', '', expect.anything()]]);
            expect(JSON.stringify((await doubtsOf('---\nMood: calm: or not\n---\n# One\n\nShe left.')).scenes)).toContain('Mood: calm: or not');
        });

        it('starts in the book when it reads as prose', async () => {
            const startsOut = async (content: string): Promise<boolean[]> => (await scenesOf({ 'Book.md': content })).doubts.map(doubt => doubt.startsOut);
            expect(await startsOut('---\nMood: calm\ntags: [a, b]\n---\n# One\n\nShe left.')).toEqual([true]);
            expect(await startsOut('---\nMara: "Go."\n---\n# One\n\nShe left.')).toEqual([false]);
            const chapters = ['Jane', 'Mark', 'Rose'].map(name => `# ${name}\n\n`);
            expect(await startsOut([...chapters.map(line => `${line}Rain fell.`), ...chapters.map(line => `${line}Sun shone.`)].join('\n\n'))).toEqual([false, false, false]);
            expect(await startsOut([...chapters.map((line, i) => `${line}${i + 4}`), ...chapters.map(line => `${line}Sun shone.`)].join('\n\n'))).toEqual([true]);
        });

        it('is never properties alone', async () => {
            expect((await reasonFor({ 'Book.md': '---\nMood: calm\n---\n' })).message).toContain('No manuscript text');
        });
    });

    it('reads one Word file', async () => {
        const paragraph = (text: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
        const docx = zipSync({
            'word/document.xml': strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraph('Chapter One', 'Heading1')}${paragraph('It begins.')}${paragraph('Chapter Two', 'Heading1')}${paragraph('It ends.')}</w:body></w:document>`),
        });
        const read = await scenesOf({ 'My Book.docx': docx as Uint8Array<ArrayBuffer> }); // SAFE: fflate returns a plain ArrayBuffer view
        expect(read.titles).toEqual(['Chapter One', 'Chapter Two']);
        expect(read.fromScrivener).toBe(false);
        expect(titleFromSource('My Book.docx')).toBe('My Book');
    });

    it('starts a new scene at a line of asterisks', async () => {
        const read = await scenesOf({ 'Book.txt': 'Chapter One\n\nShe left.\n\n***\n\nHe stayed.\n\nChapter Two\n\nShe came back.' });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.rawText])).toEqual([
            ['Chapter One — Scene 1', 'She left.'], ['Chapter One — Scene 2', 'He stayed.'], ['Chapter Two', 'She came back.'],
        ]);
        expect((await scenesOf({ 'Notes/1 One.md': 'a\n\n***\n\nb', 'Notes/2 Two.md': 'c' })).titles).toEqual(['One — Scene 1', 'One — Scene 2', 'Two']);
    });

    it('takes the outline of the export, never one from a snapshot or from beside it', async () => {
        const outline = (synopsis: string, titles = ['One', 'Two']) => ['Title,Synopsis', ...titles.map(title => `${title},${synopsis}`)].join('\n');
        const files = { 'Draft/1 One.txt': 'a', 'Draft/2 Two.txt': 'b', 'Draft/One Snapshots/Outline.csv': outline('Snapshot') };
        const synopses = async (csvs: Record<string, string>) => flattenScenes((await scenesOf({ ...files, ...csvs })).model).map(scene => scene.knownSynopsis);
        expect(await synopses({ 'Draft/A list.csv': outline('Unrelated'), 'Draft/Outline.csv': outline('New'), 'Draft old.csv': outline('Old') })).toEqual(['New', 'New']);
        expect(await synopses({ 'Outline.csv': outline('New') })).toEqual(['New', 'New']);
        expect(await synopses({ 'Draft/A list.csv': outline('Unrelated'), 'Outline.csv': outline('New') })).toEqual(['New', 'New']);
        expect(await synopses({ 'Outline.csv': outline('New'), 'Draft/TOC.md': '- One', 'Draft/3 Placeholder.txt': ' \n' })).toEqual(['New', 'New']);
        expect(await synopses({ 'Outline.csv': outline('Another book', ['One', 'Three']) })).toEqual([null, null]);
        expect(await synopses({ 'Draft/Export.csv': outline('New'), 'Previous.csv': outline('Old') })).toEqual(['New', 'New']);
        expect(await synopses({ 'Draft/Outline.csv': outline('New'), 'Draft/Research/Draft outline.csv': outline('Old') })).toEqual(['New', 'New']);
    });

    it('reads loose scenes with the outline dropped beside them, and leaves their snapshots out', async () => {
        const read = await scenesOf({ 'One Snapshots/1 Old.txt': 'x', '1 One.txt': 'a', '2 Two.txt': 'b', 'Outline.csv': 'Title,Synopsis\nOne,First\nTwo,Second' });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.knownSynopsis])).toEqual([['One', 'First'], ['Two', 'Second']]);
    });

    it('reads folders dropped together as one book, in their order', async () => {
        const read = await scenesOf({ 'ACT 2/1 Three.txt': 'c', 'ACT 1/1 One.txt': 'a', 'ACT 1/2 Two.txt': 'b', 'Outline.csv': 'Title,Synopsis\nOne,First\nTwo,Second\nThree,Third' });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.sourceAct, scene.knownSynopsis])).toEqual([['One', 1, 'First'], ['Two', 1, 'Second'], ['Three', 2, 'Third']]);
        expect((await scenesOf({ '2 Autumn/1 Three.md': 'c', '1 Spring/1 One.md': 'a' })).titles).toEqual(['One', 'Three']);
    });

    it('asks about an outline that misses a new scene, and keeps the synopses that match', async () => {
        const files = { 'Draft/1 One.txt': 'a', 'Draft/2 Two.txt': 'b', 'Draft/3 New.txt': 'c', 'Draft.csv': 'Title,Synopsis\nOne,First\nTwo,Second' };
        expect((await readManuscript(drop(files))).kind).toBe('problems');
        const anyway = await readManuscript(drop(files), { importAnyway: true });
        if (anyway.kind !== 'read') throw new Error(anyway.kind);
        expect(flattenScenes(anyway.model).map(scene => scene.knownSynopsis)).toEqual(['First', 'Second', null]);
    });

    it('keeps both halves of a split note in the act its folder names', async () => {
        const read = await scenesOf({ 'Book/ACT 1/1 One.md': 'a', 'Book/ACT 2/2 Two.md': 'b\n\n***\n\nc', 'Book/ACT 3/3 Three.md': 'd' });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.sourceAct])).toEqual([['One', 1], ['Two — Scene 1', 2], ['Two — Scene 2', 2], ['Three', 3]]);
    });

    it('keeps a note that has properties and no text yet', async () => {
        const read = await scenesOf({ 'Notes/1 One.md': '---\nSynopsis: To write\nMood: calm\n---\n', 'Notes/Part Two/2 Two.md': 'b' });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.knownSynopsis, scene.knownMetadata])).toEqual([['One', 'To write', { Mood: 'calm' }], ['Two', null, {}]]);
    });

    it('reads the notes TOC.md puts in order, and names the ones in subfolders it leaves out', async () => {
        const read = await scenesOf({ 'Book/Start.md': 'a', 'Book/Finale.md': 'b', 'Book/TOC.md': '- Start\n- Finale', 'Book/Extras/Background.md': 'c' });
        expect(read.titles).toEqual(['Start', 'Finale']);
        expect(read.warnings).toEqual([expect.stringContaining('Background.md')]);
        expect((await scenesOf({ 'Book/1 One.md': 'a', 'Book/2 Two.md': 'b', 'Book/Extras/Background.md': 'c' })).titles).toEqual(['One', 'Two']);
    });

    it('reads a numbered book past an empty note, and names one that has only properties', async () => {
        const book = { 'Book/1 One.md': 'a', 'Book/Part Two/2 Two.md': 'b' };
        expect(await scenesOf({ ...book, 'Book/Untitled.md': ' \n' })).toMatchObject({ titles: ['One', 'Two'], warnings: [] });
        const read = await scenesOf({ ...book, 'Book/Ideas.md': '---\nMood: calm\n---\n' });
        expect(read.titles).toEqual(['One', 'Two']);
        expect(read.warnings).toEqual([expect.stringContaining('Ideas.md')]);
    });

    it('follows TOC.md into a subfolder, and stops when it lists a note there that can’t be placed', async () => {
        const files = { 'Book/Start.md': 'a', 'Book/Finale.md': 'b', 'Book/ACT 2/Middle.md': 'c' };
        const read = await scenesOf({ ...files, 'Book/TOC.md': '- [[Start]]\n- [[Middle]]\n- [[Finale]]' });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.sourceAct])).toEqual([['Start', undefined], ['Middle', 2], ['Finale', undefined]]);
        expect((await reasonFor({ ...files, 'Book/TOC.md': '- [[Start]]\n- [[ACT 2/Middle]]\n- [[Finale]]' })).message).toMatch(/order is not clear/);
    });

    it('stops rather than leave out numbered notes in subfolders', async () => {
        expect((await reasonFor({ 'Book/1 Opening.md': 'a', 'Book/Part A/1 One.md': 'b', 'Book/Part B/1 Two.md': 'c', 'Book/TOC.md': '- Opening' })).message).toMatch(/order is not clear/);
        expect((await reasonFor({ 'Book/1 Opening.md': 'a', 'Book/Part A/1 One.md': 'b', 'Book/Part B/1 Two.md': 'c' })).message).toMatch(/order is not clear/);
    });

    it('finds a vault folder that was replaced by a new one of the same name', async () => {
        const folder = (names: string[]): TFolder => {
            const made = Object.assign(Object.create(TFolder.prototype) as TFolder, { name: 'Draft', path: 'Draft', parent: null });
            made.children = names.map(name => Object.assign(Object.create(TFile.prototype) as TFile, { name, path: `Draft/${name}`, extension: 'txt', parent: made }));
            return made;
        };
        let now: TFolder | null = folder(['1 One.txt']);
        const app = { vault: { getAbstractFileByPath: () => now, cachedRead: () => Promise.resolve('text') } } as unknown as App; // SAFE: the loader uses these two calls alone
        const choice = vaultChoice(app, now);
        now = folder(['1 One.txt', '2 Two.txt']);
        expect((await choice.load()).files.map(file => file.path)).toEqual(['Draft/1 One.txt', 'Draft/2 Two.txt']);
        now = null;
        await expect(choice.load()).rejects.toThrow(/no longer in the vault/);
    });

    it('keeps each note’s own properties, also with notes in subfolders', async () => {
        const note = (mood: string) => `---\nSynopsis: About ${mood}\nMood: ${mood}\nTarget: 900\n---\nText`;
        const read = await scenesOf({ 'Notes/1 One.md': note('calm'), 'Notes/ACT 2/2 Two.md': note('tense') });
        expect(flattenScenes(read.model).map(scene => [scene.title, scene.knownSynopsis, scene.knownMetadata, scene.sourceAct])).toEqual([
            ['One', 'About calm', { Mood: 'calm', Target: '900' }, undefined], ['Two', 'About tense', { Mood: 'tense', Target: '900' }, 2],
        ]);
        expect(read.model.customFields).toEqual(['Mood', 'Target']);
        expect(read.fromScrivener).toBe(false);
    });

    it('names the notes whose properties can’t be read, and keeps their text', async () => {
        const read = await scenesOf({ 'Notes/1 One.md': '---\nMood: calm: or not\n---\nShe left.', 'Notes/2 Two.md': '---\nMood: calm\n---\nHe stayed.', 'Notes/3 Three.md': '---\n---\nThey met.' });
        expect(flattenScenes(read.model).map(scene => scene.rawText)).toEqual(['She left.', 'He stayed.', 'They met.']);
        expect(read.warnings).toEqual([expect.stringMatching(/properties.*1 One\.md\./)]);
    });

    it('names the properties it can’t bring along', async () => {
        const read = await scenesOf({ 'Notes/1 One.md': '---\nSynopsis: She goes\nMood: calm\ntags: [sea, storm]\nStatus: Draft\nPlace:\n---\nShe left.', 'Notes/2 Two.md': 'He stayed.' });
        expect(read.model.customFields).toEqual(['Mood']);
        expect(read.warnings).toEqual([expect.stringContaining('tags, Status')]);
    });

    it('names a Word file it leaves out of a folder of text files', async () => {
        const read = await scenesOf({ 'Book/Opening.docx': 'x', 'Book/1 One.txt': 'a', 'Book/2 Two.txt': 'b' });
        expect(read.warnings).toEqual([expect.stringContaining('Opening.docx')]);
    });

    it('says a Scrivener project has to be exported, and opens the steps', async () => {
        expect(await reasonFor({}, true)).toMatchObject({ message: expect.stringMatching(/Scrivener project/), showExportHelp: true });
        // A picked folder lists a project's own files; they are Scrivener's, not scenes.
        expect(await reasonFor({ 'Book.scriv/Files/Data/1/notes.txt': 'x' })).toMatchObject({ message: expect.stringMatching(/Scrivener project/) });
    });

    it.each([
        ['no text', { 'Pictures/map.png': 'x' }, /No manuscript text/],
        ['an empty text file', { 'Book.txt': '  \n' }, /No manuscript text/],
        ['a damaged Word file', { 'Book.docx': 'not a zip' }, /not a Word file/],
        ['several Word files', { 'Book/One.docx': 'x', 'Book/Two.docx': 'y' }, /several Word files/],
        ['scene notes from another vault', { 'Book/1 One.md': '---\nClass: Scene\n---\na', 'Book/2 Two.md': '---\nClass: Scene\n---\nb' }, /scene notes already/],
    ])('stops at %s with the reason', async (_what, files, reason) => {
        expect((await reasonFor(files as Record<string, string>)).message).toMatch(reason); // SAFE: each row maps paths to text
    });
});
