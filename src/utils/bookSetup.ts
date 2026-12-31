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
 * - A copied book takes its original's. Any other new book takes the setup of
 *   the book that was active before it (`activeBefore`).
 * - When the last book goes, its setup is kept for the next one.
 *
 * True when the settings changed.
 */
export function syncBookSetups(settings: BookSetupSettings, activeBefore: string | undefined): boolean {
    const stored = settings.bookSetups;
    if (isNewerSchemaRecord(stored, BOOK_SETUPS_SCHEMA_VERSION)) return false;
    const books = settings.books ?? []; // SAFE: a new vault has no books
    const saved: Record<string, unknown> = stored && typeof stored === 'object' && stored.books && typeof stored.books === 'object' && !Array.isArray(stored.books)
        ? stored.books : {};
    const setups = new Map(Object.entries(saved)
        .filter((entry): entry is [string, object] => !!entry[1] && typeof entry[1] === 'object')
        .map(([id, setup]) => [id, normalizeSetup(setup)]));
    const start = (activeBefore !== undefined ? setups.get(activeBefore) : undefined) ?? sharedSetup(settings);

    if (books.length === 0) {
        if (stored === undefined) return false;
        if (activeBefore !== undefined && setups.has(activeBefore)) Object.assign(settings, start);
        delete settings.bookSetups;
        return true;
    }
    const next: BookSetupsRecord = {
        schemaVersion: BOOK_SETUPS_SCHEMA_VERSION,
        books: Object.fromEntries(books.map(book => {
            const original = book.copy ? setups.get(book.copy.sourceBookId) : undefined;
            const { actCount, actLabelsRaw, subplotColors } = setups.get(book.id) ?? original ?? start;
            return [book.id, { actCount, actLabelsRaw, subplotColors: [...subplotColors] }];
        })),
    };
    const sameBooks = Object.keys(saved).length === books.length && books.every(book => JSON.stringify(saved[book.id]) === JSON.stringify(next.books[book.id]));
    if (stored && sameBooks) return false;
    settings.bookSetups = next;
    return true;
}
