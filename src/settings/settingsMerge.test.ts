import { describe, expect, it } from 'vitest';
import { asStored, mergeSettings } from './settingsMerge';

const book = (id: string, title: string, more: Record<string, unknown> = {}) => ({ id, title, ...more });

const merge = (base: Record<string, unknown> | null, ours: Record<string, unknown>, theirs: Record<string, unknown>) => mergeSettings(base, ours, theirs, 'here');

describe('two computers’ changes to one settings file', () => {
    it('takes each setting from the side that changed it', () => {
        expect(merge({ a: 1, b: 1, c: 1 }, { a: 2, b: 1, c: 1 }, { a: 1, b: 3, c: 1 })).toEqual({ a: 2, b: 3, c: 1 });
    });

    it('takes the arriving value when both changed the same setting', () => {
        expect(merge({ a: 1 }, { a: 2 }, { a: 3 })).toEqual({ a: 3 });
    });

    it('with no earlier file, every arriving value wins and new ones here stay', () => {
        expect(merge(null, { a: 'default', b: 'default' }, { a: 'real' })).toEqual({ a: 'real', b: 'default' });
    });

    it('merges two books changed apart, and one book’s fields changed apart', () => {
        const base = { books: [book('1', 'One'), book('2', 'Two', { sourceFolder: 'Two' })] };
        const ours = { books: [book('1', 'One, here'), book('2', 'Two', { sourceFolder: 'Moved' })] };
        const theirs = { books: [book('1', 'One'), book('2', 'Two, there', { sourceFolder: 'Two' })] };
        expect(merge(base, ours, theirs)).toEqual({ books: [book('1', 'One, here'), book('2', 'Two, there', { sourceFolder: 'Moved' })] });
    });

    it('keeps a book added on each side, and a new order made here', () => {
        const base = { books: [book('1', 'One'), book('2', 'Two')] };
        expect(merge(base, { books: [...base.books, book('3', 'Here')] }, { books: [...base.books, book('4', 'There')] }))
            .toEqual({ books: [...base.books, book('4', 'There'), book('3', 'Here')] });
        expect(merge(base, { books: [book('2', 'Two'), book('1', 'One')] }, { books: base.books, x: 1 }))
            .toEqual({ books: [book('2', 'Two'), book('1', 'One')], x: 1 });
        expect(merge(base, { books: [book('2', 'Two'), book('1', 'One')] }, { books: [book('1', 'One'), book('2', 'Two, there')] }))
            .toEqual({ books: [book('2', 'Two, there'), book('1', 'One')] });
    });

    it('keeps a new order made here when a book is added there, and the other way round', () => {
        const [a, b, c] = [book('a', 'A'), book('b', 'B'), book('c', 'C')];
        expect(merge({ books: [a, b] }, { books: [b, a] }, { books: [a, b, c] })).toEqual({ books: [b, c, a] });
        expect(merge({ books: [a, b] }, { books: [a, c, b] }, { books: [b, a] })).toEqual({ books: [b, a, c] });
        expect(merge({ books: [a, b] }, { books: [c, a, b] }, { books: [a, b], x: 1 })).toEqual({ books: [c, a, b], x: 1 });
    });

    it('removes what one side removed, unless the other changed it', () => {
        const base = { books: [book('1', 'One'), book('2', 'Two')] };
        expect(merge(base, { books: [book('1', 'One')] }, { ...base, x: 1 })).toEqual({ books: [book('1', 'One')], x: 1 });
        expect(merge(base, { books: [book('1', 'One')] }, { books: [book('1', 'One'), book('2', 'Two, there')] }))
            .toEqual({ books: [book('1', 'One'), book('2', 'Two, there')] });
        expect(merge(base, { books: [book('1', 'One, here'), book('2', 'Two')] }, { books: [book('2', 'Two')] }))
            .toEqual({ books: [book('1', 'One, here'), book('2', 'Two')] });
    });

    it('never mixes two connections or two providers’ models', () => {
        const connection = (connectionId: string, lastSyncedPayloadHash: string) => ({ communityShare: { connection: { connectionId, lastSyncedPayloadHash } } });
        expect(merge(connection('old', 'h0'), connection('new', ''), connection('old', 'h1'))).toEqual(connection('new', ''));
        const ai = (provider: string, alias: string) => ({ aiSettings: { provider, modelPolicy: { type: 'pinned', pinnedAlias: alias } } });
        expect(merge(ai('anthropic', 'claude'), ai('openai', 'gpt'), ai('anthropic', 'claude-newer'))).toEqual(ai('anthropic', 'claude-newer'));
    });

    it('a disconnect here stands when the other computer only noted a sync', () => {
        const base = { communityShare: { connection: { status: 'connected', connectionId: 'c', lastSyncedAt: '1' } } };
        const ours = { communityShare: { connection: { status: 'not_connected', lastSyncedAt: '1' } } };
        const theirs = { communityShare: { connection: { status: 'connected', connectionId: 'c', lastSyncedAt: '2' } } };
        expect(merge(base, ours, theirs)).toEqual({ communityShare: { connection: { status: 'not_connected', lastSyncedAt: '2' } } });
    });

    describe('a running writing session', () => {
        type Session = Record<string, unknown> | null;
        const sessions = (active: Session, ...ids: string[]) => ({ writingSessions: { ...(active ? { active } : {}), records: ids.map(id => ({ id })) } });
        const s = (more = {}) => ({ id: 's', runsOn: 'here', lastSeenAt: '1', typedWords: 1, ...more });
        const theirSession = (more = {}) => ({ id: 't', runsOn: 'there', lastSeenAt: '1', typedWords: 1, ...more });

        it('keeps what the computer it runs on noted, beside both computers’ finished ones', () => {
            const [base, there] = [sessions(s(), 'a'), sessions(s({ lastSeenAt: '3' }), 'a', 'there')];
            expect(merge(base, sessions(s({ lastSeenAt: '2', typedWords: 90 }), 'a', 'here'), there))
                .toEqual(sessions(s({ lastSeenAt: '2', typedWords: 90 }), 'a', 'there', 'here'));
            // On the other computer, the same.
            expect(mergeSettings(base, there, sessions(s({ lastSeenAt: '2', typedWords: 90 }), 'a'), 'there'))
                .toEqual(sessions(s({ lastSeenAt: '2', typedWords: 90 }), 'a', 'there'));
            // An older note of it never takes words back.
            expect(merge(sessions(s()), sessions(s({ typedWords: 90 })), sessions(s({ typedWords: 40 })))).toEqual(sessions(s({ typedWords: 90 })));
        });
        it('is paused by a pause on the other computer', () => {
            expect(merge(sessions(s()), sessions(s({ lastSeenAt: '2' })), sessions(s({ pausedAt: '2' })))).toEqual(sessions(s({ lastSeenAt: '2', pausedAt: '2' })));
        });
        it.each([['and unchanged since', {}], ['and noted since', { lastSeenAt: '2' }]])('is not lost to another one, or to none, there: saved %s', (_when, noted) => {
            for (const base of [sessions(null), sessions(s())]) {
                expect(merge(base, sessions(s(noted)), sessions(theirSession()))).toEqual(sessions(s(noted)));
                expect(merge(base, sessions(s(noted)), sessions(null))).toEqual(sessions(s(noted)));
            }
        });
        it('never runs again once it is finished, on either computer', () => {
            const showing = theirSession({ lastSeenAt: '9' });
            // The timeline here is open, so it kept noting the time of the session that ran there.
            expect(merge(sessions(theirSession()), sessions(showing), sessions(null, 't'))).toEqual(sessions(null, 't'));
            expect(merge(sessions(s()), sessions(null, 's'), sessions(s({ lastSeenAt: '9' })))).toEqual(sessions(null, 's'));
            // Finished there and a new one started, while this computer slept or showed the first.
            for (const here of [theirSession(), showing]) {
                expect(merge(sessions(theirSession()), sessions(here), sessions(theirSession({ id: 't2' }), 't'))).toEqual(sessions(theirSession({ id: 't2' }), 't'));
            }
        });
        it('discarded on the computer it runs on, is gone on both', () => {
            expect(merge(sessions(s()), sessions(null), sessions(s({ lastSeenAt: '9' })))).toEqual(sessions(null));
            expect(merge(sessions(theirSession()), sessions(theirSession({ lastSeenAt: '9' })), sessions(null))).toEqual(sessions(null));
        });
    });

    it('takes a Local server’s address, permission and key from one computer', () => {
        const ai = (baseUrl: string, allowUnencryptedNetwork: boolean, ollamaSecretId: string, more = {}) =>
            ({ aiSettings: { provider: 'ollama', credentials: { ollamaSecretId, openaiSecretId: 'o' }, localLlm: { baseUrl, allowUnencryptedNetwork, timeoutMs: 1, ...more } } });
        const [base, ours] = [ai('http://localhost', false, 'key'), ai('http://a', true, 'key-for-a')];
        const before = JSON.stringify(ours);
        expect(merge(base, ai('http://localhost', true, 'key', { timeoutMs: 2 }), ai('http://b', false, 'key'))).toEqual(ai('http://b', false, 'key', { timeoutMs: 2 }));
        expect(merge(base, ours, ai('http://b', false, 'key'))).toEqual(ai('http://b', false, 'key'));
        expect(merge(null, ours, ai('http://b', false, 'key'))).toEqual(ai('http://b', false, 'key'));
        // An older version there doesn't know the permission: it is not given.
        const older = ai('http://b', false, 'key');
        delete (older.aiSettings.localLlm as { allowUnencryptedNetwork?: boolean }).allowUnencryptedNetwork;
        expect(merge(base, ours, older)).toEqual(older);
        // Changed on one side only, or not in the arriving file at all.
        expect(merge(base, ours, ai('http://localhost', false, 'key', { timeoutMs: 3 }))).toEqual(ai('http://a', true, 'key-for-a', { timeoutMs: 3 }));
        expect(merge(null, ours, {})).toEqual(ours);
        expect(JSON.stringify(ours)).toBe(before);
    });

    it('joins which saves the two files include', () => {
        expect(merge({ savedBy: { here: 1 } }, { savedBy: { here: 3 } }, { savedBy: { here: 1, there: 2 } })).toEqual({ savedBy: { here: 3, there: 2 } });
    });

    it('a name from the author that is also JavaScript’s is only a name', () => {
        const theirs = JSON.parse('{"dominantSubplots":{"constructor":"x","__proto__":"y"}}') as Record<string, unknown>;
        const merged = merge({ dominantSubplots: {} }, { dominantSubplots: { toString: 'z' } }, theirs);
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
