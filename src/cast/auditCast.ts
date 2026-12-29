import { normalizePath, type App, type TFile } from 'obsidian';
import type { RadialTimelineSettings } from '../types';
import { getActiveBook, getBookIdForPath } from '../utils/books';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { isSceneClassFrontmatter } from '../utils/sceneIds';
import { entityFolderFor } from '../utils/entityNotes';
import { characterLinkParts } from '../onboarding/extraction';
import { basename } from '../utils/paths';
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
    const notes = app.vault.getMarkdownFiles();
    const withoutExtension = (path: string) => path.replace(/\.md$/i, '');
    const sameName = new Map<string, number>();
    for (const { path } of notes) {
        const name = basename(withoutExtension(path)).toLowerCase();
        sameName.set(name, (sameName.get(name) ?? 0) + 1); // SAFE: counter; a first note counts from zero
    }
    const files = notes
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
            // Plain text becomes the link the importer would write for it.
            const text = link ? { target: link[1].trim(), display: basename(link[1].trim()) } : characterLinkParts(original);
            if (!text?.target) continue;
            // Resolve links from their own scene. Identical labels in different
            // folders can belong to entirely different people.
            const note = link ? app.metadataCache.getFirstLinkpathDest(text.target, file.path)
                : app.vault.getFileByPath(normalizePath(bioFolder + '/' + text.target + '.md'));
            const notePath = note && withoutExtension(note.path);
            const target = notePath ? (sameName.get(note.basename.toLowerCase()) === 1 ? note.basename : notePath) : text.target;
            const key = note ? note.path : (link ? 'link:' : 'text:') + text.target;
            let person = members.get(key);
            if (!person) {
                person = { key, target, name: note?.basename ?? text.display, appearances: [] };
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
                original, display: link ? link[2]?.trim() || person.name : text.display });
        }
    }
    return { title: book.title, members: [...members.values()] };
}
