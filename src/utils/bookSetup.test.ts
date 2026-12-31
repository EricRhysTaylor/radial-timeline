/*
 * Each book keeps its own Act count, Act labels and Subplot ring colors
 * (issue #353, TruffleDev). Before, one set served every book in the vault.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { mergeSettings } from '../settings/settingsMerge';
import { formatRecovery, parseRecovery, restoreRecoveryData } from '../settings/recoveryFormat';
import type { BookProfile, BookSetupsRecord } from '../types/settings';
import { actCountForPath, actLabelAcross, getConfiguredActCount, parseActLabels } from './acts';
import {
    bookSetup,
    changeBookSetup,
    normalizeActCount,
    setupSameInAllBooks,
    syncBookSetups,
    timelineSetup,
    useSetupInAllBooks,
    type BookSetupSettings,
} from './bookSetup';

const book = (id: string, more: Partial<BookProfile> = {}): BookProfile => ({ id, title: id, sourceFolder: `Books/${id}`, ...more });
const colors = (first: string): string[] => [first, ...DEFAULT_SETTINGS.subplotColors.slice(1)];

/** A vault as 9.6.0 left it: one set of acts and colors for its two books. */
const before = (): BookSetupSettings => ({
    books: [book('a'), book('b')], activeBookId: 'a',
    actCount: 4, actLabelsRaw: 'Start, Rise, Fall, End', subplotColors: colors('#112233'),
});
/** The same vault once each book has its own. */
const two = (): BookSetupSettings => {
    const settings = before();
    syncBookSetups(settings, 'a');
    changeBookSetup(settings, 'b', { actCount: 5, actLabelsRaw: 'One, Two', subplotColors: colors('#445566') });
    return settings;
};
/** The settings file, as saved. */
const saved = (settings: BookSetupSettings) => JSON.parse(JSON.stringify(settings)) as Record<string, unknown>;
const booksIn = (settings: BookSetupSettings) => (settings.bookSetups as BookSetupsRecord).books;

describe('updating a vault whose books shared their acts and colors', () => {
    it('gives every book what they shared, so no timeline changes', () => {
        const settings = before();
        const shared = timelineSetup(settings);
        expect(shared).toEqual({ actCount: 4, actLabelsRaw: 'Start, Rise, Fall, End', subplotColors: colors('#112233') });
        expect(syncBookSetups(settings, 'a')).toBe(true);
        expect(bookSetup(settings, 'a')).toEqual(shared);
        expect(bookSetup(settings, 'b')).toEqual(shared);
        // The next load finds nothing to do.
        expect(syncBookSetups(settings, 'a')).toBe(false);
    });

    it('leaves the shared ones in the file for an older version', () => {
        const settings = two();
        expect(settings).toMatchObject({ actCount: 4, actLabelsRaw: 'Start, Rise, Fall, End', subplotColors: colors('#112233') });
    });

    it('leaves a new vault with no books alone, and gives its first book the acts set before it', () => {
        const settings: BookSetupSettings = { books: [], actCount: 3 };
        expect(syncBookSetups(settings, undefined)).toBe(false);
        changeBookSetup(settings, undefined, { actCount: 6 });
        settings.books = [book('first')];
        syncBookSetups(settings, undefined);
        expect(getConfiguredActCount(settings, 'first')).toBe(6);
    });
});

describe('each book’s own acts and colors', () => {
    it('changes one book and leaves the other as it was', () => {
        const settings = two();
        expect(getConfiguredActCount(settings, 'a')).toBe(4);
        expect(getConfiguredActCount(settings, 'b')).toBe(5);
        expect(parseActLabels(settings, 'a')).toEqual(['Start', 'Rise', 'Fall', 'End']);
        expect(parseActLabels(settings, 'b')).toEqual(['One', 'Two']);
        expect(bookSetup(settings, 'a').subplotColors[0]).toBe('#112233');
        expect(bookSetup(settings, 'b').subplotColors[0]).toBe('#445566');
    });

    it('follows the active book on the timeline', () => {
        const settings = two();
        expect(timelineSetup(settings).actCount).toBe(4);
        settings.activeBookId = 'b';
        expect(timelineSetup(settings).actCount).toBe(5);
    });

    it('reads a note’s acts from the book its folder belongs to', () => {
        const settings = two();
        expect(actCountForPath(settings, 'Books/b/1 Arrival.md')).toBe(5);
        expect(actCountForPath(settings, 'Books/a/1 Arrival.md')).toBe(4);
        expect(actCountForPath(settings, 'Elsewhere/Note.md')).toBe(4);
    });

    it('names an act across books by the label they share, or by its number', () => {
        const settings = two();
        expect(actLabelAcross(settings, ['a'], 1)).toBe('Start');
        expect(actLabelAcross(settings, ['a', 'b'], 1)).toBe('Act 1');
        useSetupInAllBooks(settings, 'a', ['actCount', 'actLabelsRaw']);
        expect(actLabelAcross(settings, ['a', 'b'], 1)).toBe('Start');
    });

    it('keeps at least three acts, whatever is typed', () => {
        expect([undefined, 'x', 0, 2, 3.9, 7].map(normalizeActCount)).toEqual([3, 3, 3, 3, 3, 7]);
    });
});

