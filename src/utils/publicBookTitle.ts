import type { BookProfile } from '../types/settings';
import { DEFAULT_BOOK_TITLE } from './books';
import { linkText } from './linkText';

const PUBLIC_NAME_MAX = 140;
/** Link syntax linkText could not take apart: what is left may hold a vault path or an address. */
const LINK_LEFT = /\[\[|\]\]|\]\(/;

/** A name's words as readers may see them, or undefined when there are none or a link is still in them. */
export function shownName(value: string | undefined): string | undefined {
    const name = linkText(value ?? ''); // SAFE: an unset name has no text
    return LINK_LEFT.test(name) ? undefined : name.slice(0, PUBLIC_NAME_MAX).trim() || undefined;
}

/** A name for readers, or undefined: the starter "Untitled Manuscript" is no name at all. */
export function readerName(value: string | undefined): string | undefined {
    const name = shownName(value);
    return name === DEFAULT_BOOK_TITLE ? undefined : name;
}

/** The Title's text, readable or not. The starter "Untitled Manuscript" is not one. */
function titleText(publishTitle: string | undefined): string | undefined {
    const text = publishTitle?.trim();
    return text && text !== DEFAULT_BOOK_TITLE ? text : undefined;
}

/**
 * A book from before 9.0.0 with an old Public label that is not its Title: the
 * author hasn't chosen between them, so this vault has no name of its own for
 * the book and the name Community shows stays (Eric, 2026-12-24). Only the
 * author's click in Settings → Publish ends that. No new label can be made.
 */
export function labelUnsettled(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): boolean {
    if (!book.publicLabel?.trim()) return false;
    const title = readerName(publishTitle);
    return !title || title !== readerName(book.publicLabel);
}

/**
 * The name the author chose for readers: the Title in Settings → Publish.
 * Undefined when there is none, or an old Public label is not settled. The
 * weekly report uses this alone: it never names a book by its Books name.
 */
export function chosenPublicName(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    return labelUnsettled(book, publishTitle) ? undefined : readerName(publishTitle);
}

/** The Title an old Public label differs from, when it is a name for readers. */
export function titleBehindLabel(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    return labelUnsettled(book, publishTitle) ? readerName(publishTitle) : undefined;
}

/** The old Public label, while the book has no Title to choose instead. */
export function labelWithoutTitle(book: Pick<BookProfile, 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    return titleText(publishTitle) ? undefined : readerName(book.publicLabel);
}

/**
 * This vault's own public name for a book: the Title in Settings → Publish,
 * else the name in Settings → Books (Decision 2026-12-14, "One home for a
 * book's public name"). Undefined while an old Public label is not settled,
 * when the Title can't be shown to readers, and when both are placeholders.
 */
export function ownPublicName(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    if (labelUnsettled(book, publishTitle)) return undefined;
    return titleText(publishTitle) ? readerName(publishTitle) : readerName(book.title);
}
