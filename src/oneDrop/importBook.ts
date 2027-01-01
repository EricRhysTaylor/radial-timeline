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
import { bookSetup, takeBackBookSetup } from '../utils/bookSetup';
import { createBookId, getOverlappingBook } from '../utils/books';
import { isPathInFolderScope } from '../utils/pathScope';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { toRawWhenValue, parseWhenClock } from '../utils/date';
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
    /** Its 16 subplot ring colors. An import saved by a version from before this has none: its book starts with the active book's. */
    subplotColors?: readonly string[];
    /** In reading order. */
    notes: PlannedNote[];
    unresolvedImportDates?: Record<string, string>;
    chronologue?: boolean;
    checkpoint?: string;
}

export interface NoteOnDisk { path: string; content: string }

export interface ImportDeps {
    vault: NewBookVault & {
        /** To the trash, as the author's Obsidian does it, when the note is still exactly this text on disk and in every open tab. */
        trashNote(path: string, content: string): Promise<void>;
        /** Notes outside the folder that carry one of these scene IDs, and the ones that can't be read to tell. */
        notesElsewhere(folder: string, sceneIds: ReadonlySet<string>): Promise<{ found: string[]; unread: string[] }>;
    };
    /** When the settings write landed but the last check was interrupted, verify without creating another book. */
    verifyRegistration?(plan: PlannedImport): Promise<boolean>;
    /** The saved imports, one file for each book ID. A saved one never changes. */
    saved: {
        bookIds(): Promise<string[]>;
        has(bookId: string): Promise<boolean>;
        read(bookId: string): Promise<string>;
        write(bookId: string, text: string): Promise<void>;
        remove(bookId: string): Promise<void>;
    };
    /** This computer's name. */
    computer: string;
    /** Book Manager as this computer shows it now. */
    books(): readonly BookProfile[];
    /** Book Manager as the settings file has it, or null when the file can't be read. */
    booksOnDisk(): Promise<readonly BookProfile[] | null>;
    /** Book Manager, then the timeline's book. When it is not in the settings file afterwards, it is not in memory either. */
    register(plan: PlannedImport): Promise<void>;
    /** True while settings saves are held, so a new book would be lost on reload. */
    settingsHeld(): boolean;
    /** Radial Timeline was turned off or updated since. */
    isClosed(): boolean;
}

/** What the author said to go on with: notes as short as they are, and notes that can't be read. */
export interface Allowed { short: readonly NoteOnDisk[]; unread: readonly string[] }
const NOTHING_ALLOWED: Allowed = { short: [], unread: [] };

export type ImportOutcome =
    | { kind: 'done'; plan: PlannedImport; keptChanges?: boolean }
    /** Nothing was made, or nothing is left to do. */
    | { kind: 'refused'; message: string; pending?: boolean }
    /**
     * Part of the book is in the vault. It can be finished or undone. With `goAhead`,
     * the message is a question only the author can answer. It names every note, since
     * finishing with
     * `allowed` is their yes. What they allowed before is in it.
     */
    | { kind: 'stopped'; plan: PlannedImport; message: string; goAhead?: { label: string; allowed: Allowed } };

type Progress = (written: number, total: number) => void;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).trim().replace(/\.$/, '');

const namesOf = (paths: readonly string[]): string => nameList(paths.map(basename));

const idsOf = (plan: PlannedImport): ReadonlySet<string> => new Set(plan.notes.map(note => note.sceneId));