describe('adding, copying and removing books', () => {
    it('starts a new book from the one that was active, not from the new one', () => {
        const settings = two();
        settings.books = [...settings.books!, book('c')];
        settings.activeBookId = 'c';
        expect(syncBookSetups(settings, 'b')).toBe(true);
        expect(bookSetup(settings, 'c')).toEqual(bookSetup(settings, 'b'));
        // Its own from here on.
        changeBookSetup(settings, 'c', { actCount: 7 });
        expect(getConfiguredActCount(settings, 'b')).toBe(5);
    });

    it('gives a copied book its original’s, whichever book is active', () => {
        const settings = two();
        settings.books = [...settings.books!, book('copy', { copy: { sourceBookId: 'b' } as BookProfile['copy'] })];
        syncBookSetups(settings, 'a');
        expect(bookSetup(settings, 'copy')).toEqual(bookSetup(settings, 'b'));
    });

    it('drops a removed book’s, and keeps the last book’s for the next one', () => {
        const settings = two();
        settings.books = [book('b')];
        settings.activeBookId = 'b';
        syncBookSetups(settings, 'a');
        expect(Object.keys(booksIn(settings))).toEqual(['b']);
        settings.books = [];
        syncBookSetups(settings, 'b');
        expect(settings.bookSetups).toBeUndefined();
        settings.books = [book('next')];
        syncBookSetups(settings, undefined);
        expect(getConfiguredActCount(settings, 'next')).toBe(5);
    });
});

describe('Use in all books', () => {
    it('copies only the acts, or only the colors', () => {
        const settings = two();
        expect(setupSameInAllBooks(settings, 'b', ['actCount', 'actLabelsRaw'])).toBe(false);
        useSetupInAllBooks(settings, 'b', ['actCount', 'actLabelsRaw']);
        expect(setupSameInAllBooks(settings, 'b', ['actCount', 'actLabelsRaw'])).toBe(true);
        expect(getConfiguredActCount(settings, 'a')).toBe(5);
        expect(bookSetup(settings, 'a').subplotColors[0]).toBe('#112233');
        expect(setupSameInAllBooks(settings, 'b', ['subplotColors'])).toBe(false);
    });
});

describe('damaged or newer settings', () => {
    it('leaves a newer Radial Timeline’s record exactly as found', () => {
        const newer = { schemaVersion: 99, books: { a: { acts: 'new shape' } } };
        const settings = { ...before(), bookSetups: newer } as unknown as BookSetupSettings;
        expect(syncBookSetups(settings, 'a')).toBe(false);
        expect(settings.bookSetups).toBe(newer);
        expect(getConfiguredActCount(settings, 'a')).toBe(4);
    });

    it('repairs one damaged book and keeps the rest', () => {
        const settings = two();
        settings.bookSetups = { schemaVersion: 1, books: { ...booksIn(settings), a: 'broken' } } as unknown as BookSetupsRecord;
        expect(syncBookSetups(settings, 'a')).toBe(true);
        expect(getConfiguredActCount(settings, 'a')).toBe(4);
        expect(getConfiguredActCount(settings, 'b')).toBe(5);
    });
});

describe('two computers on one vault', () => {
    it('keeps both when each computer changed a different book', () => {
        const base = saved(two());
        const here = saved(two()) as BookSetupSettings;
        const there = saved(two()) as BookSetupSettings;
        changeBookSetup(here, 'a', { actCount: 6 });
        changeBookSetup(there, 'b', { subplotColors: colors('#abcdef') });
        const merged = mergeSettings({ here: base, there: base, thereToo: base }, here as Record<string, unknown>, there as Record<string, unknown>) as BookSetupSettings;
        expect(getConfiguredActCount(merged, 'a')).toBe(6);
        expect(bookSetup(merged, 'b').subplotColors[0]).toBe('#abcdef');
    });
});

describe('settings copies', () => {
    it('brings back each book’s acts and colors', () => {
        const live = two();
        const copy = parseRecovery(formatRecovery(saved(live)));
        changeBookSetup(live, 'b', { actCount: 9 });
        const restored = restoreRecoveryData(copy, live as Record<string, unknown>) as BookSetupSettings;
        expect(getConfiguredActCount(restored, 'a')).toBe(4);
        expect(getConfiguredActCount(restored, 'b')).toBe(5);
    });

    it('a copy from before books had their own gives them all what they shared then', () => {
        const copy = parseRecovery(formatRecovery(saved(before())));
        const restored = restoreRecoveryData(copy, two() as Record<string, unknown>) as BookSetupSettings;
        expect(syncBookSetups(restored, 'a')).toBe(true);
        expect(bookSetup(restored, 'b')).toEqual(timelineSetup(before()));
    });
});
