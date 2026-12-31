/* The import writes a whole book into a new folder, and one that stops anywhere can be finished or undone. */
import { describe, expect, it } from 'vitest';
import { sceneIdOnDisk } from '../onboarding/newBookVault';
import { OnboardingService, type SceneProposal } from '../onboarding/OnboardingService';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { draftBook, startingEdits } from './importDraft';
import { actsProblem, countWritten, finishImport, importBook, obsidianImportDeps, planImport, undoImport, unfinishedImport, type ImportDeps, type PlannedImport } from './importBook';
import { computerManuscript, readManuscript } from './readManuscript';

const FOLDER = 'Salt RT';
const proposal = (title: string, body: string, sourceRef = title): SceneProposal => ({
    sourceRef, title, body, flags: [], characters: [], places: [],
    frontmatter: { Class: 'Scene', Act: 1, Synopsis: '', Subplot: ['Main Plot'], Status: 'Complete', 'Publish Stage': 'Zero' },
});
const plan = (proposals = [proposal('Dawn', 'She left.'), proposal('Noon', 'He stayed.'), proposal('Dusk', 'They met.')]): PlannedImport =>
    planImport({ title: 'Salt', folder: FOLDER, actCount: 3, proposals }, DEFAULT_SETTINGS);
const bodyOf = (note: string): string => note.replace(/^---\n[\s\S]*?\n---\n\n/, '').replace(/\n$/, '');

/** A vault in memory. `stopAt` makes the call with that number fail, as a full disk or a closed app would. */
function world(files: Record<string, string> = {}) {
    const disk = new Map(Object.entries(files));
    const folders = new Set(Object.keys(files).map(path => path.slice(0, path.lastIndexOf('/'))));
    const state = { saved: null as string | null, books: [] as string[], overlap: null as string | null, held: false, trash: [] as string[], calls: 0, stopAt: 0, cut: false, shownActs: 3, registered: [] as string[] };
    const step = (): void => { state.calls++; if (state.calls === state.stopAt) throw new Error('disk full'); };
    const inside = (folder: string) => [...disk.keys()].filter(path => path.startsWith(`${folder}/`));
    const taken = (path: string): boolean => [...disk.keys(), ...folders].some(other => other.toLowerCase() === path.toLowerCase());
    const deps: ImportDeps = {
        vault: {
            exists: async path => taken(path),
            isEmptyFolder: async path => folders.has(path) && inside(path).length === 0,
            createFolder: async path => { step(); if (taken(path)) throw new Error('Folder already exists.'); folders.add(path); },
            create: async (path, content) => {
                if (taken(path)) throw new Error('File already exists.');
                try { step(); } catch (error) { if (state.cut) disk.set(path, content.slice(0, 40)); throw error; }
                disk.set(path, content);
            },
            read: async path => { const text = disk.get(path); if (text === undefined) throw new Error('gone'); return text; },
            notesIn: async folder => inside(folder).filter(path => path.endsWith('.md')),
            trashNote: async path => { step(); disk.delete(path); state.trash.push(path); },
            trashEmptyFolder: async path => { if (inside(path).length === 0) folders.delete(path); },
        },
        saved: {
            read: async () => state.saved,
            write: async text => { step(); state.saved = text; },
            remove: async () => { state.saved = null; },
        },
        overlap: folder => state.overlap ?? (state.books.includes(folder) ? folder : null),
        registered: async bookId => state.registered.includes(bookId),
        register: async book => { step(); state.books.push(book.folder); state.registered.push(book.bookId); },
        shownActs: () => state.shownActs,
        settingsHeld: () => state.held,
    };
    return { deps, disk, folders, state };
}

