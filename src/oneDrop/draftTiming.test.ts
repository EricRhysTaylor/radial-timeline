import { draftCast, withCast } from './draftCast';
import { directory, excerpt } from '../manuscriptReview/cast';
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { OnboardingService } from '../onboarding/OnboardingService';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { parseWhenClock } from '../utils/date';
import { homeClockForFolder, readNoteTiming } from '../utils/sceneTiming';
import { normalizeBookProfile } from '../utils/books';
import { draftBook, editScene, EditHistory, startingEdits, startingMapping, type ImportEdits } from './importDraft';
import { computerManuscript, readManuscript } from './readManuscript';
import { draftMatches, draftTimings, timeEvidence } from './draftTiming';
import { planImport } from './importBook';
import { resumeTiming, saveTiming } from './timingCheckpoint';

const drop = (files: Record<string, string | Uint8Array>) =>
    computerManuscript(Object.entries(files).map(([path, content]) => ({ path,
        file: new File([typeof content === 'string' ? content : Uint8Array.from(content)], path) })));
const plugin = { settings: { ...DEFAULT_SETTINGS } } as unknown as RadialTimelinePlugin; // SAFE: these scenes have no place links
const service = new OnboardingService(plugin);

async function fixture() {
    const read = await readManuscript(drop({
        'Novel/01 Ball.txt': 'The ball lasted two hours.',
        'Novel/02 Talk.txt': 'A conversation.',
        'Novel/03 Trip.txt': 'Two mornings later they arrived.',
        'Novel/Outline.csv': 'Title,Date,Duration\nBall,1811-11-18,\nTalk,1811-11-01,1 hour\nTrip,,'
    }));
    if (read.kind !== 'read') throw new Error(read.kind);
    const model = read.model;
    const edits = startingEdits(model, { title: 'Novel', startingActs: 3, mapping: startingMapping(model, true) });
    const build = (state: ImportEdits) => draftBook(model, state, (data, options) => service.buildStructureOnlyProposals(data, options));
    return { model, edits, build };
}

