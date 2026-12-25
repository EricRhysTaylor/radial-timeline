import type RadialTimelinePlugin from '../main';
import { bookNotesRead, bookPublishTitle, getBookMetaStatus, readBookDetails } from '../publishing/activeBookNotes';
import type { BookProfile } from '../types/settings';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { chosenPublicName, hasOldLabel, knownPublicName, publicBookTitle, readerName, titleBehindLabel } from '../utils/publicBookTitle';

/** The public name of a book in this vault (publicBookTitle), read from its Book Details note. */
export function pluginBookTitle(plugin: RadialTimelinePlugin, book: Pick<BookProfile, 'title' | 'publicLabel' | 'sourceFolder'>): string {
    return publicBookTitle(book, bookPublishTitle(plugin, book));
}

// An edit is intent on this computer. A second computer opening an older
// settings file must not replay it. Keep offline edits until acknowledged.
function editKey(plugin: RadialTimelinePlugin, id: string): string | undefined {
    const profile = plugin.settings.communityShare?.connection?.profileId;
    if (profile) return `rt.community-share.title-edit:${profile}:${id}`;
}

/**
 * After the author renames a book in Books: ask Community to take the new
 * name only while it is the public name. A Title in Publish names the book
 * instead. So does an old Public label until the author clicks Use as Title:
 * it is the name readers saw, and a Books name is a private working name
 * until the author chooses it. Until Obsidian has read the book's notes, a
 * Title may still name it, so the rename waits (askWaitingBooksRename).
 */
export function requestBooksRename(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    if (hasOldLabel(book) || chosenPublicName(book, bookPublishTitle(plugin, book))) return false;
    if (!bookNotesRead(plugin, book)) {
        const key = booksRenameKey(plugin, book.id);
        if (key) plugin.app.saveLocalStorage(key, true);
        return false;
    }
    requestTitleChange(plugin, book);
    return true;
}

/** A rename in Books made before the notes were read: the note says only that there was one. */
function booksRenameKey(plugin: RadialTimelinePlugin, id: string): string | undefined {
    const profile = plugin.settings.communityShare?.connection?.profileId;
    if (profile) return `rt.community-share.books-rename:${profile}:${id}`;
}

/**
 * Once the notes are read, a rename that waited in Books is asked for, if the
 * Books name is still the public name. With a Title or an old label it is
 * dropped, and a rename to that Title that is waiting stays.
 */
export function askWaitingBooksRename(plugin: RadialTimelinePlugin, book: BookProfile): void {
    const key = booksRenameKey(plugin, book.id);
    if (!key || plugin.app.loadLocalStorage?.(key) !== true || !bookNotesRead(plugin, book)) return;
    plugin.app.saveLocalStorage(key, null);
    requestBooksRename(plugin, book);
}

/**
 * Ask Community to take this name for the book on the next book-list sync.
 * `title` is the name just saved: the note's cache may not hold it yet.
 */
export function requestTitleChange(plugin: RadialTimelinePlugin, book: BookProfile, title: string = pluginBookTitle(plugin, book)): void {
    const key = editKey(plugin, book.id);
    if (key) plugin.app.saveLocalStorage(key, title);
}

function waitingTitle(plugin: RadialTimelinePlugin, id: string): string | undefined {
    const key = editKey(plugin, id);
    const requested: unknown = key ? plugin.app.loadLocalStorage?.(key) : undefined;
    return typeof requested === 'string' ? requested : undefined;
}

/**
 * Whether this computer asked to rename the book to its current title. A
 * request for another title is stale (the title changed again without one) and
 * is dropped, so a title that later returns to it is not renamed by accident.
 * It is kept while Obsidian has not read the book's notes: the current title
 * is not known yet.
 */
export function hasTitleChange(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    const requested = waitingTitle(plugin, book.id);
    if (requested === undefined) return false;
    // Read as readers may see it: an earlier version could store a name with a link in it.
    const name = readerName(requested);
    if (name && name === knownPublicName(book, bookPublishTitle(plugin, book))) return true;
    if (bookNotesRead(plugin, book)) clearTitleChange(plugin, book.id);
    return false;
}