describe('planning the notes', () => {
    it('gives every scene its own note and ID, also when titles, or IDs from the source, repeat', () => {
        const twins = [proposal('Chapter One', 'First.', 'a#1'), proposal('Chapter One', 'Second.', 'a#2'), proposal('', 'Third.', 'a#3')];
        for (const twin of twins) twin.frontmatter = { ...twin.frontmatter, ID: 'zettel-7' };
        const { notes } = plan(twins);
        expect(notes.map(note => note.fileName)).toEqual(['01 Chapter One.md', '02 Chapter One.md', '03 Scene.md']);
        expect(notes.map(note => bodyOf(note.content))).toEqual(['First.', 'Second.', 'Third.']);
        expect(new Set(notes.map(note => note.sceneId)).size).toBe(3);
        expect(notes[0].sceneId).toMatch(/^scn_/);
        expect(notes[0].content).toContain('Source ID: zettel-7');
    });

    it('makes a note of a scene whose properties share a name, and loses none of them', () => {
        const scene = proposal('Dawn', 'She left.');
        const both = { ...scene, frontmatter: { ...scene.frontmatter, Context: 'the harbor', ID: 'draft-7', 'source id': 'archive-42' } };
        const [note] = plan([both]).notes;
        for (const text of ['Context: the harbor', 'source id: archive-42', 'Source ID 2: draft-7', 'She left.']) expect(note.content).toContain(text);
    });

    it('cuts a title too long for a file name, and pads the numbers of a long book', () => {
        const { notes } = plan(Array.from({ length: 100 }, (_, index) => proposal(index ? `Day ${index}` : 'Long '.repeat(90), 'Text.')));
        expect(notes[0].fileName.length).toBeLessThan(140);
        expect(notes[0].fileName).toMatch(/^001 Long/);
        expect(notes[99].fileName).toBe('100 Day 99.md');
    });
});

it('says when a book has more acts than the timeline shows, so none fold into the last', () => {
    expect(actsProblem({ ...DEFAULT_SETTINGS, actCount: 5 }, 5)).toBeNull();
    expect(actsProblem(DEFAULT_SETTINGS, 5)).toMatch(/5 acts.*shows 3/);
});

