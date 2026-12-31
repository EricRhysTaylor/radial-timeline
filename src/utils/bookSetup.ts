/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { BookProfile, BookSetup, BookSetupsRecord, RadialTimelineSettings } from '../types/settings';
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
 * seen and given to the books that still had the shared value.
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

/** The shared setup, and each recorded book's own with the changes an older version made to the shared one since. */
function recordedSetups(settings: BookSetupSettings): { shared: BookSetup; own: Map<string, BookSetup> } {
    const stored = settings.bookSetups;
    const saved: Record<string, unknown> = stored && typeof stored === 'object' && stored.books && typeof stored.books === 'object' && !Array.isArray(stored.books)
        ? { ...stored.books } : {};
    const shared = sharedSetup(settings);
    const noted = stored?.shared && typeof stored.shared === 'object' ? normalizeSetup(stored.shared) : shared;
    return {
        shared,
        own: new Map(Object.entries(saved)
            .filter((entry): entry is [string, object] => !!entry[1] && typeof entry[1] === 'object')
            .map(([id, setup]) => [id, withSharedChanges(normalizeSetup(setup), noted, shared)])),
    };
}

/** A book's own setup, else its original's when it is a copy, else `start`. */
const setupFor = (book: Pick<BookProfile, 'id' | 'copy'>, own: Map<string, BookSetup>, start: BookSetup): BookSetup =>
    own.get(book.id) ?? (book.copy ? own.get(book.copy.sourceBookId) : undefined) ?? start;

/** The record as this build writes it: its shared setup is in every book that follows it. */
export function setupsRecord(books: Iterable<readonly [string, BookSetup]>, shared: BookSetup): BookSetupsRecord {
    const copy = ({ actCount, actLabelsRaw, subplotColors }: BookSetup): BookSetup => ({ actCount, actLabelsRaw, subplotColors: [...subplotColors] });
    return {
        schemaVersion: BOOK_SETUPS_SCHEMA_VERSION,
        books: Object.fromEntries([...books].map(([id, setup]) => [id, copy(setup)])),
        shared: copy(shared),
    };
}

const activeBookId = (settings: BookSetupSettings): string | undefined =>
    getActiveBook({ books: settings.books ?? [], activeBookId: settings.activeBookId })?.id; // SAFE: a new vault has no books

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
 * Give every book a setup, and drop those of books that are gone. Run when
 * settings load and before each save, so every way of adding a book is covered.
 *
 * - The first time, each book takes the setup they all shared: no timeline changes.
 * - A copied book takes its original's. Any other book added here takes the
 *   setup of the book that was active before it (`activeBefore`).
 * - A book found without one in a settings file was added by an older version,
 *   which showed it with the shared setup. It keeps that: loading passes no `activeBefore`.
 * - When the last book goes, its setup is kept for the next one.
 * - A change an older version made to the shared setup goes to each book that
 *   still had the shared value.
 *
 * True when the settings changed.
 */
export function syncBookSetups(settings: BookSetupSettings, activeBefore: string | undefined): boolean {
    const stored = settings.bookSetups;
    if (isNewerSchemaRecord(stored, BOOK_SETUPS_SCHEMA_VERSION)) return false;
    const books = settings.books ?? []; // SAFE: a new vault has no books
    const { shared, own } = recordedSetups(settings);
    const start = (activeBefore !== undefined ? own.get(activeBefore) : undefined) ?? shared;

    if (books.length === 0) {
        if (stored === undefined) return false;
        if (activeBefore !== undefined && own.has(activeBefore)) Object.assign(settings, start);
        delete settings.bookSetups;
        return true;
    }
    const next = setupsRecord(books.map(book => [book.id, setupFor(book, own, start)] as const), shared);
    const saved: Partial<Record<string, unknown>> = stored?.books ?? {}; // SAFE: no record yet, nothing saved
    const sameBooks = Object.keys(saved).length === books.length && books.every(book => same(saved[book.id], next.books[book.id]));
    if (stored && sameBooks && same(stored.shared, next.shared)) return false;
    settings.bookSetups = next;
    return true;
}

type SettingsFile = Record<string, unknown>;

/** The books in a settings file that can be read. Loading repairs the others. */
function booksIn(file: SettingsFile): Array<Pick<BookProfile, 'id' | 'copy'>> {
    const books: unknown[] = Array.isArray(file.books) ? file.books : [];
    return books.filter((book): book is Pick<BookProfile, 'id' | 'copy'> => {
        const id = (book as { id?: unknown } | null)?.id; // SAFE: only `id` is read, and checked
        return typeof id === 'string' && id !== '';
    });
}

/** What a settings file says, whichever version wrote it: the shared setup, and each of its books' own. */
export interface FileSetups { shared: BookSetup; books: Map<string, BookSetup> }

/** Null when a newer Radial Timeline wrote the file's record. */
export function setupsIn(file: SettingsFile): FileSetups | null {
    if (isNewerSchemaRecord(file.bookSetups, BOOK_SETUPS_SCHEMA_VERSION)) return null;
    const { shared, own } = recordedSetups(file);
    return { shared, books: new Map(booksIn(file).map(book => [book.id, setupFor(book, own, shared)])) };
}

/** A settings file with its books' setups worked out: what an older version changed is in them, not still to do. */
export function withBookSetups(file: SettingsFile): SettingsFile {
    const setups = setupsIn(file);
    return setups?.books.size ? { ...file, bookSetups: setupsRecord(setups.books, setups.shared) } : file;
}
