/* The import writes a whole book into a new folder, and one that stops anywhere can be finished or undone. */
import { describe, expect, it } from 'vitest';
import { sceneIdOnDisk } from '../onboarding/newBookVault';
import { OnboardingService, type SceneProposal } from '../onboarding/OnboardingService';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getConfiguredActCount } from '../utils/acts';
import { bookSetup, changeBookSetup, syncBookSetups } from '../utils/bookSetup';
import { COLOR_THEMES } from '../utils/colorThemes';
import type { BookProfile, RadialTimelineSettings } from '../types/settings';
import { isPathInFolderScope } from '../utils/pathScope';
import { draftBook, startingEdits } from './importDraft';
import { countWritten, finishImport, importBook, obsidianImportDeps, planImport, undoImport, unfinishedImport, type ImportDeps, type ImportOutcome, type PlannedImport } from './importBook';
import { computerManuscript, readManuscript } from './readManuscript';

const FOLDER = 'Salt RT';
const proposal = (title: string, body: string, sourceRef = title): SceneProposal => ({
    sourceRef, title, body, flags: [], characters: [], places: [],
    frontmatter: { Class: 'Scene', Act: 1, Synopsis: '', Subplot: ['Main Plot'], Status: 'Complete', 'Publish Stage': 'Zero' },
});
const plan = (proposals = [proposal('Dawn', 'She left.'), proposal('Noon', 'He stayed.'), proposal('Dusk', 'They met.')]): PlannedImport =>
    planImport({ title: 'Salt', folder: FOLDER, actCount: 3, proposals }, DEFAULT_SETTINGS, 'desk');
const bodyOf = (note: string): string => note.replace(/^---\n[\s\S]*?\n---\n\n/, '').replace(/\n$/, '');

const bookOn = (sourceFolder: string, id = `book-${sourceFolder}`): BookProfile => ({ id, title: sourceFolder, sourceFolder });

/** A vault in memory. `stopAt` makes the write with that number fail, as a full disk or a closed app would. `before` runs ahead of every call that waits. */
function world(files: Record<string, string> = {}) {
    const disk = new Map(Object.entries(files));
    const folders = new Set(Object.keys(files).map(path => path.slice(0, path.lastIndexOf('/'))));
    const state = {
        saved: new Map<string, string>(), shown: [] as BookProfile[], file: [] as BookProfile[] | null, typed: new Map<string, string>(),
        held: false, closed: false, trash: [] as string[], registering: false, offline: new Set<string>(), writes: 0, stopAt: 0, cut: false, before: () => {},
    };
    const write = (): void => { state.writes++; if (state.writes === state.stopAt) throw new Error('disk full'); };
    const inside = (folder: string) => [...disk.keys()].filter(path => path.startsWith(`${folder}/`));
    const taken = (path: string): boolean => [...disk.keys(), ...folders].some(other => other.toLowerCase() === path.toLowerCase());
    const step = <Args extends unknown[], Result>(run: (...args: Args) => Result) => async (...args: Args): Promise<Result> => { state.before(); return run(...args); };
    const textAt = (path: string): string => { const text = disk.get(path); if (text === undefined) throw new Error('gone'); return text; };
    const deps: ImportDeps = {
        vault: {
            exists: step(taken),
            isEmptyFolder: step((path: string) => folders.has(path) && inside(path).length === 0),
            createFolder: step((path: string) => { write(); if (taken(path)) throw new Error('Folder already exists.'); folders.add(path); }),
            create: step((path: string, content: string) => {
                if (taken(path)) throw new Error('File already exists.');
                if (!folders.has(path.slice(0, path.lastIndexOf('/')))) throw new Error('No such folder.');
                try { write(); } catch (error) { if (state.cut) disk.set(path, content.slice(0, 40)); throw error; }
                disk.set(path, content);
            }),
            read: step(textAt),
            notesIn: step((folder: string) => inside(folder).filter(path => path.endsWith('.md'))),
            trashNote: step((path: string, content: string) => {
                if (disk.get(path) !== content || (state.typed.get(path) ?? content) !== content) return;
                write();
                disk.delete(path);
                state.trash.push(path);
            }),
            notesElsewhere: step((folder: string, ids: ReadonlySet<string>) => {
                const outside = [...disk].filter(([path]) => !isPathInFolderScope(path, folder));
                const unread = outside.map(([path]) => path).filter(path => state.offline.has(path));
                return { found: outside.filter(([path, text]) => !unread.includes(path) && ids.has(sceneIdOnDisk(text) ?? '')).map(([path]) => path), unread };
            }),
        },
        saved: {
            bookIds: step(() => [...state.saved.keys()]),
            has: step((bookId: string) => state.saved.has(bookId)),
            read: step((bookId: string) => { const text = state.saved.get(bookId); if (text === undefined) throw new Error('gone'); return text; }),
            write: step((bookId: string, text: string) => { write(); state.saved.set(bookId, text); }),
            remove: step((bookId: string) => { state.saved.delete(bookId); }),
        },
        computer: 'desk',
        books: () => state.shown,
        booksOnDisk: step(() => state.file),
        register: async book => {
            state.registering = true;
            state.before();
            write();
            state.shown = [...state.shown, bookOn(book.folder, book.bookId)];
            state.file = state.shown;
        },
        settingsHeld: () => state.held,
        isClosed: () => state.closed,
    };
    return { deps, disk, folders, state };
}
type World = ReturnType<typeof world>;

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

    it('cuts a title too long for a file name, keeps the whole of it in the text, and pads the numbers of a long book', () => {
        const { notes } = plan(Array.from({ length: 100 }, (_, index) => proposal(index ? `Day ${index}` : 'Long '.repeat(90), 'Text.')));
        expect(bodyOf(notes[0].content)).toBe(`${'Long '.repeat(90).trim()}\n\nText.`);
        expect(bodyOf(notes[1].content)).toBe('Text.');
        expect(notes[0].fileName.length).toBeLessThan(140);
        expect(notes[0].fileName).toMatch(/^001 Long/);
        expect(notes[99].fileName).toBe('100 Day 99.md');
    });
});

