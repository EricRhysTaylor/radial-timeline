import type { BookProfile } from '../types/settings';
import { DEFAULT_BOOK_TITLE } from './books';
import { linkText } from './linkText';

const PUBLIC_NAME_MAX = 140;

/** A name's words as readers may see them: a link leaves as its shown text, never its vault path. */
function shownName(value: string | undefined): string {
    return linkText(value ?? '').slice(0, PUBLIC_NAME_MAX).trim(); // SAFE: an unset name has no text
}

/** A name for readers, or undefined: the starter "Untitled Manuscript" is no name at all. */
export function readerName(value: string | undefined): string | undefined {
    const name = shownName(value);
    return name && name !== DEFAULT_BOOK_TITLE ? name : undefined;
}

/** The book still has an old Public label the author has not settled. */
export function hasOldLabel(book: Pick<BookProfile, 'publicLabel'>): boolean {
    return Boolean(book.publicLabel?.trim());
}

/**
 * An old Public label that is no name for readers ("Untitled Manuscript"). It
 * still holds back the Title and the Books name, which the author may never
 * have meant to share, so neither goes out until the author chooses.
 */
export function publicNameHeld(book: Pick<BookProfile, 'publicLabel'>): boolean {
    return hasOldLabel(book) && !readerName(book.publicLabel);
}

/**
 * The name the author chose for readers: the Title in Settings → Publish. A
 * book from before 9.0.0 with an old Public label keeps that label, over a
 * different Title too, until the author clicks Use as Title or sends the Title
 * (Eric, 2026-12-24): the label is what readers saw, and the Title may be a
 * name the author never chose to share. No new label can be made. Undefined
 * when the author chose neither. The weekly report uses this alone: it never
 * names a book by its Books name.
 */
export function chosenPublicName(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    return hasOldLabel(book) ? readerName(book.publicLabel) : readerName(publishTitle);
}

/** The Title an old Public label is kept in front of: both are set, and they differ. */
export function titleBehindLabel(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    const title = readerName(publishTitle);
    return hasOldLabel(book) && title && title !== shownName(book.publicLabel) ? title : undefined;
}

/** The book's name for readers, or undefined when it has none: an unsettled label, or only a placeholder. */
export function knownPublicName(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    return chosenPublicName(book, publishTitle) ?? (publicNameHeld(book) ? undefined : readerName(book.title));
}

/**
 * A book's public name: the name the author chose (chosenPublicName), else the
 * book's name from Settings → Books. Community's book card, the shared timeline
 * and the scene dialogs all use this one rule (Decision 2026-12-14, "One home
 * for a book's public name").
 */
export function publicBookTitle(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string {
    return knownPublicName(book, publishTitle) ?? 'Untitled book'; // SAFE: an unnamed book needs a title to sync
}
