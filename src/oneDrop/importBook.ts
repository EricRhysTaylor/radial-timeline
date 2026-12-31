/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The import, written: every scene note goes into a new folder, and then the
 * folder becomes a book. Made to be finished or undone wherever it stops.
 *
 * - The whole book, each note's text included, is saved in the plugin's folder
 *   before the folder or any note is made, and removed once the book is in Book
 *   Manager. Finishing never needs the author's files again.
 * - A folder that exists is never written into, and a note that exists is never
 *   replaced. Each planned note has its own scene ID, so the notes on disk say
 *   which are written, also when the author renamed or edited one meanwhile.
 * - Undo takes away each note that is still word for word what this import made,
 *   under the name it gave. Any other stays. No note goes, or is written again, on a guess.
 * - Only the computer that started an import finishes or undoes it.
 * - Settings, Book Manager, Sync and the author can all change something while an
 *   import runs. So one check (`standing`) comes right before each note is written
 *   or removed, and before the book is added.
 *
 * The vault and the saved book are passed in, so tests can stop at any step.
 */

import { MarkdownView, normalizePath } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { isTitleCut, nameProblem, sceneNumberWidth, transferNoteName, transferNotePath } from '../communityShare/bookTransferPlan';
import { nameList } from '../modals/OnboardingScrivenerReview';
import { addBookToManager } from '../onboarding/addBook';
import { newBookVault, sceneIdOnDisk, type NewBookVault } from '../onboarding/newBookVault';
import { basename } from '../onboarding/paths';
import type { SceneProposal } from '../onboarding/OnboardingService';
import { importedSceneNote } from '../timetable/sceneIntakeTemplate';
import type { BookProfile, RadialTimelineSettings } from '../types/settings';
import { getConfiguredActCount } from '../utils/acts';
import { createBookId, getOverlappingBook } from '../utils/books';
import { isPathInFolderScope } from '../utils/pathScope';
import { readSceneId } from '../utils/sceneIds';
import { thisComputerZoneName } from '../utils/timeZones';

const IMPORT_SCHEMA_VERSION = 1;

export interface PlannedNote {
    sceneId: string;
    fileName: string;
    content: string;
}

/** A book on its way into the vault: all that finishing it needs. */
export interface PlannedImport {
    schemaVersion: typeof IMPORT_SCHEMA_VERSION;
    /** The ID its book gets, so the import knows its own book from any other on the same folder. */
    bookId: string;
    /** The computer that started it. */
    computer: string;
    title: string;
    folder: string;
    actCount: number;
    /** In reading order. */
    notes: PlannedNote[];
}

export interface NoteOnDisk { path: string; content: string }

export interface ImportDeps {
    vault: NewBookVault & {
        /** To the trash, as the author's Obsidian does it, when the note is still exactly this text on disk and in every open tab. */
        trashNote(path: string, content: string): Promise<void>;
        /** The folder, when nothing is left in it. */
        trashEmptyFolder(path: string): Promise<void>;
        /** Notes outside the folder that carry one of these scene IDs, and the ones that can't be read to tell. */
        notesElsewhere(folder: string, sceneIds: ReadonlySet<string>): Promise<{ found: string[]; unread: string[] }>;
    };
    /** The saved imports, one file for each book ID. A saved one never changes. */
    saved: {
        bookIds(): Promise<string[]>;
        has(bookId: string): Promise<boolean>;
        read(bookId: string): Promise<string>;
        write(bookId: string, text: string): Promise<void>;
        remove(bookId: string): Promise<void>;
        /** Remember that this import made its folder, so undo may take it back. */
        noteFolderMade(bookId: string): Promise<void>;
        wasFolderMade(bookId: string): Promise<boolean>;
    };
    /** This computer's name. */
    computer: string;
    /** Book Manager as this computer shows it now. */
    books(): readonly BookProfile[];
    /** Book Manager as the settings file has it, or null when the file can't be read. */
    booksOnDisk(): Promise<readonly BookProfile[] | null>;
    /** Book Manager, then the timeline's book. When it is not in the settings file afterwards, it is not in memory either. */
    register(plan: PlannedImport): Promise<void>;
    /** How many acts the timeline shows. */
    shownActs(): number;
    /** True while settings saves are held, so a new book would be lost on reload. */
    settingsHeld(): boolean;
    /** Radial Timeline was turned off or updated since. */
    isClosed(): boolean;
}

