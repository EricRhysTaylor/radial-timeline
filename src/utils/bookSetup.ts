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
 * A removed book's setup stays in the record, under `removed`. The book can come
 * back: from another computer that changed it, or from Community.
 *
 * With no book left, the next one has an entry of its own (`next`). It starts as
 * the last book's setup. What the author changes while there is no book goes
 * there, in this version or an older one, and always wins. An older version may
 * only merge its change in once another computer has added that book. So the
 * record notes what the book started with (`started`).
 *
 * The record is keyed by book id beside `books`, not kept on the profiles:
 * an older version drops the profile fields it doesn't know when it saves, and
 * keeps the settings it doesn't know.
 */

export const BOOK_SETUPS_SCHEMA_VERSION = 1;

/** The fewest acts a book has. */
export const MIN_ACTS = 3;
/** The most acts the Act count box takes: every act is drawn, and a number typed by mistake (31234) stopped Obsidian. A book already saved with more keeps them. */
export const MAX_ACTS = 200;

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

/** A setup worked out part by part: the act count, the labels, and each ring's color. `pick` reads the part from a setup. */
export function eachPart(setups: readonly BookSetup[], part: <T extends string | number>(pick: (setup: BookSetup) => T) => T): BookSetup {
    return {
        actCount: part(setup => setup.actCount),
        actLabelsRaw: part(setup => setup.actLabelsRaw),
        // Every setup has the same rings: normalizeSetup fills them in.
        subplotColors: Array.from({ length: Math.max(...setups.map(setup => setup.subplotColors.length)) }, (_, i) => part(setup => setup.subplotColors[i])),
    };
}

/** The setup with every part that changed from `was` to `is`, whatever it had. */
const withChanges = (setup: BookSetup, was: BookSetup, is: BookSetup): BookSetup =>
    eachPart([setup, was, is], pick => pick(was) === pick(is) ? pick(setup) : pick(is));

/**
 * What the next book starts with, while there is none, and what it was when the last one went. `noted` is the entry
 * without a change an older version made to the shared setup, which is not in the record yet.
 */
export interface NextBook { setup: BookSetup; was: BookSetup; noted: BookSetup }

/** What settings say, whichever version wrote them. */
export interface Setups {
    shared: BookSetup;
    /** Each book's own, removed ones too, with the changes an older version made to the shared one since. */
    own: Map<string, BookSetup>;
    /** The books in the list. */
    listed: ReadonlySet<string>;
    /** Only while the list is empty. */
    next?: NextBook;
    /** What a listed book started with that was added while there was none. */
    started: Map<string, BookSetup>;
}

/** The books a list holds. Loading repairs those that can't be read. */
const listedIn = (books: unknown): Set<string> => new Set((Array.isArray(books) ? books as unknown[] : [])
    .map(book => (book as { id?: unknown } | null)?.id) // SAFE: only `id` is read, and checked
    .filter((id): id is string => typeof id === 'string' && id !== ''));

/** Each part as the author chose it for one of these books, the last in the list. The shared one where none has its own. */
export const chosenInAny = (setups: readonly BookSetup[], shared: BookSetup): BookSetup =>
    eachPart([shared, ...setups], pick => setups.map(pick).reverse().find(value => value !== pick(shared)) ?? pick(shared));

/** Books an older version added have no setup yet: `added` gives a book what it starts with. */
function recordedSetups(settings: BookSetupSettings): { setups: Setups; added: (id: string) => BookSetup } {
    const stored = settings.bookSetups;
    const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
    const read = (value: unknown): BookSetup | undefined => isObject(value) ? normalizeSetup(value) : undefined;
    const entries = (value: unknown): Array<[string, BookSetup]> => Object.entries(isObject(value) ? value : {})
        .flatMap(([id, entry]) => isObject(entry) ? [[id, normalizeSetup(entry)] as [string, BookSetup]] : []);
    const shared = sharedSetup(settings);
    const noted = read(stored?.shared) ?? shared;
    const listed = listedIn(settings.books);
    const books = entries(stored?.books);
    const removed = new Map(entries(stored?.removed));
    const started = new Map(entries(stored?.started));
    // Saved with no book. Or an older version removed every book this record lists, and may have added others since.
    const wasEmptied = !!stored && !books.some(([id]) => listed.has(id)) && (books.length > 0 || !listed.size);
    const setup = read(stored?.next) ?? (wasEmptied ? chosenInAny(books.map(([, own]) => own), noted) : undefined);
    const next = setup && { setup: withChanges(setup, noted, shared), was: read(stored?.nextWas) ?? setup, noted: setup };
    const own = new Map([...removed, ...books].map(([id, its]) => {
        // It came back to a vault without a book: what the author typed there is for it.
        const back = next && listed.has(id) && !books.some(([book]) => book === id);
        const start = started.get(id);
        const now = withSharedChanges(back ? withChanges(its, next.was, next.setup) : its, noted, shared);
        return [id, start ? eachPart([now, its, start, noted, shared], pick => pick(its) === pick(start) && pick(noted) !== pick(shared) ? pick(shared) : pick(now)) : now];
    }));
    const added = (id: string): BookSetup => {
        if (next) started.set(id, next.setup);
        return next ? next.setup : shared;
    };
    return { setups: { shared, own, listed, started, ...(next && !listed.size ? { next } : {}) }, added };
}

