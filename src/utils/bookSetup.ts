/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { BookSetup, BookSetupsRecord, RadialTimelineSettings } from '../types/settings';
import { getActiveBook } from './books';
import { sanitizeSubplotColors } from './cssColorSafety';
import { isNewerSchemaRecord } from './ownSubplotColors';

/*
 * Each book's Act count, Act labels and Subplot ring colors (issue #353).
 *
 * They lived in `actCount`, `actLabelsRaw` and `subplotColors`, one set for
 * every book. Those stay in the settings file for older versions, and are what
 * the first book starts from. Everything else reads a book's own set here.
 *
 * Another computer can still run an older version, which knows only the shared
 * set. The record notes what the shared set was, so a change made there is
 * seen and given to the books that still had the shared value. Once there is a
 * record, only an older version changes the shared set.
 *
 * A removed book's setup stays in the record. The book can come back: from
 * another computer that changed it, or from Community. And when no book is left,
 * the next one starts from the last one's (`last`).
 *
 * The record is keyed by book id beside `books`, not kept on the profiles:
 * an older version drops the profile fields it doesn't know when it saves, and
 * keeps the settings it doesn't know.
 */

export const BOOK_SETUPS_SCHEMA_VERSION = 1;

/** The fewest acts a book has. */
export const MIN_ACTS = 3;

/** What a book's setup is read from. */
export type BookSetupSettings = Partial<Pick<RadialTimelineSettings, 'bookSetups' | 'actCount' | 'actLabelsRaw' | 'subplotColors' | 'books' | 'activeBookId'>>;

export function normalizeActCount(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(MIN_ACTS, Math.floor(value)) : MIN_ACTS;
}

function normalizeSetup(raw: Partial<Record<keyof BookSetup, unknown>>): BookSetup {
    return {
        actCount: normalizeActCount(raw.actCount),
        actLabelsRaw: typeof raw.actLabelsRaw === 'string' ? raw.actLabelsRaw : '',
        subplotColors: sanitizeSubplotColors(raw.subplotColors, DEFAULT_SETTINGS.subplotColors),
    };
}

/** The setup from before books had their own: what the first book starts from. */
const sharedSetup = (settings: BookSetupSettings): BookSetup => normalizeSetup(settings);

/** The record this build reads, or null while there is none, or a newer Radial Timeline wrote it. */
function recordOf(settings: BookSetupSettings): BookSetupsRecord | null {
    const record = settings.bookSetups;
    return !record || isNewerSchemaRecord(record, BOOK_SETUPS_SCHEMA_VERSION) ? null : record;
}

