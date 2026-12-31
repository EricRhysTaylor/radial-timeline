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
 * - Undo takes away each note that is still word for word what this import made.
 *   Any other stays. No note goes, or is written again, on a guess.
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
import { createBookId, getOverlappingBook } from '../utils/books';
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
        /** The folder, when nothing is left in it. */
        trashEmptyFolder(path: string): Promise<void>;
    };
    /** The saved import. One at a time. */
    saved: {
        read(): Promise<string | null>;
        write(text: string): Promise<void>;
        remove(): Promise<void>;
    };
    /** The book in Book Manager this folder would overlap, by title, or null. A book with this very folder counts, on disk or not. */
    overlap(folder: string): string | null;
    /** This book is in the settings file on disk. */
    registered(bookId: string): Promise<boolean>;
    /** Book Manager, then the timeline's book. When it is not in the settings file afterwards, it is not in memory either. */
    register(plan: PlannedImport): Promise<void>;
    /** How many acts the timeline shows. */
    shownActs(): number;
    /** True while settings saves are held, so a new book would be lost on reload. */
    settingsHeld(): boolean;
}

export type ImportOutcome =
    /** `shorter` notes hold only the start of their scene: a write was cut off, or the author cut the end. */
    | { kind: 'done'; plan: PlannedImport; shorter: string[] }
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
    return tooManyActs(actCount, getConfiguredActCount(settings, undefined));
}

function tooManyActs(actCount: number, shown: number): string | null {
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
    return { schemaVersion: IMPORT_SCHEMA_VERSION, bookId: createBookId(), title: book.title, folder: book.folder, actCount: book.actCount, notes };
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
    const tooMany = tooManyActs(plan.actCount, deps.shownActs());
    if (tooMany) return { kind: 'refused', message: tooMany };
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
    await forget(deps, plan);
    return { kind: 'refused', message: outcome.message };
}

/** Write what is still missing of a book, and add it to Book Manager. A note that is there is never touched. */
export async function finishImport(deps: ImportDeps, plan: PlannedImport, onProgress: Progress = () => undefined): Promise<ImportOutcome> {
    const { vault } = deps;
    const stopped = (message: string): ImportOutcome => ({ kind: 'stopped', plan, message });
    if (deps.settingsHeld()) return stopped(t('ui.oneDrop.settingsHeld'));
    if (!await isSaved(deps, plan)) return { kind: 'refused', message: t('ui.oneDrop.savedGone') };
    const shown = deps.shownActs();
    if (plan.actCount > shown) return stopped(t('ui.oneDrop.tooManyActsToFinish', { acts: t('ui.oneDrop.acts', { count: plan.actCount }), shown }));
    const inside = deps.overlap(plan.folder);
    if (inside) return stopped(t('ui.onboardingModal.containsRegisteredBook', { title: inside }));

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
    const copies = copiesIn(onDisk);
    if (copies) return stopped(copies);

    for (const [index, note] of plan.notes.entries()) {
        onProgress(index, plan.notes.length);
        if (onDisk.has(note.sceneId)) continue;
        const path = transferNotePath(plan.folder, note.fileName);
        try {
            if (await vault.exists(path)) return stopped(t('ui.oneDrop.noteInTheWay', { note: note.fileName }));
            await vault.create(path, note.content);
        } catch (error) {
            return stopped(t('ui.oneDrop.noteFailed', { note: note.fileName, reason: reasonOf(error) }));
        }
    }
    onProgress(plan.notes.length, plan.notes.length);

    const written = await notesOnDisk(vault, plan);
    const lost = plan.notes.find(note => !written.has(note.sceneId));
    if (lost) return stopped(t('ui.oneDrop.noteLost', { note: lost.fileName }));
    const copied = copiesIn(written);
    if (copied) return stopped(copied);

    const overlap = deps.overlap(plan.folder);
    if (overlap) return stopped(t('ui.onboardingModal.containsRegisteredBook', { title: overlap }));
    if (!await isSaved(deps, plan)) return { kind: 'refused', message: t('ui.oneDrop.savedGone') };
    try {
        await deps.register(plan);
    } catch (error) {
        return stopped(t('ui.oneDrop.registerFailed', { reason: reasonOf(error) }));
    }
    await forget(deps, plan);
    return { kind: 'done', plan, shorter: plan.notes.flatMap(note => (written.get(note.sceneId) ?? []).filter(found => found.content !== note.content && note.content.startsWith(found.content)).map(found => found.path)) }; // SAFE: every note was just found
}

/** Two notes with one scene ID are one scene to the timeline. Which is the copy is the author's to say. */
function copiesIn(found: Map<string, NoteOnDisk[]>): string | null {
    const copies = [...found.values()].find(notes => notes.length > 1);
    return copies ? t('ui.oneDrop.noteCopied', { names: copies.map(note => basename(note.path)).join(', ') }) : null;
}

/**
 * Take back what a stopped import made: each note that is still word for word
 * what it wrote, looked at again right before it goes. Returns the notes that
 * stay. A failure partway leaves the rest for the next try.
 */
