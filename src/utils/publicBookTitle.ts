import type { BookProfile } from '../types/settings';

const PUBLIC_NAME_MAX = 140;

/**
 * The name the author chose for readers: the Title in Settings → Publish. A
 * book with no Title keeps an old Public label until the author clicks Use as
 * Title: that label is what readers saw, and the Books name may be a private
 * working name. With a Title, the label is ignored. Undefined when the author
 * chose neither. The weekly report uses this alone: it never names a book by
 * its Books name.
 */
export function chosenPublicName(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    const name = (typeof publishTitle === 'string' ? publishTitle.trim() : '') || book.publicLabel?.trim();
    return name ? name.slice(0, PUBLIC_NAME_MAX).trim() : undefined;
}

/**
 * A book's public name: the name the author chose (chosenPublicName), else the
 * book's name from Settings → Books. Community's book card, the shared timeline
 * and the scene dialogs all use this one rule (Decision 2026-12-14, "One home
 * for a book's public name").
 */
export function publicBookTitle(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string {
    return chosenPublicName(book, publishTitle) ?? (book.title?.trim() || 'Untitled book').slice(0, PUBLIC_NAME_MAX).trim(); // SAFE: an unnamed book needs a title to sync
}