export function clearTitleChange(plugin: RadialTimelinePlugin, id: string): void {
    for (const key of [editKey(plugin, id), booksRenameKey(plugin, id)]) if (key) plugin.app.saveLocalStorage(key, null);
}

/** What the author saw on the row of an old Public label. Each action there carries it. */
export interface LabelChoice {
    bookId: string;
    label: string;
    /** The Title in the Book Details note, if it had one. */
    title?: string;
    /** The Book Details note, if the book had one. */
    path?: string;
}

/** The label, Title and note as this computer has them now. */
function labelChoiceNow(plugin: RadialTimelinePlugin, book: BookProfile): LabelChoice {
    const note = getBookMetaStatus(plugin, book.sourceFolder);
    return { bookId: book.id, label: book.publicLabel?.trim() ?? '', title: note.bookMeta?.title?.trim() || undefined, path: note.path }; // SAFE: a book with no label matches no choice, which always has one
}

/** The book, if it still has the label the author saw. */
export function bookWithLabel(plugin: RadialTimelinePlugin, seen: LabelChoice): BookProfile | undefined {
    return plugin.settings.books?.find(book => book.id === seen.bookId && book.publicLabel?.trim() === seen.label);
}

/**
 * The book, if its label, its Title and its Book Details note are still what
 * the author saw; undefined when any of them differs. The Title is checked in
 * the file too: Obsidian may not have read a newer one that Sync just wrote.
 */
export async function bookIfUnchanged(plugin: RadialTimelinePlugin, seen: LabelChoice): Promise<BookProfile | undefined> {
    const current = () => {
        const book = bookWithLabel(plugin, seen);
        const now = book && labelChoiceNow(plugin, book);
        return now?.title === seen.title && now?.path === seen.path ? book : undefined;
    };
    if (!current()) return undefined;
    const file = seen.path ? plugin.app.vault.getFileByPath(seen.path) : null;
    if (!file) return undefined;
    try {
        const text = readFrontmatterText(await plugin.app.vault.read(file));
        const details = text && readBookDetails(plugin, frontmatterValues(text), file.path);
        if (!details || details.title !== seen.title) return undefined;
    } catch {
        // A note that can't be read can't be shown to hold the same Title.
        return undefined;
    }
    return current();
}

const chosenLabelKey = (id: string) => `rt.community-share.label-chosen:${id}`;

/** Remember which label the author chose the Title over: only that one may be forgotten without a new click. */
export function rememberLabelChoice(plugin: RadialTimelinePlugin, seen: LabelChoice): void {
    plugin.app.saveLocalStorage?.(chosenLabelKey(seen.bookId), seen.label);
}

/**
 * The author chose the Title as the public name: the old Public label is no
 * longer kept. The only place that forgets one. Does nothing, and says so,
 * when anything differs from what the author saw. `rename` is a name to ask
 * Community for from now on.
 */
export async function forgetLabel(plugin: RadialTimelinePlugin, seen: LabelChoice, rename?: string): Promise<boolean> {
    const book = await bookIfUnchanged(plugin, seen);
    if (!book) return false;
    delete book.publicLabel;
    rememberLabelChoice(plugin, seen);
    if (rename !== undefined) requestTitleChange(plugin, book, rename);
    await plugin.persistBookSettings();
    return true;
}

/**
 * Forget an old Public label when the author already chose the Title over it,
 * as a Title saved in 9.0.0 or later did: Community shows the Title
 * (`shown`), or a rename to it is waiting on this computer. That rename stays.
 * A label other than the one the author last chose the Title over stays too:
 * it came later, so only a new click settles it.
 */
export async function forgetLabelIfChosen(plugin: RadialTimelinePlugin, book: BookProfile, shown: string | undefined): Promise<void> {
    const title = titleBehindLabel(book, bookPublishTitle(plugin, book));
    if (!title) return;
    const chosenOver: unknown = plugin.app.loadLocalStorage?.(chosenLabelKey(book.id));
    if (typeof chosenOver === 'string' && chosenOver !== book.publicLabel?.trim()) return;
    const waiting = readerName(waitingTitle(plugin, book.id)) === title;
    if (!waiting && readerName(shown) !== title) return;
    await forgetLabel(plugin, labelChoiceNow(plugin, book), waiting ? title : undefined);
}
