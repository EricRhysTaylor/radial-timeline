/*
 * Copies of data.json through the real loadSettings and saveSettings
 * (settings/settingsSnapshots.ts; plan: Command Center/Agent Runs/2026-12-16
 * Author vault safety plan.md): the first save of a day keeps the file it
 * replaces, nothing is copied while saving is held, and Restore settings puts
 * a copy back with this vault's Community settings and writing sessions kept.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const notices: string[] = [];

vi.mock('../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    class Notice {
        constructor(public message: unknown, public timeout?: number) { notices.push(String(message)); }
        hide(): void {}
    }
    // main.ts imports every view; what the shared mock lacks only needs to exist here.
    const classes = ['BasesView', 'ButtonComponent', 'ColorComponent', 'DataAdapter', 'ExtraButtonComponent', 'Keymap', 'MarkdownRenderChild', 'MetadataCache', 'SliderComponent', 'TextAreaComponent', 'TextComponent', 'ToggleComponent', 'WorkspaceLeaf'];
    const functions = ['addIcon', 'arrayBufferToBase64', 'debounce', 'getIcon', 'getIconIds', 'parsePropertyId', 'requireApiVersion'];
    return {
        ...Object.fromEntries(classes.map(name => [name, class {}])),
        ...Object.fromEntries(functions.map(name => [name, () => undefined])),
        editorInfoField: {},
        ...actual,
        Notice,
    };
});

function fakeFragment() {
    return {
        createDiv: () => undefined,
        createSpan: () => undefined,
        createEl: () => ({ onClickEvent: () => undefined }),
    };
}

import RadialTimelinePlugin from './main';
import { SETTINGS_SNAPSHOT_FOLDER } from './settings/settingsSnapshots';

const DATA = '.obsidian/plugins/radial-timeline/data.json';
const COPY = `${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-01.json`;

/** `gone`: files a listing still names after Sync removed them, as when another computer trashed them. */
function makePlugin(files: Map<string, string>, folders: Set<string>, { gone = [] as string[], afterWrite = (_path: string) => {} } = {}) {
    const childrenOf = (path: string) => [...files.keys(), ...gone].filter(file => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes('/'));
    const adapter = {
        exists: async (path: string) => files.has(path) || folders.has(path),
        read: async (path: string) => {
            const body = files.get(path);
            if (body === undefined) throw new Error(`no file ${path}`);
            return body;
        },
        write: async (path: string, body: string) => { files.set(path, body); afterWrite(path); },
        process: async (path: string, change: (body: string) => string) => {
            const next = change(files.get(path)!);
            files.set(path, next);
            return next;
        },
        append: async (path: string, body: string) => { files.set(path, (files.get(path) ?? '') + body); },
        stat: async () => ({ mtime: Date.now() + 60_000 }),
        // The missing-settings check lists the vault root; the copies list their own folder.
        list: async (path: string) => ({ files: path === '/' ? [] : childrenOf(path), folders: [] }),
        mkdir: async (path: string) => { folders.add(path); },
        // As Obsidian's adapter: trashing a file that isn't there throws.
        trashLocal: async (path: string) => {
            if (!files.delete(path)) throw new Error(`ENOENT: ${path}`);
        },
        trashSystem: async () => false,
    };
    const plugin = new RadialTimelinePlugin(undefined as never, undefined as never);
    Object.assign(plugin, {
        app: {
            loadLocalStorage: () => 'here',
            saveLocalStorage: () => undefined,
            vault: {
                create: () => { throw Error('Vault index not ready'); },
                adapter,
                configDir: '.obsidian',
                getMarkdownFiles: () => [],
                getFiles: () => [],
                getAbstractFileByPath: () => null,
                getFileByPath: () => null,
                getRoot: () => ({ children: [] }),
                getFolderByPath: () => null,
                on: () => ({}),
            },
            metadataCache: { getFileCache: () => null, on: () => ({}) },
            workspace: { getLeavesOfType: () => [], on: () => ({}) },
        },
        manifest: { id: 'radial-timeline', dir: '.obsidian/plugins/radial-timeline', version: '8.5.0' },
    });
    vi.spyOn(plugin, 'refreshTimelineIfNeeded').mockImplementation(() => undefined);
    vi.spyOn(plugin, 'setCSSColorVariables').mockImplementation(() => undefined);
    // Obsidian's saveData writes data.json as the plugin's own (pretty-printed) file.
    vi.spyOn(plugin, 'saveData').mockImplementation(async (data: unknown) => {
        files.set(DATA, JSON.stringify(data, null, 2));
    });
    vi.spyOn(plugin, 'loadData').mockImplementation(async () => JSON.parse(files.get(DATA)!));
    return plugin;
}

