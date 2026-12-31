/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The vault as a book's new folder needs it: what is taken, new notes, and what
 * is on disk. Shared by one drop and Book from Community, and passed in so a
 * test can stop either at any step.
 */

import { normalizePath, type App } from 'obsidian';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { isPathInFolderScope } from '../utils/pathScope';
import { readSceneId } from '../utils/sceneIds';

export interface NewBookVault {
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

/** The scene id a note on disk carries, or undefined when it has none or its YAML cannot be read. */
export function sceneIdOnDisk(content: string): string | undefined {
    try {
        const text = readFrontmatterText(content);
        return text ? readSceneId(frontmatterValues(text)) : undefined;
    } catch { // SAFE: YAML that cannot be read counts as no scene id, as this function documents
        return undefined;
    }
}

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

export function newBookVault(app: App): NewBookVault {
    return {
        exists: path => takenOnDisk(app, path),
        isEmptyFolder: path => emptyFolderAt(app, path),
        createFolder: async path => { await app.vault.createFolder(path); },
        create: async (path, content) => { await app.vault.create(path, content); },
        read: path => readNote(app, path),
        notesIn: async folder => app.vault.getMarkdownFiles()
            .filter(file => isPathInFolderScope(file.path, folder))
            .map(file => file.path),
    };
}
