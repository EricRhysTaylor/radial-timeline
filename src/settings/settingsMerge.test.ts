import { describe, expect, it } from 'vitest';
import { asStored, mergeSettings } from './settingsMerge';

const book = (id: string, title: string, more: Record<string, unknown> = {}) => ({ id, title, ...more });

describe('two computers’ changes to one settings file', () => {
    it('takes each setting from the side that changed it', () => {
        expect(mergeSettings({ a: 1, b: 1, c: 1 }, { a: 2, b: 1, c: 1 }, { a: 1, b: 3, c: 1 })).toEqual({ a: 2, b: 3, c: 1 });
    });

    it('takes the arriving value when both changed the same setting', () => {
        expect(mergeSettings({ a: 1 }, { a: 2 }, { a: 3 })).toEqual({ a: 3 });
    });

    it('with no earlier file, every arriving value wins and new ones here stay', () => {
        expect(mergeSettings(null, { a: 'default', b: 'default' }, { a: 'real' })).toEqual({ a: 'real', b: 'default' });
    });

    it('merges two books changed apart, and one book’s fields changed apart', () => {
        const base = { books: [book('1', 'One'), book('2', 'Two', { sourceFolder: 'Two' })] };
        const ours = { books: [book('1', 'One, here'), book('2', 'Two', { sourceFolder: 'Moved' })] };
        const theirs = { books: [book('1', 'One'), book('2', 'Two, there', { sourceFolder: 'Two' })] };
        expect(mergeSettings(base, ours, theirs)).toEqual({ books: [book('1', 'One, here'), book('2', 'Two, there', { sourceFolder: 'Moved' })] });
    });

    it('keeps a book added on each side, and a new order made here', () => {
        const base = { books: [book('1', 'One'), book('2', 'Two')] };
        expect(mergeSettings(base, { books: [...base.books, book('3', 'Here')] }, { books: [...base.books, book('4', 'There')] }))
            .toEqual({ books: [...base.books, book('4', 'There'), book('3', 'Here')] });
        expect(mergeSettings(base, { books: [book('2', 'Two'), book('1', 'One')] }, { books: base.books, x: 1 }))
            .toEqual({ books: [book('2', 'Two'), book('1', 'One')], x: 1 });
        expect(mergeSettings(base, { books: [book('2', 'Two'), book('1', 'One')] }, { books: [book('1', 'One'), book('2', 'Two, there')] }))
            .toEqual({ books: [book('2', 'Two, there'), book('1', 'One')] });
    });

    it('keeps a new order made here when a book is added there, and the other way round', () => {
        const [a, b, c] = [book('a', 'A'), book('b', 'B'), book('c', 'C')];
        expect(mergeSettings({ books: [a, b] }, { books: [b, a] }, { books: [a, b, c] })).toEqual({ books: [b, c, a] });
        expect(mergeSettings({ books: [a, b] }, { books: [a, c, b] }, { books: [b, a] })).toEqual({ books: [b, a, c] });
        expect(mergeSettings({ books: [a, b] }, { books: [c, a, b] }, { books: [a, b], x: 1 })).toEqual({ books: [c, a, b], x: 1 });
    });

    it('removes what one side removed, unless the other changed it', () => {
        const base = { books: [book('1', 'One'), book('2', 'Two')] };
        expect(mergeSettings(base, { books: [book('1', 'One')] }, { ...base, x: 1 })).toEqual({ books: [book('1', 'One')], x: 1 });
        expect(mergeSettings(base, { books: [book('1', 'One')] }, { books: [book('1', 'One'), book('2', 'Two, there')] }))
            .toEqual({ books: [book('1', 'One'), book('2', 'Two, there')] });
        expect(mergeSettings(base, { books: [book('1', 'One, here'), book('2', 'Two')] }, { books: [book('2', 'Two')] }))
            .toEqual({ books: [book('1', 'One, here'), book('2', 'Two')] });
    });

    it('never mixes two connections or two providers’ models', () => {
        const connection = (connectionId: string, lastSyncedPayloadHash: string) => ({ communityShare: { connection: { connectionId, lastSyncedPayloadHash } } });
        expect(mergeSettings(connection('old', 'h0'), connection('new', ''), connection('old', 'h1'))).toEqual(connection('new', ''));
        const ai = (provider: string, alias: string) => ({ aiSettings: { provider, modelPolicy: { type: 'pinned', pinnedAlias: alias } } });
        expect(mergeSettings(ai('anthropic', 'claude'), ai('openai', 'gpt'), ai('anthropic', 'claude-newer'))).toEqual(ai('anthropic', 'claude-newer'));
    });

    it('a disconnect here stands when the other computer only noted a sync', () => {
        const base = { communityShare: { connection: { status: 'connected', connectionId: 'c', lastSyncedAt: '1' } } };
        const ours = { communityShare: { connection: { status: 'not_connected', lastSyncedAt: '1' } } };
        const theirs = { communityShare: { connection: { status: 'connected', connectionId: 'c', lastSyncedAt: '2' } } };
        expect(mergeSettings(base, ours, theirs)).toEqual({ communityShare: { connection: { status: 'not_connected', lastSyncedAt: '2' } } });
    });

    it('keeps the writing session running here, and both computers’ finished sessions', () => {
        const sessions = (active: unknown, ...ids: string[]) => ({ writingSessions: { ...(active ? { active } : {}), records: ids.map(id => ({ id })) } });
        expect(mergeSettings(sessions({ id: 's', typedWords: 1 }, 'a'), sessions({ id: 's', typedWords: 90 }, 'a', 'here'), sessions({ id: 's', typedWords: 5 }, 'a', 'there')))
            .toEqual(sessions({ id: 's', typedWords: 90 }, 'a', 'there', 'here'));
        // Another one started there, before or after this one was saved.
        expect(mergeSettings(sessions({ id: 's' }), sessions({ id: 's' }), sessions({ id: 'other' }))).toEqual(sessions({ id: 's' }));
        expect(mergeSettings(sessions(null), sessions({ id: 's' }), sessions({ id: 'other' }))).toEqual(sessions({ id: 's' }));
        // The other computer had not seen it; then it had, and ended it.
        expect(mergeSettings(sessions(null), sessions({ id: 's' }), sessions(null, 'there'))).toEqual(sessions({ id: 's' }, 'there'));
        expect(mergeSettings(sessions({ id: 's' }), sessions({ id: 's' }), sessions(null, 's'))).toEqual(sessions(null, 's'));
        // Ended here: the other computer's last note of it doesn't start it again.
        expect(mergeSettings(sessions({ id: 's', typedWords: 1 }), sessions(null, 's'), sessions({ id: 's', typedWords: 5 }))).toEqual(sessions(null, 's'));
    });

    it('joins which saves the two files include', () => {
        expect(mergeSettings({ savedBy: { here: 1 } }, { savedBy: { here: 3 } }, { savedBy: { here: 1, there: 2 } })).toEqual({ savedBy: { here: 3, there: 2 } });
    });

    it('a name from the author that is also JavaScript’s is only a name', () => {
        const theirs = JSON.parse('{"dominantSubplots":{"constructor":"x","__proto__":"y"}}') as Record<string, unknown>;
        const merged = mergeSettings({ dominantSubplots: {} }, { dominantSubplots: { toString: 'z' } }, theirs);
        expect(JSON.parse(JSON.stringify(merged))).toEqual(JSON.parse('{"dominantSubplots":{"constructor":"x","__proto__":"y","toString":"z"}}'));
    });
});

describe('what was changed here since loading', () => {
    const stored = { title: 'First ', look: 'from a newer version', worlds: [{ id: 'a', name: 'A ' }, { id: 'new', kind: 'unknown' }], mode: 1 };
    const loaded = { title: 'First', worlds: [{ id: 'a', name: 'A' }], mode: 1, added: true };
    it('is nothing when loading only tidied', () => {
        expect(asStored(loaded, { ...loaded }, stored)).toEqual(stored);
    });
    it('is each setting changed since, beside the stored ones', () => {
        const current = { ...loaded, mode: 2, worlds: [{ id: 'b', name: 'B' }, { id: 'a', name: 'A', days: 3 }] };
        expect(asStored(loaded, current, stored)).toEqual({ ...stored, mode: 2, worlds: [{ id: 'b', name: 'B' }, { id: 'a', name: 'A ', days: 3 }, { id: 'new', kind: 'unknown' }] });
    });
    it('is a removal, also of an item loading had tidied', () => {
        expect(asStored(loaded, { ...loaded, worlds: [] }, stored)).toEqual({ ...stored, worlds: [{ id: 'new', kind: 'unknown' }] });
    });
});