function settingsFile(bookTitle: string, extra: Record<string, unknown> = {}): string {
    return JSON.stringify({ books: [{ id: 'book-1', title: bookTitle, sourceFolder: 'Book' }], activeBookId: 'book-1', sourcePath: 'Book', ...extra }, null, 2);
}

const copiesIn = (files: Map<string, string>) => [...files.keys()].filter(path => path.startsWith(`${SETTINGS_SNAPSHOT_FOLDER}/`) && !path.endsWith('/current.json'));
const bookTitle = (text: string | undefined) => (JSON.parse(text ?? '{}') as { books?: Array<{ title: string }> }).books?.[0]?.title;

beforeEach(() => {
    notices.length = 0;
    vi.stubGlobal('createFragment', fakeFragment);
    vi.stubGlobal('__RT_DEV__', false);
});

describe('the daily copy of data.json', () => {
    it('keeps the file as it was before the first save of the day', async () => {
        const files = new Map([[DATA, settingsFile('Before today')]]);
        const plugin = makePlugin(files, new Set());
        await plugin.loadSettings();
        plugin.settings.books[0].title = 'Changed today';
        await plugin.saveSettings();
        plugin.settings.books[0].title = 'Changed again';
        await plugin.saveSettings();

        const copies = copiesIn(files);
        expect(copies).toHaveLength(1);
        expect(bookTitle(files.get(copies[0]))).toBe('Before today');
        expect(bookTitle(files.get(DATA))).toBe('Changed again');
    });

    it('trashes the oldest copies quietly, even one another computer has already removed', async () => {
        const daily = (day: string) => `${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-11-${day}.json`;
        const files = new Map([[DATA, settingsFile('Today')]]);
        for (const day of ['02', '03', '04', '05', '06', '07', '08']) files.set(daily(day), settingsFile(`November ${day}`));
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]), { gone: [daily('01')] });
        await plugin.loadSettings();
        plugin.settings.books[0].title = 'Changed today';
        await plugin.saveSettings();

        expect(files.has(daily('02'))).toBe(false);
        expect(copiesIn(files)).toHaveLength(7);
        expect(notices.filter(message => message.includes('copy of its settings'))).toEqual([]);
    });

    it('keeps this computer’s settings when another computer’s arrive later the same day', async () => {
        const files = new Map([[DATA, settingsFile('This morning')]]);
        const plugin = makePlugin(files, new Set());
        await plugin.loadSettings();
        plugin.settings.books[0].title = 'Afternoon work';
        await plugin.saveSettings();
        // The laptop, a week behind, syncs its file over this one.
        files.set(DATA, settingsFile('Last week on the laptop'));
        await plugin.onExternalSettingsChange();

        const kept = copiesIn(files).map(path => bookTitle(files.get(path)));
        expect(kept).toContain('This morning');
        expect(kept).toContain('Afternoon work');
        expect(plugin.settings.books[0].title).toBe('Last week on the laptop');
    });

    it('tries again on the next save when data.json could not be read', async () => {
        const files = new Map([[DATA, settingsFile('Before today')]]);
        const plugin = makePlugin(files, new Set());
        // Loading reads data.json, then its first save (updating the file's format) goes to take the day's copy.
        // Sync is writing data.json just then: that second read finds it empty.
        const adapter = plugin.app.vault.adapter as unknown as { read: (path: string) => Promise<string> }; // SAFE: the test's own fake adapter
        const read = adapter.read;
        let reads = 0;
        adapter.read = async path => {
            if (path === DATA && ++reads === 2) return '';
            return read(path);
        };
        await plugin.loadSettings();
        expect(copiesIn(files)).toEqual([]);
        plugin.settings.books[0].title = 'Changed today';
        await plugin.saveSettings();

        const copies = copiesIn(files);
        expect(copies).toHaveLength(1);
        expect(bookTitle(files.get(copies[0]))).toBe('Before today');
    });

    it('is never taken while saving is held: the settings in memory are defaults', async () => {
        // data.json has not arrived in a vault that has used Radial Timeline (missingSettingsGuard.ts).
        const files = new Map<string, string>();
        const plugin = makePlugin(files, new Set(['Radial Timeline']));
        await plugin.loadSettings();
        expect(plugin.isSettingsPersistenceBlocked()).toBe(true);
        await plugin.saveSettings();

        expect(copiesIn(files)).toEqual([]);
        await expect(plugin.backUpSettingsNow()).rejects.toThrow();
        expect(copiesIn(files)).toEqual([]);
    });
});

