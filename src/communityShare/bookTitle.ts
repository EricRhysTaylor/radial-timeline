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

export function hasTitleChange(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    const key = editKey(plugin, book.id);
    return !!key && plugin.app.loadLocalStorage?.(key) === pluginBookTitle(book);
}

export function clearTitleChange(plugin: RadialTimelinePlugin, id: string): void {
    const key = editKey(plugin, id);
    if (key) plugin.app.saveLocalStorage(key, null);
}
