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
 * - Undo takes away the notes this import made, and keeps one the author changed.
 *
 * The vault and the saved book are passed in, so tests can stop at any step.
 */

import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { nameProblem, sceneNumberWidth, transferNoteName, transferNotePath } from '../communityShare/bookTransferPlan';
import { addBookToManager } from '../onboarding/addBook';
import { newBookVault, sceneIdOnDisk, type NewBookVault } from '../onboarding/newBookVault';
import { basename } from '../onboarding/paths';
import type { SceneProposal } from '../onboarding/OnboardingService';
import { importedSceneNote } from '../timetable/sceneIntakeTemplate';
import type { RadialTimelineSettings } from '../types/settings';
import { getConfiguredActCount } from '../utils/acts';
import { getOverlappingBook } from '../utils/books';

const IMPORT_SCHEMA_VERSION = 1;

export interface PlannedNote {
    sceneId: string;
    fileName: string;
    content: string;
}

/** A book on its way into the vault: all that finishing it needs. */
export interface PlannedImport {
    schemaVersion: typeof IMPORT_SCHEMA_VERSION;
    title: string;
    folder: string;
    actCount: number;
    /** In reading order. */
    notes: PlannedNote[];
}

export interface ImportDeps {
    vault: NewBookVault & {
        /** To the trash, as the author's Obsidian does it. */
        trashNote(path: string): Promise<void>;
        /** This note was made right after the one before it (null for the first), and nobody saved it since. */
        isFromImport(path: string, before: string | null): Promise<boolean>;
        /** The folder and these notes in it, all at once. Returns false, and leaves it, when it holds anything else. */
        trashFolder(path: string, notes: readonly string[]): Promise<boolean>;
    };
    /** The saved import. One at a time. */
    saved: {
        read(): Promise<string | null>;
        write(text: string): Promise<void>;
        remove(): Promise<void>;
    };
    /** The registered book this folder would overlap, by title, or null. A book with this very folder counts, on disk or not. */
    overlap(folder: string): string | null;
    registered(folder: string): boolean;
    /** Book Manager, then the timeline's book. When that can't be saved, the book is in neither. */
    register(plan: PlannedImport): Promise<void>;
    /** True while settings saves are held, so a new book would be lost on reload. */
    settingsHeld(): boolean;
}

export type ImportOutcome =
    /** `rewritten` notes were cut short and written again. `shorter` ones miss text of the scene, because somebody changed them. */
    | { kind: 'done'; plan: PlannedImport; rewritten: string[]; shorter: string[] }
    /** Nothing was made. */
    | { kind: 'refused'; message: string }
    /** Part of the book is in the vault. It can be finished or undone. */
    | { kind: 'stopped'; plan: PlannedImport; message: string };

type Progress = (written: number, total: number) => void;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).trim().replace(/\.$/, '');

/**
 * Why this book's acts can't be shown yet. One act count serves every book in the
 * vault: raising it would change the others, and the timeline folds the acts above
 * it into the last one. Goes away when each book has its own (pull request 358).
 */
export function actsProblem(settings: RadialTimelineSettings, actCount: number): string | null {
    const shown = getConfiguredActCount(settings);
    return actCount > shown ? t('ui.oneDrop.tooManyActs', { acts: t('ui.oneDrop.acts', { count: actCount }), shown }) : null;
}

/** The notes the import will make, each with its text and its own scene ID. */
export function planImport(book: { title: string; folder: string; actCount: number; proposals: readonly SceneProposal[] }, settings: RadialTimelineSettings): PlannedImport {
    const scenes = book.proposals.map((proposal, index) => ({ ...proposal, order: index + 1 }));
    const width = sceneNumberWidth(scenes);
    const notes = scenes.map(scene => {
        if (!scene.frontmatter) throw new Error(t('ui.oneDrop.sceneUnreadable', { title: scene.title }));
        const content = importedSceneNote(scene.frontmatter, scene.body, settings);
        const sceneId = sceneIdOnDisk(content);
        if (!sceneId) throw new Error(t('ui.oneDrop.sceneUnreadable', { title: scene.title }));
        return { sceneId, fileName: `${transferNoteName(scene, width)}.md`, content };
    });
    return { schemaVersion: IMPORT_SCHEMA_VERSION, title: book.title, folder: book.folder, actCount: book.actCount, notes };
}