/** The notes the import will make, each with its text and its own scene ID. */
export function planImport(book: { title: string; folder: string; actCount: number; subplotColors?: readonly string[]; proposals: readonly SceneProposal[] }, settings: RadialTimelineSettings, computer: string): PlannedImport {
    const scenes = book.proposals.map((proposal, index) => ({ ...proposal, order: index + 1 }));
    const width = sceneNumberWidth(scenes);
    const unresolvedImportDates: Record<string, string> = {};
    const mappings = getActiveFrontmatterMappings(settings);
    const notes = scenes.map(scene => {
        if (!scene.frontmatter) throw new Error(t('ui.oneDrop.sceneUnreadable', { title: scene.title }));
        // A file name holds only the start of a long title, so the whole of it opens the scene's text.
        const body = isTitleCut(scene.title) ? `${scene.title.trim()}\n\n${scene.body}` : scene.body;
        const content = importedSceneNote(scene.frontmatter, body, settings);
        if (body && !content.replace(/\r\n/g, '\n').endsWith('\n' + body.replace(/\r\n/g, '\n') + '\n')) throw new Error(t('ui.dropTime.mismatch'));
        const sceneId = sceneIdOnDisk(content);
        if (!sceneId) throw new Error(t('ui.oneDrop.sceneUnreadable', { title: scene.title }));
        const when = toRawWhenValue(normalizeFrontmatterKeys(scene.frontmatter, mappings).When);
        if (when && parseWhenClock(when) && !parseWhenClock(when, true)) unresolvedImportDates[sceneId] = when;
        return { sceneId, fileName: `${transferNoteName(scene, width)}.md`, content };
    });
    if (!notes.length || new Set(notes.map(note => note.sceneId)).size !== notes.length) throw new Error(t('ui.dropTime.mismatch'));
    return { schemaVersion: IMPORT_SCHEMA_VERSION, bookId: createBookId(), computer, title: book.title, folder: book.folder, actCount: book.actCount, subplotColors: book.subplotColors, notes,
        ...(Object.keys(unresolvedImportDates).length && { unresolvedImportDates }) };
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
    if (deps.computer !== plan.computer) return refused(t('ui.dropTime.another'));
    if (deps.settingsHeld()) return refused(t('ui.oneDrop.settingsHeld'));
    const text = JSON.stringify(plan);
    try {
        const unfinished = await unfinishedImport(deps);
        if (unfinished) return { kind: 'stopped', plan: unfinished, message: t('ui.oneDrop.finishFirst') };
        for (const id of await deps.saved.bookIds()) {
            const remote = parsePlan(await deps.saved.read(id));
            if (remote && remote.computer !== deps.computer && normalizePath(remote.folder).toLowerCase() === normalizePath(plan.folder).toLowerCase()) {
                return refused(t('ui.dropTime.another'));
            }
        }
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
        if (!problem) return null;
        return problem.isOver ? { kind: 'refused', message: problem.message } : stopped(problem.message);
    };
    /** What only the author can settle about the notes that are there. */
    if (plan.computer !== deps.computer) return { kind: 'refused', message: t('ui.dropTime.another') };
    const question = (found: Map<string, NoteOnDisk[]>): ImportOutcome | null => {
        // Two notes with one scene ID are one scene to the timeline.
        const copies = [...found.values()].find(notes => notes.length > 1);
        if (copies) return stopped(t('ui.oneDrop.noteCopied', { names: namesOf(copies.map(note => note.path)) }));
        const short = plan.notes.flatMap(({ sceneId, content }) => (found.get(sceneId) ?? []).filter(note => note.content !== content && content.startsWith(note.content))); // SAFE: a note that is not there is not short
        const unasked = short.filter(note => !allowed.short.some(kept => kept.path === note.path && kept.content === note.content));
        const changed = plan.notes.flatMap(({ sceneId, content }) => (found.get(sceneId) ?? []).filter(note =>
            note.content !== content && !content.startsWith(note.content) &&
            !allowed.short.some(kept => kept.path === note.path && kept.content === note.content)));
        if (changed.length) return { kind: 'stopped', plan,
            message: t('ui.dropTime.changed', { names: changed.map(note => note.path).join(', ') }),
            goAhead: { label: t('ui.dropTime.keepChanges'), allowed: { ...allowed, short: [...allowed.short, ...changed] } } };
        return unasked.length > 0 ? { kind: 'stopped', plan, message: t('ui.oneDrop.shortNotes', { names: unasked.map(note => basename(note.path)).join(', ') }), goAhead: { label: t('ui.oneDrop.keepShort'), allowed: { ...allowed, short: [...allowed.short, ...unasked] } } } : null;
    };

    const before = await obstacle();
    if (before) return before;
    // Nobody can have moved a note that was never written.
    const { found: moved, unread } = isNew ? { found: [], unread: [] } : await vault.notesElsewhere(plan.folder, idsOf(plan));
    if (moved.length > 0) return stopped(t('ui.oneDrop.notesMoved', { folder: plan.folder, names: nameList(moved) }));
    const onDisk = await notesOnDisk(vault, plan);
    // A missing scene may be in a note that is offline. Written again, there would be two.
    if (onDisk.size < plan.notes.length && unread.some(path => !allowed.unread.includes(path))) {
        return { kind: 'stopped', plan, message: t('ui.oneDrop.notesUnread', { folder: plan.folder, names: unread.join(', ') }), goAhead: { label: t('ui.oneDrop.writeRest'), allowed: { ...allowed, unread } } };
    }
    if (await vault.exists(plan.folder)) {
        // A folder with none of its notes can't be told from one the author made, empty or not.
        if (onDisk.size === 0) return stopped(t('ui.oneDrop.folderNotOurs', { folder: plan.folder }));
    } else {
        try {
            await vault.createFolder(plan.folder);
        } catch (error) {
            console.error('One drop: the book folder could not be made:', error);
            return stopped(t('ui.oneDrop.folderFailed', { folder: plan.folder }));
        }
    }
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
    if (deps.verifyRegistration && !await deps.verifyRegistration(plan).catch(() => false)) {
        return { kind: 'refused', pending: true, message: t('ui.dropTime.pending') };
    }
    await forget(deps, plan);
    return { kind: 'done', plan, ...(allowed.short.length && { keptChanges: true }) };
}