/** The record as this build writes it: its shared setup is in every book that follows it. */
export function setupsRecord({ shared, own, listed, next, started }: Setups): BookSetupsRecord {
    const copy = ({ actCount, actLabelsRaw, subplotColors }: BookSetup): BookSetup => ({ actCount, actLabelsRaw, subplotColors: [...subplotColors] });
    const part = (setups: Map<string, BookSetup>, inList: boolean) => Object.fromEntries([...setups].filter(([id]) => listed.has(id) === inList).map(([id, setup]) => [id, copy(setup)]));
    const [removed, start] = [part(own, false), part(started, true)];
    return {
        schemaVersion: BOOK_SETUPS_SCHEMA_VERSION,
        books: part(own, true),
        ...(Object.keys(removed).length ? { removed } : {}),
        ...(next && !listed.size ? { next: copy(next.setup), nextWas: copy(next.was) } : {}),
        ...(Object.keys(start).length ? { started: start } : {}),
        shared: copy(shared),
    };
}

const activeBookId = (settings: BookSetupSettings): string | undefined =>
    getActiveBook({ books: settings.books ?? [], activeBookId: settings.activeBookId })?.id; // SAFE: a new vault has no books

/**
 * A book's setup. `undefined` is a note outside every book, or a timeline of
 * several: it takes the active book's. With no book, what the next one starts
 * with.
 */
export function bookSetup(settings: BookSetupSettings, bookId: string | undefined): BookSetup {
    const id = bookId ?? activeBookId(settings);
    return (id === undefined ? recordOf(settings)?.next : storedSetup(settings, id)) ?? sharedSetup(settings);
}

/** The setup of the timeline as it is scoped now. A saga has one segment per book and wears the active book's ring colors. */
export function timelineSetup(settings: BookSetupSettings): BookSetup {
    return bookSetup(settings, undefined);
}

/** Change part of a book's setup. With no book, the change is kept for the next one. */
export function changeBookSetup(settings: BookSetupSettings, bookId: string | undefined, change: Partial<BookSetup>): void {
    const id = bookId ?? activeBookId(settings);
    const record = recordOf(settings);
    if (!record) {
        const nextWas = sharedSetup(settings);
        Object.assign(settings, change);
        // No book yet, or none left: noted as the author's choice, so a file from another computer doesn't replace it.
        if (id === undefined && settings.bookSetups === undefined) settings.bookSetups = { schemaVersion: BOOK_SETUPS_SCHEMA_VERSION, books: {}, next: sharedSetup(settings), nextWas, shared: sharedSetup(settings) };
        return;
    }
    if (id === undefined) {
        const next = bookSetup(settings, id);
        settings.bookSetups = { ...record, next: normalizeSetup({ ...next, ...change }), nextWas: record.nextWas ?? next };
        return;
    }
    settings.bookSetups = { ...record, books: { ...record.books, [id]: normalizeSetup({ ...bookSetup(settings, id), ...change }) } };
}

/**
 * Take back the setup of a book that was added and could not be saved, once it is off the list. `before` is the record
 * from before it was added: with no book left, it holds what the next one starts with.
 */
export function takeBackBookSetup(settings: BookSetupSettings, bookId: string, before: BookSetupSettings['bookSetups']): void {
    const record = recordOf(settings);
    if (!record) return;
    if (!settings.books?.length) {
        settings.bookSetups = before;
        return;
    }
    const others = (setups: Record<string, BookSetup>): Record<string, BookSetup> => Object.fromEntries(Object.entries(setups).filter(([id]) => id !== bookId));
    settings.bookSetups = { ...record, books: others(record.books), ...(record.started ? { started: others(record.started) } : {}) };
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
    const { setups, added } = recordedSetups(settings);
    const { own } = setups;
    const before = here?.activeBefore === undefined ? undefined : own.get(here.activeBefore);
    for (const { id, copy } of books) if (!own.has(id)) own.set(id, (here && copy ? own.get(copy.sourceBookId) : undefined) ?? before ?? added(id));
    // The last book just went here.
    if (setups.next && before && !settings.bookSetups?.next) setups.next = { setup: before, was: before, noted: before };
    const next = setupsRecord(setups);
    if (same(settings.bookSetups, next)) return false;
    settings.bookSetups = next;
    return true;
}

type SettingsFile = Record<string, unknown>;

/** What a settings file says about its books, with those an older version added. Null when a newer Radial Timeline wrote its record. */
export function setupsIn(file: SettingsFile): Setups | null {
    if (isNewerSchemaRecord(file.bookSetups, BOOK_SETUPS_SCHEMA_VERSION)) return null;
    const { setups, added } = recordedSetups(file);
    for (const id of setups.listed) if (!setups.own.has(id)) setups.own.set(id, added(id));
    return setups;
}

/** A settings file with its books' setups worked out: what an older version changed is in them, not still to do. */
export function withBookSetups(file: SettingsFile): SettingsFile {
    const setups = setupsIn(file);
    return setups && (setups.own.size || setups.next) ? { ...file, bookSetups: setupsRecord(setups) } : file;
}

/**
 * The same, for telling whether a file lacks something of this computer's. A removed book that only had the shared
 * setup is left out: it alone is no reason to save over a change the other computer has not sent yet.
 */
export function withSetupsWorthSaving(file: SettingsFile): SettingsFile {
    const setups = setupsIn(file);
    if (!setups) return file;
    const own = new Map([...setups.own].filter(([id, setup]) => setups.listed.has(id) || !same(setup, setups.shared)));
    return { ...file, bookSetups: setupsRecord({ ...setups, own }) };
}
