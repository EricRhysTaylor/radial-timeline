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
    loadBookSetups,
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
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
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

    it('starts the next book from the last one, once none is left', () => {
        const settings = two();
        settings.books = [book('b')];
        settings.activeBookId = 'b';
        syncBookSetups(settings, 'a');
        settings.books = [];
        delete settings.activeBookId;
        syncBookSetups(settings, 'b');
        // Settings, with no book: the next one's. What older versions share stays as it was.
        expect(getConfiguredActCount(settings, undefined)).toBe(5);
        changeBookSetup(settings, undefined, { actLabelsRaw: 'Next' });
        expect(settings).toMatchObject({ actCount: 4, actLabelsRaw: 'Start, Rise, Fall, End' });
        const restarted = plain(settings);
        loadBookSetups(restarted);
        expect(restarted).toEqual(settings);
        settings.books = [book('next')];
        syncBookSetups(settings, undefined);
        expect(bookSetup(settings, 'next')).toMatchObject({ actCount: 5, actLabelsRaw: 'Next' });
        expect(settings.bookSetups).not.toHaveProperty('last');
    });

    it('gives a book that comes back the acts and colors it had', () => {
        const settings = two();
        const gone = bookSetup(settings, 'b');
        settings.books = [book('a')];
        syncBookSetups(settings, 'a');
        settings.books = [book('a'), book('b')];
        syncBookSetups(settings, 'a');
        expect(bookSetup(settings, 'b')).toEqual(gone);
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

describe('two computers, before and after the update', () => {
    type File = Record<string, unknown>;
    /** The arriving settings and this computer's as one, loaded as main.ts loads them. */
    const meet = (base: File, here: unknown, there: unknown): BookSetupSettings => {
        const merged = mergeSettings({ here: base, there: base, thereToo: base }, saved(here as BookSetupSettings), saved(there as BookSetupSettings)) as BookSetupSettings;
        loadBookSetups(merged);
        return merged;
    };
    const updated = (settings = before()): BookSetupSettings => { syncBookSetups(settings, 'a'); return settings; };

    it('keeps both changes when each computer updated by itself and changed a different book', () => {
        const [here, there] = [updated(), updated()];
        changeBookSetup(here, 'a', { actCount: 6 });
        changeBookSetup(there, 'b', { actLabelsRaw: 'Dawn, Dusk' });
        for (const merged of [meet(saved(before()), here, there), meet(saved(before()), there, here)]) {
            expect(bookSetup(merged, 'a')).toMatchObject({ actCount: 6, actLabelsRaw: 'Start, Rise, Fall, End' });
            expect(bookSetup(merged, 'b')).toMatchObject({ actCount: 4, actLabelsRaw: 'Dawn, Dusk' });
        }
    });

    it('keeps the acts and colors of a book removed on one computer and renamed on the other', () => {
        const removed = { ...two(), books: [book('a')] };
        syncBookSetups(removed, 'a');
        const renamed = { ...two(), books: [book('a'), book('b', { title: 'Renamed' })] };
        for (const merged of [meet(saved(two()), removed, renamed), meet(saved(two()), renamed, removed)]) {
            expect(merged.books?.map(({ title }) => title)).toEqual(['a', 'Renamed']);
            expect(bookSetup(merged, 'b')).toEqual(bookSetup(two(), 'b'));
        }
    });

    it('keeps them when the computer that removed it has no book left', () => {
        const emptied = { ...two(), books: [], activeBookId: undefined };
        syncBookSetups(emptied, 'a');
        const renamed = { ...two(), books: [book('a'), book('b', { title: 'Renamed' })] };
        expect(bookSetup(meet(saved(two()), emptied, renamed), 'b')).toEqual(bookSetup(two(), 'b'));
    });

    it('leaves a damaged book list for loading to repair', () => {
        const damaged = { ...saved(before()), books: [book('a'), null] };
        expect(() => mergeSettings({ here: damaged, there: damaged, thereToo: damaged }, damaged, saved(two()))).not.toThrow();
    });

    it('still removes a book that only one computer touched', () => {
        const removed = { ...two(), books: [book('a')] };
        syncBookSetups(removed, 'a');
        expect(meet(saved(two()), removed, two()).books?.map(({ id }) => id)).toEqual(['a']);
    });

    it('takes a change made in an older version for the books that still had the shared one', () => {
        const here = updated();
        changeBookSetup(here, 'b', { actCount: 6 });
        // The older version writes the shared settings and leaves the record as it is.
        const older = { ...saved(here), actCount: 5, subplotColors: colors('#abcdef') } as BookSetupSettings;
        const merged = meet(saved(here), here, older);
        expect(getConfiguredActCount(merged, 'a')).toBe(5);
        expect(getConfiguredActCount(merged, 'b')).toBe(6);
        expect(bookSetup(merged, 'a').subplotColors[0]).toBe('#abcdef');
        expect(bookSetup(merged, 'b').subplotColors[0]).toBe('#abcdef');
        // Taken in once: the book's own change afterwards stays.
        changeBookSetup(merged, 'a', { actCount: 3 });
        expect(syncBookSetups(merged, 'a')).toBe(false);
        expect(getConfiguredActCount(merged, 'a')).toBe(3);
    });

    it('keeps a later choice for a book when the older computer’s change comes back after its update', () => {
        // The older computer set 5 acts, and its file still says 3 for each book.
        const older = saved({ ...updated({ ...before(), actCount: 3 }), actCount: 5 });
        const here = updated(plain(older));
        expect(getConfiguredActCount(here, 'a')).toBe(5);
        changeBookSetup(here, 'a', { actCount: 6 });
        const there = updated(plain(older));
        for (const merged of [meet(older, here, there), meet(older, there, here)]) {
            expect(getConfiguredActCount(merged, 'a')).toBe(6);
            expect(getConfiguredActCount(merged, 'b')).toBe(5);
        }
    });

    it('shows a book added in the older version with the acts and colors it had there', () => {
        const here = two();
        here.activeBookId = 'b';
        const older = { ...saved(two()), actCount: 6, books: [book('a'), book('b'), book('c')] };
        const merged = meet(saved(two()), here, older);
        expect(bookSetup(merged, 'c')).toMatchObject({ actCount: 6, subplotColors: colors('#112233') });
        // Also when Obsidian starts with that file.
        const opened = plain(older) as BookSetupSettings;
        loadBookSetups(opened);
        expect(bookSetup(opened, 'c')).toEqual(bookSetup(merged, 'c'));
        expect(getConfiguredActCount(opened, 'b')).toBe(5);
    });

    it('shows a draft made in the older version with the acts it had there, not its original’s', () => {
        const draft = book('draft', { copy: { schemaVersion: 1, kind: 'draft', sourceBookId: 'b', createdAt: '' } as BookProfile['copy'] });
        const older = { ...saved(two()), books: [book('a'), book('b'), draft] };
        expect(getConfiguredActCount(meet(saved(two()), two(), older), 'draft')).toBe(4);
        const opened = plain(older) as BookSetupSettings;
        loadBookSetups(opened);
        expect(getConfiguredActCount(opened, 'draft')).toBe(4);
    });

    /** One book with three acts of its own, in a vault that shared five. */
    const three = (): BookSetupSettings => {
        const settings: BookSetupSettings = { ...before(), books: [book('a')], actCount: 5 };
        syncBookSetups(settings, 'a');
        changeBookSetup(settings, 'a', { actCount: 3 });
        return settings;
    };
    const emptied = (settings: BookSetupSettings): BookSetupSettings => {
        settings.books = [];
        delete settings.activeBookId;
        syncBookSetups(settings, 'a');
        return settings;
    };

    it('keeps the acts a book from Community brought while the last book was removed on the other computer', () => {
        const taken = three();
        taken.books = [book('a'), book('c')];
        syncBookSetups(taken, 'a');
        changeBookSetup(taken, 'c', { actCount: 5 });
        for (const merged of [meet(saved(three()), emptied(three()), taken), meet(saved(three()), taken, emptied(three()))]) {
            expect(merged.books?.map(({ id }) => id)).toEqual(['c']);
            expect(getConfiguredActCount(merged, 'c')).toBe(5);
        }
    });

    it('starts the next book with the acts the only book was given while the other computer removed it', () => {
        const changed = three();
        changeBookSetup(changed, 'a', { actCount: 6 });
        for (const merged of [meet(saved(three()), emptied(three()), changed), meet(saved(three()), changed, emptied(three()))]) {
            expect(merged.books).toEqual([]);
            merged.books = [book('next')];
            syncBookSetups(merged, undefined);
            expect(getConfiguredActCount(merged, 'next')).toBe(6);
        }
    });

    it('takes one ring’s color from the older version and keeps the book’s own rings', () => {
        const here = updated();
        changeBookSetup(here, 'a', { subplotColors: colors('#445566') });
        const palette = [...here.subplotColors!];
        palette[1] = '#abcdef';
        const merged = meet(saved(here), here, { ...saved(here), subplotColors: palette });
        expect(bookSetup(merged, 'a').subplotColors.slice(0, 3)).toEqual(['#445566', '#abcdef', palette[2]]);
        expect(bookSetup(merged, 'b').subplotColors).toEqual(palette);
    });

    it('keeps both when each computer changed another ring of one book', () => {
        const [here, there] = [updated(), updated()];
        const ring = (settings: BookSetupSettings, i: number, color: string) => bookSetup(settings, 'a').subplotColors.map((was, at) => at === i ? color : was);
        changeBookSetup(here, 'a', { subplotColors: ring(here, 2, '#222222') });
        changeBookSetup(there, 'a', { subplotColors: ring(there, 3, '#333333') });
        expect(bookSetup(meet(saved(updated()), here, there), 'a').subplotColors.slice(2, 4)).toEqual(['#222222', '#333333']);
    });

    it('keeps every book’s own when a file from before the update arrives and nothing tells what it grew from', () => {
        const merged = mergeSettings(null, saved(two()), { ...saved(before()), actCount: 7 }) as BookSetupSettings;
        expect(getConfiguredActCount(merged, 'a')).toBe(7);
        expect(getConfiguredActCount(merged, 'b')).toBe(5);
    });

    it('gives a book added on the updated computer the older one’s change to the shared acts', () => {
        const here = updated();
        here.books = [...here.books!, book('c')];
        syncBookSetups(here, 'a');
        expect(getConfiguredActCount(meet(saved(updated()), here, { ...saved(updated()), actCount: 8 }), 'c')).toBe(8);
    });

    it('takes that change from an older computer that has not seen the update yet', () => {
        const here = updated();
        changeBookSetup(here, 'b', { actLabelsRaw: 'Mine' });
        const merged = meet(saved(before()), here, { ...before(), actCount: 5 });
        expect(bookSetup(merged, 'a')).toMatchObject({ actCount: 5, actLabelsRaw: 'Start, Rise, Fall, End' });
        expect(bookSetup(merged, 'b')).toMatchObject({ actCount: 5, actLabelsRaw: 'Mine' });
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

describe('the number of acts', () => {
    it('stays within what the timeline can draw, typed or already saved', () => {
        expect([31234, 200, 12, 1, Number.NaN].map(normalizeActCount)).toEqual([200, 200, 12, 3, 3]);
        expect(getConfiguredActCount({ ...DEFAULT_SETTINGS, actCount: 31234 })).toBe(200);
    });
});