/** What the author said to go on with: notes as short as they are, and notes that can't be read. */
export interface Allowed { short: readonly NoteOnDisk[]; unread: readonly string[] }
const NOTHING_ALLOWED: Allowed = { short: [], unread: [] };

export type ImportOutcome =
    | { kind: 'done'; plan: PlannedImport }
    /** Nothing was made, or nothing is left to do. */
    | { kind: 'refused'; message: string }
    /**
     * Part of the book is in the vault. It can be finished or undone. With `goAhead`,
     * the message is a question only the author can answer, and finishing with
     * `allowed` is their yes. What they allowed before is in it.
     */
    | { kind: 'stopped'; plan: PlannedImport; message: string; goAhead?: { label: string; allowed: Allowed } };

type Progress = (written: number, total: number) => void;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).trim().replace(/\.$/, '');

const namesOf = (paths: readonly string[]): string => nameList(paths.map(basename));

const idsOf = (plan: PlannedImport): ReadonlySet<string> => new Set(plan.notes.map(note => note.sceneId));

/**
 * Why this book's acts can't be shown yet. One act count serves every book in the
 * vault: raising it would change the others, and the timeline folds the acts above
 * it into the last one. Goes away when each book has its own (pull request 358).
 */
export function actsProblem(settings: RadialTimelineSettings, actCount: number): string | null {
    return tooManyActs('ui.oneDrop.tooManyActs', actCount, getConfiguredActCount(settings));
}

function tooManyActs(message: 'ui.oneDrop.tooManyActs' | 'ui.oneDrop.tooManyActsToFinish', actCount: number, shown: number): string | null {
    return actCount > shown ? t(message, { acts: t('ui.oneDrop.acts', { count: actCount }), shown }) : null;
}

/** The notes the import will make, each with its text and its own scene ID. */
export function planImport(book: { title: string; folder: string; actCount: number; proposals: readonly SceneProposal[] }, settings: RadialTimelineSettings, computer: string): PlannedImport {
    const scenes = book.proposals.map((proposal, index) => ({ ...proposal, order: index + 1 }));
    const width = sceneNumberWidth(scenes);
    const notes = scenes.map(scene => {
        if (!scene.frontmatter) throw new Error(t('ui.oneDrop.sceneUnreadable', { title: scene.title }));
        // A file name holds only the start of a long title, so the whole of it opens the scene's text.
        const body = isTitleCut(scene.title) ? `${scene.title.trim()}\n\n${scene.body}` : scene.body;
        const content = importedSceneNote(scene.frontmatter, body, settings);
        const sceneId = sceneIdOnDisk(content);
        if (!sceneId) throw new Error(t('ui.oneDrop.sceneUnreadable', { title: scene.title }));
        return { sceneId, fileName: `${transferNoteName(scene, width)}.md`, content };
    });
    return { schemaVersion: IMPORT_SCHEMA_VERSION, bookId: createBookId(), computer, title: book.title, folder: book.folder, actCount: book.actCount, notes };
}

/** Why a new book can't go in this folder, or null. */
async function folderProblem(deps: ImportDeps, folder: string): Promise<string | null> {
    const inside = getOverlappingBook([...deps.books()], folder);
    if (inside) return t('ui.onboardingModal.containsRegisteredBook', { title: inside.title });
    if (nameProblem(basename(folder))) return t('ui.oneDrop.folderFailed', { folder });
    return await deps.vault.exists(folder) ? t('ui.onboardingScrivenerReview.folderTaken', { name: basename(folder) }) : null;
}

/**
 * Why this import can't touch the vault now, or null. `isOver`: nothing is left to
 * finish or undo. What is on disk is read first, so what this computer shows is
 * looked at last, with nothing between that and the step it allows.
 */