describe('importing a book', () => {
    it('writes every note, adds the book last, and keeps no saved import', async () => {
        const { deps, disk, state } = world();
        const book = plan();
        const progress: string[] = [];
        expect(await importBook(deps, book, (written, total) => progress.push(`${written}/${total}`))).toMatchObject({ kind: 'done' });
        expect([...disk]).toEqual(book.notes.map(note => [`${FOLDER}/${note.fileName}`, note.content]));
        expect(progress).toEqual(['0/3', '1/3', '2/3', '3/3']);
        expect(state).toMatchObject({ file: [{ id: book.bookId, sourceFolder: FOLDER }], saved: new Map() });
    });

    it.each([
        ['a folder that exists, in other letters', { 'salt rt/Mine.md': 'mine' }, {}, /already exists/],
        ['a folder inside another book', {}, { shown: [bookOn('Salt RT/Collected')] }, /Collected/],
        ['a vault that can’t save settings', {}, { held: true }, /settings file/],
    ])('refuses %s, and touches nothing', async (_what, files, change, reason) => {
        const { deps, disk, state } = world(files as Record<string, string>); // SAFE: each row maps paths to text
        Object.assign(state, change);
        const before = [...disk];
        const outcome = await importBook(deps, plan());
        expect(outcome).toMatchObject({ kind: 'refused', message: expect.stringMatching(reason) });
        expect([...disk]).toEqual(before);
        expect([state.file, state.saved.size]).toEqual([[], 0]);
    });

    it('makes nothing when the book can’t be saved first, or the folder can’t be made', async () => {
        for (const stopAt of [1, 2]) {
            const { deps, disk, folders, state } = world();
            state.stopAt = stopAt;
            expect((await importBook(deps, plan())).kind).toBe('refused');
            expect([disk.size, folders.size, state.saved.size, state.shown.length]).toEqual([0, 0, 0, 0]);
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
            expect(made.state.file).toEqual([]);
            return made;
        };

        const finished = await stoppedWorld();
        const saved = await unfinishedImport(finished.deps);
        if (!saved) throw new Error('nothing to finish');
        expect(await countWritten(finished.deps, saved)).toBe(stopAt - 3);
        // Before the first note, its folder can't be told from an empty one of the author's.
        if (stopAt === 3) {
            expect(await finishImport(finished.deps, saved)).toMatchObject({ kind: 'stopped', message: expect.stringContaining(FOLDER) });
            finished.folders.delete(FOLDER);
        }
        expect((await finishImport(finished.deps, saved)).kind).toBe('done');
        expect([...finished.disk].filter(([path]) => path.startsWith(FOLDER)).sort()).toEqual(whole);
        expect(finished.state).toMatchObject({ file: [{ id: book.bookId }], saved: new Map() });

        const undone = await stoppedWorld();
        expect(await undoImport(undone.deps, book)).toEqual({ kept: [], hasFolder: true });
        expect([...undone.disk]).toEqual([['Notes/Mine.md', 'mine']]);
        expect([undone.state.file, undone.state.saved.size]).toEqual([[], 0]);
    });

    it.each([3, 4, 5])('asks about a write that was cut off at step %i, and goes on once it is gone', async stopAt => {
        const book = plan();
        const { deps, disk, folders, state } = world();
        Object.assign(state, { stopAt, cut: true });
        await importBook(deps, book);
        const path = `${FOLDER}/${book.notes[stopAt - 3].fileName}`;
        const cutOff = disk.get(path);
        expect((await finishImport(deps, book)).kind).toBe('stopped');
        expect(disk.get(path)).toBe(cutOff);
        disk.delete(path);
        if (stopAt === 3) folders.delete(FOLDER);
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
        const asked = await finishImport(finished.deps, book);
        if (asked.kind !== 'stopped' || !asked.goAhead) throw new Error('expected a review of changed notes');
        expect((await finishImport(finished.deps, book, undefined, asked.goAhead.allowed)).kind).toBe('done');
        expect([...finished.disk.keys()].sort()).toEqual([`${FOLDER}/01 Dawn.md`, `${FOLDER}/02 Midday.md`, `${FOLDER}/03 Dusk.md`, `${FOLDER}/Ideas.md`]);
        expect(finished.disk.get(`${FOLDER}/01 Dawn.md`)).toContain('She came back.');

        const undone = await meanwhile();
        expect(await undoImport(undone.deps, book)).toEqual({ kept: [`${FOLDER}/01 Dawn.md`, `${FOLDER}/02 Midday.md`], hasFolder: true });
        expect([...undone.disk.keys()].sort()).toEqual([`${FOLDER}/01 Dawn.md`, `${FOLDER}/02 Midday.md`, `${FOLDER}/Ideas.md`]);
    });

    const elsewhere = { app: { vault: {} }, pluginFolder: () => 'plugins/rt', settingsComputer: () => 'desk', register: () => {} };

    const stoppedAfter = async (notes: number) => {
        const book = plan();
        const made = world();
        made.state.stopAt = 3 + notes;
        await importBook(made.deps, book);
        return { ...made, book, paths: book.notes.map(note => `${FOLDER}/${note.fileName}`) };
    };

    it('stops on a same-length replacement and refuses a second device at the same destination', async () => {
        const { deps, disk, paths, book } = await stoppedAfter(1);
        const replacement = book.notes[0].content.replace('She left.', 'She went.');
        disk.set(paths[0], replacement);
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', goAhead: { allowed: { short: [{ content: replacement }] } } });
        expect(await importBook({ ...deps, computer: 'second' }, { ...plan(), computer: 'second' })).toMatchObject({ kind: 'refused' });
        expect(disk.get(paths[0])).toBe(replacement);
    });

    it('asks about a scene that holds only its start, and keeps it or writes it again as the author says', async () => {
        for (const at of [0, 1]) {
            const kept = await stoppedAfter(2);
            const text = kept.book.notes[at].content.slice(0, -8);
            kept.disk.set(kept.paths[at], text);
            const asked = await finishImport(kept.deps, kept.book);
            expect(asked).toMatchObject({ kind: 'stopped', message: expect.stringContaining(kept.book.notes[at].fileName), goAhead: { allowed: { short: [{ path: kept.paths[at], content: text }] } } });
            expect([kept.state.saved.size, kept.state.shown.length, kept.disk.size]).toEqual([1, 0, 2]);
            const allowed = asked.kind === 'stopped' ? asked.goAhead?.allowed : undefined;
            // The answer is about this text. Another cut asks again.
            kept.disk.set(kept.paths[at], text.slice(0, -1));
            expect((await finishImport(kept.deps, kept.book, undefined, allowed)).kind).toBe('stopped');
            kept.disk.set(kept.paths[at], text);
            expect((await finishImport(kept.deps, kept.book, undefined, allowed)).kind).toBe('done');
            expect(kept.disk.get(kept.paths[at])).toBe(text);

            const again = await stoppedAfter(2);
            again.disk.set(again.paths[at], text);
            again.disk.delete(again.paths[at]);
            expect((await finishImport(again.deps, again.book)).kind).toBe('done');
            expect(again.disk.get(again.paths[at])).toBe(again.book.notes[at].content);

            const undone = await stoppedAfter(2);
            undone.disk.set(undone.paths[at], text);
            expect(await undoImport(undone.deps, undone.book)).toEqual({ kept: [undone.paths[at]], hasFolder: true });
            expect([...undone.disk]).toEqual([[undone.paths[at], text]]);
        }
    });

    it('stops at an empty file, or the start of one, where a note belongs, and leaves it there', async () => {
        for (const text of ['', '---\n']) {
            const { deps, disk, state, book, paths } = await stoppedAfter(2);
            disk.set(paths[2], text);
            expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('03 Dusk') });
            expect(disk.get(paths[2])).toBe(text);
            expect(state.saved.has(book.bookId)).toBe(true);
            expect(await undoImport(deps, book)).toEqual({ kept: [paths[2]], hasFolder: true });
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
        expect([disk.size, state.shown.length]).toEqual([3, 0]);
        expect((await undoImport(deps, book)).kept.sort()).toEqual([copy, paths[0]].sort());
    });

    /** Run on `made`, with `change` made just before the call that waits with number `at`. Says how much was there then. */
    const changedAt = async <Result>(made: World, at: number, change: () => void, run: () => Promise<Result>) => {
        let calls = 0;
        let then = { notes: -1, registering: false };
        made.state.before = () => { calls++; if (calls === at) { then = { notes: made.disk.size, registering: made.state.registering }; change(); } };
        const result = await run().catch((error: unknown) => error instanceof Error ? error : new Error(String(error)));
        made.state.before = () => {};
        return { result, calls, then };
    };
    const callsOf = async (run: (made: Awaited<ReturnType<typeof stoppedAfter>>) => Promise<unknown>, written = 2): Promise<number[]> => {
        const made = await stoppedAfter(written);
        const { calls } = await changedAt(made, 0, () => {}, () => run(made));
        expect(calls).toBeGreaterThan(10);
        return Array.from({ length: calls }, (_, index) => index + 1);
    };

    // What Settings, Book Manager, another tab, Sync and Obsidian itself can do meanwhile.
    it.each<[string, (state: World['state'], book: PlannedImport) => void]>([
        ['another book takes the folder', state => { state.shown = [bookOn(FOLDER)]; }],
        ['another book takes a folder inside it', state => { state.shown = [bookOn(`${FOLDER}/Part 1`)]; }],
        ['a settings file arrives with another book on the folder', state => { state.file = [bookOn(FOLDER)]; }],
        ['a settings file arrives with the book in it', (state, book) => { state.file = [bookOn(FOLDER, book.bookId)]; }],
        ['the settings file can’t be read', state => { state.file = null; }],
        ['the settings file is missing, so saves are held', state => { state.held = true; }],
        ['the saved import is gone', state => { state.saved.clear(); }],
        ['Radial Timeline is turned off', state => { state.closed = true; }],
    ])('goes no further when %s, whichever step it comes before', async (what, change) => {
        const beforeFolder = async () => { const made = await stoppedAfter(0); made.folders.delete(FOLDER); return made; };
        for (const at of await callsOf(made => { made.folders.delete(FOLDER); return finishImport(made.deps, made.book); }, 0)) {
            const made = await beforeFolder();
            const { result, then } = await changedAt(made, at, () => change(made.state, made.book), () => finishImport(made.deps, made.book));
            const where = `${what}, before call ${at}`;
            // The call under way can't be taken back. Nothing comes after it.
            expect(made.disk.size - then.notes, where).toBeLessThanOrEqual(1);
            const isDone = !(result instanceof Error) && result.kind === 'done';
            // With every note written, the saved import has done its work.
            const isWhole = what === 'the saved import is gone' && then.notes === 3;
            if (!isWhole) expect(isDone, where).toBe(then.registering);
            if (!isDone) {
                expect(made.state.registering, where).toBe(false);
                if (what !== 'the saved import is gone') expect(made.state.saved.size, where).toBe(1);
            }
        }
        for (const at of await callsOf(made => undoImport(made.deps, made.book))) {
            const made = await stoppedAfter(2);
            const { result, then } = await changedAt(made, at, () => change(made.state, made.book), () => undoImport(made.deps, made.book));
            const where = `${what}, undo, before call ${at}`;
            expect(then.notes - made.disk.size, where).toBeLessThanOrEqual(1);
            if (!(result instanceof Error)) expect(then.notes, where).toBe(0);
            else if (what !== 'the saved import is gone') expect(made.state.saved.size, where).toBe(1);
        }
    });

    // What the author, or a note arriving from another computer, can do meanwhile.
    it.each<[string, string, (made: World, paths: string[]) => void]>([
        ['a note is edited', 'mine', ({ disk }, paths) => { if (disk.has(paths[1])) disk.set(paths[1], `${disk.get(paths[1])}mine`); }],
        ['a note is shortened', '---\nid: x\n---\n', ({ disk }, paths) => { if (disk.has(paths[1])) disk.set(paths[1], '---\nid: x\n---\n'); }],
        ['a note is moved out and edited', 'mine', ({ disk }, paths) => { const text = disk.get(paths[1]); if (text && disk.delete(paths[1])) disk.set('Notes/Mine.md', `${text}mine`); }],
        ['a note of that name arrives', 'mine', ({ disk }, paths) => { if (!disk.has(paths[2])) disk.set(paths[2], 'mine'); }],
        ['a note of the author’s own is added', 'mine', ({ disk }) => { disk.set(`${FOLDER}/Ideas.md`, 'mine'); }],
    ])('keeps the author’s text when %s, whichever step it comes before', async (what, text, change) => {
        for (const run of [finishImport, undoImport]) {
            for (const at of await callsOf(made => run(made.deps, made.book))) {
                const made = await stoppedAfter(2);
                let isThere = false;
                await changedAt(made, at, () => { change(made, made.paths); isThere = [...made.disk.values()].some(note => note.endsWith(text)); }, () => run(made.deps, made.book));
                expect([...made.disk.values()].some(note => note.endsWith(text)), `${what}, ${run.name}, before call ${at}`).toBe(isThere);
            }
        }
    });

    it('keeps a note that is being typed in, whichever step of the undo it comes before', async () => {
        for (const at of await callsOf(made => undoImport(made.deps, made.book))) {
            const made = await stoppedAfter(2);
            let isThere = false;
            await changedAt(made, at, () => { isThere = made.disk.has(made.paths[1]); made.state.typed.set(made.paths[1], 'typing'); }, () => undoImport(made.deps, made.book));
            expect(made.disk.has(made.paths[1]), `before call ${at}`).toBe(isThere);
        }
    });

    it('can still be finished or undone after stopping at any step of a finish or an undo', async () => {
        for (const run of [finishImport, undoImport]) {
            for (const at of await callsOf(made => run(made.deps, made.book))) {
                for (const then of [finishImport, undoImport]) {
                    const made = await stoppedAfter(2);
                    const { result } = await changedAt(made, at, () => { throw new Error('closed'); }, () => run(made.deps, made.book));
                    const left = await unfinishedImport(made.deps);
                    if (!left) { expect(made.state.registering || result instanceof Error === false || made.disk.size === 0).toBe(true); continue; }
                    if (then === finishImport && made.disk.size === 0) made.folders.delete(FOLDER);
                    const after = await then(made.deps, left);
                    const where = `${run.name} stopped at ${at}, then ${then.name}`;
                    if (then === finishImport) expect([after, [...made.disk].sort()], where).toEqual([{ kind: 'done', plan: made.book }, made.book.notes.map(note => [`${FOLDER}/${note.fileName}`, note.content])]);
                    else expect([after, made.disk.size, made.state.saved.size], where).toEqual([{ kept: [], hasFolder: true }, 0, 0]);
                }
            }
        }
    });

    it('asks about a second short note without asking about the first again', async () => {
        const { deps, disk, book, paths } = await stoppedAfter(2);
        const shorten = (at: number) => disk.set(paths[at], book.notes[at].content.slice(0, -8));
        const shortOf = (outcome: ImportOutcome) => { if (outcome.kind !== 'stopped' || !outcome.goAhead) throw new Error('not asked'); return { ...outcome, ...outcome.goAhead }; };
        shorten(0);
        const first = shortOf(await finishImport(deps, book));
        shorten(1);
        const second = shortOf(await finishImport(deps, book, undefined, first.allowed));
        expect(second.message).toContain('02 Noon');
        expect(second.message).not.toContain('01 Dawn');
        expect((await finishImport(deps, book, undefined, second.allowed)).kind).toBe('done');
    });

    it('takes no copy that Sync made of a saved import for one', async () => {
        const { deps, folders, state, book } = await stoppedAfter(2);
        state.saved.set(`${book.bookId} 2`, state.saved.get(book.bookId) ?? '');
        expect(await unfinishedImport(deps)).toEqual(book);
        await undoImport(deps, book);
        expect(await unfinishedImport(deps)).toBeNull();
        folders.delete(FOLDER);
        expect((await importBook(deps, plan())).kind).toBe('done');
    });

    it('keeps the saved import when the folder is renamed while it runs', async () => {
        const book = plan();
        const made = world();
        const { create } = made.deps.vault;
        made.deps.vault.create = async (path, content) => {
            await create(path, content);
            made.disk.delete(path);
            made.disk.set(path.replace(FOLDER, 'Harbor'), content);
            made.folders.delete(FOLDER);
        };
        expect((await importBook(made.deps, book)).kind).toBe('stopped');
        expect(await unfinishedImport(made.deps)).toEqual(book);
        expect(await finishImport(made.deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('Harbor/01 Dawn.md') });
    });

    it('finds a note that left the folder before Obsidian has read it, past a file that can’t be read', async () => {
        const { content, sceneId } = plan().notes[0];
        const files = ['Offline.md', 'Harbor/01 Dawn.md', 'Notes/Mine.md', `${FOLDER}/01 Dawn.md`].map(path => ({ path }));
        const app = {
            vault: { getMarkdownFiles: () => files, read: async (file: { path: string }) => {
                if (file.path === 'Offline.md') throw new Error('not on this computer');
                return file.path === 'Notes/Mine.md' ? 'mine' : content;
            } },
            metadataCache: { getFileCache: () => null },
        };
        const deps = obsidianImportDeps({ ...elsewhere, app } as unknown as RadialTimelinePlugin); // SAFE: only these are read
        expect(await deps.vault.notesElsewhere(FOLDER, new Set([sceneId]))).toEqual({ found: ['Harbor/01 Dawn.md'], unread: ['Offline.md'] });
    });

    it('asks for notes that left the folder, and writes none of them twice', async () => {
        const { deps, disk, folders, state, book, paths } = await stoppedAfter(2);
        for (const path of paths.slice(0, 2)) { disk.set(path.replace(FOLDER, 'Harbor'), disk.get(path) ?? ''); disk.delete(path); }
        folders.delete(FOLDER);
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('Harbor/01 Dawn.md') });
        expect(disk.size).toBe(2);
        expect((await undoImport(deps, book)).kept).toEqual(['Harbor/01 Dawn.md', 'Harbor/02 Noon.md']);
        expect([disk.size, state.saved.size]).toEqual([2, 0]);
    });

    it('waits when a scene that is missing may be in a note that can’t be read, and writes it only when the author says so', async () => {
        const { deps, disk, state, book, paths } = await stoppedAfter(2);
        disk.set('Harbor/Dawn.md', `${disk.get(paths[0])}More.`);
        disk.delete(paths[0]);
        state.offline.add('Harbor/Dawn.md');
        const asked = await finishImport(deps, book);
        expect(asked).toMatchObject({ kind: 'stopped', message: expect.stringContaining('Harbor/Dawn.md'), goAhead: { label: 'Write the rest anyway' } });
        expect(disk.size).toBe(2);
        // Back online, it is a moved scene like any other.
        state.offline.clear();
        expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringMatching(/outside.*Harbor/) });
        state.offline.add('Harbor/Dawn.md');
        disk.set('Later.md', 'x');
        state.offline.add('Later.md');
        const allowed = asked.kind === 'stopped' ? asked.goAhead?.allowed : undefined;
        expect(await finishImport(deps, book, undefined, allowed)).toMatchObject({ kind: 'stopped', message: expect.stringContaining('Later.md') });
        disk.delete('Later.md');
        expect((await finishImport(deps, book, undefined, allowed)).kind).toBe('done');
        expect(disk.size).toBe(4);
    });

    it('does not wait for a note it can’t read when no scene is missing, or when the import is new', async () => {
        const made = await stoppedAfter(3);
        made.disk.set('Old.md', 'x');
        made.state.offline.add('Old.md');
        expect((await finishImport(made.deps, made.book)).kind).toBe('done');
        const fresh = world({ 'Notes/Old.md': 'x' });
        fresh.state.offline.add('Notes/Old.md');
        expect((await importBook(fresh.deps, plan())).kind).toBe('done');
    });

    it('leaves an import of another computer to that computer', async () => {
        const { deps, disk, state, book } = await stoppedAfter(2);
        const here: ImportDeps = { ...deps, computer: 'laptop' };
        expect(await unfinishedImport(here)).toBeNull();
        const other = { ...plan(), computer: 'laptop', title: 'Other', folder: 'Other RT' };
        expect((await importBook(here, other)).kind).toBe('done');
        expect([...state.saved.keys()]).toEqual([book.bookId]);
        expect(disk.size).toBe(5);
        expect(await unfinishedImport(deps)).toEqual(book);
    });

    it('neither writes into an empty folder that may be the author’s, nor takes it away', async () => {
        for (const stopped of [
            // The folder was never made, or was moved elsewhere, and the author made one of that name.
            async () => { const made = world(); const book = plan(); made.state.saved.set(book.bookId, JSON.stringify(book)); made.folders.add(FOLDER); return { ...made, book }; },
            async () => { const made = await stoppedAfter(2); made.disk.clear(); return made; },
        ]) {
            const { deps, disk, folders, state, book } = await stopped();
            expect(await finishImport(deps, book)).toMatchObject({ kind: 'stopped', message: expect.stringContaining(FOLDER) });
            expect([disk.size, state.file]).toEqual([0, []]);
            expect(await undoImport(deps, book)).toEqual({ kept: [], hasFolder: true });
            expect([folders.has(FOLDER), state.saved.size]).toEqual([true, 0]);
        }
    });

    it('names every note before it takes a yes for them', async () => {
        const { deps, disk, state, book, paths } = await stoppedAfter(2);
        const away = Array.from({ length: 8 }, (_, index) => `Diary/Day ${index}.md`);
        for (const path of away) disk.set(path, 'x');
        disk.set('Harbor/Dawn.md', `${disk.get(paths[0])}More.`);
        disk.delete(paths[0]);
        for (const path of [...away, 'Harbor/Dawn.md']) state.offline.add(path);
        const asked = await finishImport(deps, book);
        if (asked.kind !== 'stopped') throw new Error(asked.kind);
        for (const path of asked.goAhead!.allowed.unread) expect(asked.message).toContain(path);
        expect(asked.goAhead!.allowed.unread).toHaveLength(9);
    });

    it('names every short note before it takes a yes for them', async () => {
        const book = plan(Array.from({ length: 10 }, (_, index) => proposal(`Day ${index}`, 'She left the harbor.')));
        const { deps, disk, folders } = world();
        folders.add(FOLDER);
        for (const note of book.notes) disk.set(`${FOLDER}/${note.fileName}`, note.content.slice(0, -5));
        await deps.saved.write(book.bookId, JSON.stringify(book));
        const asked = await finishImport(deps, book);
        if (asked.kind !== 'stopped') throw new Error(asked.kind);
        expect(asked.goAhead!.allowed.short).toHaveLength(10);
        for (const { path } of asked.goAhead!.allowed.short) expect(asked.message).toContain(path.slice(FOLDER.length + 1, -3));
    });

    it('names a note in the folder that can’t be read, and goes on once it can', async () => {
        const { deps, book, paths } = await stoppedAfter(2);
        const { read } = deps.vault;
        deps.vault.read = async path => { if (path === paths[0]) throw new Error('EAGAIN'); return read(path); };
        for (const tried of [countWritten(deps, book), finishImport(deps, book), undoImport(deps, book)]) await expect(tried).rejects.toThrow(/01 Dawn\.md” can’t be read/);
        deps.vault.read = read;
        expect((await finishImport(deps, book)).kind).toBe('done');
    });

    it('says an undo failed when the saved import can’t be removed, and can try again', async () => {
        const { deps, state, book } = await stoppedAfter(2);
        const { remove } = deps.saved;
        deps.saved.remove = async () => { throw new Error('disk busy'); };
        await expect(undoImport(deps, book)).rejects.toThrow('disk busy');
        deps.saved.remove = remove;
        expect(await undoImport(deps, book)).toEqual({ kept: [], hasFolder: true });
        expect(state.saved.size).toBe(0);
    });

    it('never takes the folder of a book whose folder is missing', async () => {
        const { deps, disk, state } = world();
        state.shown = [bookOn(FOLDER)];
        expect((await importBook(deps, plan())).kind).toBe('refused');
        expect([disk.size, state.saved.size]).toEqual([0, 0]);
    });

    it('goes by the settings file on whether the book is in', async () => {
        const book = plan();
        const attempt = async (saves: boolean[]) => {
            let file = { books: [] as unknown[] };
            const settings = { ...DEFAULT_SETTINGS, books: [] as unknown[], activeBookId: 'before' };
            const save = async (): Promise<void> => { if (!saves.shift()) throw new Error('disk full'); file = structuredClone({ books: settings.books }); };
            const plugin = { settings, ...elsewhere, readPersistedSettings: async () => ({ kind: 'loaded', data: file }), persistBookSettings: save, showNewBook: save } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
            const deps = obsidianImportDeps(plugin);
            const result = await deps.register(book).then(() => 'in', (error: Error) => error.message);
            return [result, settings.books.length, settings.activeBookId, (await deps.booksOnDisk())?.length];
        };
        expect(await attempt([false])).toEqual(['disk full', 0, 'before', 0]);
        // The book is saved. Showing it on the timeline is what failed.
        expect(await attempt([true, false])).toEqual(['in', 1, 'before', 1]);
        expect(await attempt([true, true])).toEqual(['in', 1, 'before', 1]);
    });

    it('gives a book its own acts, more or fewer than the open book has, and leaves the open book alone', async () => {
        for (const actCount of [3, 5, 7]) {
            const settings = { ...DEFAULT_SETTINGS, books: [bookOn('Harbor', 'open')], activeBookId: 'open' };
            syncBookSetups(settings, 'open');
            changeBookSetup(settings, 'open', { actCount: 4 });
            const plugin = { settings, ...elsewhere, readPersistedSettings: async () => ({ kind: 'loaded', data: { books: settings.books } }), persistBookSettings: async () => {}, showNewBook: async () => {} } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
            const book = { ...plan(), actCount };
            await obsidianImportDeps(plugin).register(book);
            expect([getConfiguredActCount(settings, book.bookId), getConfiguredActCount(settings, 'open')]).toEqual([actCount, 4]);
        }
    });

    it('gives a book the ring colors picked for it, and leaves the open book its own', async () => {
        const settings = { ...DEFAULT_SETTINGS, books: [bookOn('Harbor', 'open')], activeBookId: 'open' };
        syncBookSetups(settings, 'open');
        const plugin = { settings, ...elsewhere, readPersistedSettings: async () => ({ kind: 'loaded', data: { books: settings.books } }), persistBookSettings: async () => {}, showNewBook: async () => {} } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
        const made = planImport({ title: 'Salt', folder: FOLDER, actCount: 3, subplotColors: COLOR_THEMES.jazzAge.rings, proposals: [proposal('Dawn', 'She left.')] }, settings, 'desk');
        // As it comes back from the plugin's folder when the import is finished later.
        const saved = JSON.parse(JSON.stringify(made)) as PlannedImport; // SAFE: the plan just made
        await obsidianImportDeps(plugin).register(saved);
        expect(bookSetup(settings, made.bookId).subplotColors).toEqual(COLOR_THEMES.jazzAge.rings);
        expect(bookSetup(settings, 'open').subplotColors).toEqual(DEFAULT_SETTINGS.subplotColors);
    });

    it('can finish an import saved before a book had colors of its own', async () => {
        const { deps, state, book } = await stoppedAfter(2);
        expect(book.subplotColors).toBeUndefined();
        expect((await unfinishedImport(deps))?.bookId).toBe(book.bookId);
        state.saved.set(book.bookId, JSON.stringify({ ...book, subplotColors: ['#111111', 4] }));
        expect(await unfinishedImport(deps)).toBeNull();
    });

    it('leaves nothing of a book that could not be saved for the next book to start with', async () => {
        for (const chosen of [false, true]) for (const books of [[], [bookOn('Harbor', 'open')]]) {
            const book = { ...plan(), actCount: 4, subplotColors: COLOR_THEMES.jazzAge.rings };
            const settings: RadialTimelineSettings = { ...DEFAULT_SETTINGS, books: [...books], activeBookId: 'open', actCount: chosen ? 3 : 5 };
            if (chosen) changeBookSetup(settings, undefined, { actCount: 5 });
            const failing = async (): Promise<void> => { syncBookSetups(settings, 'open'); throw new Error('disk full'); };
            const plugin = { settings, ...elsewhere, readPersistedSettings: async () => ({ kind: 'loaded', data: { books } }), persistBookSettings: failing, showNewBook: async () => {} } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
            await expect(obsidianImportDeps(plugin).register(book)).rejects.toThrow('disk full');
            syncBookSetups(settings, 'open');
            expect(JSON.stringify(settings.bookSetups ?? null)).not.toContain(book.bookId);
            settings.books = [...settings.books, bookOn('Next', 'next')];
            syncBookSetups(settings, 'open');
            expect([getConfiguredActCount(settings, 'next'), bookSetup(settings, 'next').subplotColors], JSON.stringify([chosen, books.length])).toEqual([5, DEFAULT_SETTINGS.subplotColors]);
        }
    });

    it('does not take a save that was put off for a save', async () => {
        const settings = { ...DEFAULT_SETTINGS, books: [] as unknown[] };
        const plugin = { settings, ...elsewhere, readPersistedSettings: async () => ({ kind: 'loaded', data: { books: [] } }), persistBookSettings: async () => {}, showNewBook: async () => {} } as unknown as RadialTimelinePlugin; // SAFE: register reads these alone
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
        const { deps, state, book } = await stoppedAfter(2);
        expect(await importBook(deps, { ...plan(), title: 'Other', folder: 'Other RT' })).toMatchObject({ kind: 'stopped', plan: { title: 'Salt' } });
        const saved = [...state.saved];
        expect(saved.length).toBe(1);
        await finishImport(deps, book);
        state.saved = new Map(saved);
        expect(await unfinishedImport(deps)).toBeNull();
        expect(state.saved.size).toBe(0);
        state.saved.set('cut', '{"schemaVersion":1,"title":"Cut o');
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
        const book = draftBook(reading.model, startingEdits(reading.model, { title: 'Book', mapping: {}, startingActs: 3 }), (model, options) => service.buildStructureOnlyProposals(model, options));
        const { deps, disk } = world();
        expect((await importBook(deps, planImport({ title: 'Book', folder: FOLDER, actCount: book.actCount, proposals: book.proposals }, DEFAULT_SETTINGS, 'desk'))).kind).toBe('done');
        const notes = [...disk.values()];
        expect(notes.map(bodyOf)).toEqual(flattenScenes(reading.model).map(scene => scene.rawText));
        // The files' own words, not the reader's: headings, scene breaks and properties aside.
        const written = notes.map(bodyOf).join(' ').split(/\s+/).filter(Boolean);
        expect(written).toEqual(words);
        expect(new Set(notes.map(sceneIdOnDisk)).size).toBe(notes.length);
    });
});