describe('Back up settings', () => {
    it('copies data.json as it is now', async () => {
        const files = new Map([[DATA, settingsFile('Now')]]);
        const plugin = makePlugin(files, new Set());
        await plugin.loadSettings();
        const path = await plugin.backUpSettingsNow();

        expect(path).toMatch(/ by hand\.json$/);
        expect(bookTitle(files.get(path))).toBe('Now');
        expect((await plugin.listSettingsSnapshots()).map(copy => copy.path)).toContain(path);
    });
});

describe('Restore settings', () => {
    it('puts the copy back, keeping Community settings and writing sessions, and backs up what it replaces', async () => {
        const community = (connectionId: string) => ({ communityShare: { connection: { connectionId } } });
        const files = new Map([
            [DATA, settingsFile('Now', { ...community('current'), writingSessions: { history: [{ id: 'new' }] } })],
            [COPY, settingsFile('December', { ...community('old'), writingSessions: { history: [] } })],
        ]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        const { before, saved: written } = await plugin.restoreSettingsSnapshot(COPY);
        expect(written).toBe(true);

        const saved = JSON.parse(files.get(DATA)!) as Record<string, any>; // SAFE: test reads the written JSON
        expect(saved.books[0].title).toBe('December');
        expect(saved.communityShare.connection.connectionId).toBe('current');
        expect(saved.writingSessions.history).toEqual([{ id: 'new' }]);
        expect(plugin.settings.books[0].title).toBe('December');
        expect(before).toMatch(/ before restore\.json$/);
        expect(bookTitle(files.get(before))).toBe('Now');
    });

    it.each([['broken JSON', '[1, 2'], ['an empty object', '{}'], ['another plugin’s settings', '{"theme": "dark"}']])(
        'leaves the settings alone when the copy is %s',
        async (_what, body) => {
            const files = new Map([[DATA, settingsFile('Now')], [COPY, body]]);
            const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
            await plugin.loadSettings();
            const dataBefore = files.get(DATA);
            await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow('isn’t a copy of Radial Timeline settings');

            expect(files.get(DATA)).toBe(dataBefore);
            expect(plugin.settings.books[0].title).toBe('Now');
        }
    );

    it('still saves a change made while a restore that fails was running', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, settingsFile('December')]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        // The copy of the current settings can't be written, so the restore fails part way.
        const adapter = plugin.app.vault.adapter as unknown as { write: (path: string, body: string) => Promise<void> }; // SAFE: the test's own fake adapter
        const write = adapter.write;
        adapter.write = async (path, body) => {
            if (path.endsWith('before restore.json')) {
                // A change saved while the restore runs waits for it.
                plugin.settings.books[0].title = 'Changed meanwhile';
                void plugin.saveSettings();
                throw new Error('disk full');
            }
            await write(path, body);
        };
        await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow('disk full');

        expect(bookTitle(files.get(DATA))).toBe('Changed meanwhile');
    });

    it('keeps the writing session as it is now, not as data.json last saved it', async () => {
        const files = new Map([
            [DATA, settingsFile('Now', { writingSessions: { history: [{ id: 'saved' }] } })],
            [COPY, settingsFile('December', { writingSessions: { history: [] } })],
        ]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        // A running session saves its words every 30 seconds; these aren't in data.json yet.
        plugin.settings.writingSessions = { history: [{ id: 'saved' }, { id: 'unsaved' }] } as never; // SAFE: test sets a minimal session history
        await plugin.restoreSettingsSnapshot(COPY);

        const saved = JSON.parse(files.get(DATA)!) as Record<string, any>; // SAFE: test reads the written JSON
        expect(saved.books[0].title).toBe('December');
        expect(saved.writingSessions.history).toEqual([{ id: 'saved' }, { id: 'unsaved' }]);
    });

    it('still saves a change made meanwhile when the copy fails to load', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, settingsFile('December')]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async () => {
            // A change saved while the restore runs waits for it; then the copy turns out not to load.
            plugin.settings.books[0].title = 'Changed meanwhile';
            void plugin.saveSettings();
            throw new Error('copy will not load');
        });
        await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow('copy will not load');

        expect(bookTitle(files.get(DATA))).toBe('Changed meanwhile');
    });

    it('does not seed a book from the live folder when restoring an empty library', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, JSON.stringify({ books: [], sourcePath: '' })]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        await plugin.restoreSettingsSnapshot(COPY);
        expect(plugin.settings.books).toEqual([]);
        expect(JSON.parse(files.get(DATA)!).books).toEqual([]);
    });

    it('preserves unsaved session words when the file vanishes while applying a restore', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, settingsFile('December')]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        plugin.settings.writingSessions = { history: [{ id: 'unsaved' }] } as never; // SAFE: minimal session history
        const load = plugin.loadSettings.bind(plugin);
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
            await load(read);
            files.delete(DATA);
        });
        await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow('changed');
        expect(files.has(DATA)).toBe(false);
        expect(plugin.settings.books[0].title).toBe('Now');
        expect(plugin.settings.writingSessions?.history).toEqual([{ id: 'unsaved' }]);
    });

    it('reloads the incoming file if Sync arrives while applying the copy', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, settingsFile('December')]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        const load = plugin.loadSettings.bind(plugin);
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
            await load(read);
            files.set(DATA, settingsFile('Laptop'));
            void plugin.saveSettings();
        });
        await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow('changed');
        expect(bookTitle(files.get(DATA))).toBe('Laptop');
        expect(plugin.settings.books[0].title).toBe('Laptop');
        await plugin.saveSettings();
        expect(bookTitle(files.get(DATA))).toBe('Laptop');
    });

    it('leaves an incoming Sync change intact when it arrives during the recovery copy', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, settingsFile('December')]]);
        let arriving: Promise<void> | undefined;
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]), {
            afterWrite(path) {
                if (path.endsWith('before restore.json')) {
                    files.set(DATA, settingsFile('Laptop'));
                    arriving = plugin.onExternalSettingsChange();
                }
            },
        });
        await plugin.loadSettings();
        await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow('changed');
        await arriving;
        expect(bookTitle(files.get(DATA))).toBe('Laptop');
        expect(plugin.settings.books[0].title).toBe('Laptop');
    });

    it('waits for settings arriving from another computer before it restores', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [COPY, settingsFile('December')]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        files.set(DATA, settingsFile('From the laptop'));
        const arriving = plugin.onExternalSettingsChange();
        const { before } = await plugin.restoreSettingsSnapshot(COPY);
        await arriving;

        // The laptop's settings loaded first, so the copy taken before the restore holds them.
        expect(bookTitle(files.get(before))).toBe('From the laptop');
        expect(bookTitle(files.get(DATA))).toBe('December');
        expect(plugin.settings.books[0].title).toBe('December');
    });

    it('refuses while saving is held', async () => {
        const files = new Map([[COPY, settingsFile('December')]]);
        const plugin = makePlugin(files, new Set(['Radial Timeline', SETTINGS_SNAPSHOT_FOLDER]));
        await plugin.loadSettings();
        await expect(plugin.restoreSettingsSnapshot(COPY)).rejects.toThrow();
        expect(files.has(DATA)).toBe(false);
    });
});

