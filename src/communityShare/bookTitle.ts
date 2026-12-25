import type RadialTimelinePlugin from '../main';
import { bookNotesRead, bookPublishTitle, folderHasNotes, getBookMetaStatus, readBookDetails } from '../publishing/activeBookNotes';
import type { BookProfile } from '../types/settings';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { chosenPublicName, labelUnsettled, labelWithoutTitle, ownPublicName, readerName, shownName } from '../utils/publicBookTitle';
// Used only inside functions, so the import cycle with the client is safe.
import { communityBookFor } from './communityShareClient';

/** What this vault can call a book on Community. */
interface VaultName {
    /** This vault's own name for it. */
    own?: string;
    /**
     * No name of its own: the one for a book Community has no card for yet. The
     * book list may carry it without asking for the card first: with no rename,
     * Community keeps the card's name.
     */
    newCard?: string;
}

/**
 * This vault has no name of its own for a book while an old Public label is not
 * settled (labelUnsettled), or while Obsidian has not read its notes. A Books
 * name is not certain either while the book has no Book Details note: the note,
 * with its Title, may still be on its way through Sync. It is certain once the
 * author gave it (a rename in Books, or Send).
 */
function vaultName(plugin: RadialTimelinePlugin, book: BookProfile): VaultName {
    if (!bookNotesRead(plugin, book)) return {};
    const title = bookPublishTitle(plugin, book);
    if (labelUnsettled(book, title)) return { newCard: labelWithoutTitle(book, title) };
    const own = ownPublicName(book, title);
    if (!book.sourceFolder?.trim() || getBookMetaStatus(plugin, book.sourceFolder).found) return { own };
    const waiting = readerName(waitingTitle(plugin, book.id));
    if (waiting) return waiting === own ? { own } : {};
    // An empty folder may have come through Sync ahead of its notes.
    return folderHasNotes(plugin, book.sourceFolder) ? { newCard: own } : {};
}

/**
 * The name that may leave for Community, in the book list, a timeline and a
 * report: this vault's own, else the one on the book's Community card. Undefined
 * when there is neither, and then the book is held. Ask Community for the card
 * first (loadBookCards).
 */
export function nameToSend(plugin: RadialTimelinePlugin, book: BookProfile): string | undefined {
    const { own, newCard } = vaultName(plugin, book);
    return own ?? shownName(communityBookFor(plugin, book.id)?.title) ?? newCard;
}

/** Whether the name on the book's Community card is needed to name it, in the book list or (`beyondList`) in what readers get. */
export function needsCardName(plugin: RadialTimelinePlugin, book: BookProfile, beyondList: boolean): boolean {
    const { own, newCard } = vaultName(plugin, book);
    return own === undefined && (beyondList || newCard === undefined);
}

/** The book's public name as this vault shows it to its author. Never sent: see nameToSend. */
export function pluginBookTitle(plugin: RadialTimelinePlugin, book: BookProfile): string {
    return nameToSend(plugin, book) ?? readerName(book.publicLabel) ?? readerName(book.title) ?? 'Untitled book'; // SAFE: an unnamed book still needs words on screen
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
 * instead, and with an old Public label the author hasn't chosen yet. Until
 * Obsidian has read the book's notes, a Title may still name it, so the rename
 * waits (askWaitingBooksRename).
 */
export function requestBooksRename(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    if (book.publicLabel?.trim()) return false;
    const title = bookPublishTitle(plugin, book);
    const name = ownPublicName(book, title);
    if (!name || chosenPublicName(book, title)) return false;
    if (!bookNotesRead(plugin, book)) {
        const key = booksRenameKey(plugin, book.id);
        if (key) plugin.app.saveLocalStorage(key, true);
        return false;
    }
    requestTitleChange(plugin, book, name);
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
export function requestTitleChange(plugin: RadialTimelinePlugin, book: BookProfile, title: string): void {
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
 * It is kept while this vault has no name of its own for the book: the current
 * title is not known yet, or the author hasn't chosen it.
 */
export function hasTitleChange(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    const requested = waitingTitle(plugin, book.id);
    if (requested === undefined) return false;
    const { own } = vaultName(plugin, book);
    if (own === undefined) return false;
    // Read as readers may see it: an earlier version could store a name with a link in it.
    if (own === readerName(requested)) return true;
    clearTitleChange(plugin, book.id);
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

/**
 * The author clicked: the old Public label is no longer kept. The only place
 * that forgets one, and only a click reaches it. Does nothing, and says so,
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