describe('One Drop story time', () => {
    it('uses supplied values, exposes conflicts, and writes the one field accepted in the draft', async () => {
        const { edits, build } = await fixture();
        const history = new EditHistory(edits);
        const times = draftTimings(plugin, build(edits), 'Novel RT');
        expect(times[0].When).toBe('1811-11-18');
        expect(times[1].earlierThan).toContain('Ball');
        expect(times[1].Duration).toBe('1 hour');
        expect(times[2].when).toBeUndefined();
        history.commit(editScene(edits, 0, { Duration: { key: 'Duration', value: '2 hours' } }));
        history.undo();
        expect(build(history.current).proposals[0].frontmatter?.Duration).toBeFalsy();
        history.redo();
        const book = build(history.current);
        const plan = planImport({ ...book, title: 'Novel', folder: 'Novel RT' }, plugin.settings, 'test');
        expect(plan.notes[0].content).toContain('1811-11-18');
        expect(plan.notes[0].content).toContain('Duration: 2 hours');
        expect(plan.notes[0].content).toContain('The ball lasted two hours.');
        expect(plan.notes[2].content).not.toContain('1811-11-18');
    });

    it('preserves the original reading convention outside newly imported books', () => {
        const values = ['03/04/1812', '1812-02-30', '1812-02-09 25:30', 'Year of the Falcon'];
        const unresolvedImportDates = Object.fromEntries(values.map((raw, i) => ['scene' + i, raw]));
        const profile = normalizeBookProfile({ id: 'book', title: 'Novel', sourceFolder: 'Novel', unresolvedImportDates });
        const home = homeClockForFolder({ books: [profile] }, 'Novel');
        values.forEach((raw, i) => {
            expect(readNoteTiming({ ID: 'scene' + i, When: raw }, [], home).when).toBeUndefined();
        });
        expect(readNoteTiming({ ID: 'scene0', When: '10/9/1811' }, [], home).when?.getDate()).toBe(9);
        expect(readNoteTiming({ ID: 'new', When: values[0] }, [], home).when?.getDate()).toBe(4);
        expect(parseWhenClock('03/04/1812')).not.toBeNull();
        expect(readNoteTiming({ When: 'April 3, 1812' }, [], home).when?.getDate()).toBe(3);
        expect(readNoteTiming({ When: '1812-04-03 22:45:20' }, [], home).when?.getSeconds()).toBe(20);
    });

    it('offers evidence without mistaking gaps or conflicting dates for answers', () => {
        expect(timeEvidence('On October 13, 1811, the ball lasted two hours.')).toMatchObject({ date: '1811-10-13', duration: '2 h' });
        expect(timeEvidence('Two mornings later she left.')).toMatchObject({ clue: 'Two mornings later', duration: undefined });
        expect(timeEvidence('In a few days she left.').clue).toBe('a few days');
        expect(timeEvidence('Three days later she arrived.').duration).toBeUndefined();
        expect(timeEvidence('1811-01-04 and 1811-01-05').date).toBeUndefined();
        expect(timeEvidence('1811-02-30').date).toBeUndefined();
    });

    it('checks identity and ordered content even when the number of words stays the same', async () => {
        const { model, edits, build } = await fixture();
        const book = build(edits);
        expect(draftMatches(model, edits, book)).toBe(true);
        book.proposals[1].body = 'A replacement.';
        expect(draftMatches(model, edits, book)).toBe(false);
        const duplicate = build(edits);
        duplicate.scenes[1].id = 0;
        expect(draftMatches(model, edits, duplicate)).toBe(false);
    });

    it('stores only timing decisions and refuses a changed key on resume', async () => {
        const { edits, build } = await fixture();
        const times = draftTimings(plugin, build(edits), 'Novel RT');
        const store = new Map<string, unknown>();
        const app = { loadLocalStorage: (key: string) => store.get(key), saveLocalStorage: (key: string, value: unknown) => store.set(key, value) } as unknown as App; // SAFE: local storage only
        const decision = editScene(edits, 0, { synopsis: 'Private', Duration: { key: 'Duration', value: '2 hours' } });
        expect(saveTiming(app, 'test', decision)).toBe(true);
        expect(JSON.stringify(store.get('test'))).not.toContain('Private');
        expect(resumeTiming(app, 'test', edits, times)?.scenes[0].Duration?.value).toBe('2 hours');
        times[0].keys.Duration = 'Other';
        expect(resumeTiming(app, 'test', edits, times)).toBeNull();
        saveTiming(app, 'test');
        expect(store.get('test')).toBeNull();
    });

    it('accounts for Word containers independently of paragraph extraction', async () => {
        const file = zipSync({
            'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>Writing.</w:t></w:r></w:p><w:ins/><w:del/><w:footnoteReference/><w:commentReference/><w:txbxContent/></w:body></w:document>'),
            'word/comments.xml': strToU8('comment'), 'word/media/image.png': new Uint8Array()
        });
        const result = await readManuscript(drop({ 'Book.docx': file }));
        if (result.kind !== 'read') throw new Error(result.kind);
        expect(result.needsConfirmation).toBe(true);
        for (const name of ['footnotes', 'comments', 'text boxes', 'tracked changes', 'images']) expect(result.warnings.join()).toContain(name);
    });

    it('asks nothing about the empty comments part that Pandoc adds to every Word file', async () => {
        const file = zipSync({
            'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>Writing.</w:t></w:r></w:p></w:body></w:document>'),
            'word/comments.xml': strToU8('<w:comments/>')
        });
        const result = await readManuscript(drop({ 'Book.docx': file }));
        if (result.kind !== 'read') throw new Error(result.kind);
        expect(result.needsConfirmation).toBe(false);
        expect(result.warnings).toEqual([]);
    });

    it('carries supplied timing from a Markdown scene folder', async () => {
        const result = await readManuscript(drop({ 'Draft/1 Start.md': '---\nWhen: April 3, 1812\nDuration: 2 hours\n---\nText.', 'Draft/2 End.md': 'More.' }));
        if (result.kind !== 'read') throw new Error(result.kind);
        expect(result.model.chapters[0].scenes[0].knownMetadata).toMatchObject({ When: 'April 3, 1812', Duration: '2 hours' });
    });

    it('holds an ambiguous date only for its imported scene and original value', async () => {
        const { edits, build } = await fixture();
        const book = build(edits);
        const first = book.proposals[0];
        first.frontmatter = { ...first.frontmatter, When: '03/04/1812' };
        const plan = planImport({ ...book, title: 'Novel', folder: 'Novel RT' }, plugin.settings, 'test');
        expect(plan.unresolvedImportDates).toEqual({ [plan.notes[0].sceneId]: '03/04/1812' });
        expect(plan.notes[0].content).toContain('03/04/1812');
    });

    it('sets aside paired notes across file types and beside one whole manuscript', async () => {
        for (const files of [
            { 'Book/1 One.txt': 'First.', 'Book/2 Two.txt': 'Last.', 'Book/1 One Notes.md': 'Working draft.' },
            { 'Book/My Novel.md': 'First.', 'Book/1 Character Notes.md': 'Working draft.' },
            { 'Book/1 One.txt': 'First.', 'Book/2 Two.txt': 'Last.', 'Book/3 Art Notes.md': 'Working draft.' },
            { 'Book/1 My Novel.md': '# One\n\nFirst.\n\n# Two\n\nLast.', 'Book/2 Notes.md': 'Working draft.' },
            { 'Book/My Novel.docx': zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>First.</w:t></w:r></w:p></w:body></w:document>') }), 'Book/1 Character Notes.md': 'Working draft.' }
        ] as Record<string, string | Uint8Array>[]) {
            const result = await readManuscript(drop(files));
            if (result.kind !== 'read') throw new Error(result.kind);
            expect(result.warnings.join()).toContain('Notes.md');
            const text = result.model.chapters.flatMap(c => c.scenes.map(s => s.rawText)).join();
            expect(text).toContain('First.');
            expect(text).not.toContain('Working draft.');
        }
    });

    it('keeps a literal replacement character visible in a book or a folder', async () => {
        for (const files of [{ 'Book.md': 'One � two.' }, { 'Draft/1 One.md': 'One � two.', 'Draft/2 Two.md': 'Last.' }] as Record<string, string>[]) {
            const result = await readManuscript(drop(files));
            if (result.kind !== 'read') throw new Error(result.kind);
            expect(result.needsConfirmation).toBe(true);
            expect(result.warnings.join()).toContain('�');
            expect(result.model.chapters[0].scenes[0].rawText).toContain('One � two.');
        }
    });

    it('names an excluded notes file in a mixed export and reports an unreadable file', async () => {
        const files = { 'Book/1 First.txt': 'Hello.', 'Book/2 Field Notes.md': 'My notes.', 'Book/3 Last.txt': 'Goodbye.' };
        const result = await readManuscript(drop(files));
        if (result.kind !== 'read') throw new Error(result.kind);
        expect(result.warnings.join()).toContain('2 Field Notes.md');
        expect(result.model.chapters.flatMap(c => c.scenes.map(s => s.rawText))).toEqual(['Hello.', 'Goodbye.']);
        expect(await readManuscript(drop({ ...files, 'Book/4 Broken.txt': 'a\0b' }))).toMatchObject({ kind: 'stopped', omit: 'Book/4 Broken.txt' });
    });
});

