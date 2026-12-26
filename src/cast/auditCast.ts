import { normalizePath, type App, type TFile } from 'obsidian';
import type { RadialTimelineSettings } from '../types';
import { getActiveBook, getBookIdForPath } from '../utils/books';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { isSceneClassFrontmatter } from '../utils/sceneIds';
import { entityFolderFor } from '../utils/entityNotes';
import type { CastMember } from './castReview';

function strings(value: unknown): string[] {
    return (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === 'string' && !!v.trim());
}

/** Snapshot only. The preview has no plugin, file handles, edit callbacks or AI access. */
export function auditCast(app: App, settings: RadialTimelineSettings) {
    const book = getActiveBook(settings);
    if (!book?.sourceFolder) return null;
    const members = new Map<string, CastMember>();
    const mappings = getActiveFrontmatterMappings(settings);
    const folder = normalizePath(book.sourceFolder);
    const bioFolder = entityFolderFor(folder, 'character');
    const fields = (file: TFile) => normalizeFrontmatterKeys(app.metadataCache.getFileCache(file)?.frontmatter ?? {}, mappings); // SAFE: a file without metadata supplies no cast fields.
    const files = app.vault.getMarkdownFiles()
        .filter(file => getBookIdForPath(settings.books, file.path) === book.id)
        .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    let scene = 0;
    for (const file of files) {
        const fm = fields(file);
        if (!isSceneClassFrontmatter(fm)) continue;
        const links = strings(fm.Character);
        scene++;
        for (const original of links) {
            const link = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]$/.exec(original.trim());
            if (!link && /[[\]|]/.test(original)) continue;
            const path = (link?.[1] ?? original).trim();
            // Resolve links from their own scene. Identical labels in different
            // folders can belong to entirely different people.
            if (!path) continue;
            const note = link ? app.metadataCache.getFirstLinkpathDest(path, file.path)
                : app.vault.getFileByPath(normalizePath(bioFolder + '/' + path + '.md'));
            const target = note ? note.path.replace(/\.md$/i, '') : path;
            const key = note ? note.path : (link ? 'link:' : 'text:') + path;
            let person = members.get(key);
            if (!person) {
                person = { key, target, name: note?.basename ?? path, appearances: [] };
                if (note) {
                    const profile = fields(note);
                    person.bio = {
                        path: note.path, aliases: strings(profile.aliases ?? profile.Aliases),
                        book: strings(profile.Book).join(', '),
                        character: strings(profile.Class).some(value => value.toLowerCase() === 'character')
                    };
                }
                members.set(key, person);
            }
            person.appearances.push({ scene, title: file.path.slice(folder.length + 1),
                original, display: link?.[2]?.trim() || person.name });
        }
    }
    return { title: book.title, members: [...members.values()] };
}
