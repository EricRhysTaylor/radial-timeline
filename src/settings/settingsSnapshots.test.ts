import { describe, expect, it } from 'vitest';
import {
    DAILY_SNAPSHOTS_KEPT,
    SETTINGS_SNAPSHOT_FOLDER,
    SYNC_SNAPSHOT_DAYS,
    SYNC_SNAPSHOTS_MAX,
    cleanOldSnapshots,
    listSnapshots,
    parseSnapshotPath,
    restoredSettings,
    snapshotFileName,
    takeDailySnapshot,
    takeSnapshot,
    takeSyncSnapshot,
    type SnapshotFiles,
} from './settingsSnapshots';

function fakeFiles(initial: Record<string, string> = {}) {
    const files = new Map(Object.entries(initial));
    const folders = new Set<string>(Object.keys(initial).length ? [SETTINGS_SNAPSHOT_FOLDER] : []);
    const trashed: string[] = [];
    const api: SnapshotFiles = {
        exists: async path => files.has(path) || folders.has(path),
        list: async path => ({
            files: [...files.keys()].filter(file => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes('/')),
            folders: [],
        }),
        read: async path => {
            const body = files.get(path);
            if (body === undefined) throw new Error(`no file ${path}`);
            return body;
        },
        write: async (path, data) => { files.set(path, data); },
        mkdir: async path => { folders.add(path); },
        trash: async path => { trashed.push(path); files.delete(path); },
    };
    return { api, files, trashed };
}

const at = (day: string, time = '09:30:00'): Date => new Date(`${day}T${time}`);
const settings = (title: string, extra: Record<string, unknown> = {}) => ({ books: [{ id: 'b1', title }], ...extra });
const dailyPath = (day: string) => `${SETTINGS_SNAPSHOT_FOLDER}/settings ${day}.json`;

it('keeps legacy keys and untrusted credentials out of every backup and restore', async () => {
    const { api, files } = fakeFiles();
    const now = at('2026-12-17');
    const legacy = settings('Before upgrade', {
        openaiApiKey: 'private1', anthropicApiKey: 'private2', geminiApiKey: 'private3', localApiKey: 'private4',
        aiSettings: { provider: 'google', credentials: { stale: 'private5', googleSecretId: 'AIza' + 'x'.repeat(35), openaiSecretId: 'vault-key' } },
    });
    const expected = settings('Before upgrade', { aiSettings: { provider: 'google', credentials: { openaiSecretId: 'vault-key' } } });
    await takeDailySnapshot(api, legacy, now);
    await takeSyncSnapshot(api, legacy, now);
    await takeSnapshot(api, 'by-hand', legacy, now);
    await takeSnapshot(api, 'before-restore', legacy, now);
    expect(files.size).toBe(4);
    for (const body of files.values()) expect(JSON.parse(body)).toEqual(expected);
    expect(restoredSettings(legacy, {})).toEqual(expected);
    expect(legacy.openaiApiKey).toBe('private1');
    expect(await takeDailySnapshot(api, legacy, at('2026-12-18'))).toBeNull();
});

it('leaves the Community connection and writing sessions out of every copy, and a restore keeps the live ones', async () => {
    const { api, files } = fakeFiles();
    const now = at('2026-12-17');
    const live = settings('Now', {
        communityShare: { connection: { status: 'connected', connectionId: 'conn-1', activationTokenId: 'tok-1', profileId: 'prof-1', secretId: 'radial-timeline-community' } },
        writingSessions: { history: [{ words: 500 }] },
    });
    await takeDailySnapshot(api, live, now);
    await takeSyncSnapshot(api, live, now);
    await takeSnapshot(api, 'by-hand', live, now);
    await takeSnapshot(api, 'before-restore', live, now);
    expect(files.size).toBe(4);
    for (const body of files.values()) {
        expect(body).not.toContain('conn-1');
        expect(body).not.toContain('tok-1');
        expect(body).not.toContain('prof-1');
        expect(JSON.parse(body)).toEqual(settings('Now'));
    }
    const copy = JSON.parse([...files.values()][0]) as Record<string, unknown>;
    expect(restoredSettings(copy, live)).toEqual(live);
});

