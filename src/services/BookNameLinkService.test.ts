/**
 * Community's My Books links to where a book's public name is set:
 * obsidian://radial-timeline-book-name?book=<the book's plugin key>.
 */

import { describe, expect, it } from 'vitest';
import { buildDefaultCommunityShareSettings } from '../communityShare/communityShareSettings';
import { bookNameLinkBook } from './BookNameLinkService';

function plugin() {
    const communityShare = buildDefaultCommunityShareSettings();
    communityShare.connection = { ...communityShare.connection, profileId: 'profile-1', connectionId: 'conn-1' } as never;
    // Book 2 was joined to the card another computer made: Community knows it by that computer's key.
    (communityShare as { recognizedBookKeys?: unknown }).recognizedBookKeys = [
        { profileId: 'profile-1', connectionId: 'conn-1', bookId: 'book-2', key: 'other-computer-key' },
    ];
    return {
        settings: {
            books: [{ id: 'book-1', title: 'Book 1' }, { id: 'book-2', title: 'Book 2' }],
            communityShare,
        },
    };
}

describe('the book name link', () => {
    it('opens the book it names', () => {
        expect(bookNameLinkBook(plugin() as never, { book: 'book-1' })).toBe('book-1');
    });

    it('opens a joined book by the key Community knows it by', () => {
        expect(bookNameLinkBook(plugin() as never, { book: 'other-computer-key' })).toBe('book-2');
    });

    it('finds nothing for a book this vault doesn\'t hold, or no book at all', () => {
        expect(bookNameLinkBook(plugin() as never, { book: 'book-9' })).toBeNull();
        expect(bookNameLinkBook(plugin() as never, {})).toBeNull();
        expect(bookNameLinkBook(plugin() as never, { book: '  ' })).toBeNull();
    });
});
