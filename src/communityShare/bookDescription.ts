import type RadialTimelinePlugin from '../main';
import type { BookProfile } from '../types/settings';

type Book = Pick<BookProfile, 'id' | 'publicDescription'>;

// Local to this computer. A synced settings file is never an edit request.
// Store an explicit clear as an empty string, distinct from no pending edit.
function editKey(plugin: RadialTimelinePlugin, id: string): string | undefined {
    const profile = plugin.settings.communityShare?.connection?.profileId;
    if (profile) return `rt.community-share.description-edit:${profile}:${id}`;
}

export function requestDescriptionChange(plugin: RadialTimelinePlugin, book: Book): void {
    const key = editKey(plugin, book.id);
    if (key) plugin.app.saveLocalStorage(key, { value: book.publicDescription ?? '', id: crypto.randomUUID() });
}

/** Return a receipt for just this edit, including when a newer edit has the same text. */
export function pendingDescriptionChange(plugin: RadialTimelinePlugin, book: Book): string | undefined {
    const key = editKey(plugin, book.id);
    if (!key) return;
    const pending: unknown = plugin.app.loadLocalStorage?.(key);
    if (!pending || typeof pending !== 'object' || !('id' in pending) || typeof pending.id !== 'string') return;
    if ('value' in pending && pending.value === (book.publicDescription ?? '')) return pending.id;
    plugin.app.saveLocalStorage(key, null);
}

export function finishDescriptionChange(plugin: RadialTimelinePlugin, id: string, sent: string | undefined): void {
    const key = editKey(plugin, id);
    if (!key || !sent) return;
    const pending: unknown = plugin.app.loadLocalStorage(key);
    if (pending && typeof pending === 'object' && 'id' in pending && pending.id === sent) plugin.app.saveLocalStorage(key, null);
}