describe('Named aliases in the import draft', () => {
    it('keeps selections on the source scene, excludes other mentions and restores only approved links', async () => {
        const { edits, build } = await fixture();
        const history = new EditHistory(edits);
        const book = build(edits);
        const mapping = { Players: 'Character' };
        const first = draftCast(book, edits, mapping, 'Novel RT')[0];
        let storage: unknown;
        const app = { vault: { getMarkdownFiles: () => [] }, workspace: { iterateAllLeaves: () => {} },
            metadataCache: { getFirstLinkpathDest: () => null },
            saveLocalStorage: (_: string, value: unknown) => { storage = value; }, loadLocalStorage: () => storage
        } as unknown as App; // SAFE: local draft fixture
        const proof = directory(app, mapping).proof('Lizzy', 'Elizabeth Bennet', first.field!, first.path)!;
        const cast = [{ name: 'Lizzy', target: 'Elizabeth Bennet', proof, mode: 'alias' as const }];
        const setting = draftCast(book, edits, mapping, 'Novel RT', 'Place')[0];
        expect(setting.field).not.toBeNull();
        const placeProof = directory(app, mapping, 'Place').proof('estate', 'Netherfield', setting.field!, setting.path)!;
        expect(placeProof).toBeTruthy();
        const places = [{ name: 'estate', target: 'Netherfield', place: true as const, proof: placeProof, mode: 'alias' as const }];
        history.commit(editScene(edits, 0, { cast, places }));
        history.undo();
        expect(history.current.scenes[0]).toBeUndefined();
        history.redo();
        saveTiming(app, 'fixture', history.current);
        expect(JSON.stringify(storage)).not.toContain('lasted two hours');
        const resumed = resumeTiming(app, 'fixture', edits, draftTimings(plugin, book, 'Novel RT'))!;
        expect(resumed.scenes[0].cast).toEqual(cast);
        const proposals = withCast(app, book, resumed, mapping, 'Novel RT')!;
        expect(proposals[0].frontmatter?.Place).toEqual(['[[Netherfield|estate]]']);
        expect(proposals[0].frontmatter?.Players).toEqual(['[[Elizabeth Bennet|Lizzy]]']);
        expect(proposals[0].frontmatter?.Character).toBeUndefined();
        expect(proposals[1]).toBe(book.proposals[1]);
        expect(withCast(app, book, resumed, undefined, 'Novel RT')).toBeNull();
        const plan = planImport({ ...book, proposals, title: 'Novel', folder: 'Novel RT' },
            { ...plugin.settings, enableCustomMetadataMapping: true, frontmatterMappings: mapping }, 'test');
        expect(plan.notes[0].content).toContain('[[Netherfield|estate]]');
        expect(plan.notes[0].content).toContain('[[Elizabeth Bennet|Lizzy]]');
        expect(plan.notes[0].content).not.toContain('Character:');
        expect(plan.notes[1].content).not.toContain('Lizzy');
        expect(plan.notes[0].content).toContain('The ball lasted two hours.');
    });

    it('recognizes whole mentions, never assigning a sister from a title or dialogue', () => {
        expect(excerpt('“We ought to tell Lizzy,” Jane said.', 'Lizzy')).toContain('Lizzy');
        expect(excerpt('Miss Bennet', 'Elizabeth Bennet')).toBeUndefined();
        expect(excerpt('Lizzyann', 'Lizzy')).toBeUndefined();
        expect(excerpt('Ask Mrs. Darcy.', 'Mrs. Darcy')).toContain('Darcy');
    });
});