async function standing(deps: ImportDeps, plan: PlannedImport): Promise<{ isOver: boolean; message: string } | null> {
    const isSaved = await deps.saved.has(plan.bookId);
    const onDisk = await deps.booksOnDisk();
    if (deps.isClosed()) return { isOver: false, message: t('ui.oneDrop.pluginClosed') };
    if (deps.settingsHeld() || !onDisk) return { isOver: false, message: t('ui.oneDrop.settingsHeld') };
    if (!isSaved || onDisk.some(book => book.id === plan.bookId)) return { isOver: true, message: t('ui.oneDrop.savedGone') };
    const inside = getOverlappingBook([...onDisk, ...deps.books()], plan.folder);
    return inside && { isOver: false, message: t('ui.onboardingModal.containsRegisteredBook', { title: inside.title }) };
}

/** Write a new book. */
export async function importBook(deps: ImportDeps, plan: PlannedImport, onProgress: Progress = () => undefined): Promise<ImportOutcome> {
    const refused = (message: string): ImportOutcome => ({ kind: 'refused', message });
    if (deps.settingsHeld()) return refused(t('ui.oneDrop.settingsHeld'));
    const tooMany = tooManyActs('ui.oneDrop.tooManyActs', plan.actCount, deps.shownActs());
    if (tooMany) return refused(tooMany);
    const text = JSON.stringify(plan);
    try {
        const unfinished = await unfinishedImport(deps);
        if (unfinished) return { kind: 'stopped', plan: unfinished, message: t('ui.oneDrop.finishFirst') };
        const problem = await folderProblem(deps, plan.folder);
        if (problem) return refused(problem);
        await deps.saved.write(plan.bookId, text);
        if (await deps.saved.read(plan.bookId) !== text) throw new Error(t('ui.oneDrop.savedDiffers'));
    } catch (error) {
        await forget(deps, plan);
        return refused(t('ui.oneDrop.saveFailed', { reason: reasonOf(error) }));
    }
    let done = 0;
    const outcome = await writeBook(deps, plan, (written, total) => { done = written; onProgress(written, total); }, NOTHING_ALLOWED, true);
    // A folder that is gone after a note was written was renamed or moved, notes and all.
    if (outcome.kind !== 'stopped' || done > 0 || await deps.vault.exists(plan.folder)) return outcome;
    // Not even the folder was made, so there is nothing to finish.
    await forget(deps, plan);
    return refused(outcome.message);
}

/** Write what is still missing of a book that stopped partway. */
export function finishImport(deps: ImportDeps, plan: PlannedImport, onProgress: Progress = () => undefined, allowed = NOTHING_ALLOWED): Promise<ImportOutcome> {
    return writeBook(deps, plan, onProgress, allowed, false);
}

