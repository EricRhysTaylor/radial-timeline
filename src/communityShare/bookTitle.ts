import type RadialTimelinePlugin from '../main';
import { bookPublishTitle, getBookMetaStatus, readBookDetails, writtenBookTitle } from '../publishing/activeBookNotes';
import type { BookProfile } from '../types/settings';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { chosenPublicName, publicBookTitle } from '../utils/publicBookTitle';
import { hasOldLabel, labelUnsettled, labelWithoutTitle, readerName, shownName } from './publicLabel';
// Used only inside functions, so the import cycle with the client is safe.
import { communityBookFor, timelineScanHold, type BookCard } from './communityShareClient';

/**
 * What this vault can call a book with an old Public label. `own`: its Title,
 * which is the label too. `newCard`: the label of a book with no Title, for a
 * book Community has no card for yet; with no rename, Community keeps a card's
 * name. Neither while the two differ, or while a Title may still be unread.
 */
function labelledName(plugin: RadialTimelinePlugin, book: BookProfile): { own?: string; newCard?: string } {
    const title = bookPublishTitle(plugin, book);
    if (!title && titleMayBeUnread(plugin, book)) return {};
    return labelUnsettled(book, title) ? { newCard: labelWithoutTitle(book, title) } : { own: readerName(title) };
}

/** Whether Obsidian has notes of this book still to read, so having found no Title proves nothing. */
export function titleMayBeUnread(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    return !bookPublishTitle(plugin, book) && Boolean(book.sourceFolder?.trim()) && timelineScanHold(plugin, book) !== null;
}

/**
 * The name that may leave for Community. With an old Public label that is not
 * settled it is the one on the book's Community card (ask for that first:
 * loadBookCards), and undefined when there is none: then the book is held.
 */
export function nameToSend(plugin: RadialTimelinePlugin, book: BookProfile): string | undefined {
    if (!hasOldLabel(book)) return publicBookTitle(book, bookPublishTitle(plugin, book));
    const { own, newCard } = labelledName(plugin, book);
    return own ?? shownName(communityBookFor(plugin, book.id)?.title) ?? newCard;
}

/**
 * The public report names the book only by a name the author chose for readers
 * (chosenPublicName), never by its Books name. With an old Public label they
 * may not have chosen: then by the name on the book's Community card, only
 * while that card is public. `answered` is what Community said for this report
 * (loadBookCards): with no answer for the book, or another one here since, the
 * report has no name.
 */
export function reportName(plugin: RadialTimelinePlugin, book: BookProfile, answered: Map<string, BookCard | null>): string | undefined {
    if (!hasOldLabel(book)) return chosenPublicName(book, bookPublishTitle(plugin, book));
    if (!needsCardName(plugin, book, true)) return nameToSend(plugin, book);
    const card = answered.get(book.id);
    const known = communityBookFor(plugin, book.id);
    if (card === undefined || card?.title !== known?.title || (card && card.visibility !== 'public') || (known && known.visibility !== 'public')) return undefined;
    // Readers see the card's name. One that can't be used here (it has link code) is no reason to use the old label.
    if (known && !shownName(known.title)) return undefined;
    return nameToSend(plugin, book);
}

/** Whether only the book's Community card can name it, in the book list or (`beyondList`) in what readers get. */
export function needsCardName(plugin: RadialTimelinePlugin, book: BookProfile, beyondList: boolean): boolean {
    if (!hasOldLabel(book)) return false;
    const { own, newCard } = labelledName(plugin, book);
    return own === undefined && (beyondList || newCard === undefined);
}

/** The public name of a book in this vault, read from its Book Details note. For a held book, its old label: shown to the author, never sent. */
export function pluginBookTitle(plugin: RadialTimelinePlugin, book: BookProfile): string {
    return nameToSend(plugin, book) ?? publicBookTitle(book, undefined);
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
 * it was the name readers saw, and a Books name is a private working name
 * until the author chooses it.
 */
export function requestBooksRename(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    if (bookPublishTitle(plugin, book) || book.publicLabel?.trim()) return false;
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

/**
 * Whether this computer asked to rename the book to its current title. A
 * request for another title is stale (the title changed again without one) and
 * is dropped, so a title that later returns to it is not renamed by accident.
 * With an old Public label that is not settled, it waits.
 */
export function hasTitleChange(plugin: RadialTimelinePlugin, book: BookProfile): boolean {
    const key = editKey(plugin, book.id);
    if (!key) return false;
    const requested: unknown = plugin.app.loadLocalStorage?.(key);
    if (requested === null || requested === undefined) return false;
    if (hasOldLabel(book) && labelledName(plugin, book).own === undefined) return false;
    if (requested === pluginBookTitle(plugin, book)) return true;
    plugin.app.saveLocalStorage(key, null);
    return false;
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
    /** The book's source folder: with no note, Use as Title makes one only there. */
    folder?: string;
    /** What the note's Title held, as text, a name or not (writtenBookTitle). */
    written?: string;
    /** The author was just told this book is disconnected on Community, and clicked Send again: it goes as a new book. */
    asNewBook?: true;
    /** The Community connection at the click, null for none (connectionIdNow). */
    connectionId?: string | null;
}

/** This vault's Community connection, null for none. */
export function connectionIdNow(plugin: RadialTimelinePlugin): string | null {
    return plugin.settings.communityShare?.connection?.connectionId ?? null;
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
    const inFile = await titleInFile(plugin, seen);
    if (!inFile || inFile.title !== seen.title) return undefined;
    return current();
}

/** The Title the choice's Book Details note has in its file, which Obsidian may not have read yet. Undefined when the file can't be read, or isn't one. */
export async function titleInFile(plugin: RadialTimelinePlugin, { path }: LabelChoice): Promise<Pick<LabelChoice, 'title' | 'written'> | undefined> {
    const file = path ? plugin.app.vault.getFileByPath(path) : null;
    if (!file) return undefined;
    try {
        const text = readFrontmatterText(await plugin.app.vault.read(file));
        if (!text) return undefined;
        const frontmatter = frontmatterValues(text);
        const details = readBookDetails(plugin, frontmatter, file.path);
        return details ? { title: details.title, written: writtenBookTitle(plugin, frontmatter) } : undefined;
    } catch { // SAFE: a note that can't be read can't be shown to hold any Title, so nothing is sent or replaced on its account
        return undefined;
    }
}

/**
 * Community has confirmed a name for this book. When that is the Title the
 * author chose, by a click (`chosen`) or a request still waiting here, the old
 * Public label is no longer kept. The only place that forgets one. It stays
 * when anything differs from what the author chose, and when the book would
 * have another name without it (a link in the Title), and when the vault is no longer
 * connected as it was when Community answered (`stillConnected`).
 */
export async function settleLabel(plugin: RadialTimelinePlugin, book: BookProfile, confirmed: string, stillConnected: () => boolean, chosen?: LabelChoice): Promise<void> {
    if (!hasOldLabel(book)) return;
    const choice = chosen?.bookId === book.id ? chosen : hasTitleChange(plugin, book) ? labelChoiceNow(plugin, book) : undefined;
    if (!choice?.title || readerName(choice.title) !== confirmed || publicBookTitle({ title: book.title }, choice.title) !== confirmed) return;
    const current = await bookIfUnchanged(plugin, choice);
    if (!current || !stillConnected()) return;
    delete current.publicLabel;
    await plugin.persistBookSettings();
}