describe('settings copy names', () => {
    it('names a daily copy by its day, and others by day, time and why', () => {
        expect(snapshotFileName('daily', at('2026-12-16'))).toBe('settings 2026-12-16.json');
        expect(snapshotFileName('by-hand', at('2026-12-16', '14:05:09'))).toBe('settings 2026-12-16 14.05.09 by hand.json');
        expect(snapshotFileName('before-restore', at('2026-12-16', '14:05:09'))).toBe('settings 2026-12-16 14.05.09 before restore.json');
    });

    it('reads its own names back and ignores any other file', () => {
        expect(parseSnapshotPath('x/settings 2026-12-16.json')).toEqual({ path: 'x/settings 2026-12-16.json', kind: 'daily', day: '2026-12-16', time: null });
        expect(parseSnapshotPath('x/settings 2026-12-16 14.05.09 by hand.json')?.kind).toBe('by-hand');
        expect(parseSnapshotPath('x/settings 2026-12-16 14.05.09 before restore.json')?.time).toBe('14:05');
        expect(parseSnapshotPath('x/my notes.json')).toBeNull();
    });

    it('lists the newest first', async () => {
        const { api } = fakeFiles({
            [dailyPath('2026-12-14')]: '{}',
            [dailyPath('2026-12-16')]: '{}',
            [`${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-16 14.05.09 by hand.json`]: '{}',
            [`${SETTINGS_SNAPSHOT_FOLDER}/notes.md`]: '',
        });
        const listed = (await listSnapshots(api)).map(copy => `${copy.day} ${copy.kind}`);
        expect(listed).toEqual(['2026-12-16 by-hand', '2026-12-16 daily', '2026-12-14 daily']);
    });

    it('orders two copies from the same minute by their seconds', async () => {
        const { api } = fakeFiles({
            [`${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-16 17.57.03 by hand.json`]: '{}',
            [`${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-16 17.57.28 before restore.json`]: '{}',
        });
        expect((await listSnapshots(api)).map(copy => copy.kind)).toEqual(['before-restore', 'by-hand']);
    });

    it('lists nothing before the folder exists', async () => {
        expect(await listSnapshots(fakeFiles().api)).toEqual([]);
    });
});

describe('the daily copy', () => {
    it('is written once a day, as the file Obsidian writes', async () => {
        const { api, files } = fakeFiles();
        expect(await takeDailySnapshot(api, settings('Monday'), at('2026-12-14'))).toBe(dailyPath('2026-12-14'));
        expect(JSON.parse(files.get(dailyPath('2026-12-14'))!)).toEqual(settings('Monday'));
        expect(files.get(dailyPath('2026-12-14'))).toBe(JSON.stringify(settings('Monday'), null, 2));
        // A second change the same day keeps the copy from before the first.
        expect(await takeDailySnapshot(api, settings('Monday, later'), at('2026-12-14', '18:00:00'))).toBeNull();
        expect(JSON.parse(files.get(dailyPath('2026-12-14'))!)).toEqual(settings('Monday'));
    });

    it('is skipped when the settings are the same as the last copy', async () => {
        const { api, files } = fakeFiles();
        await takeDailySnapshot(api, settings('Same', { writingSessions: { active: { words: 10 } } }), at('2026-12-14'));
        // Only the view and a writing session's running times differ: not a change the author made.
        const sameAgain = settings('Same', { currentMode: 'chronologue', writingSessions: { active: { words: 40 } } });
        expect(await takeDailySnapshot(api, sameAgain, at('2026-12-15'))).toBeNull();
        expect(files.has(dailyPath('2026-12-15'))).toBe(false);
        expect(await takeDailySnapshot(api, settings('Changed'), at('2026-12-16'))).toBe(dailyPath('2026-12-16'));
    });

    it(`keeps the newest ${DAILY_SNAPSHOTS_KEPT}, and never a copy made by hand`, async () => {
        const { api, files, trashed } = fakeFiles();
        const byHand = await takeSnapshot(api, 'by-hand', settings('Kept'), at('2026-12-01'));
        for (let day = 1; day <= 9; day++) {
            const date = `2026-12-${String(day).padStart(2, '0')}`;
            await takeDailySnapshot(api, settings(`Day ${day}`), at(date));
        }
        const dailies = (await listSnapshots(api)).filter(copy => copy.kind === 'daily').map(copy => copy.day);
        expect(dailies).toEqual(['2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03']);
        expect(trashed).toEqual([dailyPath('2026-12-01'), dailyPath('2026-12-02')]);
        expect(files.has(byHand)).toBe(true);
    });
});