describe('importing a book', () => {
    it('writes every note, adds the book last, and keeps no saved import', async () => {
        const { deps, disk, state } = world();
        const book = plan();
        const progress: string[] = [];
        expect(await importBook(deps, book, (written, total) => progress.push(`${written}/${total}`))).toMatchObject({ kind: 'done' });
        expect([...disk]).toEqual(book.notes.map(note => [`${FOLDER}/${note.fileName}`, note.content]));
        expect(progress).toEqual(['0/3', '1/3', '2/3', '3/3']);
        expect(state).toMatchObject({ books: [FOLDER], saved: null });
    });

    it.each([
        ['a folder that exists, in other letters', { 'salt rt/Mine.md': 'mine' }, {}, /already exists/],
        ['a folder inside another book', {}, { overlap: 'Collected' }, /Collected/],
        ['a vault that can’t save settings', {}, { held: true }, /settings file/],
    ])('refuses %s, and touches nothing', async (_what, files, change, reason) => {
        const { deps, disk, state } = world(files as Record<string, string>); // SAFE: each row maps paths to text
        Object.assign(state, change);
        const before = [...disk];
        const outcome = await importBook(deps, plan());
        expect(outcome).toMatchObject({ kind: 'refused', message: expect.stringMatching(reason) });
        expect([...disk]).toEqual(before);
        expect(state).toMatchObject({ books: [], saved: null });
    });

    it('makes nothing when the book can’t be saved first, or the folder can’t be made', async () => {
        for (const stopAt of [1, 2]) {
            const { deps, disk, folders, state } = world();
            state.stopAt = stopAt;
            expect((await importBook(deps, plan())).kind).toBe('refused');
            expect([disk.size, folders.size, state.saved, state.books.length]).toEqual([0, 0, null, 0]);
        }
    });

    // Call 1 saves the book, 2 makes the folder, 3 to 5 write the notes, 6 adds the book.
    it.each([3, 4, 5, 6])('finishes, or undoes, an import that stopped at step %i', async stopAt => {
        const book = plan();
        const whole = book.notes.map(note => [`${FOLDER}/${note.fileName}`, note.content]);
        const stoppedWorld = async () => {
            const made = world({ 'Notes/Mine.md': 'mine' });
            made.state.stopAt = stopAt;
            expect(await importBook(made.deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('disk full') });
            expect(made.state.books).toEqual([]);
            return made;
        };

        const finished = await stoppedWorld();
        const saved = await unfinishedImport(finished.deps);
        if (!saved) throw new Error('nothing to finish');
        expect(await countWritten(finished.deps, saved)).toBe(stopAt - 3);
        expect((await finishImport(finished.deps, saved)).kind).toBe('done');
        expect([...finished.disk].filter(([path]) => path.startsWith(FOLDER)).sort()).toEqual(whole);
        expect(finished.state).toMatchObject({ books: [FOLDER], saved: null });

        const undone = await stoppedWorld();
        expect(await undoImport(undone.deps, book)).toEqual({ kept: [] });
        expect([...undone.disk]).toEqual([['Notes/Mine.md', 'mine']]);
        expect(undone.folders.has(FOLDER)).toBe(false);
        expect(undone.state).toMatchObject({ books: [], saved: null });
    });

    it.each([3, 4, 5])('asks about a write that was cut off at step %i, and goes on once it is gone', async stopAt => {
        const book = plan();
        const { deps, disk, state } = world();
        Object.assign(state, { stopAt, cut: true });
        await importBook(deps, book);
        const path = `${FOLDER}/${book.notes[stopAt - 3].fileName}`;
        const cutOff = disk.get(path);
        expect((await finishImport(deps, book)).kind).toBe('stopped');
        expect(disk.get(path)).toBe(cutOff);
        disk.delete(path);
        expect((await finishImport(deps, book)).kind).toBe('done');
        expect([...disk.values()].sort()).toEqual(book.notes.map(note => note.content).sort());
    });

    it('keeps what the author did to the notes meanwhile, whether the import is finished or undone', async () => {
        const book = plan();
        const [dawn, noon] = book.notes;
        const meanwhile = async () => {
            const made = world();
            made.state.stopAt = 5;
            await importBook(made.deps, book);
            // One note edited, one renamed, and a note of the author's own beside them.
            made.disk.set(`${FOLDER}/${dawn.fileName}`, `${dawn.content}She came back.\n`);
            made.disk.delete(`${FOLDER}/${noon.fileName}`);
            made.disk.set(`${FOLDER}/02 Midday.md`, noon.content);
            made.disk.set(`${FOLDER}/Ideas.md`, 'mine');
            return made;
        };
        const finished = await meanwhile();
        expect((await finishImport(finished.deps, book)).kind).toBe('done');
        expect([...finished.disk.keys()].sort()).toEqual([`${FOLDER}/01 Dawn.md`, `${FOLDER}/02 Midday.md`, `${FOLDER}/03 Dusk.md`, `${FOLDER}/Ideas.md`]);
        expect(finished.disk.get(`${FOLDER}/01 Dawn.md`)).toContain('She came back.');

        const undone = await meanwhile();
        expect(await undoImport(undone.deps, book)).toEqual({ kept: [`${FOLDER}/01 Dawn.md`] });
        expect([...undone.disk.keys()].sort()).toEqual([`${FOLDER}/01 Dawn.md`, `${FOLDER}/Ideas.md`]);
    });

    const stoppedAfter = async (notes: number) => {
        const book = plan();
        const made = world();
        made.state.stopAt = 3 + notes;
        await importBook(made.deps, book);
        return { ...made, book, paths: book.notes.map(note => `${FOLDER}/${note.fileName}`) };
    };

    it('leaves a scene that holds only its start as it is, and names it', async () => {
        for (const at of [0, 1]) {
            const finished = await stoppedAfter(2);
            const text = finished.book.notes[at].content.slice(0, -8);
            finished.disk.set(finished.paths[at], text);
            expect(await finishImport(finished.deps, finished.book)).toMatchObject({ kind: 'done', shorter: [finished.paths[at]] });
            expect(finished.disk.get(finished.paths[at])).toBe(text);
            expect(finished.state.trash).toEqual([]);

            const undone = await stoppedAfter(2);
            undone.disk.set(undone.paths[at], text);
            expect(await undoImport(undone.deps, undone.book)).toEqual({ kept: [undone.paths[at]] });
            expect([...undone.disk]).toEqual([[undone.paths[at], text]]);
        }
    });

    it('stops at an empty file, or the start of one, where a note belongs, and leaves it there', async () => {
        for (const text of ['', '---\n']) {
            const { deps, disk, state, book, paths } = await stoppedAfter(2);
            disk.set(paths[2], text);
            expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('03 Dusk') });
            expect(disk.get(paths[2])).toBe(text);
            expect(state.saved).not.toBeNull();
            expect(await undoImport(deps, book)).toEqual({ kept: [paths[2]] });
            expect([...disk]).toEqual([[paths[2], text]]);
        }
    });

    it('keeps a file that arrives just as its note is written', async () => {
        const { deps, disk, book, paths } = await stoppedAfter(2);
        deps.vault.create = async path => { disk.set(path, ''); throw new Error('File already exists.'); };
        expect((await finishImport(deps, book)).kind).toBe('stopped');
        expect(disk.get(paths[2])).toBe('');
    });

    it('asks which of two copies to keep before it finishes, and undoes neither', async () => {
        const { deps, disk, state, book, paths } = await stoppedAfter(2);
        const copy = `${FOLDER}/01 Dawn copy.md`;
        disk.set(copy, book.notes[0].content);
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('01 Dawn copy') });
        expect([disk.size, state.books.length]).toEqual([3, 0]);
        expect((await undoImport(deps, book)).kept.sort()).toEqual([copy, paths[0]].sort());
    });

    it('keeps a note that changes while the undo runs', async () => {
        const { deps, disk, book, paths } = await stoppedAfter(2);
        const { trashNote } = deps.vault;
        deps.vault.trashNote = async path => { await trashNote(path); disk.set(paths[1], 'edited just now'); };
        expect(await undoImport(deps, book)).toEqual({ kept: [paths[1]] });
        expect([...disk]).toEqual([[paths[1], 'edited just now']]);
    });

    it('undoes nothing once the folder is a book', async () => {
        const { deps, disk, state, book } = await stoppedAfter(2);
        state.books = [FOLDER];
        await expect(undoImport(deps, book)).rejects.toThrow(FOLDER);
        state.books = [];
        state.registered = [book.bookId];
        await expect(undoImport(deps, book)).rejects.toThrow();
        expect(disk.size).toBe(2);
    });

    it('is not over because somebody else’s book has its folder', async () => {
        const { deps, disk, state, book } = await stoppedAfter(2);
        state.books = [FOLDER];
        expect(await unfinishedImport(deps)).toEqual(book);
        expect((await finishImport(deps, book)).kind).toBe('stopped');
        expect(disk.size).toBe(2);
    });

    it('checks the number of acts again before it goes on', async () => {
        const { deps, disk, state, book } = await stoppedAfter(2);
        state.shownActs = 2;
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('Raise Act count') });
        expect((await importBook(world().deps, { ...book, actCount: 5 }))).toMatchObject({ kind: 'refused', message: expect.stringContaining('5 acts') });
        expect(disk.size).toBe(2);
    });

    it('leaves the saved import of another computer that took over', async () => {
        const { deps, state, book } = await stoppedAfter(2);
        const { create } = deps.vault;
        deps.vault.create = async (path, content) => { await create(path, content); state.saved = 'another'; };
        expect((await finishImport(deps, book)).kind).toBe('refused');
        expect(state).toMatchObject({ saved: 'another', books: [] });
    });

    it('writes nothing more into a folder that became part of another book', async () => {
        const { deps, disk, state } = world();
        const book = plan();
        state.stopAt = 5;
        await importBook(deps, book);
        state.overlap = 'Collected';
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('Collected') });
        expect(disk.size).toBe(2);
    });

    it('never takes the folder of a book whose folder is missing', async () => {
        const { deps, disk, state } = world();
        state.books = [FOLDER];
        expect((await importBook(deps, plan())).kind).toBe('refused');
        expect([disk.size, state.saved]).toEqual([0, null]);
    });

    it('leaves another saved import alone', async () => {
        const { deps, state } = world();
        state.stopAt = 5;
        await importBook(deps, plan());
        const { saved } = state;
        const other = { ...plan(), title: 'Other', folder: 'Other RT' };
        const { read } = deps.saved;
        deps.saved.read = async () => { throw new Error('disk busy'); };
        expect((await importBook(deps, other)).kind).toBe('refused');
        deps.saved.read = read;
        expect((await finishImport(deps, other)).kind).toBe('refused');
        await expect(undoImport(deps, other)).rejects.toThrow();
        expect(state.saved).toBe(saved);
    });

    it('goes by the settings file on whether the book is in', async () => {
        const book = plan();
        const attempt = async (saves: boolean[]) => {
            let file = { books: [] as unknown[] };
            const settings = { ...DEFAULT_SETTINGS, books: [] as unknown[], activeBookId: 'before' };
            const save = async (): Promise<void> => { if (!saves.shift()) throw new Error('disk full'); file = structuredClone({ books: settings.books }); };
            const plugin = { settings, app: { vault: {} }, pluginFolder: () => 'plugins/rt', loadData: async () => file, persistBookSettings: save, setActiveBookId: save } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
            const deps = obsidianImportDeps(plugin);
            const result = await deps.register(book).then(() => 'in', (error: Error) => error.message);
            return [result, settings.books.length, settings.activeBookId, await deps.registered(book.bookId)];
        };
        expect(await attempt([false])).toEqual(['disk full', 0, 'before', false]);
        // The book is saved. Showing it on the timeline is what failed.
        expect(await attempt([true, false])).toEqual(['in', 1, 'before', true]);
        expect(await attempt([true, true])).toEqual(['in', 1, 'before', true]);
    });

    it('does not take a save that was put off for a save', async () => {
        const settings = { ...DEFAULT_SETTINGS, books: [] as unknown[] };
        const plugin = { settings, app: { vault: {} }, pluginFolder: () => 'plugins/rt', loadData: async () => ({ books: [] }), persistBookSettings: async () => {}, setActiveBookId: async () => {} } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
        await expect(obsidianImportDeps(plugin).register(plan())).rejects.toThrow('could not be saved');
        expect(settings.books).toEqual([]);
    });

    it('never replaces a note in the way, or goes on in a folder that is now the author’s own', async () => {
        const book = plan();
        const { deps, disk, state } = world();
        state.stopAt = 4;
        await importBook(deps, book);
        disk.set(`${FOLDER}/02 Noon.md`, 'mine');
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('02 Noon.md') });
        expect(disk.get(`${FOLDER}/02 Noon.md`)).toBe('mine');
        disk.delete(`${FOLDER}/01 Dawn.md`);
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining(FOLDER) });
        await undoImport(deps, book);
        expect([...disk]).toEqual([[`${FOLDER}/02 Noon.md`, 'mine']]);
    });

    it('starts no second import over an unfinished one, and forgets one whose book is already in', async () => {
        const { deps, state } = world();
        state.stopAt = 5;
        await importBook(deps, plan());
        const saved = state.saved;
        expect(await importBook(deps, { ...plan(), title: 'Other', folder: 'Other RT' })).toMatchObject({ kind: 'stopped', plan: { title: 'Salt' } });
        expect(state.saved).toBe(saved);
        const book = await unfinishedImport(deps);
        if (!book) throw new Error('nothing to finish');
        await finishImport(deps, book);
        state.saved = saved;
        expect(await unfinishedImport(deps)).toBeNull();
        expect(state.saved).toBeNull();
        state.saved = '{"schemaVersion":1,"title":"Cut o';
        expect(await unfinishedImport(deps)).toBeNull();
    });
});

