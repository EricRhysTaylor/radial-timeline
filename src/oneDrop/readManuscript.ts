/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Reading a dropped manuscript, in memory. The files come from a folder in the
 * vault or straight from the computer; either way they become one
 * ManuscriptFiles and one readManuscript call. The file reader Community and
 * the plugin will share replaces readManuscript. Nothing here writes.
 */

import { getFrontMatterInfo, parseYaml, TFile, TFolder, type App } from 'obsidian';
import { DocxParseError, ingestDocxFile } from '../onboarding/adapters/docxAdapter';
import type { ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import { ingestMarkdownFolder } from '../onboarding/adapters/mdAdapter';
import {
    findScrivenerOutline,
    hasTitleColumn,
    ingestScrivenerFolder,
    isSnapshotFolderName,
    parseOutlineSidecar,
    type OutlineFile,
    type ScrivenerProblem,
} from '../onboarding/adapters/scrivenerAdapter';
import { ingestSingleFile } from '../onboarding/adapters/singleFileAdapter';
import { detectFlow, fileExtension, isProseFileName } from '../onboarding/importFlow';
import { t } from '../i18n';
import { isSceneClassFrontmatter } from '../utils/sceneIds';

export interface ManuscriptFile {
    /** Path as the author sees it: from the vault's root, or from the dropped folder. */
    path: string;
    text: () => Promise<string>;
    bytes: () => Promise<ArrayBuffer>;
}

export interface ManuscriptFiles {
    /** The folder or file the author chose, for the book's first title. */
    name: string;
    /** The folder in the vault, or '' for files from the computer. */
    vaultFolder: string;
    files: ManuscriptFile[];
    outline: () => Promise<OutlineFile | null>;
    /** A Scrivener project (.scriv) was among what was dropped. */
    scrivenerProject: boolean;
}

export type ManuscriptReading =
    | { kind: 'read'; model: ManuscriptModel; outlineName: string | null; warnings: string[]; fromScrivener: boolean }
    /** The parts of an export disagree; the author can go on anyway. */
    | { kind: 'problems'; problems: ScrivenerProblem[] }
    | { kind: 'stopped'; message: string; showExportHelp: boolean };

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const isScrivenerProject = (path: string): boolean => /\.scriv(\/|$)/i.test(path);
const inSnapshots = (path: string): boolean => path.split('/').slice(0, -1).some(isSnapshotFolderName);

/** A file name without its extension or leading number, or a folder name as it is. */
export function titleFromSource(name: string): string {
    return name.replace(/\.(docx|md|txt|html?)$/i, '').trim();
}

export function vaultManuscript(app: App, folder: TFolder): ManuscriptFiles {
    const files: ManuscriptFile[] = [];
    const walk = (current: TFolder): void => {
        for (const child of current.children) {
            if (child instanceof TFolder) walk(child);
            else if (child instanceof TFile) files.push({ path: child.path, text: () => app.vault.cachedRead(child), bytes: () => app.vault.readBinary(child) });
        }
    };
    walk(folder);
    return {
        name: folder.name, vaultFolder: folder.path, files: files.filter(file => !isScrivenerProject(file.path)),
        outline: () => findScrivenerOutline(app, folder.path), scrivenerProject: files.some(file => isScrivenerProject(file.path)),
    };
}

/** One document that sits in the vault. */
export function vaultDocument(app: App, file: TFile): ManuscriptFiles {
    return {
        name: file.name, vaultFolder: file.parent?.isRoot() === false ? file.parent.path : '',
        files: [{ path: file.path, text: () => app.vault.cachedRead(file), bytes: () => app.vault.readBinary(file) }],
        outline: () => Promise.resolve(null), scrivenerProject: false,
    };
}

/** Files from the computer. `scrivenerProject` is set when a .scriv was dropped, which is never walked. */
export function computerManuscript(entries: Array<{ path: string; file: File }>, scrivenerProject = false): ManuscriptFiles {
    const files = entries.filter(({ path }) => !isScrivenerProject(path))
        .map(({ path, file }) => ({ path, text: () => file.text(), bytes: () => file.arrayBuffer() }));
    const top = files.map(({ path }) => path.split('/')).find(parts => parts.length > 1)?.[0];
    return {
        name: top ?? (files.length > 0 ? files[0].path : ''), // SAFE: loose files carry no folder, so the first file names the book
        vaultFolder: '', files,
        outline: async () => {
            for (const file of files) {
                if (fileExtension(file.path) !== 'csv') continue;
                const text = await file.text();
                const outline = parseOutlineSidecar(text);
                if (outline && hasTitleColumn(outline)) return { name: fileName(file.path), text };
            }
            return null;
        },
        scrivenerProject: scrivenerProject || entries.some(({ path }) => isScrivenerProject(path)),
    };
}

function frontmatterOf(content: string): Record<string, unknown> | null {
    const info = getFrontMatterInfo(content);
    if (!info.exists) return null;
    try {
        const parsed: unknown = parseYaml(info.frontmatter);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null; // SAFE: checked to be a plain object
    } catch {
        return null; // Properties that are not valid YAML: the note's text still reads.
    }
}

const stopped = (message: string, showExportHelp = false): ManuscriptReading => ({ kind: 'stopped', message, showExportHelp });

/** Read the chosen files into a manuscript. */
export async function readManuscript(source: ManuscriptFiles, options: { importAnyway?: boolean } = {}): Promise<ManuscriptReading> {
    const prose = source.files.filter(file => isProseFileName(fileName(file.path)) && !inSnapshots(file.path));
    if (prose.length === 0) {
        return source.scrivenerProject ? stopped(t('ui.oneDrop.scrivenerProject'), true) : stopped(t('ui.oneDrop.nothingToRead'));
    }
    const outline = await source.outline();
    const flow = detectFlow(prose.map(file => fileName(file.path)), outline?.name ?? null)?.flow;
    if (flow === 'docx' || flow === 'single') {
        const [only] = prose;
        const name = fileName(only.path);
        try {
            const model = flow === 'docx' ? ingestDocxFile(name, await only.bytes()) : ingestSingleFile(name, await only.text());
            if (!model.chapters.some(chapter => chapter.scenes.some(scene => scene.rawText.trim()))) return stopped(t('ui.oneDrop.nothingToRead'));
            return { kind: 'read', model, outlineName: null, warnings: [], fromScrivener: false };
        } catch (error) {
            if (error instanceof DocxParseError) return stopped(t('ui.oneDrop.wordUnreadable', { name }));
            throw error;
        }
    }

    const notes = prose.filter(file => /^(md|txt)$/.test(fileExtension(file.path)));
    if (notes.length === 0) return stopped(t('ui.oneDrop.oneWordFile'));
    // Notes in subfolders are read in folder order, as an export is.
    const nested = new Set(notes.map(file => file.path.slice(0, file.path.lastIndexOf('/') + 1))).size > 1;
    const read = await Promise.all(notes.map(async file => ({ path: file.path, fileName: fileName(file.path), content: await file.text() })));
    if (read.some(file => isSceneClassFrontmatter(frontmatterOf(file.content) ?? undefined))) return stopped(t('ui.oneDrop.alreadyScenes'));
    if (flow === 'folder' && !nested) {
        const toc = source.files.find(file => fileName(file.path).toLowerCase() === 'toc.md');
        const result = await ingestMarkdownFolder({
            listNotes: () => Promise.resolve(read.map(file => ({ ...file, frontmatter: frontmatterOf(file.content) }))),
            readToc: () => toc ? toc.text() : Promise.resolve(null),
        }, source.vaultFolder);
        return result.kind === 'ok'
            ? { kind: 'read', model: result.model, outlineName: null, warnings: [], fromScrivener: false }
            : stopped(t('ui.oneDrop.needsOrder'));
    }
    const result = await ingestScrivenerFolder({
        listSceneFiles: () => Promise.resolve(read),
        readSidecar: () => Promise.resolve(outline),
    }, source.vaultFolder || source.name, options);
    if (result.kind === 'empty') return stopped(t('ui.oneDrop.nothingToRead'), true);
    if (result.kind === 'problems') return result;
    return { kind: 'read', model: result.model, outlineName: result.outlineName, warnings: result.warnings, fromScrivener: true };
}
