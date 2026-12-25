import { buildDefaultAiSettings } from '../ai/settings/aiSettings';
import { localServerOf } from '../ai/settings/migrateAiSettings';
import { describe, expect, it } from 'vitest';
import { asStored, joinSavedBy, mergeSettings as mergeFrom, sameRunningSession, savedByOf } from './settingsMerge';

type Settings = Record<string, unknown>;
/** Both sides grew from the same file. */
const mergeSettings = (base: Settings | null, ours: Settings, theirs: Settings) => mergeFrom(base && { here: base, there: base, thereToo: base }, ours, theirs);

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

    describe('each computer gave a different book the same folder', () => {
        const at = (one: string, two: string) => ({ books: [book('1', 'One', { sourceFolder: one }), book('2', 'Two', { sourceFolder: two })] });
        const base = at('One', 'Two');

        it('the arriving book keeps the folder, and the book changed here goes back to its folder in the arriving file', () => {
            expect(mergeSettings(base, at('Third', 'Two'), at('One', 'Third'))).toEqual(at('One', 'Third'));
            expect(mergeSettings(null, at('Third', 'Two'), at('One', 'Third'))).toEqual(at('One', 'Third'));
        });

        it('also when one folder is inside the other', () => {
            expect(mergeSettings(base, at('Saga/Part one', 'Two'), at('One', 'Saga'))).toEqual(at('One', 'Saga'));
            expect(mergeSettings(base, at('Saga', 'Two'), at('One', 'Saga/Part one'))).toEqual(at('One', 'Saga/Part one'));
        });

        it('keeps this computer’s other changes to that book', () => {
            const ours = { books: [book('1', 'One, renamed here', { sourceFolder: 'Third' }), base.books[1]] };
            expect(mergeSettings(base, ours, at('One', 'Third')))
                .toEqual({ books: [book('1', 'One, renamed here', { sourceFolder: 'One' }), book('2', 'Two', { sourceFolder: 'Third' })] });
        });

        it('a book added here, which the arriving file lacks, is left with no folder', () => {
            const added = book('3', 'Added here', { sourceFolder: 'Third' });
            expect(mergeSettings(base, { books: [...base.books, added] }, at('One', 'Third')))
                .toEqual({ books: [...at('One', 'Third').books, { ...added, sourceFolder: '' }] });
        });

        it('undoes a second folder change here that the first one’s return runs into', () => {
            // Here, One moved to Third and Two took One's old folder. There, Two moved to Third.
            expect(mergeSettings(base, at('Third', 'One'), at('One', 'Third'))).toEqual(at('One', 'Third'));
        });

        it('leaves two folders that never meet, and two books that already shared one in a file', () => {
            expect(mergeSettings(base, at('Third', 'Two'), at('One', 'Fourth'))).toEqual(at('Third', 'Fourth'));
            expect(mergeSettings(at('Same', 'Same'), { ...at('Same', 'Same'), x: 1 }, at('Same', 'Same'))).toEqual({ ...at('Same', 'Same'), x: 1 });
        });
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

    describe('a running writing session', () => {
        type Session = Record<string, unknown> | null;
        const sessions = (active: Session, ...ids: string[]) => ({ writingSessions: { ...(active ? { active } : {}), records: ids.map(id => ({ id })) } });
        const at = (minute: number) => `2026-12-21T09:${String(minute).padStart(2, '0')}:00.000Z`;
        /** A session started at nine; `seen` is when the author last wrote in it. */
        const s = (seen: number, more = {}) => ({ id: 's', startedAt: at(0), lastResumedAt: at(0), lastActivityAt: at(seen), typedWords: seen, ...more });

        it('is the copy with the latest activity, on both computers, beside both’s finished ones', () => {
            const [base, writing, showing] = [sessions(s(1), 'a'), sessions(s(40), 'a', 'here'), sessions(s(5, { lastSeenAt: at(50) }), 'a', 'there')];
            expect(mergeSettings(base, writing, showing)).toEqual(sessions(s(40), 'a', 'there', 'here'));
            expect(mergeSettings(base, showing, writing)).toEqual(sessions(s(40), 'a', 'here', 'there'));
        });
        it('is not paused by a computer that only shows it and heard nothing for a while', () => {
            const [writing, asleep] = [s(55), s(5, { pausedAt: at(5), idleAuto: true, elapsedMsBeforePause: 300_000 })];
            expect(mergeSettings(sessions(s(5)), sessions(asleep), sessions(writing))).toEqual(sessions(writing));
            expect(mergeSettings(sessions(s(50)), sessions(writing), sessions(asleep))).toEqual(sessions(writing));
        });
        it('is paused by a pause by hand on either computer, or by both being idle', () => {
            // Pausing by hand is the author's latest activity (WritingSessionService.pause).
            const byHand = s(56, { pausedAt: at(56), idleAuto: false, typedWords: 5 });
            expect(mergeSettings(sessions(s(5)), sessions(s(55)), sessions(byHand))).toEqual(sessions(byHand));
            const idle = s(5, { pausedAt: at(5), idleAuto: true });
            expect(mergeSettings(sessions(s(5)), sessions(idle), sessions(s(5, { lastSeenAt: at(9) })))).toEqual(sessions(idle));
            expect(mergeSettings(sessions(s(5)), sessions(s(5, { lastSeenAt: at(9) })), sessions(idle))).toEqual(sessions(idle));
            // Words typed outside a scene count, though they are no scene activity.
            const typed = s(5, { typedWords: 500, lastTypedAt: at(30) });
            expect(mergeSettings(sessions(s(5)), sessions(typed), sessions(s(20)))).toEqual(sessions(typed));
            // Midnight pauses a session too, and doesn't mark it as idle.
            const midnight = s(5, { pausedAt: at(59), idleAuto: false });
            expect(mergeSettings(sessions(s(5)), sessions(midnight), sessions(s(55)))).toEqual(sessions(s(55)));
        });
        it('goes by the clocks only when the author wrote on both computers since they last matched', () => {
            // Paused by hand at ten past nine here, then carried on at a computer whose clock is behind.
            const paused = s(10, { pausedAt: at(10), idleAuto: false, typedWords: 5 });
            const resumed = s(8, { lastResumedAt: at(7), typedWords: 12 });
            expect(mergeSettings(sessions(paused), sessions(paused), sessions(resumed))).toEqual(sessions(resumed));
            expect(mergeSettings(sessions(paused), sessions(resumed), sessions(paused))).toEqual(sessions(resumed));
            // Showing it, or pausing it after hearing nothing, is not the author writing.
            const [shown, idle] = [s(10, { lastSeenAt: at(30) }), s(10, { pausedAt: at(10), idleAuto: true })];
            const written = s(9, { typedWords: 12 });
            for (const here of [shown, idle]) {
                expect(mergeSettings(sessions(s(10)), sessions(here), sessions(written))).toEqual(sessions(written));
                expect(mergeSettings(sessions(s(10)), sessions(written), sessions(here))).toEqual(sessions(written));
            }
            expect(mergeSettings(sessions(s(5)), sessions(s(20)), sessions(s(18)))).toEqual(sessions(s(20)));
        });
        it('stays when the other computer had not seen it, and goes when that one ended or discarded it', () => {
            expect(mergeSettings(sessions(null), sessions(s(5)), sessions(null, 'there'))).toEqual(sessions(s(5), 'there'));
            expect(mergeSettings(sessions(s(5)), sessions(s(6)), sessions(null))).toEqual(sessions(null));
            expect(mergeSettings(sessions(s(5)), sessions(null), sessions(s(6)))).toEqual(sessions(null));
            const next = { ...s(20), id: 'next' };
            expect(mergeSettings(sessions(s(5)), sessions(s(6)), sessions(next))).toEqual(sessions(next));
            // Started on both: the same one of them on each computer.
            expect(mergeSettings(sessions(null), sessions(s(5)), sessions(next))).toEqual(sessions(next));
            expect(mergeSettings(sessions(null), sessions(next), sessions(s(5)))).toEqual(sessions(next));
        });
        it('never runs again once it is finished, on either computer', () => {
            expect(mergeSettings(sessions(s(5)), sessions(s(9)), sessions(null, 's'))).toEqual(sessions(null, 's'));
            expect(mergeSettings(sessions(s(5)), sessions(null, 's'), sessions(s(9)))).toEqual(sessions(null, 's'));
            const next = { ...s(1), id: 'next' };
            expect(mergeSettings(sessions(s(5)), sessions(s(9)), sessions(next, 's'))).toEqual(sessions(next, 's'));
        });
        it('is the same in two files only when nothing in it differs', () => {
            expect(sameRunningSession(sessions(s(5)), sessions(s(5)))).toBe(true);
            expect(sameRunningSession(sessions(null), {})).toBe(true);
            expect(sameRunningSession(sessions(s(5)), sessions(s(9)))).toBe(false);
            expect(sameRunningSession(sessions(s(5)), sessions(null))).toBe(false);
        });
    });

    it('keeps an older Local key field and the server it is for together', () => {
        const ai = (baseUrl: string, more = {}) => ({ aiSettings: { ...buildDefaultAiSettings(), localLlm: { ...buildDefaultAiSettings().localLlm, baseUrl } }, ...more });
        const [a, b] = ['http://a', 'http://b'].map(url => localServerOf(ai(url)));
        expect(a).not.toBe(b);
        const [forA, forB] = [{ localApiKey: 'one', localApiKeyServer: a }, { localApiKey: 'two', localApiKeyServer: b }];
        const waiting = ai('http://a', { localApiKey: 'one' });
        // Whatever server the two settle on, it is still marked for its own.
        expect(mergeSettings(null, waiting, ai('http://b'))).toEqual(ai('http://b', forA));
        expect(mergeSettings(ai('http://a'), ai('http://b'), waiting)).toEqual(ai('http://b', forA));
        expect(mergeSettings(null, waiting, ai('http://b', { localApiKey: 'two' }))).toEqual(ai('http://b', forB));
        expect(mergeSettings(ai('http://a'), ai('http://b', forB), waiting)).toEqual(ai('http://b', forA));
        // The server was changed here while it waited.
        expect(mergeSettings(waiting, ai('http://b', forA), ai('http://a', { localApiKey: 'one', other: 1 }))).toEqual(ai('http://b', { ...forA, other: 1 }));
        // It reached secret storage on the other computer.
        expect(mergeSettings(waiting, ai('http://a', forA), ai('http://a', { localApiKey: '' }))).toEqual(ai('http://a', { localApiKey: '' }));
        expect(mergeSettings(waiting, ai('http://a', forA), ai('http://a'))).toEqual(ai('http://a'));
    });

    it('takes a Local server’s address, permission and key from one computer', () => {
        const ai = (baseUrl: string, allowUnencryptedNetwork: boolean, ollamaSecretId: string, more = {}) =>
            ({ aiSettings: { provider: 'ollama', credentials: { ollamaSecretId, openaiSecretId: 'o' }, localLlm: { baseUrl, allowUnencryptedNetwork, timeoutMs: 1, ...more } } });
        const [base, ours] = [ai('http://localhost', false, 'key'), ai('http://a', true, 'key-for-a')];
        const before = JSON.stringify(ours);
        expect(mergeSettings(base, ai('http://localhost', true, 'key', { timeoutMs: 2 }), ai('http://b', false, 'key'))).toEqual(ai('http://b', false, 'key', { timeoutMs: 2 }));
        expect(mergeSettings(base, ours, ai('http://b', false, 'key'))).toEqual(ai('http://b', false, 'key'));
        expect(mergeSettings(null, ours, ai('http://b', false, 'key'))).toEqual(ai('http://b', false, 'key'));
        // An older version there doesn't know the permission: it is not given.
        const older = ai('http://b', false, 'key');
        delete (older.aiSettings.localLlm as { allowUnencryptedNetwork?: boolean }).allowUnencryptedNetwork;
        expect(mergeSettings(base, ours, older)).toEqual(older);
        // Changed on one side only, or not in the arriving file at all.
        expect(mergeSettings(base, ours, ai('http://localhost', false, 'key', { timeoutMs: 3 }))).toEqual(ai('http://a', true, 'key-for-a', { timeoutMs: 3 }));
        expect(mergeSettings(null, ours, {})).toEqual(ours);
        expect(JSON.stringify(ours)).toBe(before);
    });

    it('joins which saves the two files include', () => {
        expect(mergeSettings({ savedBy: { here: 1 } }, { savedBy: { here: 3 } }, { savedBy: { here: 1, there: 2 } })).toEqual({ savedBy: { here: 3, there: 2 } });
    });

    it('reads only numbers in savedBy, and joins two files’', () => {
        expect(savedByOf({ savedBy: { a: 1, b: 'x', c: null } })).toEqual({ a: 1 });
        expect([savedByOf({}), savedByOf({ savedBy: [1] }), savedByOf({ savedBy: 'x' })]).toEqual([{}, {}, {}]);
        expect(joinSavedBy({ a: 2, b: 1 }, { a: 1, c: 4 })).toEqual({ a: 2, b: 1, c: 4 });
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

    it('merges a list of names whose order says nothing name by name', () => {
        const dismissed = (...names: string[]) => ({ dismissedAlerts: names });
        expect(mergeSettings(dismissed('a', 'b', 'c'), dismissed('b', 'c', 'd'), dismissed('a', 'c', 'e'))).toEqual(dismissed('c', 'e', 'd'));
        // With no earlier file known, the arriving list stands.
        expect(mergeSettings(null, dismissed('a'), dismissed('b'))).toEqual(dismissed('b'));
        // Other lists of names are one setting.
        expect(mergeSettings({ bookPageOrder: ['a', 'b'] }, { bookPageOrder: ['b', 'a'] }, { bookPageOrder: ['a'] })).toEqual({ bookPageOrder: ['a'] });
    });

    describe.each([
        ['dismissed alerts', (names?: string[]) => (names ? { dismissedAlerts: names } : {})],
        ['installed bonus vaults', (names?: string[]) => (names ? { installedBonusVaults: names } : {})],
        ['books with an inherited narration', (names?: string[]) => (names ? { narrationDefaultsMigration: { schemaVersion: 1, inheritedBookIds: names } } : {})],
        ['hidden developer countries', (names?: string[]) => ({ aiSettings: { localLlm: names ? { hiddenDeveloperCountries: names } : {} } })],
    ])('the list of %s', (_what, settings) => {
        it('keeps both sides’ names when the earlier file had no such list yet', () => {
            expect(mergeSettings(settings(), settings(['here', 'both']), settings(['both', 'there']))).toEqual(settings(['both', 'there', 'here']));
        });
        it('keeps a name added here when only one of the earlier files lacks the list', () => {
            const [without, withOne] = [settings(), settings(['both'])];
            expect(mergeFrom({ here: withOne, there: without, thereToo: withOne }, settings(['both', 'here']), settings(['both', 'there'])))
                .toEqual(settings(['both', 'there', 'here']));
        });
    });
});