/** Write each note that is missing, and add the book to Book Manager. A note that is there is never touched. */
async function writeBook(deps: ImportDeps, plan: PlannedImport, onProgress: Progress, allowed: Allowed, isNew: boolean): Promise<ImportOutcome> {
    const { vault } = deps;
    const stopped = (message: string): ImportOutcome => ({ kind: 'stopped', plan, message });
    const obstacle = async (): Promise<ImportOutcome | null> => {
        const problem = await standing(deps, plan);
        if (problem) return problem.isOver ? { kind: 'refused', message: problem.message } : stopped(problem.message);
        const tooMany = tooManyActs('ui.oneDrop.tooManyActsToFinish', plan.actCount, deps.shownActs());
        return tooMany ? stopped(tooMany) : null;
    };
    /** What only the author can settle about the notes that are there. */
    const question = (found: Map<string, NoteOnDisk[]>): ImportOutcome | null => {
        // Two notes with one scene ID are one scene to the timeline.
        const copies = [...found.values()].find(notes => notes.length > 1);
        if (copies) return stopped(t('ui.oneDrop.noteCopied', { names: namesOf(copies.map(note => note.path)) }));
        const short = plan.notes.flatMap(({ sceneId, content }) => (found.get(sceneId) ?? []).filter(note => note.content !== content && content.startsWith(note.content))); // SAFE: a note that is not there is not short
        const unasked = short.filter(note => !allowed.short.some(kept => kept.path === note.path && kept.content === note.content));
        return unasked.length > 0 ? { kind: 'stopped', plan, message: t('ui.oneDrop.shortNotes', { names: namesOf(unasked.map(note => note.path)) }), goAhead: { label: t('ui.oneDrop.keepShort'), allowed: { ...allowed, short } } } : null;
    };

    const before = await obstacle();
    if (before) return before;
    // Nobody can have moved a note that was never written.
    const { found: moved, unread } = isNew ? { found: [], unread: [] } : await vault.notesElsewhere(plan.folder, idsOf(plan));
    if (moved.length > 0) return stopped(t('ui.oneDrop.notesMoved', { folder: plan.folder, names: nameList(moved) }));
    const onDisk = await notesOnDisk(vault, plan);
    // A missing scene may be in a note that is offline. Written again, there would be two.
    if (onDisk.size < plan.notes.length && unread.some(path => !allowed.unread.includes(path))) {
        return { kind: 'stopped', plan, message: t('ui.oneDrop.notesUnread', { folder: plan.folder, names: nameList(unread) }), goAhead: { label: t('ui.oneDrop.writeRest'), allowed: { ...allowed, unread } } };
    }
    if (!await vault.exists(plan.folder)) {
        try {
            await vault.createFolder(plan.folder);
        } catch (error) {
            console.error('One drop: the book folder could not be made:', error);
            return stopped(t('ui.oneDrop.folderFailed', { folder: plan.folder }));
        }
        try {
            await deps.saved.noteFolderMade(plan.bookId);
        } catch (error) {
            // Undo then leaves an empty folder behind. The import itself needs nothing from this.
            console.warn('One drop: could not note that the book folder was made:', error);
        }
    }
    // The folder this import made is empty, or has one of its notes. Any other is the author's own.
    if (onDisk.size === 0 && !await vault.isEmptyFolder(plan.folder)) return stopped(t('ui.oneDrop.folderNotOurs', { folder: plan.folder }));
    const asked = question(onDisk);
    if (asked) return asked;

    for (const [index, note] of plan.notes.entries()) {
        onProgress(index, plan.notes.length);
        if (onDisk.has(note.sceneId)) continue;
        const path = transferNotePath(plan.folder, note.fileName);
        try {
            if (await vault.exists(path)) return stopped(t('ui.oneDrop.noteInTheWay', { note: note.fileName }));
            const changed = await obstacle();
            if (changed) return changed;
            await vault.create(path, note.content);
        } catch (error) {
            return stopped(t('ui.oneDrop.noteFailed', { note: note.fileName, reason: reasonOf(error) }));
        }
    }
    onProgress(plan.notes.length, plan.notes.length);

    const written = await notesOnDisk(vault, plan);
    const lost = plan.notes.find(note => !written.has(note.sceneId));
    if (lost) return stopped(t('ui.oneDrop.noteLost', { note: lost.fileName }));
    const askedAfter = question(written);
    if (askedAfter) return askedAfter;
    const changed = await obstacle();
    if (changed) return changed;
    try {
        await deps.register(plan);
    } catch (error) {
        return stopped(t('ui.oneDrop.registerFailed', { reason: reasonOf(error) }));
    }
    await forget(deps, plan);
    return { kind: 'done', plan };
}

/**
 * Take back what a stopped import made: each note that is still word for word
 * what it wrote, under the name it gave, looked at again right before it goes. Returns the notes that
 * stay. A failure partway leaves the rest for the next try.
 */
export async function undoImport(deps: ImportDeps, plan: PlannedImport): Promise<{ kept: string[] }> {
    const { vault } = deps;
    const mustStand = async (): Promise<void> => {
        const problem = await standing(deps, plan);
        if (problem) throw new Error(problem.message);
    };
    await mustStand();
    const found = await notesOnDisk(vault, plan);
    for (const { sceneId, fileName, content } of plan.notes) {
        const notes = found.get(sceneId) ?? []; // SAFE: a note that was never written has nothing to undo
        // Which of two copies is the author's can't be told, so both stay.
        if (notes.length !== 1 || notes[0].content !== content || notes[0].path !== normalizePath(transferNotePath(plan.folder, fileName))) continue;
        await mustStand();
        await vault.trashNote(notes[0].path, content);
    }
    const inFolder = [...(await notesOnDisk(vault, plan)).values()].flat().map(note => note.path);
    const kept = new Set([...inFolder, ...(await vault.notesElsewhere(plan.folder, idsOf(plan))).found]);
    for (const { fileName } of plan.notes) {
        const path = transferNotePath(plan.folder, fileName);
        if (await vault.exists(path)) kept.add(path);
    }
    await mustStand();
    // An empty folder may be one the author made.
    if (await deps.saved.wasFolderMade(plan.bookId)) await vault.trashEmptyFolder(plan.folder);
    // Left behind, it would offer the import again, so a failure here is a failed undo.
    await deps.saved.remove(plan.bookId);
    return { kept: [...kept] };
}