describe('cleaning copies made before 9.2.0', () => {
    const old = `${SETTINGS_SNAPSHOT_FOLDER}/settings 2026-12-10 08.00.00 by hand.json`;
    const oldBody = settingsFile('December', { writingSessions: { records: [{ day: '2026-12-09', words: 900 }] } });
    function withStorage(plugin: RadialTimelinePlugin) {
        const stored = new Map<string, unknown>();
        Object.assign(plugin.app, {
            loadLocalStorage: (key: string) => stored.get(key) ?? null,
            saveLocalStorage: (key: string, value: unknown) => { stored.set(key, value); },
        });
        return stored;
    }
    // SAFE: the private method under test, called the way onLayoutReady calls it
    const clean = (plugin: RadialTimelinePlugin) => (plugin as unknown as { cleanOldSettingsCopiesOnce(): Promise<void> }).cleanOldSettingsCopiesOnce();

    it('leaves them while data.json cannot be read: they may be the only record of the writing sessions', async () => {
        const files = new Map([[old, oldBody]]);
        const plugin = makePlugin(files, new Set(['Radial Timeline', SETTINGS_SNAPSHOT_FOLDER]));
        const stored = withStorage(plugin);
        await plugin.loadSettings();
        expect(plugin.isSettingsPersistenceBlocked()).toBe(true);
        await clean(plugin);
        expect(files.get(old)).toBe(oldBody);
        expect(stored.size).toBe(0);
    });

    it('cleans them once the settings load, and only once', async () => {
        const files = new Map([[DATA, settingsFile('Now')], [old, oldBody]]);
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
        const stored = withStorage(plugin);
        await plugin.loadSettings();
        await clean(plugin);
        expect(JSON.parse(files.get(old)!)).not.toHaveProperty('writingSessions');
        expect(stored.get('rt.settings-copies-cleaned.v1')).toBe(true);
        files.set(old, oldBody);
        await clean(plugin);
        expect(files.get(old)).toBe(oldBody);
    });
});

