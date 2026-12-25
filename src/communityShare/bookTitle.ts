import type RadialTimelinePlugin from '../main';
import { bookPublishTitle } from '../publishing/activeBookNotes';
import type { BookProfile } from '../types/settings';
import { chosenPublicName, hasOldLabel, publicBookTitle, readerName, titleBehindLabel } from '../utils/publicBookTitle';

/** The public name of a book in this vault (publicBookTitle), read from its Book Details note. */
export function pluginBookTitle(plugin: RadialTimelinePlugin, book: Pick<BookProfile, 'title' | 'publicLabel' | 'sourceFolder'>): string {
    return publicBookTitle(book, bookPublishTitle(plugin, book));
}

// An edit is intent on this computer. A second computer opening an older
// settings file must not replay it. Keep offline edits until acknowledged.
function editKey(plugin: RadialTimelinePlugin, id: string): string | undefined {
    const profile = plugin.settings.communityShare?.connection?.profileId;
    if (profile) return `rt.community-share.title-edit:${profile}:${id}`;
}

/**
 * After the author renames a book in Books: ask Community to take the new
 * name only while it is the public name. A Title in Publish names the book
 * instead. So does an old Public label until the author clicks Use as Title:
 * it is the name readers saw, and a Books name is a private working name
 * until the author chooses it.
 */
export function requestBooksRename(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    if (hasOldLabel(book) || chosenPublicName(book, bookPublishTitle(plugin, book))) return false;
    requestTitleChange(plugin, book);
    return true;
}

/**
 * Ask Community to take this name for the book on the next book-list sync.
 * `title` is the name just saved: the note's cache may not hold it yet.
 */
export function requestTitleChange(plugin: RadialTimelinePlugin, book: BookProfile, title: string = pluginBookTitle(plugin, book)): void {
    const key = editKey(plugin, book.id);
    if (key) plugin.app.saveLocalStorage(key, title);
}

/**
 * Whether this computer asked to rename the book to its current title. A
 * request for another title is stale (the title changed again without one) and
 * is dropped, so a title that later returns to it is not renamed by accident.
 */
export function hasTitleChange(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    const key = editKey(plugin, book.id);
    if (!key) return false;
    const requested: unknown = plugin.app.loadLocalStorage?.(key);
    if (requested === null || requested === undefined) return false;
    if (requested === pluginBookTitle(plugin, book)) return true;
    // Obsidian may not have read the Title yet. Kept until it has, for forgetLabelIfChosen.
    if (hasOldLabel(book) && !bookPublishTitle(plugin, book)) return false;
    plugin.app.saveLocalStorage(key, null);
    return false;
}

export function clearTitleChange(plugin: RadialTimelinePlugin, id: string): void {
    const key = editKey(plugin, id);
    if (key) plugin.app.saveLocalStorage(key, null);
}

/** The author chose the Title as the public name: the old Public label is no longer kept. */
export async function forgetLegacyLabel(plugin: RadialTimelinePlugin, book: BookProfile): Promise<void> {
    delete book.publicLabel;
    await plugin.persistBookSettings();
}

/**
 * Forget an old Public label when the author already chose the Title over it,
 * as a Title saved in 9.0.0 or later did: Community shows the Title
 * (`shown`), or a rename to it is waiting on this computer. That rename stays.
 */
export async function forgetLabelIfChosen(plugin: RadialTimelinePlugin, book: BookProfile, shown: string | undefined): Promise<void> {
    const title = titleBehindLabel(book, bookPublishTitle(plugin, book));
    if (!title) return;
    const key = editKey(plugin, book.id);
    const requested: unknown = key ? plugin.app.loadLocalStorage?.(key) : undefined;
    const waiting = typeof requested === 'string' && readerName(requested) === title;
    if (!waiting && readerName(shown) !== title) return;
    if (waiting) requestTitleChange(plugin, book, title);
    await forgetLegacyLabel(plugin, book);
}