/**
 * Take back what a stopped import made: each note that is still word for word
 * what it wrote, under the name it gave, looked at again right before it goes. The
 * folder stays: an empty one may be the author's. Returns the notes that stay, and
 * whether there is a folder. A failure partway leaves the rest for the next try.
 */
export async function undoImport(deps: ImportDeps, plan: PlannedImport): Promise<{ kept: string[]; hasFolder: boolean }> {
    const { vault } = deps;
    if (plan.computer !== deps.computer) throw new Error(t('ui.dropTime.another'));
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
    const hasFolder = await vault.exists(plan.folder);
    await mustStand();
    // Left behind, it would offer the import again, so a failure here is a failed undo.
    await deps.saved.remove(plan.bookId);
    return { kept: [...kept], hasFolder };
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
        if (deps.verifyRegistration && !await deps.verifyRegistration(plan)) {
            // An already registered book can be edited after a crash. Keep its record for inspection,
            // but never offer Finish or Undo against the registered book.
            continue;
        }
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
    if (plan.unresolvedImportDates !== undefined && (!plan.unresolvedImportDates || typeof plan.unresolvedImportDates !== 'object' ||
        !Object.entries(plan.unresolvedImportDates).every(([id, raw]) => isText(raw) && plan.notes?.some(note => note?.sceneId === id)))) return null;
    if (plan.chronologue !== undefined && typeof plan.chronologue !== 'boolean') return null;
    if (plan.checkpoint !== undefined && (typeof plan.checkpoint !== 'string' || !/^radial-timeline:drop-time:[a-f0-9]{64}$/.test(plan.checkpoint))) return null;
    if (plan.subplotColors !== undefined && !(Array.isArray(plan.subplotColors) && plan.subplotColors.every(isText))) return null;
    if (!plan.notes.length || new Set(plan.notes.map(note => note?.sceneId)).size !== plan.notes.length) return null;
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

export function obsidianImportDeps(plugin: RadialTimelinePlugin): ImportDeps {
    const { app } = plugin;
    const { adapter } = app.vault; // SAFE: the saved import lives in the plugin's own folder, outside the vault's file list; only the adapter reaches it
    const pluginFolder = plugin.pluginFolder();
    const savedPath = (bookId: string): string => `${pluginFolder}/${SAVED_PREFIX}${bookId}.json`;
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
            remove: async bookId => { if (await adapter.exists(savedPath(bookId))) await adapter.remove(savedPath(bookId)); },
        },
        computer: plugin.settingsComputer(),
        books: () => plugin.settings.books ?? [], // SAFE: a new vault has no books
        booksOnDisk,
        verifyRegistration: async plan => {
            const read = await plugin.readPersistedSettings();
            if (read.kind !== 'loaded') return false;
            const settings = read.data as Partial<RadialTimelineSettings>; // SAFE: only the persisted book and its setup are inspected
            const profile = settings.books?.find(item => item.id === plan.bookId);
            if (profile?.sourceFolder !== plan.folder || profile.title !== plan.title) return false;
            if (plan.unresolvedImportDates && Object.entries(plan.unresolvedImportDates).some(([id, raw]) => profile.unresolvedImportDates?.[id] !== raw)) return false;
            const setup = bookSetup(settings, plan.bookId);
            return setup.actCount === plan.actCount && (!plan.subplotColors ||
                plan.subplotColors.every((color, i) => setup.subplotColors[i] === color));
        },
        register: async plan => {
            const { activeBookId, timelineScope, bookSetups } = plugin.settings;
            let problem = new Error(t('ui.oneDrop.bookNotSaved'));
            try {
                await addBookToManager(plugin, { id: plan.bookId, title: plan.title, sourceFolder: plan.folder, homeTimeZone: thisComputerZoneName(), unresolvedImportDates: plan.unresolvedImportDates }, plan.actCount, plan.subplotColors);
            } catch (error) {
                if (error instanceof Error) problem = error;
            }
            // The file has the last word: a save can fail after it, or be put off.
            const savedBook = (await booksOnDisk())?.find(book => book.id === plan.bookId);
            if (savedBook) {
                if (savedBook.sourceFolder !== plan.folder) throw new Error(t('ui.dropTime.mismatch'));
                return;
            }
            // A book in memory alone would look added, and be gone after a restart.
            plugin.settings.books = (plugin.settings.books ?? []).filter(book => book.id !== plan.bookId); // SAFE: no list means nothing was added
            takeBackBookSetup(plugin.settings, plan.bookId, bookSetups);
            if (plugin.settings.activeBookId === plan.bookId) Object.assign(plugin.settings, { activeBookId, timelineScope });
            throw problem;
        },
        settingsHeld: () => plugin.isSettingsPersistenceBlocked(),
        isClosed: () => isClosed,
    };
}
