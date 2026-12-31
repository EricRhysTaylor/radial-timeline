import { describe, expect, it } from 'vitest';
import { changesAuthorSettings, persistedJson, sceneTimeSettingsKey } from './externalSettingsChange';

it('does not treat a pending clone restore as an author edit', () => {
    const data = { books: [] };
    expect(changesAuthorSettings(persistedJson(data), { ...data, pendingTrackedRestore: true })).toBe(false);
});

// Code fixes 2026-12-03 (CODEFIX-2026-12-03): a running writing session saves about every 30 seconds. Each save
// reached the other computer as "Settings changed on another computer" and redrew it, and redrew the Scene time
// strips here.
describe('a running writing session is not a settings change', () => {
    const before = { books: [{ id: 'b1', title: 'The Salt Clock' }], writingSessions: { active: { id: 's1', lastSeenAt: '1', lastActivityAt: '1', wordsAdded: 10, currentScenePath: 'A.md' } } };
    const after = { books: before.books, writingSessions: { active: { id: 's1', lastSeenAt: '2', lastActivityAt: '2', wordsAdded: 42, currentScenePath: 'B.md' } } };

    it('loads quietly on the other computer', () => {
        expect(changesAuthorSettings(persistedJson(before), after)).toBe(false);
        expect(changesAuthorSettings(persistedJson(before), { ...after, books: [{ id: 'b1', title: 'Renamed' }] })).toBe(true);
    });

    it('leaves the Scene time strips alone', () => {
        expect(sceneTimeSettingsKey(after)).toBe(sceneTimeSettingsKey(before));
        expect(sceneTimeSettingsKey({ ...before, sceneTimeShows: 'clock' })).not.toBe(sceneTimeSettingsKey(before));
    });
});