/** Why a new book can't go in this folder, or null. */
async function folderProblem(deps: ImportDeps, folder: string): Promise<string | null> {
    const overlap = deps.overlap(folder);
    if (overlap) return t('ui.onboardingModal.containsRegisteredBook', { title: overlap });
    if (nameProblem(basename(folder))) return t('ui.oneDrop.folderFailed', { folder });
    return await deps.vault.exists(folder) ? t('ui.onboardingScrivenerReview.folderTaken', { name: basename(folder) }) : null;
}

/** Write a new book. */
export async function importBook(deps: ImportDeps, plan: PlannedImport, onProgress: Progress = () => undefined): Promise<ImportOutcome> {
    if (deps.settingsHeld()) return { kind: 'refused', message: t('ui.oneDrop.settingsHeld') };
    const text = JSON.stringify(plan);
    try {
        const unfinished = await unfinishedImport(deps);
        if (unfinished) return { kind: 'stopped', plan: unfinished, message: t('ui.oneDrop.finishFirst') };
        const problem = await folderProblem(deps, plan.folder);
        if (problem) return { kind: 'refused', message: problem };
        await deps.saved.write(text);
        if (await deps.saved.read() !== text) throw new Error(t('ui.oneDrop.savedDiffers'));
    } catch (error) {
        return { kind: 'refused', message: t('ui.oneDrop.saveFailed', { reason: reasonOf(error) }) };
    }
    const outcome = await finishImport(deps, plan, onProgress);
    if (outcome.kind !== 'stopped' || await deps.vault.exists(plan.folder)) return outcome;
    // Not even the folder was made, so there is nothing to finish.
    await forget(deps);
    return { kind: 'refused', message: outcome.message };
}

/** Write what is still missing of a book, and add it to Book Manager. */
export async function finishImport(deps: ImportDeps, plan: PlannedImport, onProgress: Progress = () => undefined): Promise<ImportOutcome> {
    const { vault } = deps;
    const stopped = (message: string): ImportOutcome => ({ kind: 'stopped', plan, message });
    // A book on this folder is the one this import added before it stopped.
    const overlapping = (): string | null => {
        const title = deps.registered(plan.folder) ? null : deps.overlap(plan.folder);
        return title === null ? null : t('ui.onboardingModal.containsRegisteredBook', { title });
    };
    if (deps.settingsHeld()) return stopped(t('ui.oneDrop.settingsHeld'));
    if (!await isSaved(deps, plan)) return { kind: 'refused', message: t('ui.oneDrop.savedGone') };
    const inside = overlapping();
    if (inside) return stopped(inside);

    if (!await vault.exists(plan.folder)) {
        try {
            await vault.createFolder(plan.folder);
        } catch (error) {
            console.error('One drop: the book folder could not be made:', error);
            return stopped(t('ui.oneDrop.folderFailed', { folder: plan.folder }));
        }
    }
    const onDisk = await notesOnDisk(vault, plan);
    // The folder this import made is empty, or has one of its notes. Any other is the author's own.
    if (onDisk.size === 0 && !await vault.isEmptyFolder(plan.folder)) return stopped(t('ui.oneDrop.folderNotOurs', { folder: plan.folder }));

    const rewritten: string[] = [];
    for (const [index, note] of plan.notes.entries()) {
        onProgress(index, plan.notes.length);
        const path = transferNotePath(plan.folder, note.fileName);
        let isWriting = false;
        try {
            const found = onDisk.get(note.sceneId);
            if (found?.state === 'cut') {
                await vault.trashNote(found.paths[0]);
                rewritten.push(note.fileName);
            } else if (found) continue;
            if (await vault.exists(path)) return stopped(t('ui.oneDrop.noteInTheWay', { note: note.fileName }));
            isWriting = true;
            await vault.create(path, note.content);
        } catch (error) {
            // What a failed write leaves behind goes at once, while there is no doubt whose it is.
            if (isWriting) await removeCut(vault, path, note.content);
            return stopped(t('ui.oneDrop.noteFailed', { note: note.fileName, reason: reasonOf(error) }));
        }
    }
    onProgress(plan.notes.length, plan.notes.length);

    const written = await notesOnDisk(vault, plan);
    const lost = plan.notes.find(note => !written.has(note.sceneId) || written.get(note.sceneId)?.state === 'cut');
    if (lost) return stopped(t('ui.oneDrop.noteLost', { note: lost.fileName }));

    const overlap = overlapping();
    if (overlap) return stopped(overlap);
    try {
        await deps.register(plan);
    } catch (error) {
        return stopped(t('ui.oneDrop.registerFailed', { reason: reasonOf(error) }));
    }
    await forget(deps);
    return { kind: 'done', plan, rewritten, shorter: [...written.values()].filter(note => note.isShorter).flatMap(note => note.paths) };
}