function storedSetup(settings: BookSetupSettings, bookId: string | undefined): BookSetup | undefined {
    const books = recordOf(settings)?.books;
    return books && bookId !== undefined && Object.prototype.hasOwnProperty.call(books, bookId) ? books[bookId] : undefined;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The setup with what changed in the shared one, `was` to `is`. What the author chose for this book stays: a part, or
 * one ring's color, follows only while it is still the shared one.
 */
export function withSharedChanges(setup: BookSetup, was: BookSetup, is: BookSetup): BookSetup {
    const follow = <T>(own: T, before: T, now: T): T => own === before ? now : own;
    const rings = Math.max(setup.subplotColors.length, was.subplotColors.length, is.subplotColors.length);
    return {
        actCount: follow(setup.actCount, was.actCount, is.actCount),
        actLabelsRaw: follow(setup.actLabelsRaw, was.actLabelsRaw, is.actLabelsRaw),
        subplotColors: Array.from({ length: rings }, (_, i) => follow<string | undefined>(setup.subplotColors[i], was.subplotColors[i], is.subplotColors[i]))
            .filter((color): color is string => color !== undefined),
    };
}

/** What settings say, whichever version wrote them. */
export interface Setups {
    shared: BookSetup;
    /** Each book's own, removed ones too, with the changes an older version made to the shared one since. */
    own: Map<string, BookSetup>;
    /** While there is no book: the last one that was open. */
    last?: string;
}

function recordedSetups(settings: BookSetupSettings): Setups {
    const stored = settings.bookSetups;
    const saved: Record<string, unknown> = stored && typeof stored === 'object' && stored.books && typeof stored.books === 'object' && !Array.isArray(stored.books)
        ? { ...stored.books } : {};
    const shared = sharedSetup(settings);
    const noted = stored?.shared && typeof stored.shared === 'object' ? normalizeSetup(stored.shared) : shared;
    const own = new Map(Object.entries(saved)
        .filter((entry): entry is [string, object] => !!entry[1] && typeof entry[1] === 'object')
        .map(([id, setup]) => [id, withSharedChanges(normalizeSetup(setup), noted, shared)]));
    return { shared, own, ...(typeof stored?.last === 'string' && own.has(stored.last) ? { last: stored.last } : {}) };
}

/** With no book left, the one the next book starts from. An older version that removed the last book didn't note it: then the newest recorded one. */
export const lastBook = (own: Map<string, BookSetup>, last: string | undefined): string | undefined =>
    last !== undefined && own.has(last) ? last : [...own.keys()].pop();

/** The record as this build writes it: its shared setup is in every book that follows it. */
export function setupsRecord({ shared, own, last }: Setups): BookSetupsRecord {
    const copy = ({ actCount, actLabelsRaw, subplotColors }: BookSetup): BookSetup => ({ actCount, actLabelsRaw, subplotColors: [...subplotColors] });
    return {
        schemaVersion: BOOK_SETUPS_SCHEMA_VERSION,
        books: Object.fromEntries([...own].map(([id, setup]) => [id, copy(setup)])),
        shared: copy(shared),
        ...(last === undefined ? {} : { last }),
    };
}

/** The active book, or while there is none, the last one that was: the next book starts from it. */
const activeBookId = (settings: BookSetupSettings): string | undefined =>
    getActiveBook({ books: settings.books ?? [], activeBookId: settings.activeBookId })?.id ?? recordOf(settings)?.last; // SAFE: a new vault has no books

/**
 * A book's setup. `undefined` is a note outside every book, or a timeline of
 * several: it takes the active book's.
 */
export function bookSetup(settings: BookSetupSettings, bookId: string | undefined): BookSetup {
    return storedSetup(settings, bookId ?? activeBookId(settings)) ?? sharedSetup(settings);
}

/** The setup of the timeline as it is scoped now. A saga has one segment per book and wears the active book's ring colors. */
export function timelineSetup(settings: BookSetupSettings): BookSetup {
    return bookSetup(settings, undefined);
}

/** Change part of a book's setup. With no book yet, the change is kept for the first one. */
export function changeBookSetup(settings: BookSetupSettings, bookId: string | undefined, change: Partial<BookSetup>): void {
    const id = bookId ?? activeBookId(settings);
    const record = recordOf(settings);
    if (id === undefined || !record) {
        Object.assign(settings, change);
        return;
    }
    settings.bookSetups = { ...record, books: { ...record.books, [id]: normalizeSetup({ ...bookSetup(settings, id), ...change }) } };
}

/** True when every book has these parts just as this book does. */
export function setupSameInAllBooks(settings: BookSetupSettings, bookId: string, parts: ReadonlyArray<keyof BookSetup>): boolean {
    const read = (id: string): string => JSON.stringify(parts.map(part => bookSetup(settings, id)[part]));
    return (settings.books ?? []).every(book => read(book.id) === read(bookId)); // SAFE: no books, nothing differs
}

/** Use in all books: every other book takes these parts of this book's setup. */
export function useSetupInAllBooks(settings: BookSetupSettings, bookId: string, parts: ReadonlyArray<keyof BookSetup>): void {
    const from = bookSetup(settings, bookId);
    const change = Object.fromEntries(parts.map(part => [part, from[part]])) as Partial<BookSetup>;
    for (const book of settings.books ?? []) if (book.id !== bookId) changeBookSetup(settings, book.id, change); // SAFE: no books, nothing to change
}

/**
 * Give each book without a setup its own. Run before each save, so every way of adding a book here is covered: a
 * copied book takes its original's, any other the setup of the book that was active before it (`activeBefore`). The
 * first time, each book takes the setup they all shared: no timeline changes.
 */
export function syncBookSetups(settings: BookSetupSettings, activeBefore: string | undefined): boolean {
    return fillIn(settings, { activeBefore });
}

/**
 * The same for settings from a file. A book without its own was added by an older version, which showed it with the
 * shared setup: it keeps that.
 */
export function loadBookSetups(settings: BookSetupSettings): boolean {
    return fillIn(settings, null);
}

/** `here` is set when a book without a setup was added on this computer. True when the settings changed. */
function fillIn(settings: BookSetupSettings, here: { activeBefore: string | undefined } | null): boolean {
    const books = settings.books ?? []; // SAFE: a new vault has no books
    if (isNewerSchemaRecord(settings.bookSetups, BOOK_SETUPS_SCHEMA_VERSION) || (!settings.bookSetups && !books.length)) return false;
    const { shared, own, last } = recordedSetups(settings);
    const before = here?.activeBefore ?? last;
    const start = (here && before !== undefined ? own.get(before) : undefined) ?? shared;
    for (const { id, copy } of books) if (!own.has(id)) own.set(id, (here && copy ? own.get(copy.sourceBookId) : undefined) ?? start);
    const next = setupsRecord({ shared, own, last: books.length ? undefined : lastBook(own, before) });
    if (same(settings.bookSetups, next)) return false;
    settings.bookSetups = next;
    return true;
}

type SettingsFile = Record<string, unknown>;

/** What a settings file says about its books, with those an older version added. Null when a newer Radial Timeline wrote its record. */
export function setupsIn(file: SettingsFile): Setups | null {
    if (isNewerSchemaRecord(file.bookSetups, BOOK_SETUPS_SCHEMA_VERSION)) return null;
    const setups = recordedSetups(file);
    // Only the books that can be read. Loading repairs the others.
    for (const book of Array.isArray(file.books) ? file.books as unknown[] : []) {
        const id = (book as { id?: unknown } | null)?.id; // SAFE: only `id` is read, and checked
        if (typeof id === 'string' && id !== '' && !setups.own.has(id)) setups.own.set(id, setups.shared);
    }
    return setups;
}

/** A settings file with its books' setups worked out: what an older version changed is in them, not still to do. */
export function withBookSetups(file: SettingsFile): SettingsFile {
    const setups = setupsIn(file);
    return setups?.own.size ? { ...file, bookSetups: setupsRecord(setups) } : file;
}

/**
 * The same, for telling whether a file lacks something of this computer's. A removed book that only had the shared
 * setup is left out: it alone is no reason to save over a change the other computer has not sent yet.
 */
export function withSetupsWorthSaving(file: SettingsFile): SettingsFile {
    const setups = setupsIn(file);
    if (!setups) return file;
    const listed = new Set((Array.isArray(file.books) ? file.books as unknown[] : []).map(book => (book as { id?: unknown } | null)?.id)); // SAFE: only `id` is read, and compared
    const own = new Map([...setups.own].filter(([id, setup]) => listed.has(id) || !same(setup, setups.shared)));
    // Without a note, loading the file works out the last book, and that is what it says.
    const last = listed.size ? undefined : lastBook(setups.own, setups.last);
    return { ...file, bookSetups: setupsRecord({ ...setups, own, last: last !== undefined && own.has(last) ? last : undefined }) };
}