/** Eric's words, 2026-12-24. */
const LARGE_TEXT_NOTICE = 'The Large text size is gone. Radial Timeline now follows Obsidian\'s font size. To make text bigger, open Obsidian\'s Settings → Appearance → Font size.';

describe('the notice that the Large text size is gone', () => {
    const told = () => notices.filter(message => message === LARGE_TEXT_NOTICE).length;
    const saved = (files: Map<string, string>) => JSON.parse(files.get(DATA)!) as { readabilityScale?: string; largeTextNoticeSettled?: boolean };
    const copy = (day: string) => `${SETTINGS_SNAPSHOT_FOLDER}/settings ${day}.json`;
    const launch = async (files: Map<string, string>, options?: Parameters<typeof makePlugin>[2]) => {
        const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]), options);
        await plugin.loadSettings();
        return plugin;
    };

    it('shows once to an author who had Large, and never again, on this computer or another', async () => {
        const files = new Map([[DATA, settingsFile('Book', { readabilityScale: 'large' })]]);
        await launch(files);
        expect(told()).toBe(1);
        expect(saved(files)).toMatchObject({ readabilityScale: 'follow', largeTextNoticeSettled: true });
        await launch(files);
        // Sync carries data.json, the record with it, to the author's other computer.
        await launch(new Map([[DATA, files.get(DATA)!]]));
        // A computer still on an older version can write Large again; it keeps the record.
        await launch(new Map([[DATA, JSON.stringify({ ...saved(files), readabilityScale: 'large' })]]));
        expect(told()).toBe(1);
    });

    it('shows to an author 9.3.0 already moved, when the newest earlier settings copy says Large', async () => {
        const files = new Map([
            [DATA, settingsFile('Book', { readabilityScale: 'follow' })],
            [copy('2026-12-23'), settingsFile('Book', { readabilityScale: 'follow' })],
            [copy('2026-12-22'), settingsFile('Book', { readabilityScale: 'large' })],
        ]);
        await launch(files);
        await launch(files);
        expect(told()).toBe(1);
    });

    it('says nothing when the copies can\'t show the author had Large', async () => {
        // Follow Obsidian with no copy; chosen over Normal; and Large long before a change to Normal.
        await launch(new Map([[DATA, settingsFile('Book', { readabilityScale: 'follow' })]]));
        await launch(new Map([
            [DATA, settingsFile('Book', { readabilityScale: 'follow' })],
            [copy('2026-12-22'), settingsFile('Book', { readabilityScale: 'normal' })],
            [copy('2026-12-18'), settingsFile('Book', { readabilityScale: 'large' })],
        ]));
        await launch(new Map([[DATA, settingsFile('Book', { readabilityScale: 'normal' })], [copy('2026-12-18'), settingsFile('Book', { readabilityScale: 'large' })]]));
        await launch(new Map([[DATA, settingsFile('Book')]]));
        expect(told()).toBe(0);
    });

    it('a computer with no earlier copy settles nothing, so one that has the copy still tells the author', async () => {
        const follow = settingsFile('Book', { readabilityScale: 'follow' });
        const tablet = new Map([[DATA, follow], [copy('2026-12-23'), follow]]);
        const plugin = await launch(tablet);
        plugin.settings.books[0].title = 'Changed on the tablet';
        await plugin.saveSettings();
        expect(told()).toBe(0);
        expect(saved(tablet)).not.toHaveProperty('largeTextNoticeSettled');
        // Sync carries its data.json to the computer that has the copy.
        const mac = new Map([[DATA, tablet.get(DATA)!], [copy('2026-12-22'), settingsFile('Book', { readabilityScale: 'large' })]]);
        await launch(mac);
        await launch(mac);
        expect(told()).toBe(1);
        expect(saved(mac).largeTextNoticeSettled).toBe(true);
    });

    it('writes nothing when no notice is owed; the author\'s next change carries the record', async () => {
        // A file an earlier launch has already brought up to date, so only the notice could save it.
        const files = new Map([[DATA, settingsFile('Book', { readabilityScale: 'normal' })]]);
        await launch(files);
        await launch(files);
        for (const path of copiesIn(files)) files.delete(path);
        files.set(DATA, JSON.stringify({ ...saved(files), readabilityScale: 'follow' }, null, 2));
        files.set(copy('2026-12-22'), settingsFile('Book', { readabilityScale: 'normal' }));
        const before = new Map(files);
        const plugin = await launch(files);
        expect(files).toEqual(before);
        plugin.settings.books[0].title = 'Changed';
        await plugin.saveSettings();
        expect(saved(files).largeTextNoticeSettled).toBe(true);
        expect(told()).toBe(0);
    });

    it('shows once even when Sync replaces data.json before the first save lands', async () => {
        const files = new Map([[DATA, settingsFile('Book', { readabilityScale: 'large' })]]);
        let synced = false;
        await launch(files, {
            // The save copies the old file first; the other computer's file arrives then.
            afterWrite: path => {
                if (synced || path === DATA) return;
                synced = true;
                files.set(DATA, settingsFile('Renamed on the other computer', { readabilityScale: 'large' }));
            },
        });
        expect(synced).toBe(true);
        expect(bookTitle(files.get(DATA))).toBe('Renamed on the other computer');
        expect(saved(files).largeTextNoticeSettled).toBe(true);
        await launch(files);
        expect(told()).toBe(1);
    });

    it('stays shown after the author restores a copy that still says Large', async () => {
        const files = new Map([
            [DATA, settingsFile('Book', { readabilityScale: 'large' })],
            [COPY, settingsFile('Old book', { readabilityScale: 'large' })],
        ]);
        const plugin = await launch(files);
        await plugin.restoreSettingsSnapshot(COPY);
        expect(saved(files).largeTextNoticeSettled).toBe(true);
        await launch(files);
        expect(told()).toBe(1);
    });
});

