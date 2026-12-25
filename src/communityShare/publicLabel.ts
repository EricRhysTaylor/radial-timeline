import type { BookProfile } from '../types/settings';
import { DEFAULT_BOOK_TITLE } from '../utils/books';
import { publicBookTitle } from '../utils/publicBookTitle';
import { linkText } from './timelineSharePayload';

/*
 * A book from before 9.0.0 can still have an old Public label. While it differs
 * from the book's Title, the author hasn't chosen between them, and the name
 * Community shows stays until they click in Settings → Publish (Eric,
 * 2026-12-24). No new label can be made. Every other book is named by
 * publicBookTitle, and nothing in this file touches it.
 */

type Labelled = Pick<BookProfile, 'title' | 'publicLabel'>;

const PUBLIC_NAME_MAX = 140;
/** The links linkText is certain to read whole: no brackets, quotes, spaces or backslashes in the address. */
const PLAIN_LINK = /!?\[\[[^\][]*\]\]|!?\[[^\][\\]*\]\([^()\\<>"'\s]*\)/g;
const LINK_LEFT = /\[\[|\]\]|\]\(|\]\[|:\/\//;

export function hasOldLabel(book: Pick<BookProfile, 'publicLabel'>): boolean {
    return Boolean(book.publicLabel?.trim());
}

/** A name's words as readers may see them, or undefined when there are none or any other link is in them. */
export function shownName(value: string | undefined): string | undefined {
    if (!value || LINK_LEFT.test(value.replace(PLAIN_LINK, ''))) return undefined;
    const name = linkText(value);
    return LINK_LEFT.test(name) ? undefined : name.slice(0, PUBLIC_NAME_MAX).trim() || undefined;
}

/** A Title the author can choose over the label. The starter "Untitled Manuscript" is not one. */
export function readerName(value: string | undefined): string | undefined {
    const name = shownName(value);
    return name === DEFAULT_BOOK_TITLE ? undefined : name;
}

/** Whether the book has an old Public label that is not its Title. Only the author's click ends that. */
export function labelUnsettled(book: Labelled, publishTitle: string | undefined): boolean {
    if (!hasOldLabel(book)) return false;
    const title = readerName(publishTitle);
    return !title || title !== shownName(book.publicLabel);
}

/** The Title an old Public label differs from, when it is a name for readers. */
export function titleBehindLabel(book: Labelled, publishTitle: string | undefined): string | undefined {
    return labelUnsettled(book, publishTitle) ? readerName(publishTitle) : undefined;
}

/** The Title the author can send over the label: one the book keeps as its name once the label is gone, so none with a link in it. */
export function titleToSend(book: Labelled, publishTitle: string | undefined): string | undefined {
    const title = titleBehindLabel(book, publishTitle);
    return title === publicBookTitle({ title: book.title }, publishTitle) ? title : undefined;
}

/** The old Public label, while the book has no Title to choose instead. */
export function labelWithoutTitle(book: Labelled, publishTitle: string | undefined): string | undefined {
    const title = publishTitle?.trim();
    return title && title !== DEFAULT_BOOK_TITLE ? undefined : shownName(book.publicLabel);
}

/** This vault's own public name for a book, or undefined while its old Public label is not settled. */
export function ownPublicName(book: Labelled, publishTitle: string | undefined): string | undefined {
    if (!hasOldLabel(book)) return publicBookTitle(book, publishTitle);
    return labelUnsettled(book, publishTitle) ? undefined : readerName(publishTitle);
}
