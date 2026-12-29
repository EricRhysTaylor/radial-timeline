import { expect, it } from 'vitest';
import { owesLargeTextNotice } from './largeTextNotice';
import { SETTINGS_HISTORY, SETTINGS_SNAPSHOT_FOLDER, type SnapshotFiles } from './settingsSnapshots';

/** Settings copies, newest first: each a text size, or null for a damaged file. */
function owed(...copies: (string | null)[]) {
    const files = new Map(copies.map((readabilityScale, i) => [
        `${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-${28 - i}.json`,
        readabilityScale === null ? '{ "books": [' : JSON.stringify({ books: [], readabilityScale }),
    ]));
    const adapter = {
        exists: async (path: string) => path !== SETTINGS_HISTORY,
        list: async () => ({ files: [...files.keys()], folders: [] }),
        read: async (path: string) => files.get(path)!,
    } as unknown as SnapshotFiles; // SAFE: the check only reads
    return owesLargeTextNotice({ readabilityScale: 'follow' }, adapter);
}

it('passes over a damaged copy from after the change, and still tells an author who had Large', async () => {
    expect(await owed(null, 'follow', 'large')).toBe(true);
    expect(await owed('follow', null, 'follow', 'large', null)).toBe(true);
    expect(await owed(null, 'follow', 'normal')).toBe(false);
});

it('stays quiet when the damaged copy may be the newest from before the change', async () => {
    expect(await owed('follow', null, 'large')).toBeNull();
    expect(await owed(null, 'large')).toBeNull();
    expect(await owed('follow', null)).toBeNull();
    expect(await owed(null)).toBeNull();
});
