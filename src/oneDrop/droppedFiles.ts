/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * What a drop or a file picker hands over, as files with their paths.
 */

import { computerManuscript, type ManuscriptFiles } from './readManuscript';

type DiskFile = { path: string; file: File };

const isProject = (name: string): boolean => /\.scriv$/i.test(name);

/** A browser hands a folder over in batches, and an empty batch ends it. */
async function childrenOf(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
    const reader = folder.createReader();
    const children: FileSystemEntry[] = [];
    for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (batch.length === 0) return children;
        children.push(...batch);
    }
}

/**
 * The files of a drop. Call it inside the drop event: the browser forgets the
 * dropped entries once the event is over. A Scrivener project is a folder that
 * can hold thousands of files, so it is noticed by name and never opened.
 */
export function droppedManuscript(transfer: DataTransfer): Promise<ManuscriptFiles> {
    const entries = Array.from(transfer.items)
        .map(item => item.webkitGetAsEntry())
        .filter((entry): entry is FileSystemEntry => entry !== null);
    return readEntries(entries);
}

async function readEntries(entries: FileSystemEntry[]): Promise<ManuscriptFiles> {
    const files: DiskFile[] = [];
    let project = false;
    const walk = async (entry: FileSystemEntry): Promise<void> => {
        if (entry.name.startsWith('.')) return;
        if (isProject(entry.name)) { project = true; return; }
        if (entry.isDirectory) {
            for (const child of await childrenOf(entry as FileSystemDirectoryEntry)) await walk(child); // SAFE: isDirectory says which kind of entry it is
            return;
        }
        const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)); // SAFE: not a directory, so a file entry
        files.push({ path: entry.fullPath.replace(/^\//, ''), file });
    };
    for (const entry of entries) await walk(entry);
    return computerManuscript(files, project);
}

/** The files a file or folder picker returns. */
export function pickedManuscript(list: FileList): ManuscriptFiles {
    return computerManuscript(Array.from(list)
        .filter(file => !file.name.startsWith('.'))
        .map(file => ({ path: file.webkitRelativePath || file.name, file })));
}
