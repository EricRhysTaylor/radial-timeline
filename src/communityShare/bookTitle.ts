import type RadialTimelinePlugin from '../main';
import { bookNotesRead, bookPublishTitle, getBookMetaStatus, titleInBookDetails } from '../publishing/activeBookNotes';
import type { BookProfile } from '../types/settings';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { chosenPublicName, hasOldLabel, publicBookTitle, readerName, titleBehindLabel } from '../utils/publicBookTitle';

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
 * Title may still name it, and a rename to that Title may be waiting.
 */
export function requestBooksRename(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    if (hasOldLabel(book) || chosenPublicName(book, bookPublishTitle(plugin, book)) || !bookNotesRead(plugin, book)) return false;
    requestTitleChange(plugin, book);
    return true;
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
    if (requested === pluginBookTitle(plugin, book)) return true;
    if (bookNotesRead(plugin, book)) clearTitleChange(plugin, book.id);
    return false;
}

/**
 * The name to send for a book. Before Obsidian has read its notes, a book with
 * a rename waiting goes by that name: the author chose it, and the Books name
 * may be private.
 */
export function titleToSend(plugin: RadialTimelinePlugin, book: BookProfile): string {
    const waiting = hasOldLabel(book) || bookNotesRead(plugin, book) ? undefined : waitingTitle(plugin, book.id);
    return waiting ?? pluginBookTitle(plugin, book);
}

export function clearTitleChange(plugin: RadialTimelinePlugin, id: string): void {
    const key = editKey(plugin, id);
    if (key) plugin.app.saveLocalStorage(key, null);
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
        if (!text || titleInBookDetails(plugin, frontmatterValues(text), file.path) !== seen.title) return undefined;
    } catch {
        // A note that can't be read can't be shown to hold the same Title.
        return undefined;
    }
    return current();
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
    if (rename !== undefined) requestTitleChange(plugin, book, rename);
    await plugin.persistBookSettings();
    return true;
}

/**
 * Forget an old Public label when the author already chose the Title over it,
 * as a Title saved in 9.0.0 or later did: Community shows the Title
 * (`shown`), or a rename to it is waiting on this computer. That rename stays.
 */
export async function forgetLabelIfChosen(plugin: RadialTimelinePlugin, book: BookProfile, shown: string | undefined): Promise<void> {
    const title = titleBehindLabel(book, bookPublishTitle(plugin, book));
    if (!title) return;
    const waiting = readerName(waitingTitle(plugin, book.id)) === title;
    if (!waiting && readerName(shown) !== title) return;
    await forgetLabel(plugin, labelChoiceNow(plugin, book), waiting ? title : undefined);
}
