/* What each kind of drop becomes: a manuscript, or a plain reason and what to do. */
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { computerManuscript, readManuscript, titleFromSource } from './readManuscript';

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

describe('reading a dropped manuscript', () => {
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