export async function undoImport(deps: ImportDeps, plan: PlannedImport): Promise<{ kept: string[] }> {
    const { vault } = deps;
    if (!await isSaved(deps, plan)) throw new Error(t('ui.oneDrop.savedGone'));
    if (await deps.registered(plan.bookId)) throw new Error(t('ui.oneDrop.savedGone'));
    const found = await notesOnDisk(vault, plan);
    for (const { sceneId, content } of plan.notes) {
        const notes = found.get(sceneId) ?? []; // SAFE: a note that was never written has nothing to undo
        // Which of two copies is the author's can't be told, so both stay.
        if (notes.length !== 1) continue;
        const inside = deps.overlap(plan.folder);
        if (inside) throw new Error(t('ui.onboardingModal.containsRegisteredBook', { title: inside }));
        if (await vault.read(notes[0].path) === content) await vault.trashNote(notes[0].path);
    }
    const kept = new Set([...(await notesOnDisk(vault, plan)).values()].flat().map(note => note.path));
    for (const { fileName } of plan.notes) {
        const path = transferNotePath(plan.folder, fileName);
        if (await vault.exists(path)) kept.add(path);
    }
    await vault.trashEmptyFolder(plan.folder);
    await forget(deps, plan);
    return { kept: [...kept] };
}

/** The saved import is still this one: no other tab or computer finished it, undid it or began another. */
const isSaved = async (deps: ImportDeps, plan: PlannedImport): Promise<boolean> => await deps.saved.read() === JSON.stringify(plan);

interface NoteOnDisk { path: string; content: string }

/** Where each planned note is, by its scene ID. More than one when somebody copied it. */
async function notesOnDisk(vault: ImportDeps['vault'], plan: PlannedImport): Promise<Map<string, NoteOnDisk[]>> {
    const found = new Map<string, NoteOnDisk[]>();
    const planned = new Set(plan.notes.map(note => note.sceneId));
    for (const path of await vault.notesIn(plan.folder)) {
        const content = await vault.read(path);
        const sceneId = sceneIdOnDisk(content);
        if (sceneId && planned.has(sceneId)) found.set(sceneId, [...(found.get(sceneId) ?? []), { path, content }]); // SAFE: a scene's first note starts its list
    }
    return found;
}

/** How many of the book's notes are in the vault. */
export async function countWritten(deps: ImportDeps, plan: PlannedImport): Promise<number> {
    return (await notesOnDisk(deps.vault, plan)).size;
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
    if (await deps.registered(plan.bookId)) {
        await forget(deps, plan);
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
    if (plan?.schemaVersion !== IMPORT_SCHEMA_VERSION || !isText(plan.bookId) || !isText(plan.title) || !isText(plan.folder) || !Number.isSafeInteger(plan.actCount) || !Array.isArray(plan.notes)) return null;
    return plan.notes.every(note => isText(note?.sceneId) && isText(note.fileName) && isText(note.content)) ? plan as PlannedImport : null; // SAFE: each member was just checked
}

/** A saved import left behind is dropped the next time it is read, once its book is in Book Manager. */
async function forget(deps: ImportDeps, plan: PlannedImport): Promise<void> {
    try {
        if (await isSaved(deps, plan)) await deps.saved.remove();
    } catch (error) {
        console.error('One drop: the saved import could not be removed:', error);
    }
}

// ── Obsidian ────────────────────────────────────────────────────────────────

export function obsidianImportDeps(plugin: RadialTimelinePlugin): ImportDeps {
    const { app } = plugin;
    const { adapter } = app.vault; // SAFE: the saved import lives in the plugin's own folder, outside the vault's file list; only the adapter reaches it
    const savedPath = `${plugin.pluginFolder()}/one-drop-import.json`;
    const registered = async (bookId: string): Promise<boolean> => {
        const onDisk = await plugin.loadData() as Partial<RadialTimelineSettings> | null; // SAFE: only the books' IDs are read, and a file without books has none
        return (onDisk?.books ?? []).some(book => book.id === bookId); // SAFE: as above
    };
    return {
        vault: {
            ...newBookVault(app),
            trashNote: async path => {
                const file = app.vault.getFileByPath(path);
                if (file) await app.fileManager.trashFile(file);
            },
            trashEmptyFolder: async path => {
                const folder = app.vault.getFolderByPath(path);
                if (!folder) return;
                const listed = await adapter.list(path); // SAFE: read-only; asks the disk, so a file Obsidian doesn't list keeps the folder
                if (listed.folders.length === 0 && listed.files.every(file => basename(file) === '.DS_Store')) await app.fileManager.trashFile(folder);
            },
        },
        saved: {
            read: async () => await adapter.exists(savedPath) ? adapter.read(savedPath) : null,
            write: text => adapter.write(savedPath, text),
            remove: async () => { if (await adapter.exists(savedPath)) await adapter.remove(savedPath); },
        },
        overlap: folder => getOverlappingBook(plugin.settings.books, folder)?.title ?? null, // SAFE: null says the folder overlaps no book
        registered,
        shownActs: () => getConfiguredActCount(plugin.settings, undefined),
        register: async plan => {
            const { activeBookId, timelineScope } = plugin.settings;
            let problem = new Error(t('ui.oneDrop.bookNotSaved'));
            try {
                await addBookToManager(plugin, { id: plan.bookId, title: plan.title, sourceFolder: plan.folder, homeTimeZone: thisComputerZoneName() });
            } catch (error) {
                if (error instanceof Error) problem = error;
            }
            // The file has the last word: a save can fail after it, or be put off.
            if (await registered(plan.bookId)) return;
            // A book in memory alone would look added, and be gone after a restart.
            Object.assign(plugin.settings, { books: (plugin.settings.books ?? []).filter(book => book.id !== plan.bookId), activeBookId, timelineScope }); // SAFE: no list means nothing was added
            throw problem;
        },
        settingsHeld: () => plugin.isSettingsPersistenceBlocked(),
    };
}