describe('from the files to the notes', () => {
    const service = new OnboardingService({ settings: { ...DEFAULT_SETTINGS } } as unknown as RadialTimelinePlugin); // SAFE: structure-only proposals read the settings alone

    it.each([
        ['a text file with repeated headings', { 'Book.txt': 'It began.\n\nChapter One\n\nShe left.\n\n***\n\nHe *stayed*.\n\n\n  Indented.\n\nChapter Two\n\nShe came back.' }, 'It began. She left. He *stayed*. Indented. She came back.'],
        ['a text file whose headings come round again', { 'Book.txt': 'Chapter One\n\nThe arrival.\n\nChapter Two\n\nThe ball.\n\nChapter One\n\nShe left.\n\nChapter Two\n\nShe came back.' }, 'The arrival. The ball. She left. She came back.'],
        ['a folder of notes with IDs and rules', { 'Notes/1 One.md': '---\nID: z1\nMood: calm\n---\nFirst.\n\n***\n\nSecond: with a colon.', 'Notes/2 One.md': '---\nID: z1\n---\n- a list\n- of two' }, 'First. Second: with a colon. - a list - of two'],
        ['a Scrivener export', { 'Draft/1 Scene.txt': 'One “quoted”.\n\nTwo.', 'Draft/2 Scene.txt': 'Three\ttab.', 'Outline.csv': 'Title,Synopsis\nScene,Same\nScene,Same' }, 'One “quoted”. Two. Three tab.'],
    ])('carries every word of %s into the notes, in order', async (_what, files, text) => {
        const words = (text as string).split(/\s+/); // SAFE: each row ends with its words
        const source = computerManuscript(Object.entries(files as Record<string, string>).map(([path, content]) => ({ path, file: new File([content], path.slice(path.lastIndexOf('/') + 1)) }))); // SAFE: each row maps paths to text
        const reading = await readManuscript(source, { importAnyway: true });
        if (reading.kind !== 'read') throw new Error(JSON.stringify(reading));
        const book = draftBook(reading.model, startingEdits(reading.model, { title: 'Book', mapping: {} }), (model, options) => service.buildStructureOnlyProposals(model, options));
        const { deps, disk } = world();
        expect((await importBook(deps, planImport({ title: 'Book', folder: FOLDER, actCount: book.actCount, proposals: book.proposals }, DEFAULT_SETTINGS))).kind).toBe('done');
        const notes = [...disk.values()];
        expect(notes.map(bodyOf)).toEqual(flattenScenes(reading.model).map(scene => scene.rawText));
        // The files' own words, not the reader's: headings, scene breaks and properties aside.
        const written = notes.map(bodyOf).join(' ').split(/\s+/).filter(Boolean);
        expect(written).toEqual(words);
        expect(new Set(notes.map(sceneIdOnDisk)).size).toBe(notes.length);
    });
});
