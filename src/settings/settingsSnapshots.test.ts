import { describe, expect, it, vi } from 'vitest';
import {
    CURRENT_SETTINGS,
    SETTINGS_HISTORY,
    refreshCurrentSettings,
    readSnapshot,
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
        create: async (path, data) => { if (files.has(path)) throw Error('exists'); files.set(path, data); },
        process: async (path, change) => {
            const next = change(files.get(path)!);
            files.set(path, next);
            return next;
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
const historyDay = (day: string) => `${SETTINGS_HISTORY}/settings ${day}.json`;

it('keeps legacy keys and untrusted credentials out of every backup and restore', async () => {
    const { api, files } = fakeFiles();
    const now = at('2026-12-17');
    const legacy = settings('Before upgrade', {
        openaiApiKey: 'private1', anthropicApiKey: 'private2', geminiApiKey: 'private3', localApiKey: 'private4',
        aiSettings: { provider: 'google', credentials: { stale: 'private5', googleSecretId: 'AIza' + 'x'.repeat(35), openaiSecretId: 'vault-key' } },
    });
    const expected = settings('Before upgrade');
    await takeDailySnapshot(api, legacy, now);
    await takeSyncSnapshot(api, legacy, now);
    await takeSnapshot(api, 'by-hand', legacy, now);
    await takeSnapshot(api, 'before-restore', legacy, now);
    expect(files.size).toBe(4);
    for (const body of files.values()) expect(JSON.parse(body)).toEqual({ ...expected, rtSettingsSnapshot: 1 });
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
        expect(JSON.parse(body)).toEqual({ ...settings('Now'), rtSettingsSnapshot: 1 });
    }
    const copy = JSON.parse([...files.values()][0]) as Record<string, unknown>;
    expect(restoredSettings(copy, live)).toEqual(live);
});

it('keeps live report destinations and ignores sharing choices in old copies', async () => {
    const { api, files } = fakeFiles();
    const optedIn = { campaigns: [{ id: 'report', sendToCommunity: true, lastCommunityUploadedAt: 'old' }] };
    const optedOut = { campaigns: [{ id: 'report', sendToCommunity: false }] };
    const old = settings('Then', { authorProgress: optedIn });
    await takeSnapshot(api, 'by-hand', old, at('2026-12-17'));
    expect(JSON.parse([...files.values()][0])).not.toHaveProperty('authorProgress');
    expect(restoredSettings(old, settings('Now', { authorProgress: optedOut }))).toEqual(settings('Then', { authorProgress: optedOut }));
    expect(restoredSettings(old, settings('Now'))).not.toHaveProperty('authorProgress');
});

it('restores the last profile with its export list and clears stale ids for legacy copies', () => {
    const live = settings('Now', { lastUsedExportProfileId: 'removed' });
    const legacy = settings('Then', { lastUsedManuscriptExportTemplateId: 'saved' });
    expect(restoredSettings(legacy, live)).toEqual(legacy);
    expect(restoredSettings(live, legacy)).toEqual(live);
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
    it('is written once a day, in the same portable format as current.json', async () => {
        const { api, files } = fakeFiles();
        expect(await takeDailySnapshot(api, settings('Monday'), at('2026-12-14'))).toBe(historyDay('2026-12-14'));
        expect(JSON.parse(files.get(historyDay('2026-12-14'))!)).toEqual({ ...settings('Monday'), rtSettingsSnapshot: 1 });
        expect(files.get(historyDay('2026-12-14'))).toBe(JSON.stringify({ rtSettingsSnapshot: 1, ...settings('Monday') }, null, 2) + '\n');
        // A second change the same day keeps the copy from before the first.
        expect(await takeDailySnapshot(api, settings('Monday, later'), at('2026-12-14', '18:00:00'))).toBeNull();
        expect(JSON.parse(files.get(historyDay('2026-12-14'))!)).toEqual({ ...settings('Monday'), rtSettingsSnapshot: 1 });
    });

    it('is skipped when the settings are the same as the last copy', async () => {
        const { api, files } = fakeFiles();
        await takeDailySnapshot(api, settings('Same', { writingSessions: { active: { words: 10 } } }), at('2026-12-14'));
        // Only the view and a writing session's running times differ: not a change the author made.
        const sameAgain = settings('Same', { currentMode: 'chronologue', writingSessions: { active: { words: 40 } } });
        expect(await takeDailySnapshot(api, sameAgain, at('2026-12-15'))).toBeNull();
        expect(files.has(historyDay('2026-12-15'))).toBe(false);
        expect(await takeDailySnapshot(api, settings('Changed'), at('2026-12-16'))).toBe(historyDay('2026-12-16'));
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
        expect(trashed).toEqual([historyDay('2026-12-01'), historyDay('2026-12-02')]);
        expect(files.has(byHand)).toBe(true);
    });
});

describe('the copy before another computer’s settings', () => {
    const syncCopies = async (api: SnapshotFiles) => (await listSnapshots(api)).filter(copy => copy.kind === 'before-sync');

    it('is taken every time, even after today’s daily copy', async () => {
        const { api, files } = fakeFiles();
        await takeDailySnapshot(api, settings('Morning'), at('2026-12-16', '09:00:00'));
        const path = await takeSyncSnapshot(api, settings('Afternoon'), at('2026-12-16', '15:00:00'));
        expect(path).toBe(`${SETTINGS_HISTORY}/settings 2026-12-16 15.00.00 before sync.json`);
        expect(JSON.parse(files.get(path!)!)).toEqual({ ...settings('Afternoon'), rtSettingsSnapshot: 1 });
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
        expect(JSON.parse(files.get(first)!)).toEqual({ ...settings('Original'), rtSettingsSnapshot: 1 });
        expect(JSON.parse(files.get(second)!)).toEqual({ ...settings('Already restored'), rtSettingsSnapshot: 1 });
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

describe('the portable recovery copy', () => {
    it('retains pre-upgrade presets and restores the timezone stamp with its template', async () => {
        const old = settings('Before', { manuscriptExportTemplates: [{ id: 'test' }],
            lastUsedManuscriptExportTemplateId: 'test', lastUsedPandocLayoutByPreset: { novel: 'old' },
            targetCompletionDate: '2027-01-20', sceneYamlTemplates: { base: 'When:' } });
        const stamped = settings('After', { sceneYamlTemplates: { base: 'When:' }, sceneTimeZoneTemplateVersion: 1 });
        const path = dailyPath('2026-12-13');
        const { api } = fakeFiles({ [path]: JSON.stringify(old) });
        await refreshCurrentSettings(api, old, null);
        for (const source of [path, CURRENT_SETTINGS]) {
            expect(restoredSettings(await readSnapshot(api, source), stamped)).toEqual(old);
        }
        expect(restoredSettings(stamped, old)).toEqual(stamped);
    });

    it('refreshes a displaced version on day six so it survives day seven', async () => {
        const { api } = fakeFiles();
        const a = settings('A'), b = settings('B');
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(at('2026-12-01'));
            await refreshCurrentSettings(api, a, null);
            await refreshCurrentSettings(api, b, null);
            vi.setSystemTime(at('2026-12-07'));
            await refreshCurrentSettings(api, a, JSON.stringify(b));
            await refreshCurrentSettings(api, b, null);
            vi.setSystemTime(at('2026-12-08'));
            await refreshCurrentSettings(api, settings('C'), null);
            const history = (await listSnapshots(api)).filter(s => s.kind === 'before-replace');
            expect(history.map(s => s.day)).toEqual(['2026-12-08', '2026-12-07']);
            expect(await readSnapshot(api, history[1].path)).toEqual(a);
        } finally { vi.useRealTimers(); }
    });

    it('restores Heatmap while leaving the executable and logging switch alone', () => {
        const live = settings('New', { pulseHeatmap: false, pandocPath: 'local', logApiInteractions: false });
        const old = settings('Old', { pulseHeatmap: true, pandocPath: 'other', logApiInteractions: true });
        expect(restoredSettings(old, live)).toEqual({ ...live, books: old.books, pulseHeatmap: true });
    });

    it('still updates the recovery file when Sync removes a duplicate during cleanup', async () => {
        const { api, files } = fakeFiles();
        await refreshCurrentSettings(api, settings('A'), null);
        await api.mkdir(SETTINGS_HISTORY);
        const path = SETTINGS_HISTORY + '/settings 2026-12-01 08.00.00 before replace.json';
        files.set(path, files.get(CURRENT_SETTINGS)!);
        const read = api.read;
        let reads = 0;
        api.read = async name => {
            if (name === path && ++reads === 2) files.delete(path);
            return read(name);
        };
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(at('2026-12-04'));
            await refreshCurrentSettings(api, settings('B'), null);
            expect(reads).toBe(2);
            expect(await readSnapshot(api, CURRENT_SETTINGS)).toEqual(settings('B'));
        } finally { vi.useRealTimers(); }
    });

    it('deduplicates alternating writers and expires only old replacement copies', async () => {
        const { api, files } = fakeFiles();
        const first = settings('Mac'), second = settings('iPad');
        await refreshCurrentSettings(api, first, null);
        const expired = SETTINGS_HISTORY + '/settings 2000-01-01 08.00.00 before replace.json';
        const manual = expired.replace('before replace', 'by hand');
        files.set(expired, files.get(CURRENT_SETTINGS)!);
        files.set(manual, files.get(CURRENT_SETTINGS)!);
        for (let i = 0; i < 4; i++) {
            for (const next of [second, first]) await refreshCurrentSettings(api, next, JSON.stringify(settings("Earlier local revision")));
        }
        expect(files.has(expired)).toBe(false);
        expect(files.has(manual)).toBe(true);
        const history = (await listSnapshots(api)).filter(s => s.kind === 'before-replace');
        expect(history).toHaveLength(2);
        expect(await Promise.all(history.map(s => readSnapshot(api, s.path)))).toEqual(expect.arrayContaining([first, second]));
        for (let i = 0; i < SYNC_SNAPSHOTS_MAX; i++) await refreshCurrentSettings(api, settings(String(i)), null);
        expect((await listSnapshots(api)).filter(s => s.kind === 'before-replace')).toHaveLength(SYNC_SNAPSHOTS_MAX);
        expect(files.has(manual)).toBe(true);
    });

    it('ignores private and transient changes and preserves authored ordering', async () => {
        const { api, files } = fakeFiles();
        const live = settings('Book', { aiSettings: { credentials: { openaiSecretId: 'private' }, localLlm: { baseUrl: 'private' } },
            cachedReleaseNotes: 'private', unknownField: 'private', currentMode: 'private', communityShare: 'private',
            planetaryProfiles: [{ id: 'z' }, { id: 'a' }], subplotColors: { b: 2, a: 1 } });
        await refreshCurrentSettings(api, live, null);
        const first = files.get(CURRENT_SETTINGS)!;
        expect(first).not.toContain('private');
        api.process = async () => { throw Error('unexpected write'); };
        await refreshCurrentSettings(api, { ...live, activeBookId: 'another', timelineScope: 'saga', sourcePath: 'changed', cachedReleaseNotes: 999, subplotColors: { a: 1, b: 2 } }, JSON.stringify(live));
        expect(files.size).toBe(1);
        const restored = restoredSettings(await readSnapshot(api, CURRENT_SETTINGS), { ...live, cachedReleaseNotes: 'new' });
        expect(restored).toEqual({ ...live, cachedReleaseNotes: 'new' });
    });

    it('archives a divergent version before replacing it and keeps new and legacy files readable', async () => {
        const legacy = dailyPath('2026-12-13');
        const { api, files } = fakeFiles({ [legacy]: JSON.stringify(settings('Old')) });
        await refreshCurrentSettings(api, settings('Other'), null);
        await refreshCurrentSettings(api, settings('Local'), JSON.stringify(settings('Expected')));
        expect(await readSnapshot(api, CURRENT_SETTINGS)).toEqual(settings('Local'));
        const history = await listSnapshots(api);
        expect(history).toHaveLength(2);
        const saved = history.find(x => x.path !== legacy)!;
        expect(await readSnapshot(api, saved.path)).toEqual(settings('Other'));
        expect(await readSnapshot(api, legacy)).toEqual(settings('Old'));
        expect(files.get(legacy)).toBe(JSON.stringify(settings('Old')));
    });

    it.each(['', 'not json', '{"books":[]}', '{"rtSettingsSnapshot":0,"books":[]}', '{"rtSettingsSnapshot":"2","books":[]}', '{"rtSettingsSnapshot":1,"books":[null]}'])('leaves invalid or unknown current copies alone (%s)', async body => {
        const { api, files } = fakeFiles({ [CURRENT_SETTINGS]: body });
        await expect(refreshCurrentSettings(api, settings('New'), null)).rejects.toThrow();
        expect(files.get(CURRENT_SETTINGS)).toBe(body);
        await expect(readSnapshot(api, CURRENT_SETTINGS)).rejects.toThrow();
    });

    const copyText = (data: Record<string, unknown>) => JSON.stringify(data, null, 2) + '\n';
    const NEWER_SETTING = { rtSettingsSnapshot: 1, books: [{ id: 'b1', title: 'Newer' }], brandNewSetting: { a: 1 } };
    const newerHere = () => ({ books: [{ title: 'Newer', id: 'b1' }] });

    it.each([
        ['a setting this version does not know', copyText(NEWER_SETTING)],
        ['the same, after Git converts line endings', copyText(NEWER_SETTING).replace(/\n/g, '\r\n')],
        ['a book with more in it', copyText({ ...NEWER_SETTING, books: [{ brandNewField: 1, id: 'b1', title: 'Newer' }] })],
    ])('leaves a copy from a newer version alone, with no error, while it holds the settings here: %s', async (_what, body) => {
        const { api, files } = fakeFiles({ [CURRENT_SETTINGS]: body });
        for (const before of ['Newer', 'Before']) await refreshCurrentSettings(api, newerHere(), JSON.stringify(settings(before)));
        expect([...files]).toEqual([[CURRENT_SETTINGS, body]]);
    });

    it.each([
        ['a book was renamed here', copyText(NEWER_SETTING), { books: [{ id: 'b1', title: 'Renamed' }] }],
        ['a book was added here', copyText(NEWER_SETTING), { books: [{ id: 'b1', title: 'Newer' }, { id: 'b2', title: 'Second' }] }],
        ['a setting was added here', copyText(NEWER_SETTING), { actCount: 4 }],
        ['a setting was removed here', copyText({ actCount: 4, ...NEWER_SETTING }).replace('{\n  "actCount": 4,\n  "rtSettingsSnapshot": 1,', '{\n  "rtSettingsSnapshot": 1,\n  "actCount": 4,'), {}],
        ['it can’t be compared, in a later format', '{"rtSettingsSnapshot":2,"library":{"books":[]}}', {}],
    ])('reports a copy from a newer version, and leaves it alone, when %s', async (_what, body, here) => {
        const { api, files } = fakeFiles({ [CURRENT_SETTINGS]: body });
        await expect(refreshCurrentSettings(api, { ...newerHere(), ...here }, null)).rejects.toThrow();
        expect([...files]).toEqual([[CURRENT_SETTINGS, body]]);
    });

    it.each([
        ['a merge conflict', '<<<<<<< HEAD\n' + copyText(NEWER_SETTING)],
        ['an edit by hand', JSON.stringify(NEWER_SETTING)],
        ['damaged books', copyText({ ...NEWER_SETTING, books: [null] })],
        ['a cut-off file', copyText(NEWER_SETTING).slice(0, -20)],
    ])('still reports a copy with a setting it does not know and %s', async (_what, body) => {
        const { api, files } = fakeFiles({ [CURRENT_SETTINGS]: body });
        await expect(refreshCurrentSettings(api, settings('New'), null)).rejects.toThrow();
        expect([...files]).toEqual([[CURRENT_SETTINGS, body]]);
    });

    it('does not leave an empty file on failed creation or write unreadable data', async () => {
        const { api, files } = fakeFiles();
        const create = api.create;
        api.create = async () => { throw Error('busy'); };
        await expect(refreshCurrentSettings(api, settings('First'), null)).rejects.toThrow();
        expect(files.has(CURRENT_SETTINGS)).toBe(false);
        api.create = create;
        await refreshCurrentSettings(api, settings('First'), null);
        await expect(refreshCurrentSettings(api, { books: [{}] }, null)).rejects.toThrow();
        expect(await readSnapshot(api, CURRENT_SETTINGS)).toEqual(settings('First'));
    });

    it('refuses to overwrite a file that changes between comparison and write', async () => {
        const { api, files } = fakeFiles();
        await refreshCurrentSettings(api, settings('First'), null);
        const process = api.process!;
        api.process = (path, change) => { files.set(path, 'arrived meanwhile'); return process(path, change); };
        await expect(refreshCurrentSettings(api, settings('Second'), JSON.stringify(settings('First')))).rejects.toThrow();
        expect(files.get(CURRENT_SETTINGS)).toBe('arrived meanwhile');
    });
});

it('preserves old and damaged settings without offering invalid restores', async () => {
    const { api, files } = fakeFiles();
    for (const data of [{ sourcePath: 'Before', bookTitle: 'First', manuscriptExportTemplates: [{ id: 'saved' }], localApiKey: 'secret' }, { books: [null], sourcePath: 'Before' }]) {
        const path = await takeDailySnapshot(api, data, at('2026-12-13'));
        expect(path).toContain('needs repair');
        expect(files.get(path!)).toContain('Before');
        if (data.bookTitle) expect(JSON.parse(files.get(path!)!).project).toMatchObject({
            bookTitle: 'First', manuscriptExportTemplates: [{ id: 'saved' }]
        });
        expect(files.get(path!)).not.toContain('secret');
        expect(await listSnapshots(api)).toEqual([]);
        await expect(readSnapshot(api, path!)).rejects.toThrow();
    }
    expect(files.size).toBe(2);
});

it('recognizes the previous copy after Git converts line endings', async () => {
    const { api, files } = fakeFiles();
    await refreshCurrentSettings(api, settings('First'), null);
    files.set(CURRENT_SETTINGS, files.get(CURRENT_SETTINGS)!.replace(/\n/g, '\r\n'));
    await refreshCurrentSettings(api, settings('Next'), JSON.stringify(settings('First')));
    expect(await readSnapshot(api, CURRENT_SETTINGS)).toEqual(settings('Next'));
    expect(await listSnapshots(api)).toEqual([]);
});

it('keeps names that coincide with ordinary object properties', async () => {
    const { api } = fakeFiles();
    const data = settings('Test', { dominantSubplots: { constructor: 'one', prototype: 'two' } });
    await refreshCurrentSettings(api, data, null);
    expect(await readSnapshot(api, CURRENT_SETTINGS)).toEqual(data);
});

it('keeps the newest repair copies through double-digit suffixes and concurrent removal', async () => {
    const { api, files } = fakeFiles();
    const now = at('2026-12-10');
    const paths = [];
    for (let i = 0; i < 16; i++) paths.push(await takeDailySnapshot(api, { bookTitle: String(i) }, now));
    expect([...files.keys()]).toEqual(paths.slice(-DAILY_SNAPSHOTS_KEPT));
    const read = api.read;
    api.read = async path => {
        if (path === paths.at(-1)) throw Error('file has left this device');
        return read(path);
    };
    await expect(takeDailySnapshot(api, { bookTitle: 'more' }, now)).resolves.toContain('needs repair');
});

it('bounds and deduplicates damaged daily and sync copies independently', async () => {
    const { api, files } = fakeFiles();
    const old = await takeDailySnapshot(api, settings('Good'), at('2026-12-01'));
    for (let day = 2; day < 14; day++) {
        const now = at('2026-12-' + String(day).padStart(2, '0'));
        const bad = { books: [{ id: 'duplicate' }, { id: 'duplicate' }], bookTitle: String(day) };
        for (const save of [takeDailySnapshot, takeSyncSnapshot]) {
            const first = await save(api, bad, now);
            expect(await save(api, bad, now)).toBe(first);
        }
    }
    expect(files.has(old!)).toBe(true);
    expect(await listSnapshots(api)).toHaveLength(1);
    expect(files.size).toBe(1 + DAILY_SNAPSHOTS_KEPT + SYNC_SNAPSHOT_DAYS);
});