async function removeCut(vault: ImportDeps['vault'], path: string, content: string): Promise<void> {
    try {
        const left = await vault.exists(path) ? await vault.read(path) : content;
        if (left !== content && content.startsWith(left)) await vault.trashNote(path);
    } catch (error) {
        console.error('One drop: a note cut short could not be removed:', error);
    }
}

/**
 * Take back what a stopped import made. Returns the notes that stay because the
 * author changed them. A failure partway leaves the rest for the next try.
 */
export async function undoImport(deps: ImportDeps, plan: PlannedImport): Promise<{ kept: string[] }> {
    const { vault } = deps;
    if (!await isSaved(deps, plan)) throw new Error(t('ui.oneDrop.savedGone'));
    const kept: string[] = [];
    const made: Array<{ path: string; content: string }> = [];
    for (const { state, paths, content } of (await notesOnDisk(vault, plan)).values()) {
        if (state === 'changed') kept.push(...paths);
        else made.push({ path: paths[0], content });
    }
    // Read again right before each goes: a change can arrive while the others are read.
    const isAsItWas = async (note: { path: string; content: string }): Promise<boolean> => await vault.read(note.path) === note.content;
    const allAsTheyWere = (await Promise.all(made.map(isAsItWas))).every(Boolean);
    if (!allAsTheyWere || !await vault.trashFolder(plan.folder, made.map(note => note.path))) {
        for (const note of made) {
            if (await isAsItWas(note)) await vault.trashNote(note.path);
            else kept.push(note.path);
        }
    }
    await deps.saved.remove();
    return { kept };
}

/** The saved import is still this one: no other tab or computer finished it, undid it or began another. */
const isSaved = async (deps: ImportDeps, plan: PlannedImport): Promise<boolean> => await deps.saved.read() === JSON.stringify(plan);

interface NoteOnDisk {
    /** More than one when somebody copied the note. */
    paths: string[];
    /** The text of the first. */
    content: string;
    /** `cut` is a write that failed partway. `changed` is the author's by now. */
    state: 'whole' | 'changed' | 'cut';
    /** The start of the planned text and no more. */
    isShorter: boolean;
}

/**
 * Where each planned note is, by its scene ID.
 *
 * The author cutting the end of a scene and a write that failed partway leave
 * the same text. Notes are written in order, so only the last one there can be a
 * failed write, and only when it was made right after the one before it and not
 * saved since. Any doubt makes it the author's.
 */
async function notesOnDisk(vault: ImportDeps['vault'], plan: PlannedImport): Promise<Map<string, NoteOnDisk>> {
    const found = new Map<string, NoteOnDisk>();
    const planned = new Map(plan.notes.map(note => [note.sceneId, note]));
    const byPath = new Map(plan.notes.map(note => [transferNotePath(plan.folder, note.fileName), note]));
    for (const path of await vault.notesIn(plan.folder)) {
        const content = await vault.read(path);
        const here = byPath.get(path);
        const isShorter = !!here && here.content !== content && here.content.startsWith(content);
        const note = isShorter ? here : planned.get(sceneIdOnDisk(content) ?? ''); // SAFE: a note with no scene ID is none of the planned ones
        if (!note) continue;
        const before = found.get(note.sceneId);
        found.set(note.sceneId, before
            // Which of two copies is the author's can't be told, so both are.
            ? { ...before, paths: [...before.paths, path], state: 'changed', isShorter: false }
            : { paths: [path], content, state: content === note.content ? 'whole' : 'changed', isShorter });
    }
    const inOrder = plan.notes.flatMap(note => found.get(note.sceneId) ?? []); // SAFE: a note that is not on disk has no place in the list
    const last = inOrder[inOrder.length - 1];
    const before = inOrder[inOrder.length - 2]?.paths[0] ?? null; // SAFE: null says it is the only one
    if (last?.isShorter && await vault.isFromImport(last.paths[0], before)) last.state = 'cut';
    return found;
}

/** How many of the book's notes are in the vault. */
export async function countWritten(deps: ImportDeps, plan: PlannedImport): Promise<number> {
    return [...(await notesOnDisk(deps.vault, plan)).values()].filter(note => note.state !== 'cut').length;
}

