import type { BookProfile } from '../types/settings';

/**
 * A book's public name: its Title in Settings → Publish. An old Public label
 * (8.11.0 and before) stays the public name until the author picks in Publish
 * (Use as Title, or Show the Title): it is what readers saw, 8.11.0 put it
 * before the Title, and the Books name may be a private working name. Nothing
 * changes the name readers see until the author chooses. With neither, the
 * book's name from Settings → Books. Community's book card, the shared timeline
 * and the scene dialogs all use this one rule (Decision 2026-12-14, "One home
 * for a book's public name").
 */
export function publicBookTitle(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string {
    return (book.publicLabel?.trim() || publishTitle?.trim() || book.title || 'Untitled book').slice(0, 140).trim(); // SAFE: an unnamed book needs a title to sync
}
