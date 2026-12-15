import type { BookProfile } from '../types/settings';

/**
 * A book's public name: its Title in Settings → Publish, or the book's name
 * from Settings → Books when Publish has none. The title page, Community's
 * book card, the shared timeline and the scene dialogs all use this one rule
 * (Decision 2026-12-14, "One home for a book's public name").
 */
export function publicBookTitle(book: Pick<BookProfile, 'title'>, publishTitle: string | undefined): string {
    return (publishTitle?.trim() || book.title || 'Untitled book').slice(0, 140).trim(); // SAFE: an unnamed book needs a title to sync
}