/** The import that stopped partway, or null. One that got as far as Book Manager is over. */
export async function unfinishedImport(deps: ImportDeps): Promise<PlannedImport | null> {
    const text = await deps.saved.read();
    if (text === null) return null;
    const plan = parsePlan(text);
    if (!plan) {
        // Saved before anything is made, so a save that was cut off means there is nothing to finish.
        console.error('One drop: the saved import could not be read.');
        return null;
    }
    if (deps.registered(plan.folder) && await countWritten(deps, plan) === plan.notes.length) {
        await forget(deps);
        return null;
    }
    return plan;
}

function parsePlan(text: string): PlannedImport | null {
    let plan: Partial<PlannedImport> | null;
    try {
        plan = JSON.parse(text) as Partial<PlannedImport> | null; // SAFE: every member is checked below
    } catch { // SAFE: text that is no JSON is no saved import, which the caller reports
        return null;
    }
    const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
    if (plan?.schemaVersion !== IMPORT_SCHEMA_VERSION || !isText(plan.title) || !isText(plan.folder) || !Number.isSafeInteger(plan.actCount) || !Array.isArray(plan.notes)) return null;
    return plan.notes.every(note => isText(note?.sceneId) && isText(note.fileName) && isText(note.content)) ? plan as PlannedImport : null; // SAFE: each member was just checked
}

/** A saved import left behind is dropped the next time it is read, once its book is in Book Manager. */
async function forget(deps: ImportDeps): Promise<void> {
    try {
        await deps.saved.remove();
    } catch (error) {
        console.error('One drop: the saved import could not be removed:', error);
    }
}

// ── Obsidian ────────────────────────────────────────────────────────────────

export function obsidianImportDeps(plugin: RadialTimelinePlugin): ImportDeps {
    const { app } = plugin;
    const { adapter } = app.vault; // SAFE: the saved import lives in the plugin's own folder, outside the vault's file list; only the adapter reaches it
    const savedPath = `${plugin.pluginFolder()}/one-drop-import.json`;
    const bookIn = (folder: string) => (plugin.settings.books ?? []).find(book => book.sourceFolder === folder); // SAFE: a vault with no books has none to find
    return {
        vault: {
            ...newBookVault(app),
            isFromImport: async (path, before) => {
                const made = app.vault.getFileByPath(path)?.stat;
                const previous = before ? app.vault.getFileByPath(before)?.stat.ctime : (await adapter.stat(savedPath))?.mtime;
                if (!made || previous === undefined) return false;
                // Some editors save by putting a new file in place, and sync does too. Neither falls in the import's own seconds.
                return Math.abs(made.mtime - made.ctime) < 1000 && Math.abs(made.ctime - previous) < 2000;
            },
            trashNote: async path => {
                const file = app.vault.getFileByPath(path);
                if (file) await app.fileManager.trashFile(file);
            },
            trashFolder: async (path, notes) => {
                const folder = app.vault.getFolderByPath(path);
                if (!folder) return false;
                const listed = await adapter.list(path); // SAFE: read-only; asks the disk, so a file Obsidian doesn't list keeps the folder
                if (listed.folders.length > 0 || listed.files.some(file => !notes.includes(file) && basename(file) !== '.DS_Store')) return false;
                await app.fileManager.trashFile(folder);
                return true;
            },
        },
        saved: {
            read: async () => await adapter.exists(savedPath) ? adapter.read(savedPath) : null,
            write: text => adapter.write(savedPath, text),
            remove: async () => { if (await adapter.exists(savedPath)) await adapter.remove(savedPath); },
        },
        overlap: folder => getOverlappingBook(plugin.settings.books, folder)?.title ?? null, // SAFE: null says the folder overlaps no book
        registered: folder => bookIn(folder) !== undefined,
        register: async plan => {
            const book = bookIn(plan.folder);
            if (book) { await plugin.setActiveBookId(book.id); return; }
            const { books, activeBookId, timelineScope } = plugin.settings;
            try {
                await addBookToManager(plugin, { title: plan.title, sourceFolder: plan.folder });
            } catch (error) {
                // A book in memory alone would look added, and be gone after a restart.
                Object.assign(plugin.settings, { books, activeBookId, timelineScope });
                throw error;
            }
        },
        settingsHeld: () => plugin.isSettingsPersistenceBlocked(),
    };
}
