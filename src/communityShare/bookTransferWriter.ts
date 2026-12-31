/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Book from Community, written: the planned notes (bookTransferPlan.ts) go into
 * a new folder, are checked on disk, Community is told, and only then does the
 * folder become a book.
 *
 * Built to be resumed, never half-finished (contract "Plugin", spec section 9):
 *
 * - A record in plugin data, keyed by transfer id, is saved before the folder
 *   or any note is made, and again after each note. A restart continues from
 *   it. A note in the record is never written again.
 * - Notes go only directly inside the folder this run created. An existing
 *   folder is never written into, an existing note is never replaced, and no
 *   note is ever deleted.
 * - `done` carries the record's book id and the scene ids. Any failure asks
 *   `state`, so a lost answer is settled by Community, never assumed.
 * - The book is registered in Book Manager only after Community confirms.
 *   Registered earlier, a background book-list send would make a second card.
 * - Once every note is written, the record holds the book id Community may
 *   already know the book by. It goes only on Community's answer (open,
 *   ended) or once Book Manager holds the book, never on a folder change alone.
 * - The folder is checked for two notes with one scene id on every run,
 *   Continue included, before Community is told.
 * - Cancelled, expired or no longer on Community after writing: the notes stay, the record is kept as
 *   `cancelled` until the author has been told, and the folder is not a book.
 *
 * The vault, Community and plugin data are passed in, so tests can stop the
 * run at any step. `obsidianBookTransferDeps` wires the real ones.
 */