/** Where each planned note is in the folder, by its scene ID. More than one when somebody copied it. */
async function notesOnDisk(vault: ImportDeps['vault'], plan: PlannedImport): Promise<Map<string, NoteOnDisk[]>> {
    const found = new Map<string, NoteOnDisk[]>();
    const planned = idsOf(plan);
    for (const path of await vault.notesIn(plan.folder)) {
        const content = await vault.read(path).catch(() => { throw new Error(t('ui.oneDrop.noteUnreadable', { note: path })); });
        const sceneId = sceneIdOnDisk(content);
        if (sceneId && planned.has(sceneId)) found.set(sceneId, [...(found.get(sceneId) ?? []), { path, content }]); // SAFE: a scene's first note starts its list
    }
    return found;
}

/** How many of the book's notes are in the vault. */
export async function countWritten(deps: ImportDeps, plan: PlannedImport): Promise<number> {
    return (await notesOnDisk(deps.vault, plan)).size;
}

/** An import this computer started that stopped partway, or null. One that got as far as Book Manager is over. */
export async function unfinishedImport(deps: ImportDeps): Promise<PlannedImport | null> {
    for (const bookId of await deps.saved.bookIds()) {
        const plan = parsePlan(await deps.saved.read(bookId));
        // A file under another name is Sync's copy of one, not an import.
        if (plan && plan.bookId !== bookId) continue;
        if (!plan) {
            // Saved before anything is made, so a save that was cut off means there is nothing to finish.
            console.error('One drop: a saved import could not be read:', bookId);
            continue;
        }
        if (plan.computer !== deps.computer) continue;
        if (!(await deps.booksOnDisk())?.some(book => book.id === plan.bookId)) return plan;
        await forget(deps, plan);
    }
    return null;
}

function parsePlan(text: string): PlannedImport | null {
    let plan: Partial<PlannedImport> | null;
    try {
        plan = JSON.parse(text) as Partial<PlannedImport> | null; // SAFE: every member is checked below
    } catch { // SAFE: text that is no JSON is no saved import, which the caller reports
        return null;
    }
    const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
    if (plan?.schemaVersion !== IMPORT_SCHEMA_VERSION || !isText(plan.bookId) || !isText(plan.computer) || !isText(plan.title) || !isText(plan.folder) || !Number.isSafeInteger(plan.actCount) || !Array.isArray(plan.notes)) return null;
    return plan.notes.every(note => isText(note?.sceneId) && isText(note.fileName) && isText(note.content)) ? plan as PlannedImport : null; // SAFE: each member was just checked
}

/** For an import whose book is in Book Manager, or that made nothing. One left behind is dropped the next time it is read. */
async function forget(deps: ImportDeps, plan: PlannedImport): Promise<void> {
    try {
        await deps.saved.remove(plan.bookId);
    } catch (error) {
        console.error('One drop: the saved import could not be removed:', error);
    }
}

// ── Obsidian ────────────────────────────────────────────────────────────────

/** A saved import's file in the plugin's folder: this, the book's ID, `.json`. */
const SAVED_PREFIX = 'one-drop-import-';
/** Beside it, an empty file that says the import made its folder. */
const FOLDER_MADE = '.folder-made';