it.each([undefined, '', '  '])('keeps a tracked project in a clone with missing or blank data.json (%j)', async (initial) => {
    const current = SETTINGS_SNAPSHOT_FOLDER + '/current.json';
    const source = new Map([[DATA, settingsFile('Tracked')]]);
    const original = makePlugin(source, new Set());
    await original.loadSettings();
    original.settings.books![0].title = 'Tracked book';
    await original.saveSettings();
    const tracked = source.get(current)!;
    expect(bookTitle(tracked)).toBe('Tracked book');

    const files = new Map([[current, tracked]]);
    if (initial !== undefined) files.set(DATA, initial);
    const clone = makePlugin(files, new Set(['Radial Timeline', SETTINGS_SNAPSHOT_FOLDER]));
    await clone.loadSettings();
    // SAFE: trigger the same explicit choice as the missing-settings notice.
    await clone['startWithNewSettings']();
    expect(files.has(DATA)).toBe(true);
    expect(files.get(current)).toBe(tracked);
    clone.settings.lastSettingsTab = 'advanced';
    await clone.saveSettings();
    expect(files.get(current)).toBe(tracked);
    const restarted = makePlugin(files, new Set(['Radial Timeline', SETTINGS_SNAPSHOT_FOLDER]));
    await restarted.loadSettings();
    expect(restarted.settings).not.toHaveProperty('pendingTrackedRestore');
    restarted.settings.lastSettingsTab = 'core';
    await restarted.saveSettings();
    expect(files.get(current)).toBe(tracked);
    const preview = await restarted.previewSettingsSnapshot(current);
    await restarted.restoreSettingsSnapshot(current, preview);
    expect(bookTitle(files.get(DATA))).toBe('Tracked book');
    expect(JSON.parse(files.get(DATA)!)).not.toHaveProperty('pendingTrackedRestore');
});

