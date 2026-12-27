import { normalizePath } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { RT_SYSTEM_FOLDER } from '../utils/systemFolder';
import { booksForFile } from './sceneContext';

export const DEFAULT_MARKER_FOLDER = 'Markers';

function unavailable(): never {
    throw new Error(t('markers.folderUnavailable'));
}

/** Validate before normalizing. A synced capture is not permission to create an arbitrary path. */
export function markerDestination(plugin: RadialTimelinePlugin, id: string, relative: string, allowNew = false): string {
    const books = plugin.settings.books;
    const book = books.find(b => b.id === id);
    const vault = plugin.app.vault;
    if (!book?.sourceFolder || typeof relative !== 'string') return unavailable();
    const root = normalizePath(book.sourceFolder);
    let path = relative ? root + '/' + relative : root;
    // Existing registered book names may contain punctuation that is legal on
    // the author's device. Only the new relative preference has portable-name rules.
    const parts = relative ? relative.split('/') : [];
    if (parts.some(p => !p || p.trim() !== p || p.startsWith('.') || p.endsWith('.') || /[\\:*?"<>|\r\n]/.test(p))
        || /[\\\r\n]/.test(book.sourceFolder)
        || root.split('/').some(part => !part || part === '.' || part === '..')
        || (root.toLowerCase() === RT_SYSTEM_FOLDER.toLowerCase() && !!relative)
        || normalizePath(path) !== path
        || !vault.getFolderByPath(root)) return unavailable();
    if (relative === DEFAULT_MARKER_FOLDER && !vault.getFolderByPath(path)) {
        // The author's folder may already be there as "markers". Most disks treat the two names as one folder.
        const sameName = vault.getAllLoadedFiles().filter(file => file.path.toLowerCase() === path.toLowerCase());
        if (sameName.length === 1 && sameName[0].path.startsWith(root + '/') && vault.getFolderByPath(sameName[0].path)) path = sameName[0].path;
    }
    const owners = booksForFile(path + '/marker.md', books);
    if (owners.length !== 1 || owners[0].id !== id) return unavailable();
    const folder = vault.getFolderByPath(path);
    if (folder && (!folder.path || folder.path === path)) return path;
    if (allowNew && relative === DEFAULT_MARKER_FOLDER && !vault.getFileByPath(path)
        && !vault.getAllLoadedFiles().some(file => file.path.toLowerCase() === path.toLowerCase())) return path;
    return unavailable();
}

/** Pin a relative folder to the capture so a later settings change cannot redirect a retry. */
export function captureDestination(plugin: RadialTimelinePlugin, id: string) {
    const markerFolder = plugin.settings.books.find(book => book.id === id)?.markerFolder ?? '';
    markerDestination(plugin, id, markerFolder, true);
    return markerFolder ? { markerFolder } : {};
}

export async function prepareMarkerFolder(plugin: RadialTimelinePlugin, id: string, relative: string) {
    const path = markerDestination(plugin, id, relative, true);
    if (relative === DEFAULT_MARKER_FOLDER && !plugin.app.vault.getFolderByPath(path)) {
        try {
            await plugin.app.vault.createFolder(path);
        } catch (error) {
            if (!plugin.app.vault.getFolderByPath(path)) throw error;
        }
    }
    if (markerDestination(plugin, id, relative) !== path) return unavailable();
    return path;
}