export function obsidianImportDeps(plugin: RadialTimelinePlugin): ImportDeps {
    const { app } = plugin;
    const { adapter } = app.vault; // SAFE: the saved import lives in the plugin's own folder, outside the vault's file list; only the adapter reaches it
    const pluginFolder = plugin.pluginFolder();
    const savedPath = (bookId: string): string => `${pluginFolder}/${SAVED_PREFIX}${bookId}.json`;
    const folderMadePath = (bookId: string): string => `${pluginFolder}/${SAVED_PREFIX}${bookId}${FOLDER_MADE}`;
    const booksOnDisk = async (): Promise<readonly BookProfile[] | null> => {
        const read = await plugin.readPersistedSettings();
        // No file is a new vault. Where the file is only missing, saves are held, and `settingsHeld` says so.
        if (read.kind === 'absent') return [];
        return read.kind === 'loaded' ? (read.data as Partial<RadialTimelineSettings>).books ?? [] : null; // SAFE: only the books are read, and a file without them has none
    };
    let isClosed = false;
    plugin.register(() => { isClosed = true; });
    return {
        vault: {
            ...newBookVault(app),
            trashNote: async (path, content) => {
                const file = app.vault.getFileByPath(path);
                if (!file || await app.vault.read(file) !== content) return;
                // What the author typed in the last two seconds may be in the open tab only.
                let isChanged = false;
                app.workspace.iterateAllLeaves(({ view }) => {
                    if (view instanceof MarkdownView && view.file === file && view.getViewData() !== content) isChanged = true;
                });
                if (!isChanged) await app.fileManager.trashFile(file);
            },
            trashEmptyFolder: async path => {
                const folder = app.vault.getFolderByPath(path);
                if (!folder) return;
                const listed = await adapter.list(path); // SAFE: read-only; asks the disk, so a file Obsidian doesn't list keeps the folder
                if (listed.folders.length === 0 && listed.files.every(file => basename(file) === '.DS_Store')) await app.fileManager.trashFile(folder);
            },
            notesElsewhere: async (folder, sceneIds) => {
                const found: string[] = [];
                const unread: string[] = [];
                for (const file of app.vault.getMarkdownFiles()) {
                    if (isPathInFolderScope(file.path, folder)) continue;
                    const cache = app.metadataCache.getFileCache(file);
                    try {
                        // Obsidian has not read a note that was moved while it was closed yet.
                        const sceneId = cache ? readSceneId(cache.frontmatter) : sceneIdOnDisk(await app.vault.read(file));
                        if (sceneId && sceneIds.has(sceneId)) found.push(file.path);
                    } catch (error) {
                        console.warn('One drop: a note could not be read while looking for moved scenes:', file.path, error);
                        unread.push(file.path);
                    }
                }
                return { found, unread };
            },
        },
        saved: {
            bookIds: async () => (await adapter.list(pluginFolder)).files.map(basename)
                .filter(name => name.startsWith(SAVED_PREFIX) && name.endsWith('.json'))
                .map(name => name.slice(SAVED_PREFIX.length, -'.json'.length)),
            has: bookId => adapter.exists(savedPath(bookId)),
            read: bookId => adapter.read(savedPath(bookId)),
            write: (bookId, text) => adapter.write(savedPath(bookId), text),
            remove: async bookId => {
                for (const path of [savedPath(bookId), folderMadePath(bookId)]) if (await adapter.exists(path)) await adapter.remove(path);
            },
            noteFolderMade: bookId => adapter.write(folderMadePath(bookId), ''),
            wasFolderMade: bookId => adapter.exists(folderMadePath(bookId)),
        },
        computer: plugin.settingsComputer(),
        books: () => plugin.settings.books ?? [], // SAFE: a new vault has no books
        booksOnDisk,
        shownActs: () => getConfiguredActCount(plugin.settings),
        register: async plan => {
            const { activeBookId, timelineScope } = plugin.settings;
            let problem = new Error(t('ui.oneDrop.bookNotSaved'));
            try {
                await addBookToManager(plugin, { id: plan.bookId, title: plan.title, sourceFolder: plan.folder, homeTimeZone: thisComputerZoneName() });
            } catch (error) {
                if (error instanceof Error) problem = error;
            }
            // The file has the last word: a save can fail after it, or be put off.
            if ((await booksOnDisk())?.some(book => book.id === plan.bookId)) return;
            // A book in memory alone would look added, and be gone after a restart.
            plugin.settings.books = (plugin.settings.books ?? []).filter(book => book.id !== plan.bookId); // SAFE: no list means nothing was added
            if (plugin.settings.activeBookId === plan.bookId) Object.assign(plugin.settings, { activeBookId, timelineScope });
            throw problem;
        },
        settingsHeld: () => plugin.isSettingsPersistenceBlocked(),
        isClosed: () => isClosed,
    };
}