it('refreshes the project when an existing session recreates a missing live file', async () => {
    const current = SETTINGS_SNAPSHOT_FOLDER + '/current.json';
    const files = new Map([[DATA, settingsFile('Original')]]);
    const plugin = makePlugin(files, new Set());
    await plugin.loadSettings();
    plugin.settings.books![0].title = 'Original book';
    await plugin.saveSettings();
    expect(bookTitle(files.get(current))).toBe('Original book');
    files.delete(DATA);
    plugin.settings.books![0].title = 'Revised book';
    await plugin.saveSettings();
    expect(bookTitle(files.get(current))).toBe('Revised book');
    expect(JSON.parse(files.get(DATA)!)).not.toHaveProperty('pendingTrackedRestore');
});

it('repairs a stale project copy after a local-only save in an existing vault', async () => {
    const current = SETTINGS_SNAPSHOT_FOLDER + '/current.json';
    const files = new Map([[DATA, settingsFile('Original')]]);
    const plugin = makePlugin(files, new Set());
    await plugin.loadSettings();
    plugin.settings.books![0].title = 'Earlier';
    await plugin.saveSettings();
    const stale = files.get(current)!;
    plugin.settings.books![0].title = 'Newer';
    await plugin.saveSettings();
    files.set(current, stale);
    plugin.settings.lastSettingsTab = 'advanced';
    await plugin.saveSettings();
    expect(bookTitle(files.get(current))).toBe('Newer');
    files.set(current, stale);
    const restarted = makePlugin(files, new Set(['Radial Timeline', SETTINGS_SNAPSHOT_FOLDER]));
    await restarted.loadSettings();
    restarted.settings.lastSettingsTab = 'core';
    await restarted.saveSettings();
    expect(bookTitle(files.get(current))).toBe('Newer');
});

