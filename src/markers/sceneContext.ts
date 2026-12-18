import { Editor, getFrontMatterInfo, MarkdownView, normalizePath, TFile } from 'obsidian';
import { EditorView } from '@codemirror/view';
import type RadialTimelinePlugin from '../main';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { extractBodyAfterFrontmatter } from '../utils/frontmatterDocument';
import { isPathInFolderScope } from '../utils/pathScope';
import { compareManuscriptTitles } from '../utils/sceneHelpers';
import { readSceneId } from '../utils/sceneIds';
import { capturePassage, uniqueScene } from './model';
import { t } from '../i18n';
import { getBookIdForPath, getSagaBooks } from '../utils/books';

export interface MarkerScene {
    file: TFile;
    id: string | undefined;
    kind: unknown;
}

export function booksForFile<T extends { sourceFolder: string }>(path: string, books: readonly T[]): T[] {
    return books.filter(book => isPathInFolderScope(path, book.sourceFolder));
}

export function markerScene(plugin: RadialTimelinePlugin, file: TFile): MarkerScene {
    const raw = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
    const metadata = raw && normalizeFrontmatterKeys(raw, getActiveFrontmatterMappings(plugin.settings));
    return { file, id: readSceneId(metadata), kind: metadata?.Class };
}

export function bookNotes(plugin: RadialTimelinePlugin, folder: string): MarkerScene[] {
    return plugin.app.vault.getMarkdownFiles()
        .filter(file => isPathInFolderScope(file.path, folder))
        .map(file => markerScene(plugin, file))
        .sort((a, b) => compareManuscriptTitles(a.file.basename, b.file.basename) || a.file.path.localeCompare(b.file.path));
}

/** A setup can move across the saga without moving its callback. Never guess on duplicate IDs. */
export function callbackScenes(plugin: RadialTimelinePlugin, folder: string, local: MarkerScene[], ids: Set<string>) {
    const found = new Map<string, MarkerScene | undefined>();
    if (!ids.size) return found;
    const add = (scene: MarkerScene) => {
        if (!scene.id || !ids.has(scene.id)) return;
        const valid = scene.kind === 'Scene' || scene.kind === 'Sketch';
        found.set(scene.id, valid && !found.has(scene.id) ? scene : undefined);
    };
    const owner = getBookIdForPath(plugin.settings.books, folder);
    for (const scene of local) {
        if (owner && getBookIdForPath(plugin.settings.books, scene.file.path) === owner) add(scene);
    }
    const saga = getSagaBooks(plugin.settings);
    if (saga.some(book => book.id === owner) && saga.length > 1) {
        const included = new Set(saga.map(book => book.id));
        for (const file of plugin.app.vault.getMarkdownFiles()) {
            if (isPathInFolderScope(file.path, folder)) continue;
            const book = getBookIdForPath(plugin.settings.books, file.path);
            if (book && included.has(book)) add(markerScene(plugin, file));
        }
    }
    return found;
}

/** Another note in the book has this scene's ID, so a marker can't tell them apart. */
export class DuplicateSceneIdError extends Error {
    constructor(readonly file: TFile, readonly bookFolder: string, readonly id: string, readonly others: readonly TFile[]) {
        super(others.length === 1
            ? t('markers.duplicateIdOne', { note: others[0].basename })
            : t('markers.duplicateIdMany', { count: others.length }));
    }
}

export function resolveCapture(plugin: RadialTimelinePlugin, file: TFile): { bookId: string; bookFolder: string; sourceSceneId: string } {
    const books = booksForFile(file.path, plugin.settings.books);
    if (books.length !== 1) throw new Error(t(books.length ? 'markers.ambiguousBook' : 'markers.noBook'));
    const scene = markerScene(plugin, file);
    if (scene.kind !== 'Scene') throw new Error(t('markers.openScene'));
    if (!scene.id) throw new Error(t('markers.noId'));
    const bookFolder = normalizePath(books[0].sourceFolder);
    const notes = bookNotes(plugin, bookFolder);
    if (uniqueScene(notes, scene.id)?.file !== file) {
        const others = notes.filter(note => note.id === scene.id && note.file !== file).map(note => note.file);
        if (!others.length) throw new Error(t('markers.noId'));
        throw new DuplicateSceneIdError(file, bookFolder, scene.id, others);
    }
    return { bookId: books[0].id, bookFolder, sourceSceneId: scene.id };
}

export function proseBody(source: string): string {
    return extractBodyAfterFrontmatter(source, getFrontMatterInfo(source));
}

export function selectedPassage(editor: Editor) {
    const source = editor.getValue();
    const body = proseBody(source);
    const start = source.length - body.length;
    return capturePassage(body, editor.posToOffset(editor.getCursor('from')) - start,
        editor.posToOffset(editor.getCursor('to')) - start);
}

export function findEditorView(plugin: RadialTimelinePlugin, editor: Editor): EditorView | null {
    let found: EditorView | null = null;
    plugin.app.workspace.iterateAllLeaves(leaf => {
        if (leaf.view instanceof MarkdownView && leaf.view.editor === editor) {
            const host = leaf.view.contentEl.querySelector('.cm-editor');
            if (host?.instanceOf(HTMLElement)) found = EditorView.findFromDOM(host);
        }
    });
    return found;
}

export function describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