import { normalizePath, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { addBookToManager } from '../onboarding/addBook';
import type { CommunityBookTransferRecord } from '../types/settings';
import { getConfiguredActCount } from '../utils/acts';
import { createBookId, getOverlappingBook } from '../utils/books';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { isPathInFolderScope } from '../utils/pathScope';
import { readSceneId } from '../utils/sceneIds';
import type { BookTransferDone, BookTransferState, TransferDraftWritten } from './bookTransferDocument';
import { transferNotePath, type PlannedSceneNote } from './bookTransferPlan';
import {
    BOOK_TRANSFER_FAILED,
    CommunityShareError,
    commitCommunityShare,
    fetchBookTransferState,
    finishBookTransfer,
    isBookTransferNotFound,
    keepTimelineUpdated,
} from './communityShareClient';
import { COMMUNITY_BOOK_TRANSFER_SCHEMA_VERSION, bookTransferFor, normalizeCommunityShareSettings } from './communityShareSettings';

export interface BookTransferVault {
    /**
     * Anything at this path in the vault or on disk, under any spelling a file
     * system that ignores case, or Windows, treats as the same.
     */
    exists(path: string): Promise<boolean>;
    /** A folder at exactly this path with nothing in it. */
    isEmptyFolder(path: string): Promise<boolean>;
    createFolder(path: string): Promise<void>;
    /** A new note. Fails when something is already at the path. */
    create(path: string, content: string): Promise<void>;
    /** A note's text as it is on disk. */
    read(path: string): Promise<string>;
    /** Every Markdown note in the folder and the folders inside it. */
    notesIn(folder: string): Promise<string[]>;
}

export interface BookTransferServer {
    done(transferId: string, done: { pluginBookKey: string; sceneIds: string[]; drafts: readonly TransferDraftWritten[] }): Promise<BookTransferDone>;
    state(transferId: string): Promise<BookTransferState>;
}

export interface BookTransferStore {
    get(transferId: string): CommunityBookTransferRecord | undefined;
    put(transferId: string, record: CommunityBookTransferRecord): Promise<void>;
    remove(transferId: string): Promise<void>;
}

export interface BookTransferDeps {
    vault: BookTransferVault;
    server: BookTransferServer;
    store: BookTransferStore;
    /**
     * Why the record's folder cannot become a book in Book Manager right now,
     * in the author's words, or null when it can. Asked before Community is
     * told, because telling it moves the book's editing location to the vault.
     */
    registerProblem(record: CommunityBookTransferRecord): string | null;
    /** Book Manager, Keep timeline updated, the active book. Called only after Community confirms, and safe to call twice. */
    register(record: CommunityBookTransferRecord): Promise<void>;
    /** Whether Book Manager already holds the record's book, under its book id. */
    registered(record: CommunityBookTransferRecord): boolean;
    /**
     * True while settings saves are held (this vault's settings file is
     * missing or unreadable). The record and the new book would be lost on
     * reload, after Community had been told, so nothing runs.
     */
    settingsHeld(): boolean;
    now(): string;
}

export interface BookTransferStart {
    transferId: string;
    /** The planned notes, in manuscript order. Needed until every note is written and checked. */
    notes?: readonly PlannedSceneNote[];
    /** The Writing Studio drafts those notes carry (the plan's). Kept in the record when it is made. */
    drafts?: readonly TransferDraftWritten[];
    /** The folder the author chose. Used only when no record exists yet. */
    folder: string;
    title: string;
    /** The new book's act count, from the preview. Used only while the record has none. */
    actCount?: number;
    profileId: string;
    connectionId: string;
}

export type BookTransferProgress =
    | { step: 'writing'; written: number; total: number }
    | { step: 'checking' }
    | { step: 'telling' };

export type BookTransferOutcome =
    | { kind: 'done'; bookId: string; title: string; folder: string }
    | { kind: 'cancelled'; title: string; folder: string }
    /** Stopped on something the author can put right; Continue runs again from the record. */
    | { kind: 'stopped'; message: string; folderGone?: boolean };

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The scene id a note on disk carries, or undefined when it has none or its YAML cannot be read. */
function sceneIdOnDisk(content: string): string | undefined {
    try {
        const text = readFrontmatterText(content);
        return text ? readSceneId(frontmatterValues(text)) : undefined;
    } catch { // SAFE: YAML that cannot be read counts as no scene id, as this function documents
        return undefined;
    }
}

/** A refusal Community sent with its own sentence, shown as it stands. */
function refusalSentence(error: unknown): string | null {
    if (!(error instanceof CommunityShareError)) return null;
    return error.code === BOOK_TRANSFER_FAILED || error.code === 'invalid_response' ? null : error.message;
}

/** Transfers being written right now: the card and the website's link can open one book twice. */
const writing = new Set<string>();

/**
 * Run or continue one transfer. Never throws for a step the author can put
 * right: those come back as `stopped`, with the record kept for Continue.
 */
export async function runBookTransfer(
    deps: BookTransferDeps,
    start: BookTransferStart,
    onProgress: (progress: BookTransferProgress) => void = () => undefined
): Promise<BookTransferOutcome> {
    const transferId = start.transferId.toLowerCase();
    if (deps.settingsHeld()) return { kind: 'stopped', message: t('ui.bookFromCommunity.settingsHeld') };
    if (writing.has(transferId)) return { kind: 'stopped', message: t('ui.bookFromCommunity.alreadyWriting') };
    writing.add(transferId);
    try {
        return await runOnce(deps, { ...start, transferId }, onProgress);
    } finally {
        writing.delete(transferId);
    }
}

async function runOnce(
    deps: BookTransferDeps,
    start: BookTransferStart,
    onProgress: (progress: BookTransferProgress) => void
): Promise<BookTransferOutcome> {
    const { vault, store } = deps;
    const { transferId } = start;
    let record = store.get(transferId);
    if (record?.phase === 'cancelled') return { kind: 'cancelled', title: record.title, folder: record.folder };

    if (record?.folderCreated) {
        // The folder may have been deleted while the run was stopped, and a
        // folder of the author's own made at the same path. Nothing goes into
        // it, and it never becomes this book.
        const disk = await recordedNotesOnDisk(vault, record, start.notes);
        if (!disk.ours) return folderNoLongerTheBooks(deps, transferId, record);
        if (record.phase === 'written' && disk.missing) {
            return { kind: 'stopped', message: t('ui.bookFromCommunity.checkMissing', { note: fileName(disk.missing) }) };
        }
    }

    if (!record) {
        const folder = normalizePath(start.folder);
        if (await vault.exists(folder)) return { kind: 'stopped', message: t('ui.bookFromCommunity.folderAppeared', { folder }), folderGone: true };
        record = {
            schemaVersion: COMMUNITY_BOOK_TRANSFER_SCHEMA_VERSION,
            profileId: start.profileId,
            connectionId: start.connectionId,
            bookId: createBookId(),
            folder,
            title: start.title,
            ...(start.actCount === undefined ? {} : { actCount: start.actCount }),
            folderCreated: false,
            notes: {},
            drafts: (start.drafts ?? []).map(draft => ({ sceneId: draft.sceneId, revision: draft.revision })), // SAFE: a book with no Writing Studio drafts names none
            phase: 'writing',
            startedAt: deps.now(),
        };
        await store.put(transferId, record);
    }

    if (record.phase === 'writing' && start.drafts) {
        // Continue reads the plan again, and a draft may have moved on since
        // the first run. The notes still to write carry the plan's revisions.
        const drafts = draftsCarried(record, start.drafts);
        if (JSON.stringify(drafts) !== JSON.stringify(record.drafts)) {
            record = { ...record, drafts };
            await store.put(transferId, record);
        }
    }

    if (record.phase === 'writing') {
        const notes = start.notes;
        if (!notes) throw new Error('A transfer still writing needs its planned notes.');
        const written = await writeNotes(deps, transferId, record, notes, onProgress);
        if (written.kind !== 'written') return written.outcome;
        record = written.record;
        onProgress({ step: 'checking' });
        const problem = await checkNotes(vault, record, notes);
        if (problem) return { kind: 'stopped', message: problem };
        // A record from before each book had its own act count takes the document's, read again for this run.
        const actCount = record.actCount ?? start.actCount;
        record = { ...record, ...(actCount === undefined ? {} : { actCount }), phase: 'written' };
        await store.put(transferId, record);
    }

    // On the first run and on every Continue: a copy of a note (a sync
    // service, the author) may have come into the folder since the last check.
    const duplicate = await duplicateSceneId(vault, record);
    if (duplicate) return { kind: 'stopped', message: duplicate };

    return tellCommunity(deps, transferId, record, start.notes, onProgress);
}

/**
 * The drafts the book's notes carry: a note already written keeps the revision
 * it was written with; every other note takes the plan's.
 */
function draftsCarried(record: CommunityBookTransferRecord, planned: readonly TransferDraftWritten[]): CommunityBookTransferRecord['drafts'] {
    const written = (draft: TransferDraftWritten) => Boolean(record.notes[draft.sceneId]);
    return [...record.drafts.filter(written), ...planned.filter(draft => !written(draft))]
        .map(draft => ({ sceneId: draft.sceneId, revision: draft.revision }));
}

/**
 * The record's folder is no longer the one this run made. While notes are
 * still being written, Community has not been told: the record goes, and the
 * author picks a folder again. Once they are all written, Community may
 * already have the book under the record's book id, so the record stays
 * until Community answers: it goes when the transfer is still open or has
 * ended there, or when Book Manager already holds the book. Done for this
 * book, or no answer, keeps it, with the author's next step.
 */
async function folderNoLongerTheBooks(
    deps: BookTransferDeps,
    transferId: string,
    record: CommunityBookTransferRecord
): Promise<BookTransferOutcome> {
    if (record.phase === 'written') {
        if (deps.registered(record)) {
            // Book Manager took the book after Community confirmed; only the record was left.
            await deps.store.remove(transferId);
            return { kind: 'done', bookId: record.bookId, title: record.title, folder: record.folder };
        }
        let state: BookTransferState | null;
        try {
            state = await deps.server.state(transferId);
        } catch (error) {
            if (!isBookTransferNotFound(error)) return { kind: 'stopped', message: t('ui.bookFromCommunity.answerLost') };
            state = null;
        }
        if (state?.state !== 'open') {
            const ended = endedOnCommunity(state, record);
            if (ended === false) return { kind: 'stopped', message: t('ui.bookFromCommunity.folderGoneCommunityHasBook', { folder: record.folder }) };
            if (ended === 'unsure') return { kind: 'stopped', message: t('ui.communityShareClient.bookTransferUnexpected') };
        }
    }
    await deps.store.remove(transferId);
    return { kind: 'stopped', message: t('ui.bookFromCommunity.folderChanged', { folder: record.folder }), folderGone: true };
}

async function writeNotes(
    deps: BookTransferDeps,
    transferId: string,
    initial: CommunityBookTransferRecord,
    notes: readonly PlannedSceneNote[],
    onProgress: (progress: BookTransferProgress) => void
): Promise<{ kind: 'written'; record: CommunityBookTransferRecord } | { kind: 'stopped'; outcome: BookTransferOutcome }> {
    const { vault, store } = deps;
    let record = initial;
    if (!record.folderCreated) {
        // No note has been written yet. An empty folder at exactly this path is
        // this run's own, made just before the app closed and the record could
        // say so. Anything else is someone else's: the record goes, and the
        // author picks a name.
        if (await vault.exists(record.folder)) {
            if (!await vault.isEmptyFolder(record.folder)) {
                await store.remove(transferId);
                return { kind: 'stopped', outcome: { kind: 'stopped', message: t('ui.bookFromCommunity.folderAppeared', { folder: record.folder }), folderGone: true } };
            }
        } else {
            try {
                await vault.createFolder(record.folder);
            } catch {
                // Nothing is written yet: the record goes, so the card can be dismissed and the author picks a name.
                await store.remove(transferId);
                return { kind: 'stopped', outcome: { kind: 'stopped', message: t('ui.bookFromCommunity.folderCreateFailed', { folder: record.folder }), folderGone: true } };
            }
        }
        record = { ...record, folderCreated: true };
        await store.put(transferId, record);
    }

    const total = notes.length;
    for (const [index, note] of notes.entries()) {
        onProgress({ step: 'writing', written: index, total });
        if (record.notes[note.sceneId]) continue;
        const path = transferNotePath(record.folder, note.fileName);
        if (await vault.exists(path)) {
            // Written just before the app closed, before the record was saved:
            // the very note planned. Anything else there is not this book's.
            let existing: string | null = null;
            try {
                existing = await vault.read(path);
            } catch {
                existing = null;
            }
            if (existing !== note.content) {
                return { kind: 'stopped', outcome: { kind: 'stopped', message: t('ui.bookFromCommunity.noteNotThisBooks', { note: note.fileName }) } };
            }
        } else {
            try {
                await vault.create(path, note.content);
            } catch (error) {
                const reason = error instanceof Error ? error.message.trim().replace(/\.$/, '') : '';
                const message = reason
                    ? t('ui.bookFromCommunity.noteFailed', { note: note.fileName, reason })
                    : t('ui.bookFromCommunity.noteFailedPlain', { note: note.fileName });
                return { kind: 'stopped', outcome: { kind: 'stopped', message } };
            }
        }
        record = { ...record, notes: { ...record.notes, [note.sceneId]: path } };
        await store.put(transferId, record);
    }
    onProgress({ step: 'writing', written: total, total });
    return { kind: 'written', record };
}

/**
 * Whether the record's folder is still the one this run made, and the first
 * note the record lists that is gone or lost its ID line. The folder is this
 * run's own while a note the record lists is there with its scene ID. Before
 * the record lists any note, it is this run's own while it is empty, or holds
 * a planned note exactly as planned (written just before the app closed,
 * before the record could say so).
 */
async function recordedNotesOnDisk(
    vault: BookTransferVault,
    record: CommunityBookTransferRecord,
    planned: readonly PlannedSceneNote[] | undefined
): Promise<{ ours: boolean; missing: string | null }> {
    const written = Object.entries(record.notes);
    if (written.length === 0) return { ours: await holdsPlannedNote(vault, record.folder, planned), missing: null };
    let present = 0;
    let missing: string | null = null;
    for (const [sceneId, path] of written) {
        let content: string | null = null;
        try {
            content = await vault.read(path);
        } catch {
            content = null;
        }
        if (content !== null && sceneIdOnDisk(content) === sceneId) present++;
        else missing ??= path;
    }
    return { ours: present > 0, missing };
}

async function holdsPlannedNote(vault: BookTransferVault, folder: string, planned: readonly PlannedSceneNote[] | undefined): Promise<boolean> {
    if (!await vault.exists(folder)) return false;
    if (await vault.isEmptyFolder(folder)) return true;
    for (const note of planned ?? []) { // SAFE: without the plan, only an empty folder is known to be this run's
        const path = transferNotePath(folder, note.fileName);
        if (!await vault.exists(path)) continue;
        try {
            if (await vault.read(path) === note.content) return true;
        } catch {
            // Unreadable: not known to be this run's.
        }
    }
    return false;
}

/** Every scene's note, read from disk: present and carrying its own id. */
async function checkNotes(vault: BookTransferVault, record: CommunityBookTransferRecord, notes: readonly PlannedSceneNote[]): Promise<string | null> {
    for (const note of notes) {
        const path = record.notes[note.sceneId];
        let content: string | null = null;
        if (path) {
            try {
                content = await vault.read(path);
            } catch {
                content = null;
            }
        }
        if (content === null || sceneIdOnDisk(content) !== note.sceneId) {
            return t('ui.bookFromCommunity.checkMissing', { note: path ? fileName(path) : note.fileName });
        }
    }
    return null;
}

/** Two notes in the record's folder holding one of the book's scene ids, said in the author's words, or null. */
async function duplicateSceneId(vault: BookTransferVault, record: CommunityBookTransferRecord): Promise<string | null> {
    const wanted = new Set(Object.keys(record.notes));
    const seen = new Set<string>();
    for (const path of await vault.notesIn(record.folder)) {
        let content: string;
        try {
            content = await vault.read(path);
        } catch {
            continue;
        }
        const id = sceneIdOnDisk(content);
        if (!id || !wanted.has(id)) continue;
        if (seen.has(id)) return t('ui.bookFromCommunity.checkDuplicate', { folder: record.folder, id });
        seen.add(id);
    }
    return null;
}

async function tellCommunity(
    deps: BookTransferDeps,
    transferId: string,
    record: CommunityBookTransferRecord,
    notes: readonly PlannedSceneNote[] | undefined,
    onProgress: (progress: BookTransferProgress) => void
): Promise<BookTransferOutcome> {
    // A book added in Book Manager since the preview may now overlap the
    // folder. Said before Community is told, so its editing location stays
    // on Community until the folder can be registered.
    const blocked = deps.registerProblem(record);
    if (blocked) return { kind: 'stopped', message: blocked };
    onProgress({ step: 'telling' });
    // The document's order when it is at hand; the record keeps the same order otherwise.
    const sceneIds = notes ? notes.map(note => note.sceneId) : Object.keys(record.notes);
    let doneError: unknown = null;
    try {
        await deps.server.done(transferId, { pluginBookKey: record.bookId, sceneIds, drafts: record.drafts });
    } catch (error) {
        doneError = error;
    }

    if (doneError !== null) {
        // Refused, or the answer was lost: Community says where this stands.
        let state: BookTransferState | null;
        try {
            state = await deps.server.state(transferId);
        } catch (error) {
            if (!isBookTransferNotFound(error)) return { kind: 'stopped', message: refusalSentence(doneError) ?? t('ui.bookFromCommunity.answerLost') };
            state = null;
        }
        const ended = endedOnCommunity(state, record);
        if (ended === 'unsure') {
            return { kind: 'stopped', message: state?.state === 'open' ? refusalSentence(doneError) ?? t('ui.bookFromCommunity.answerLost') : t('ui.communityShareClient.bookTransferUnexpected') };
        }
        if (ended) {
            // Cancelled, expired, gone, or finished under another book id: the notes stay, the folder is not a book.
            await deps.store.put(transferId, { ...record, phase: 'cancelled' });
            return { kind: 'cancelled', title: record.title, folder: record.folder };
        }
    }

    try {
        await deps.register(record);
    } catch (error) {
        // Community has the book; the record stays `written`, and Continue
        // asks again (done for this book) and registers.
        console.error('Book from Community: Book Manager could not take the book yet:', error);
        return { kind: 'stopped', message: deps.registerProblem(record) ?? t('ui.bookFromCommunity.registerFailed') };
    }
    await deps.store.remove(transferId);
    return { kind: 'done', bookId: record.bookId, title: record.title, folder: record.folder };
}

/**
 * Whether Community has ended this transfer for this book: true when it was
 * cancelled, expired, finished under another book id, or is no longer held
 * (`state` null), false when it was done for this book, `unsure` while it is
 * open or done for a book it does not name.
 */
function endedOnCommunity(state: BookTransferState | null, record: CommunityBookTransferRecord): boolean | 'unsure' {
    if (!state) return true;
    if (state.state === 'open') return 'unsure';
    if (state.state !== 'done') return true;
    // Done names the book it was done for; without that name nothing is assumed.
    if (!state.pluginBookKey) return 'unsure';
    return state.pluginBookKey !== record.bookId;
}

/**
 * The book of a transfer with a record can no longer be read. When Community
 * no longer holds the transfer, or says it ended, the record becomes
 * `cancelled`, so the card offers its dismiss button and says where the notes
 * are. Returns whether it did. A record is never changed on an answer that
 * leaves the transfer open, or on no answer.
 */
export async function settleUnreadableTransfer(
    deps: Pick<BookTransferDeps, 'server' | 'store'>,
    transferId: string,
    readError: unknown
): Promise<boolean> {
    const id = transferId.toLowerCase();
    const record = deps.store.get(id);
    if (!record || record.phase === 'cancelled') return false;
    let state: BookTransferState | null = null;
    if (!isBookTransferNotFound(readError)) {
        try {
            state = await deps.server.state(id);
        } catch (error) {
            if (!isBookTransferNotFound(error)) return false;
        }
    }
    if (endedOnCommunity(state, record) !== true) return false;
    await deps.store.put(id, { ...record, phase: 'cancelled' });
    return true;
}

// ── Obsidian ────────────────────────────────────────────────────────────────

/**
 * Anything in the vault at this path, compared without case: on a file system
 * that ignores case, "the lighthouse" and "The Lighthouse" are one folder.
 */
export function takenInVault(app: App, path: string): boolean {
    const wanted = normalizePath(path).toLowerCase();
    return app.vault.getAllLoadedFiles().some(file => file.path.toLowerCase() === wanted);
}

/**
 * The writer's check before it makes a folder or a note: the vault's list, and
 * then the disk itself, which also answers for a file Obsidian has not listed
 * and for a name Windows would spell another way.
 */
async function takenOnDisk(app: App, path: string): Promise<boolean> {
    return takenInVault(app, path) || await app.vault.adapter.exists(normalizePath(path)); // SAFE: the Vault API answers only for files Obsidian has listed; this asks the disk so nothing unlisted is written over
}

/** A folder Obsidian lists at exactly this path, empty both there and on disk. */
async function emptyFolderAt(app: App, path: string): Promise<boolean> {
    const folder = app.vault.getFolderByPath(normalizePath(path));
    if (!folder || folder.children.length > 0) return false;
    const listed = await app.vault.adapter.list(folder.path); // SAFE: read-only; a folder is taken as the run's own only when the disk, not just Obsidian's list, holds nothing in it
    return listed.files.length === 0 && listed.folders.length === 0;
}

/** A note's text read from disk, not from Obsidian's cache. */
async function readNote(app: App, path: string): Promise<string> {
    const file = app.vault.getFileByPath(normalizePath(path));
    if (!file) throw new Error(`No note at ${path}`);
    return app.vault.read(file);
}

/** The plugin's record of one transfer, saved with the plugin's data. */
function transferStore(plugin: RadialTimelinePlugin): BookTransferStore {
    const save = async (transferId: string, record: CommunityBookTransferRecord | null): Promise<void> => {
        commitCommunityShare(plugin, live => {
            const rest = { ...live.bookTransfers };
            delete rest[transferId];
            return { ...live, bookTransfers: record ? { ...rest, [transferId]: record } : rest };
        });
        await plugin.saveSettings();
    };
    return {
        get: transferId => bookTransferFor(normalizeCommunityShareSettings(plugin.settings.communityShare), transferId),
        put: (transferId, record) => save(transferId.toLowerCase(), record),
        remove: transferId => save(transferId.toLowerCase(), null),
    };
}

/**
 * The act count for a record that has none: every note was written before each
 * book had its own. The book gets as many acts as its notes name, and never
 * fewer than the active book, whose acts it had until then.
 */
async function actCountFromNotes(plugin: RadialTimelinePlugin, record: CommunityBookTransferRecord): Promise<number> {
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    let acts = getConfiguredActCount(plugin.settings, undefined);
    for (const path of Object.values(record.notes)) {
        const text = readFrontmatterText(await readNote(plugin.app, path));
        const act = text ? Number(normalizeFrontmatterKeys(frontmatterValues(text), mappings).Act) : NaN;
        if (Number.isSafeInteger(act)) acts = Math.max(acts, act);
    }
    return acts;
}

/** Book Manager, Keep timeline updated, then the active book. A book already in Book Manager under this id is not added twice. */
async function registerTransferredBook(plugin: RadialTimelinePlugin, record: CommunityBookTransferRecord): Promise<void> {
    const existing = (plugin.settings.books ?? []).find(book => book.id === record.bookId); // SAFE: a vault with no books has none to find
    if (existing) await plugin.setActiveBookId(existing.id);
    else await addBookToManager(plugin, { id: record.bookId, title: record.title, sourceFolder: record.folder }, record.actCount ?? await actCountFromNotes(plugin, record));
    await keepTimelineUpdated(plugin, record.bookId);
}

export function obsidianBookTransferDeps(plugin: RadialTimelinePlugin): BookTransferDeps {
    const { app } = plugin;
    return {
        vault: {
            exists: path => takenOnDisk(app, path),
            isEmptyFolder: path => emptyFolderAt(app, path),
            createFolder: async path => { await app.vault.createFolder(path); },
            create: async (path, content) => { await app.vault.create(path, content); },
            read: path => readNote(app, path),
            notesIn: async folder => app.vault.getMarkdownFiles()
                .filter(file => isPathInFolderScope(file.path, folder))
                .map(file => file.path),
        },
        server: {
            done: (transferId, done) => finishBookTransfer(plugin, transferId, done),
            state: transferId => fetchBookTransferState(plugin, transferId),
        },
        store: transferStore(plugin),
        registerProblem: record => {
            const overlap = getOverlappingBook(plugin.settings.books, record.folder, record.bookId);
            return overlap ? t('ui.bookFromCommunity.folderNowOverlaps', { folder: record.folder, book: overlap.title }) : null;
        },
        register: record => registerTransferredBook(plugin, record),
        registered: record => (plugin.settings.books ?? []).some(book => book.id === record.bookId), // SAFE: a vault with no books holds none
        settingsHeld: () => plugin.isSettingsPersistenceBlocked(),
        now: () => new Date().toISOString(),
    };
}
