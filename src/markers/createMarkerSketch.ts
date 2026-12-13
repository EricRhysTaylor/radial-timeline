import { normalizePath, stringifyYaml } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { createSketchNote } from '../timetable/createSketchNote';
import { authorKeyFor } from '../timetable/timetableFiles';
import { safeTitle } from '../utils/noteTitle';
import { ensureReferenceIdFrontmatter, generateSceneId } from '../utils/sceneIds';
import { type ManuscriptMarker, uniqueScene } from './model';
import { bookNotes, booksForFile } from './sceneContext';

export async function createMarkerSketch(plugin: RadialTimelinePlugin, marker: ManuscriptMarker, title: string): Promise<string> {
    const { vault } = plugin.app;
    const folder = marker.bookFolder;
    const name = safeTitle(title).slice(0, 100).replace(/^[. ]+|[. ]+$/g, '');
    if (!name) throw new Error(t('markers.sketchTitleRequired'));

    const notes = bookNotes(plugin, folder);
    const source = uniqueScene(notes, marker.sourceSceneId);
    if (!source || (source.kind !== 'Scene' && source.kind !== 'Sketch') || !vault.getFolderByPath(folder)) {
        throw new Error(t('markers.changed'));
    }

    const existingLower = new Set(vault.getAllLoadedFiles().map(file => file.path.toLowerCase()));
    let path = `${folder}/${name}.md`;
    for (let counter = 2; vault.getAbstractFileByPath(path) || existingLower.has(path.toLowerCase()); counter++) {
        path = `${folder}/${name} ${counter}.md`;
    }
    const books = plugin.settings.books;
    const sourceBooks = booksForFile(source.file.path, books);
    const destinationBooks = booksForFile(path, books);
    if (sourceBooks.length !== 1 || destinationBooks.length !== 1 || sourceBooks[0] !== destinationBooks[0]
        || normalizePath(sourceBooks[0].sourceFolder) !== folder) throw new Error(t('markers.changed'));

    const ids = new Set(notes.map(note => note.id));
    let id = generateSceneId();
    while (ids.has(id)) id = generateSceneId();
    const { frontmatter } = ensureReferenceIdFrontmatter({ [authorKeyFor('Class', plugin.settings)]: 'Sketch' }, { providedId: id });
    await createSketchNote(plugin, path, `---\n${stringifyYaml(frontmatter)}---\n\n`, null);
    return id;
}