describe('the copy before another computer’s settings', () => {
    const syncCopies = async (api: SnapshotFiles) => (await listSnapshots(api)).filter(copy => copy.kind === 'before-sync');

    it('is taken every time, even after today’s daily copy', async () => {
        const { api, files } = fakeFiles();
        await takeDailySnapshot(api, settings('Morning'), at('2026-12-16', '09:00:00'));
        const path = await takeSyncSnapshot(api, settings('Afternoon'), at('2026-12-16', '15:00:00'));
        expect(path).toBe(`${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-16 15.00.00 before sync.json`);
        expect(JSON.parse(files.get(path!)!)).toEqual(settings('Afternoon'));
        expect(parseSnapshotPath(path!)?.kind).toBe('before-sync');
        // The same settings again add nothing.
        expect(await takeSyncSnapshot(api, settings('Afternoon'), at('2026-12-16', '16:00:00'))).toBeNull();
    });

    it('keeps the copy from before a stale file arrived, however many changes follow that day', async () => {
        const { api, files } = fakeFiles();
        const good = await takeSyncSnapshot(api, settings('Good, before the laptop'), at('2026-12-02', '09:00:00'));
        // Both computers stay open: each later change on one makes a copy on the other.
        for (let hour = 10; hour < 20; hour++) await takeSyncSnapshot(api, settings(`Hour ${hour}`), at('2026-12-02', `${hour}:00:00`));
        expect(files.has(good!)).toBe(true);
        expect(await syncCopies(api)).toHaveLength(11);
    });

    it(`keeps them ${SYNC_SNAPSHOT_DAYS} days, at most ${SYNC_SNAPSHOTS_MAX}, and leaves the daily copies alone`, async () => {
        const { api } = fakeFiles();
        await takeDailySnapshot(api, settings('Daily'), at('2026-11-20'));
        await takeSyncSnapshot(api, settings('Old'), at('2026-11-20'));
        await takeSyncSnapshot(api, settings('Week ago'), at('2026-11-26'));
        await takeSyncSnapshot(api, settings('Today'), at('2026-12-02'));
        expect((await syncCopies(api)).map(copy => copy.day)).toEqual(['2026-12-02', '2026-11-26']);
        for (let i = 0; i < SYNC_SNAPSHOTS_MAX + 5; i++) await takeSyncSnapshot(api, settings(`Change ${i}`), new Date(at('2026-12-02', '10:00:00').getTime() + i * 60000));
        expect(await syncCopies(api)).toHaveLength(SYNC_SNAPSHOTS_MAX);
        expect((await listSnapshots(api)).filter(copy => copy.kind === 'daily')).toHaveLength(1);
    });
});

describe('two copies in the same second', () => {
    it('never writes the second over the first', async () => {
        const { api, files } = fakeFiles();
        const first = await takeSnapshot(api, 'before-restore', settings('Original'), at('2026-12-16', '14:05:09'));
        const second = await takeSnapshot(api, 'before-restore', settings('Already restored'), at('2026-12-16', '14:05:09'));
        expect(second).not.toBe(first);
        expect(JSON.parse(files.get(first)!)).toEqual(settings('Original'));
        expect(JSON.parse(files.get(second)!)).toEqual(settings('Already restored'));
    });
});

describe('a restored copy', () => {
    it('keeps the current Community settings and writing sessions', () => {
        const copy = settings('December', { communityShare: { connection: { connectionId: 'old' } }, writingSessions: { history: ['old'] } });
        const current = settings('Now', { communityShare: { connection: { connectionId: 'new' } }, writingSessions: { history: ['old', 'new'] } });
        expect(restoredSettings(copy, current)).toEqual(settings('December', {
            communityShare: { connection: { connectionId: 'new' } },
            writingSessions: { history: ['old', 'new'] },
        }));
    });

    it('leaves out Community settings the vault does not have now', () => {
        const copy = settings('December', { communityShare: { connection: { connectionId: 'old' } } });
        expect(restoredSettings(copy, settings('Now'))).toEqual(settings('December'));
    });
});

describe('copies made before 9.2.0', () => {
    it('rewrites each copy once without the Community connection and writing sessions', async () => {
        const old = `${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-10 08.00.00 by hand.json`;
        const clean = dailyPath('2026-12-18');
        const other = `${SETTINGS_SNAPSHOT_FOLDER}/notes.md`;
        const cleanBody = JSON.stringify(settings('Clean'), null, 2);
        const { api, files } = fakeFiles({
            [old]: JSON.stringify(settings('December', {
                communityShare: { connection: { connectionId: 'conn-1', activationId: 'act-1' } },
                writingSessions: [{ day: '2026-12-09', words: 900 }],
            }), null, 2),
            [clean]: cleanBody,
            [other]: 'not a copy',
        });
        expect(await cleanOldSnapshots(api)).toEqual({ cleaned: 1, complete: true });
        expect(JSON.parse(files.get(old)!)).toEqual(settings('December'));
        expect(files.get(clean)).toBe(cleanBody);
        expect(files.get(other)).toBe('not a copy');
        expect(await cleanOldSnapshots(api)).toEqual({ cleaned: 0, complete: true });
    });
    it('reports an unfinished pass, so it runs again, and leaves files that are not settings copies', async () => {
        expect(await cleanOldSnapshots(fakeFiles().api)).toEqual({ cleaned: 0, complete: false });
        const notSettings = dailyPath('2026-12-01');
        const half = dailyPath('2026-12-02');
        const body = JSON.stringify({ communityShare: { connection: { connectionId: 'x' } } });
        const { api, files } = fakeFiles({ [notSettings]: body, [half]: '{"books": [' });
        expect(await cleanOldSnapshots(api)).toEqual({ cleaned: 0, complete: false });
        expect(files.get(notSettings)).toBe(body);
    });
});
