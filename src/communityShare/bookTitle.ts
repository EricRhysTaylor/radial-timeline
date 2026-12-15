import type RadialTimelinePlugin from '../main';
import type { BookProfile } from '../types/settings';

/** One plugin title, shared by Book details, recovery and book-list sync. */
export function pluginBookTitle(book: Pick<BookProfile, 'title' | 'publicLabel'>): string {
    return (book.publicLabel || book.title || 'Untitled book').slice(0, 140).trim(); // SAFE: an unnamed book needs a title to sync
}

// An edit is intent on this computer. A second computer opening an older
// settings file must not replay it. Keep offline edits until acknowledged.
function editKey(plugin: RadialTimelinePlugin, id: string): string | undefined {
    const profile = plugin.settings.communityShare?.connection?.profileId;
    if (profile) return `rt.community-share.title-edit:${profile}:${id}`;
}

export function requestTitleChange(plugin: RadialTimelinePlugin, book: BookProfile): void {
    const key = editKey(plugin, book.id);
    if (key) plugin.app.saveLocalStorage(key, pluginBookTitle(book));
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
    if (requested === pluginBookTitle(book)) return true;
    plugin.app.saveLocalStorage(key, null);
    return false;
}

export function clearTitleChange(plugin: RadialTimelinePlugin, id: string): void {
    const key = editKey(plugin, id);
    if (key) plugin.app.saveLocalStorage(key, null);
}
