import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';

// Book IDs also identify notes, settings and history locally. A confirmation
// on a second computer must change neither those IDs nor the first computer's
// key on Community. Translate only at the request/response boundary.
export function communityBookKeys(plugin: RadialTimelinePlugin) {
    const connection = plugin.settings.communityShare?.connection;
    const recognizedBookKeys = plugin.settings.communityShare?.recognizedBookKeys;
    const sent = new Map<string, string>();
    const received = new Map<string, string>();
    if (connection?.profileId && connection.connectionId && Array.isArray(recognizedBookKeys)) {
        const ids = new Set(plugin.settings.books?.map(book => book.id));
        for (const link of recognizedBookKeys) {
            if (link?.profileId !== connection.profileId || link.connectionId !== connection.connectionId || !ids.has(link.bookId)) continue;
            if (!validBookKey(link.key) || ids.has(link.key) || received.has(link.key) || sent.has(link.bookId)) {
                throw new Error(t('ui.communityShareSection.bookTitleChanged'));
            }
            sent.set(link.bookId, link.key);
            received.set(link.key, link.bookId);
        }
    }
    return {
        send: (id: string) => sent.get(id) ?? id, // SAFE: an unmatched vault book uses its own unchanged ID
        local: (key: string) => received.get(key) ?? key, // SAFE: unmapped keys already identify the local book
    };
}

export function validBookKey(key: unknown): key is string {
    return typeof key === 'string' && key.length > 0 && key.length <= 120 && key === key.trim();
}

export function rememberCommunityBookKey(plugin: RadialTimelinePlugin, bookId: string, key: string): void {
    const settings = plugin.settings.communityShare;
    if (!settings) throw new Error(t('ui.communityShareSection.bookTitleChanged'));
    const { profileId, connectionId } = settings.connection;
    const keys = communityBookKeys(plugin);
    if (!profileId || !connectionId || !validBookKey(key) ||
        plugin.settings.books?.some(other => other.id !== bookId && (other.id === key || keys.send(other.id) === key))) {
        throw new Error(t('ui.communityShareSection.bookTitleChanged'));
    }
    const links = Array.isArray(settings.recognizedBookKeys) ? settings.recognizedBookKeys : [];
    settings.recognizedBookKeys = links.filter(link =>
        link?.profileId !== profileId || link.connectionId !== connectionId || link.bookId !== bookId);
    if (bookId !== key) settings.recognizedBookKeys.push({ profileId, connectionId, bookId, key });
}
