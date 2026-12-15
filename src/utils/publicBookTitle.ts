import type { BookProfile } from '../types/settings';

/**
 * A book's public name: its Title in Settings → Publish. A book with no Title
 * keeps an old Public label as its public name until the author clicks Use as
 * Title: that label is what readers saw, and the Books name may be a private
 * working name. With neither, the book's name from Settings → Books. Community's
 * book card, the shared timeline and the scene dialogs all use this one rule
 * (Decision 2026-12-14, "One home for a book's public name").
 */
export function publicBookTitle(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string {
    return (publishTitle?.trim() || book.publicLabel?.trim() || book.title || 'Untitled book').slice(0, 140).trim(); // SAFE: an unnamed book needs a title to sync
}