it('leaves a newer version’s current.json alone, and warns once a setting here is not in it', async () => {
    const current = SETTINGS_SNAPSHOT_FOLDER + '/current.json';
    const files = new Map([[DATA, settingsFile('Original')]]);
    const plugin = makePlugin(files, new Set(['Radial Timeline', SETTINGS_SNAPSHOT_FOLDER]));
    await plugin.loadSettings();
    await plugin.saveSettings();
    const newer = JSON.stringify({ ...JSON.parse(files.get(current)!), zBrandNewSetting: true }, null, 2) + '\n';
    files.set(current, newer);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const warnings = () => warned.mock.calls.filter(([message]) => String(message).includes('recovery copy')).length;
    plugin.settings.currentMode = 'narrative'; // A view choice: no copy holds it.
    await plugin.saveSettings();
    expect(warnings()).toBe(0);
    plugin.settings.books![0].title = 'Renamed';
    await plugin.saveSettings();
    expect(bookTitle(files.get(DATA))).toBe('Renamed');
    expect(warnings()).toBe(1);
    expect(files.get(current)).toBe(newer);
    warned.mockRestore();
});

it('updates the portable copy only after a real save and checks the exact restore preview', async () => {
    const files = new Map([[DATA, settingsFile('Original')]]);
    const plugin = makePlugin(files, new Set());
    await plugin.loadSettings();
    const copy = await plugin.backUpSettingsNow();
    const preview = await plugin.previewSettingsSnapshot(copy);
    plugin.settings.books![0].title = 'Next';
    await plugin.saveSettings();
    const current = SETTINGS_SNAPSHOT_FOLDER + '/current.json';
    expect(bookTitle(files.get(current))).toBe('Next');
    files.set(copy, files.get(current)!);
    await expect(plugin.restoreSettingsSnapshot(copy, preview)).rejects.toThrow();
    expect(bookTitle(files.get(DATA))).toBe('Next');
});

it('can undo a restore that removed a book and its Canvas choices', async () => {
    const memory = { schemaVersion: 1, canvases: { 'Ideas.canvas': [
        { bookId: 'book-1', subplot: 'Letters', color: '#abcdef', cards: ['one'], created: true }
    ] } };
    const earlier = JSON.parse(settingsFile('Earlier'));
    earlier.books[0].id = earlier.activeBookId = 'another';
    const files = new Map([[DATA, settingsFile('Now', { canvasSubplotMemory: memory })], [COPY, JSON.stringify(earlier)]]);
    const plugin = makePlugin(files, new Set([SETTINGS_SNAPSHOT_FOLDER]));
    await plugin.loadSettings();
    const { before } = await plugin.restoreSettingsSnapshot(COPY);
    expect(plugin.settings.books[0].id).toBe('another');
    await plugin.restoreSettingsSnapshot(before);
    expect(plugin.settings.canvasSubplotMemory).toMatchObject(memory);
});

it('restores narration to unset even after recording a newer choice', async () => {
    const files = new Map([[DATA, settingsFile('Now')]]);
    const plugin = makePlugin(files, new Set());
    await plugin.loadSettings();
    const copy = await plugin.backUpSettingsNow();
    plugin.settings.books[0].narrationMode = 'first';
    await plugin.saveSettings();
    await plugin.restoreSettingsSnapshot(copy);
    expect(plugin.settings.books[0].narrationMode).toBeUndefined();
});
