import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
// Used only inside functions, so the import cycle with the client is safe.
import { CommunityShareError } from './communityShareClient';

type BookKeyLink = NonNullable<NonNullable<RadialTimelinePlugin['settings']['communityShare']>['recognizedBookKeys']>[number];

const warnedLinks = new Set<string>();

// Book IDs also identify notes, settings and history locally. A confirmation
// on a second computer must change neither those IDs nor the first computer's
// key on Community. Translate only at the request/response boundary.
//
// A link belongs to the Community profile that confirmed the match, not to one
// connection: Community keys books by profile, so a disconnect and a new code
// on the same account keep the link. Test and live profiles never share an ID.
export function communityBookKeys(plugin: RadialTimelinePlugin) {
    const profileId = plugin.settings.communityShare?.connection?.profileId;
    const recognizedBookKeys = plugin.settings.communityShare?.recognizedBookKeys;
    const sent = new Map<string, string>();
    const received = new Map<string, string>();
    if (profileId && Array.isArray(recognizedBookKeys)) {
        const ids = new Set(plugin.settings.books?.map(book => book.id));
        const links = recognizedBookKeys.filter((link): link is BookKeyLink =>
            link?.profileId === profileId && typeof link.bookId === 'string' && ids.has(link.bookId));
        // A link that could send one local book under another's key is never
        // used. Only that book falls back to its own ID; Community then asks
        // the same-book question again, and the answer saves a fresh link.
        const keyUses = new Map<string, number>();
        const bookUses = new Map<string, number>();
        for (const link of links) {
            keyUses.set(link.key, (keyUses.get(link.key) ?? 0) + 1); // SAFE: first sighting of this key
            bookUses.set(link.bookId, (bookUses.get(link.bookId) ?? 0) + 1); // SAFE: first sighting of this book
        }
        for (const link of links) {
            if (!validBookKey(link.key) || ids.has(link.key) || keyUses.get(link.key) !== 1 || bookUses.get(link.bookId) !== 1) {
                // Every request reads the links: say it once per bad link, not once per request.
                const warning = JSON.stringify([link.profileId, link.bookId, link.key]);
                if (!warnedLinks.has(warning)) {
                    warnedLinks.add(warning);
                    console.warn('Community Share: a saved book link was skipped because it conflicts with another book.');
                }
                continue;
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

/**
 * Save the original Community key Community returned for a confirmed match,
 * under the profile that asked. Throws, saving nothing, when the key is
 * unusable or another book in this vault already sends it.
 */
export function rememberCommunityBookKey(plugin: RadialTimelinePlugin, profileId: string, bookId: string, key: string): void {
    const settings = plugin.settings.communityShare;
    if (!settings || !profileId) throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
    if (!validBookKey(key)) throw new CommunityShareError('book_key_refused', t('ui.communityShareSection.bookKeyRefused'));
    const keys = settings.connection.profileId === profileId ? communityBookKeys(plugin) : null;
    if (plugin.settings.books?.some(other => other.id !== bookId && (other.id === key || keys?.send(other.id) === key))) {
        throw new CommunityShareError('book_key_refused', t('ui.communityShareSection.bookKeyRefused'));
    }
    const links = Array.isArray(settings.recognizedBookKeys) ? settings.recognizedBookKeys : [];
    settings.recognizedBookKeys = links.filter(link => link?.profileId !== profileId || link.bookId !== bookId);
    if (bookId !== key) settings.recognizedBookKeys.push({ profileId, bookId, key });
}
