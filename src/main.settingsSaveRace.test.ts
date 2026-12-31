/*
 * Two computers on one synced vault, through the real loadSettings and
 * saveSettings: Obsidian Sync writes the other computer's data.json while this
 * one is saving, or while a change made here is not written yet. Neither
 * side's change may be lost (settings/settingsMerge.ts, settings/verifiedSave.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'obsidian';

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

import RadialTimelinePlugin from './main';
import { t } from './i18n';
import { saveBookSetup } from './settings/sections/BookSetupModal';
import type { SettingsFileHistory } from './settings/settingsFileHistory';
import { SETTINGS_SNAPSHOT_FOLDER } from './settings/settingsSnapshots';
import { bookSetup, changeBookSetup, withBookSetups } from './utils/bookSetup';
import { getBookIdForPath } from './utils/books';

const DATA = '.obsidian/plugins/radial-timeline/data.json';
type Data = Record<string, any>; // SAFE: tests read and change plain JSON

/** A vault whose adapter runs its writes one at a time, as Obsidian's does. Sync writes through the same line. */
function makeVault(data: Data) {
    const files = new Map([[DATA, JSON.stringify(data, null, 2)]]);
    const dates = new Map<string, number>();
    let line: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(step: () => Promise<T> | T): Promise<T> => {
        const next = line.then(step, step);
        line = next.catch(() => undefined);
        return next;
    };
    const hooks = { beforeWrite: (_path: string): void => {}, afterProcess: (): void => {} };
    const readNow = (path: string) => {
        const body = files.get(path);
        if (body === undefined) throw new Error(`no file ${path}`);
        return body;
    };
    const adapter = {
        exists: async (path: string) => files.has(path) || path === SETTINGS_SNAPSHOT_FOLDER,
        read: async (path: string) => readNow(path),
        write: (path: string, body: string) => {
            hooks.beforeWrite(path);
            return inTurn(() => { files.set(path, body); dates.set(path, Date.now()); });
        },
        process: (path: string, change: (body: string) => string) => {
            hooks.beforeWrite(path);
            return inTurn(() => {
                const before = readNow(path);
                const next = change(before);
                if (next !== before) { files.set(path, next); dates.set(path, Date.now()); }
                hooks.afterProcess();
                return next;
            });
        },
        append: (path: string, body: string) => {
            hooks.beforeWrite(path);
            return inTurn(() => { files.set(path, (files.get(path) ?? '') + body); });
        },
        stat: async (path: string) => files.has(path) ? { mtime: dates.get(path) ?? 0 } : null,
        list: async (path: string) => ({ files: path === '/' ? [] : [...files.keys()].filter(file => file.startsWith(`${path}/`)), folders: [] }),
        mkdir: async () => undefined,
    };
    const read = (): Data => JSON.parse(files.get(DATA)!);
    /**
     * The other computer's save arrives, with the date it was written there: `change` made to the file as it is
     * now, or to `from`, the file that computer still had. An `older` version of the plugin there doesn't count its
     * saves.
     */
    let laptopSaves = 0;
    const syncBrings = (change: (data: Data) => void, { from = read(), date = Date.now(), older = false }: { from?: Data; date?: number; older?: boolean } = {}) => {
        const arriving = JSON.parse(JSON.stringify(from)) as Data; // SAFE: a copy of plain JSON
        change(arriving);
        if (!older) arriving.savedBy = { ...arriving.savedBy, laptop: ++laptopSaves };
        return inTurn(() => { files.set(DATA, JSON.stringify(arriving, null, 2)); dates.set(DATA, date); });
    };
    return { files, adapter, hooks, read, syncBrings, inTurn };
}

function makePlugin(vault: ReturnType<typeof makeVault>, extra: Data = {}, name = 'here') {
    const stored = new Map<string, unknown>([['radial-timeline-settings-computer', name]]);
    const plugin = new RadialTimelinePlugin(undefined as never, undefined as never);
    Object.assign(plugin, {
        app: {
            vault: {
                create: vault.adapter.write, // SAFE: the test vault
                adapter: vault.adapter, // SAFE: the test's own fake adapter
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
            loadLocalStorage: (key: string) => stored.get(key) ?? null,
            saveLocalStorage: (key: string, value: unknown) => { stored.set(key, value); },
            ...extra,
        },
        manifest: { id: 'radial-timeline', dir: '.obsidian/plugins/radial-timeline', version: '9.2.0' },
        themeService: {}, // As after onload; both redraws below do nothing.
    });
    vi.spyOn(plugin, 'refreshTimelineIfNeeded').mockImplementation(() => undefined);
    vi.spyOn(plugin, 'setCSSColorVariables').mockImplementation(() => undefined);
    // Obsidian's saveData and loadData, on data.json.
    vi.spyOn(plugin, 'saveData').mockImplementation(data => vault.adapter.write(DATA, JSON.stringify(data, null, 2))); // SAFE: the test's own fake adapter
    vi.spyOn(plugin, 'loadData').mockImplementation(async () => vault.read());
    return plugin;
}

const twoBooks = (): Data => ({
    books: [{ id: 'book-1', title: 'First', sourceFolder: 'Book' }, { id: 'book-2', title: 'Second', sourceFolder: 'Second' }],
    activeBookId: 'book-1',
    sourcePath: 'Book',
    sceneOpenDestination: 'beside',
    enableAiSceneAnalysis: true,
});
const savedOn = (text: string): Record<string, number> => JSON.parse(text).savedBy;
const titles = (data: Data) => (data.books as Array<{ title: string }>).map(book => book.title);
const folders = (data: Data) => (data.books as Array<{ sourceFolder: string }>).map(book => book.sourceFolder);
/** The settings copies kept in the vault from before another computer's file. */
const syncCopies = (vault: ReturnType<typeof makeVault>): Data[] => [...vault.files]
    .filter(([path]) => path.startsWith(SETTINGS_SNAPSHOT_FOLDER) && path.endsWith('before sync.json'))
    .map(([, body]) => JSON.parse(body));

/** A vault this computer has already saved to today, so data.json is in the plugin's own format. */
async function openVault(data = twoBooks(), extra: Data = {}) {
    const vault = makeVault(data);
    const plugin = makePlugin(vault, extra);
    await plugin.loadSettings();
    notices.length = 0;
    return { vault, plugin };
}
/** What the timer in onload does every half minute. */
const look = (plugin: RadialTimelinePlugin) => (plugin as unknown as { lookAtSettingsFile: () => Promise<void> }).lookAtSettingsFile(); // SAFE: a private method of the real plugin
/** Sync writes once, just as `path` is about to be written. */
function syncAsWriting(vault: ReturnType<typeof makeVault>, matches: (path: string) => boolean, change: (data: Data) => void) {
    vault.hooks.beforeWrite = path => {
        if (!matches(path)) return;
        vault.hooks.beforeWrite = () => {};
        void vault.syncBrings(change);
    };
}

beforeEach(() => {
    notices.length = 0;
    vi.stubGlobal('createFragment', () => ({ createDiv: () => undefined, createSpan: () => undefined, createEl: () => ({ onClickEvent: () => undefined }) }));
    vi.stubGlobal('__RT_DEV__', false);
});
afterEach(() => { Platform.isMobile = false; vi.useRealTimers(); });

describe('Sync brings another computer’s settings while this one saves', () => {
    it('keeps both changes when the file arrives while the daily copy is written', async () => {
        const vault = makeVault(twoBooks());
        const plugin = makePlugin(vault);
        syncAsWriting(vault, path => path.startsWith(SETTINGS_SNAPSHOT_FOLDER), data => { data.books[1].title = 'Second, renamed on the laptop'; });
        await plugin.loadSettings();
        plugin.settings.books[0].title = 'First, renamed here';
        await plugin.saveSettings();

        expect(titles(vault.read())).toEqual(['First, renamed here', 'Second, renamed on the laptop']);
        expect(titles(plugin.settings)).toEqual(['First, renamed here', 'Second, renamed on the laptop']);
        expect(notices).toContain(t('ui.main.settingsChangedElsewhere'));
    });

    it('starts the plugin when the file arrives during the first save, before there is anything to redraw', async () => {
        const vault = makeVault(twoBooks());
        const plugin = makePlugin(vault);
        // The real redraw: onload makes what it draws with only after the settings are loaded.
        Object.assign(plugin, { themeService: undefined });
        vi.mocked(plugin.refreshTimelineIfNeeded).mockRestore();
        vi.mocked(plugin.setCSSColorVariables).mockRestore();
        syncAsWriting(vault, path => path.startsWith(SETTINGS_SNAPSHOT_FOLDER), data => { data.books[1].title = 'Second, renamed on the laptop'; });
        await plugin.loadSettings();

        expect(titles(plugin.settings)).toEqual(['First', 'Second, renamed on the laptop']);
        expect(titles(vault.read())).toEqual(['First', 'Second, renamed on the laptop']);
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
    });

    it('keeps both changes when Sync’s write is just ahead of this one', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        syncAsWriting(vault, path => path === DATA, data => { data.books[1].title = 'Second, renamed on the laptop'; });
        await plugin.saveSettings();

        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it('keeps both when Obsidian also tells the plugin about the file, whichever comes first', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        let told: Promise<void> | undefined;
        syncAsWriting(vault, path => path === DATA, data => {
            data.books[1].title = 'Second, renamed on the laptop';
            told = plugin.onExternalSettingsChange();
        });
        await plugin.saveSettings();
        await told;

        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
        expect(plugin.settings.sceneOpenDestination).toBe('current');
    });

    it('keeps both when the other computer’s file lands right after this write and was made without it', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books.push({ id: 'book-3', title: 'Added here', sourceFolder: 'Third' });
        vault.hooks.afterProcess = () => {
            vault.hooks.afterProcess = () => {};
            void vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        };
        // Obsidian reads after the write that was waiting.
        vi.spyOn(plugin, 'loadData').mockImplementation(() => vault.inTurn(() => vault.read()));
        await plugin.saveSettings();

        for (const settings of [vault.read(), plugin.settings]) {
            expect(titles(settings)).toEqual(['First', 'Second, renamed on the laptop', 'Added here']);
            expect(settings.sceneOpenDestination).toBe('current');
        }
    });

    it('keeps both when Obsidian brings that file a little later', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books.push({ id: 'book-3', title: 'Added here', sourceFolder: 'Third' });
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        await plugin.onExternalSettingsChange();

        for (const settings of [vault.read(), plugin.settings]) {
            expect(titles(settings)).toEqual(['First', 'Second, renamed on the laptop', 'Added here']);
            expect(settings.sceneOpenDestination).toBe('current');
        }
    });

    it('keeps both when the other computer saw one of two quick saves here', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books[0].title = 'First, named here';
        await plugin.saveSettings();
        const from = vault.read();
        plugin.settings.books[0].title = 'First, named again here';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        await plugin.onExternalSettingsChange();
        for (const settings of [vault.read(), plugin.settings]) {
            expect(titles(settings)).toEqual(['First, named again here', 'Second, renamed on the laptop']);
        }
    });

    it('keeps a change made here when the other computer saw the last save but its clock is behind', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books[0].title = 'First, named here';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { date: Date.now() - 3_600_000 });
        plugin.settings.books[0].title = 'First, named again here';
        await plugin.saveSettings();
        expect(titles(vault.read())).toEqual(['First, named again here', 'Second, renamed on the laptop']);
    });

    it.each([['', false], [' and has an older version of the plugin', true]])('keeps both however late the file comes, when the other computer was offline%s', async (_what, older) => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books.push({ id: 'book-3', title: 'Added here', sourceFolder: 'Third' });
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from, date: Date.now() + 3_600_000, older });
        await plugin.onExternalSettingsChange();
        for (const settings of [vault.read(), plugin.settings]) {
            expect(titles(settings)).toEqual(['First', 'Second, renamed on the laptop', 'Added here']);
            expect(settings.sceneOpenDestination).toBe('current');
        }
    });

    // When this device's file wasn't uploaded yet, Sync itself puts the two files together, top-level key by key, and
    // dates the result now. Obsidian 1.15 lets the server's keys win; its help page says this device's do.
    it.each([
        ['the server’s', (here: Data, server: Data): Data => ({ ...here, ...server })],
        ['this device’s', (here: Data, server: Data): Data => ({ ...server, ...here })],
    ])('keeps this save when the file is Sync’s own merge and %s keys win', async (_wins, merge) => {
        const { vault, plugin } = await openVault();
        const server = vault.read();
        server.books[1].title = 'Second, renamed on the laptop';
        server.onlyOnTheServer = 'kept';
        server.savedBy = { laptop: 1 };
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books[0].title = 'First, renamed here';
        await plugin.saveSettings();
        const merged = merge(vault.read(), server);
        await vault.syncBrings(() => {}, { from: merged, date: Date.now() + 3_600_000, older: true });
        await plugin.onExternalSettingsChange();
        expect(vault.read().sceneOpenDestination).toBe('current');
        // A list is one key to Sync: where this device's keys win, the laptop's title never reaches the plugin.
        expect(titles(vault.read())).toEqual(['First, renamed here', merged.books[1].title]);
        expect(vault.read().onlyOnTheServer).toBe('kept');
        expect(plugin.settings.sceneOpenDestination).toBe('current');
    });

    it('gives a change back that Sync’s merge on the other computer dropped', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.books[0].title = 'First, renamed here';
        await plugin.saveSettings();
        // The laptop's keys won there: its books list, and its count of saves, which lacks this one.
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from: { ...vault.read(), ...from, savedBy: {} } });
        await plugin.onExternalSettingsChange();
        expect(titles(vault.read())).toEqual(['First, renamed here', 'Second, renamed on the laptop']);
    });

    it('takes the arriving value when the other computer chose, on its own, one this computer had in between', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        for (const title of ['Novel', 'Novel revised']) {
            plugin.settings.books[0].title = title;
            await plugin.saveSettings();
        }
        await vault.syncBrings(data => { data.books[0].title = 'Novel'; }, { from });
        await plugin.onExternalSettingsChange();
        expect(titles(vault.read())[0]).toBe('Novel');
        expect(syncCopies(vault).map(copy => titles(copy)[0])).toEqual(['Novel revised']);
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
    });

    it('a file made before this launch: its values win, with a copy, and what only this computer has stays', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        plugin.settings.books.push({ id: 'book-3', title: 'Added here', sourceFolder: 'Third' });
        await plugin.saveSettings();
        const next = makePlugin(vault);
        await next.loadSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        await next.onExternalSettingsChange();
        expect(titles(vault.read())).toEqual(['First', 'Second, renamed on the laptop', 'Added here']);
        expect(vault.read().sceneOpenDestination).toBe('beside');
        expect(syncCopies(vault).map(copy => copy.sceneOpenDestination)).toEqual(['current']);
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
    });

    it('takes a setting the other computer changed back after it saw this one’s save, however soon', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.sceneOpenDestination = 'beside'; }, { date: Date.now() - 60_000 });
        await plugin.onExternalSettingsChange();
        expect(plugin.settings.sceneOpenDestination).toBe('beside');
        expect(vault.read().sceneOpenDestination).toBe('beside');
    });

    it('answers a computer that keeps sending a file without this one’s change only now and then, but always in the end', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        let answers = 0;
        for (let i = 0; i < 9; i++) {
            await vault.syncBrings(data => { data.books[1].title = `Second ${i}`; }, { from });
            await plugin.onExternalSettingsChange();
            if (vault.read().sceneOpenDestination === 'current') answers++;
        }
        expect(answers).toBe(5);
        // The change is still here, and the next look writes it, though nothing else is saved.
        await look(plugin);
        expect(vault.read()).toMatchObject({ sceneOpenDestination: 'current' });
        expect(titles(vault.read())[1]).toBe('Second 8');
    });

    it('keeps a change made before many quick saves the other computer had not seen', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { vault, plugin } = await openVault();
        const from = vault.read();
        vi.advanceTimersByTime(60_000);
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        // A field that saves at every key.
        for (let i = 0; i < 25; i++) {
            vi.advanceTimersByTime(150);
            plugin.settings.books[0].title = `First${'!'.repeat(i)}`;
            await plugin.saveSettings();
        }
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        await plugin.onExternalSettingsChange();
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it('keeps the finished text when the other computer answers one of the quick saves', async () => {
        const { vault, plugin } = await openVault();
        let from: Data = {};
        for (let i = 1; i <= 40; i++) {
            plugin.settings.books[0].title = 'A long title typed key by key, to the end'.slice(0, i);
            await plugin.saveSettings();
            if (i === 3) from = vault.read();
        }
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        await plugin.onExternalSettingsChange();
        expect(titles(vault.read())).toEqual(['A long title typed key by key, to the en', 'Second, renamed on the laptop']);
        expect(syncCopies(vault)).toHaveLength(1);
    });

    it('loads an earlier data.json put back by hand, says so, and keeps a copy', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.books[0].title = 'Before the mistake';
        await plugin.saveSettings();
        const backup = vault.files.get(DATA)!;
        plugin.settings.books[0].title = 'The mistake';
        plugin.settings.writingSessions!.active = { id: 's' } as never; // SAFE: only these are read
        await plugin.saveSettings();
        const { here } = vault.read().savedBy;
        vault.files.set(DATA, backup);
        await plugin.onExternalSettingsChange();

        expect(titles(plugin.settings)[0]).toBe('Before the mistake');
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
        expect(syncCopies(vault).map(copy => titles(copy)[0])).toEqual(['The mistake']);
        // It is a new save, so the other computers take it; the running session goes on, as after Restore settings.
        expect(vault.read()).toMatchObject({ savedBy: { here: here + 1 }, writingSessions: { active: { id: 's' } } });
        expect(titles(vault.read())[0]).toBe('Before the mistake');
    });

    it('loads an earlier data.json without books, and makes none', async () => {
        const { vault, plugin } = await openVault({ ...twoBooks(), books: [], activeBookId: undefined, sourcePath: '' });
        await plugin.saveSettings();
        const backup = vault.files.get(DATA)!;
        plugin.settings.books.push({ id: 'book-1', title: 'First', sourceFolder: 'Book' });
        plugin.settings.activeBookId = 'book-1';
        await plugin.saveSettings();
        vault.files.set(DATA, backup);
        await plugin.onExternalSettingsChange();
        expect(plugin.settings.books).toEqual([]);
        expect(vault.read().books).toEqual([]);
    });

    it('writes a paused session back at once when the other computer’s file lacks it', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.writingSessions!.active = { id: 's', startedAt: '2026-12-21T09:00:00Z', pausedAt: '2026-12-21T09:30:00Z' } as never; // SAFE: only these are read
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.sceneOpenDestination = 'current'; }, { from });
        await plugin.onExternalSettingsChange();
        expect(vault.read()).toMatchObject({ sceneOpenDestination: 'current', writingSessions: { active: { id: 's' } } });
    });

    it.each([
        ['cleared there and changed here', undefined, 'Europe/London', undefined],
        ['changed there and cleared here', 'Europe/London', undefined, 'Europe/London'],
    ])('takes the arriving side of a setting %s, with a copy', async (_what, there, here, stands) => {
        const { vault, plugin } = await openVault();
        plugin.settings.books[0].homeTimeZone = 'America/New_York';
        await plugin.saveSettings();
        const from = vault.read();
        const set = (book: { homeTimeZone?: string }, zone: string | undefined) => { if (zone) book.homeTimeZone = zone; else delete book.homeTimeZone; };
        set(plugin.settings.books[0], here);
        await plugin.saveSettings();
        await vault.syncBrings(data => { set(data.books[0], there); }, { from });
        await plugin.onExternalSettingsChange();
        await plugin.saveSettings();
        expect(vault.read().books[0].homeTimeZone).toBe(stands);
        expect(plugin.settings.books[0].homeTimeZone).toBe(stands);
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
        expect(syncCopies(vault).map(copy => copy.books[0].homeTimeZone)).toEqual([here]);
    });

    /** Two computers that start from the same file. `cross` brings each the other's file at the same moment. */
    async function twoComputers(start: Data) {
        const sides = await Promise.all(['desktop', 'laptop'].map(async name => {
            const vault = makeVault(start);
            const plugin = makePlugin(vault, {}, name);
            await plugin.loadSettings();
            return { vault, plugin };
        }));
        const bring = async (from: number, text = sides[from].vault.files.get(DATA)!) => {
            const { vault, plugin } = sides[1 - from];
            if (vault.files.get(DATA) === text) return;
            vault.files.set(DATA, text);
            await plugin.onExternalSettingsChange();
        };
        const cross = async () => {
            const texts = sides.map(({ vault }) => vault.files.get(DATA)!);
            for (const from of [0, 1]) await bring(from, texts[from]);
        };
        return { sides, bring, cross };
    }

    it.each([0, 1])('removes a book both renamed, once it is removed on one that knew both names: computer %i', async remover => {
        const { sides, bring, cross } = await twoComputers({ ...twoBooks(), savedBy: { desktop: 1, laptop: 1 } });
        for (const [i, { plugin }] of sides.entries()) {
            plugin.settings.books[1].title = `Named ${i}`;
            await plugin.saveSettings();
        }
        await cross();
        sides[remover].plugin.settings.books.splice(1, 1);
        await sides[remover].plugin.saveSettings();
        await bring(remover);
        for (const { vault, plugin } of sides) {
            expect(titles(vault.read())).toEqual(['First']);
            expect(titles(plugin.settings as unknown as Data)).toEqual(['First']); // SAFE: only the books are read
        }
    });

    it.each(['Named again', 'Named 0', 'Second'])('keeps a book both renamed that is renamed again here while it is removed there: %s', async title => {
        const { sides, bring, cross } = await twoComputers({ ...twoBooks(), savedBy: { desktop: 1, laptop: 1 } });
        for (const [i, { plugin }] of sides.entries()) {
            plugin.settings.books[1].title = `Named ${i}`;
            await plugin.saveSettings();
        }
        await cross();
        sides[0].plugin.settings.books[1].title = title;
        await sides[0].plugin.saveSettings();
        sides[1].plugin.settings.books.splice(1, 1);
        await sides[1].plugin.saveSettings();
        await bring(1);
        expect(titles(sides[0].vault.read())).toEqual(['First', title]);
        await bring(0);
        expect(titles(sides[1].vault.read())).toEqual(['First', title]);
    });

    it.each(['renamed', 'removed'])('takes a name typed there again after both renamed the book and one changed it back: %s here', async here => {
        const { sides, bring } = await twoComputers({ ...twoBooks(), savedBy: { desktop: 1, laptop: 1 } });
        const [desktop, laptop] = sides;
        const name = async ({ plugin, vault }: typeof desktop, title: string) => {
            plugin.settings.books[1].title = title;
            await plugin.saveSettings();
            return vault.files.get(DATA)!;
        };
        const files = [await name(desktop, 'Alpha'), await name(desktop, 'Second')];
        const beta = await name(laptop, 'Beta');
        // The laptop reads both of the desktop's files, so it is back at the first name.
        for (const file of files) await bring(0, file);
        expect(laptop.plugin.settings.books[1].title).toBe('Second');
        await bring(1, beta);
        expect(desktop.plugin.settings.books[1].title).toBe('Beta');
        if (here === 'renamed') await name(desktop, 'Gamma');
        else {
            desktop.plugin.settings.books.splice(1, 1);
            await desktop.plugin.saveSettings();
        }
        // The author types it again there, before the desktop's last file arrives.
        await bring(1, await name(laptop, 'Beta'));
        expect(titles(desktop.vault.read())).toEqual(['First', 'Beta']);
        if (here === 'renamed') expect(syncCopies(desktop.vault).map(copy => titles(copy)[1])).toContain('Gamma');
    });

    it('keeps a book given an earlier name again there while it is removed here', async () => {
        const { sides, bring } = await twoComputers({ ...twoBooks(), savedBy: { desktop: 1, laptop: 1 } });
        const [desktop, laptop] = sides;
        for (const title of ['Alpha', 'Beta']) {
            desktop.plugin.settings.books[1].title = title;
            await desktop.plugin.saveSettings();
            await bring(0);
        }
        laptop.plugin.settings.books[1].title = 'Alpha';
        await laptop.plugin.saveSettings();
        desktop.plugin.settings.books.splice(1, 1);
        await desktop.plugin.saveSettings();
        const files = sides.map(({ vault }) => vault.files.get(DATA)!);
        for (const from of [0, 1]) await bring(from, files[from]);
        for (const from of [0, 1]) await bring(from);
        for (const { vault } of sides) expect(titles(vault.read())).toEqual(['First', 'Alpha']);
    });

    it('sends a setting that was cleared and set again, though a file with the same settings arrives over it', async () => {
        const { sides, bring } = await twoComputers({ ...twoBooks(), savedBy: { desktop: 1, laptop: 1 } });
        const [desktop, laptop] = sides;
        const zone = (homeTimeZone: string | undefined) => Object.assign(laptop.plugin.settings.books[1], { homeTimeZone });
        zone('Europe/London');
        await laptop.plugin.saveSettings();
        await bring(1);
        const desktopFile = async () => { desktop.plugin.settings.sceneOpenDestination = 'current'; await desktop.plugin.saveSettings(); return desktop.vault.files.get(DATA)!; };
        zone(undefined);
        await laptop.plugin.saveSettings();
        const cleared = laptop.vault.files.get(DATA)!;
        zone('Europe/London');
        laptop.plugin.settings.sceneOpenDestination = 'current';
        await laptop.plugin.saveSettings();
        // Sync brings the desktop's file before it has sent the laptop's last one, and then only the one before that.
        await bring(0, await desktopFile());
        await bring(1, cleared);
        await bring(1);
        for (const { vault } of sides) expect(vault.read()).toMatchObject({ sceneOpenDestination: 'current', books: [{ id: 'book-1' }, { homeTimeZone: 'Europe/London' }] });
        // Then they agree, and nothing more is written.
        const settled = laptop.vault.files.get(DATA)!;
        await bring(0);
        expect(laptop.vault.files.get(DATA)).toBe(desktop.vault.files.get(DATA));
        expect(savedOn(settled)).toEqual(savedOn(desktop.vault.files.get(DATA)!));
    });

    it('keeps a book edited there while it is removed here, also when each value was one of the two before', async () => {
        const { sides, bring, cross } = await twoComputers({ ...twoBooks(), savedBy: { desktop: 1, laptop: 1 } });
        for (const [i, [title, homeTimeZone]] of [['Alpha', 'Europe/London'], ['Beta', 'America/New_York']].entries()) {
            Object.assign(sides[i].plugin.settings.books[1], { title, homeTimeZone });
            await sides[i].plugin.saveSettings();
        }
        await cross();
        sides[0].plugin.settings.books.splice(1, 1);
        await sides[0].plugin.saveSettings();
        sides[1].plugin.settings.books[1].title = 'Beta';
        await sides[1].plugin.saveSettings();
        await bring(1);
        await bring(0);
        for (const { vault } of sides) expect(vault.read().books[1]).toMatchObject({ title: 'Beta', homeTimeZone: 'Europe/London' });
    });

    it('leaves the narration of two books not set when each was set so on one computer', async () => {
        // Each book took the old setting for the whole vault when Radial Timeline was updated.
        const { vault: updated } = await openVault({ ...twoBooks(), globalPovMode: 'first' });
        const { sides, bring, cross } = await twoComputers(updated.read());
        for (const { plugin } of sides) {
            expect(plugin.settings.books.map(book => book.narrationMode)).toEqual(['first', 'first']);
            vi.spyOn(plugin, 'persistBookSettings').mockImplementation(() => plugin.saveSettings()); // SAFE: without redrawing the timeline
        }
        for (const [i, { plugin }] of sides.entries()) await saveBookSetup(plugin, plugin.settings.books[i], { narrationMode: 'off' });
        await cross();
        await bring(0);
        for (const { vault } of sides) {
            expect((vault.read().books as Data[]).map(book => book.narrationMode)).toEqual([undefined, undefined]);
            const next = makePlugin(vault);
            await next.loadSettings();
            expect(next.settings.books.map(book => book.narrationMode)).toEqual([undefined, undefined]);
        }
    });

    it.each([['desktop', 'laptop'], ['laptop', 'desktop']])('takes the arriving order of books each added, after their files crossed twice: the %s here', async (here, there) => {
        const start = () => ({ ...twoBooks(), savedBy: { [here]: 1, [there]: 1 } });
        const [vaultHere, vaultThere] = [makeVault(start()), makeVault(start())];
        const [plugin, other] = [makePlugin(vaultHere, {}, here), makePlugin(vaultThere, {}, there)];
        await plugin.loadSettings();
        await other.loadSettings();
        plugin.settings.books.push({ id: 'x', title: 'X', sourceFolder: 'X' });
        other.settings.books.push({ id: 'y', title: 'Y', sourceFolder: 'Y' });
        await plugin.saveSettings();
        await other.saveSettings();
        const [fromHere, fromThere] = [vaultHere, vaultThere].map(vault => vault.files.get(DATA)!);
        vaultHere.files.set(DATA, fromThere);
        vaultThere.files.set(DATA, fromHere);
        await plugin.onExternalSettingsChange();
        await other.onExternalSettingsChange();
        // Each kept its own and saved the two together.
        expect(titles(vaultHere.read())).toEqual(['First', 'Second', 'Y', 'X']);
        expect(titles(vaultThere.read())).toEqual(['First', 'Second', 'X', 'Y']);
        notices.length = 0;
        vaultHere.files.set(DATA, vaultThere.files.get(DATA)!);
        await plugin.onExternalSettingsChange();
        expect(titles(vaultHere.read())).toEqual(['First', 'Second', 'X', 'Y']);
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
        expect(syncCopies(vaultHere).map(titles)).toContainEqual(['First', 'Second', 'Y', 'X']);
    });

    it.each([['desktop', 'laptop'], ['laptop', 'desktop']])('takes the arriving order of books both moved, also after their files crossed: the %s here', async (here, there) => {
        const three = () => ({ ...twoBooks(), books: [...twoBooks().books, { id: 'book-3', title: 'Third', sourceFolder: 'Third' }], savedBy: { [here]: 1, [there]: 1 } });
        const [vaultHere, vaultThere] = [makeVault(three()), makeVault(three())];
        const [plugin, other] = [makePlugin(vaultHere, {}, here), makePlugin(vaultThere, {}, there)];
        await plugin.loadSettings();
        await other.loadSettings();
        const move = (one: RadialTimelinePlugin, order: number[]) => { one.settings.books = order.map(i => one.settings.books[i]); };
        move(plugin, [1, 0, 2]);
        move(other, [0, 2, 1]);
        await plugin.saveSettings();
        await other.saveSettings();
        const [fromHere, fromThere] = [vaultHere, vaultThere].map(vault => vault.files.get(DATA)!);
        vaultHere.files.set(DATA, fromThere);
        vaultThere.files.set(DATA, fromHere);
        await plugin.onExternalSettingsChange();
        await other.onExternalSettingsChange();
        expect(titles(vaultHere.read())).toEqual(['First', 'Third', 'Second']);
        expect(titles(vaultThere.read())).toEqual(['Second', 'First', 'Third']);

        other.settings.sceneOpenDestination = 'current';
        await other.saveSettings();
        notices.length = 0;
        vaultHere.files.set(DATA, vaultThere.files.get(DATA)!);
        await plugin.onExternalSettingsChange();
        expect(vaultHere.read().sceneOpenDestination).toBe('current');
        expect(titles(vaultHere.read())).toEqual(['Second', 'First', 'Third']);
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
        expect(syncCopies(vaultHere).map(titles)).toContainEqual(['First', 'Third', 'Second']);
    });

    it('writes back a running session with the author’s latest words when the arriving copy is older', async () => {
        const { vault, plugin } = await openVault();
        const session = (words: number) => ({ id: 's', startedAt: '2026-12-21T09:00:00.000Z', lastActivityAt: `2026-12-21T10:0${words / 100}:00.000Z`, typedWords: words });
        plugin.settings.writingSessions!.active = session(300) as never; // SAFE: only these are read
        await plugin.saveSettings();
        const from = vault.read();
        plugin.settings.writingSessions!.active = session(500) as never; // SAFE: only these are read
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.sceneOpenDestination = 'current'; }, { from });
        await plugin.onExternalSettingsChange();
        expect(vault.read()).toMatchObject({ sceneOpenDestination: 'current', writingSessions: { active: { typedWords: 500 } } });
    });

    it('keeps the words of a session carried on at a computer whose clock is behind', async () => {
        const { vault, plugin } = await openVault();
        const paused = { id: 's', startedAt: '2026-12-21T09:00:00.000Z', lastResumedAt: '2026-12-21T09:00:00.000Z', lastActivityAt: '2026-12-21T09:10:00.000Z', pausedAt: '2026-12-21T09:10:00.000Z', idleAuto: false, typedWords: 5 };
        plugin.settings.writingSessions!.active = paused as never; // SAFE: only these are read
        await plugin.saveSettings();
        const { pausedAt: _pausedAt, ...rest } = paused;
        const resumed = { ...rest, lastResumedAt: '2026-12-21T09:08:30.000Z', lastActivityAt: '2026-12-21T09:09:00.000Z', typedWords: 12 };
        await vault.syncBrings(data => { data.writingSessions.active = resumed; });
        await plugin.onExternalSettingsChange();
        await look(plugin);
        expect(plugin.settings.writingSessions!.active).toMatchObject({ typedWords: 12 });
        expect(vault.read().writingSessions.active).toMatchObject({ typedWords: 12 });
        expect(vault.read().writingSessions.active.pausedAt).toBeUndefined();
    });

    it('never counts two saves with one number, though an earlier data.json is put back while Obsidian is closed', async () => {
        const { vault, plugin } = await openVault();
        const first = vault.files.get(DATA)!;
        for (const title of ['One', 'Two', 'Three']) {
            plugin.settings.books[0].title = title;
            await plugin.saveSettings();
        }
        const { here } = vault.read().savedBy;
        vault.files.set(DATA, first.replace('"here": 1', `"here": ${here - 1}`));
        const next = makePlugin(vault, { loadLocalStorage: plugin.app.loadLocalStorage, saveLocalStorage: plugin.app.saveLocalStorage });
        await next.loadSettings();
        const counted = [vault.read().savedBy.here];
        next.settings.books[0].title = 'Renamed';
        await next.saveSettings();
        counted.push(vault.read().savedBy.here);
        expect(counted).not.toContain(here);
    });

    it('looks again after a file could not be read', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from, date: Date.now() - 2_000 });
        vi.spyOn(vault.adapter, 'read').mockRejectedValueOnce(new Error('busy')); // SAFE: the test's own fake adapter
        await look(plugin);
        expect(vault.read().sceneOpenDestination).toBe('beside');
        await look(plugin);
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it.each([['a save the author asked for', 0], ['a change that six files in a row lacked', 6]])('keeps trying to save, with one Notice, until the disk takes it: %s', async (_what, files) => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        const failing = vi.fn(async () => { throw new Error('disk full'); });
        const { process } = vault.adapter; // SAFE: the test's own fake adapter
        plugin.settings.books[0].title = 'Renamed';
        if (files) {
            await plugin.saveSettings();
            for (let i = 0; i < files; i++) {
                await vault.syncBrings(data => { data.sceneOpenDestination = `${i}`; }, { from });
                await plugin.onExternalSettingsChange();
            }
        }
        Object.assign(vault.adapter, { process: failing }); // SAFE: the test's own fake adapter
        notices.length = 0;
        if (!files) await expect(plugin.saveSettings()).rejects.toThrow('disk full');
        for (let i = 0; i < 4; i++) await look(plugin);
        expect(failing.mock.calls.length).toBeGreaterThanOrEqual(4);
        expect(titles(vault.read())[0]).toBe('First');
        expect(notices).toEqual([t('ui.main.settingsSaveFailed', { reason: 'disk full' })]);
        Object.assign(vault.adapter, { process }); // SAFE: the test's own fake adapter
        await look(plugin);
        expect(titles(vault.read())[0]).toBe('Renamed');
    });

    it('finds a file Obsidian says nothing about, dated before this save and written after it', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from, date: Date.now() - 2_000 });
        expect(vault.read().sceneOpenDestination).toBe('beside');
        await look(plugin);
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
        // A file that has not changed since is not read again.
        await look(plugin);
        const read = vi.spyOn(vault.adapter, 'read'); // SAFE: the test's own fake adapter
        await look(plugin);
        expect(read).not.toHaveBeenCalled();
    });

    it('writes a saved change again when that file stops a restore', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        const copy = await plugin.backUpSettingsNow();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        vault.hooks.beforeWrite = path => {
            if (!path.endsWith('before restore.json')) return;
            vault.hooks.beforeWrite = () => {};
            void vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        };
        await expect(plugin.restoreSettingsSnapshot(copy)).rejects.toThrow(t('ui.main.settingsRestoreChanged'));
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it('still knows its own file, in an older format, after a restore that stopped', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        await vault.syncBrings(data => { data.backdropYamlTemplates = { base: 'Class: Backdrop\nSynopsis:', advanced: '' }; });
        await plugin.onExternalSettingsChange();
        // The file can't be read just as the restore checks it again, and is whole soon after.
        const whole = vault.files.get(DATA)!;
        const load = plugin.loadSettings.bind(plugin);
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
            await load(read);
            vault.files.set(DATA, whole.slice(0, 40));
        });
        await expect(plugin.restoreSettingsSnapshot(copy)).rejects.toThrow(t('ui.main.settingsRestoreChanged'));
        vault.files.set(DATA, whole);
        notices.length = 0;
        const copies = syncCopies(vault).length;
        const process = vi.spyOn(vault.adapter, 'process'); // SAFE: the test's own fake adapter
        await plugin.onExternalSettingsChange();
        expect(notices).toEqual([]);
        expect(syncCopies(vault)).toHaveLength(copies);
        expect(process).not.toHaveBeenCalled();
        expect(vault.files.get(DATA)).toBe(whole);
    });

    it('writes nothing when loading only tidied the other computer’s settings', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        from.books[0].title = 'First ';
        from.planetaryProfiles = [{ id: 'w1', label: 'W', looksLike: 'from a newer version', hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerWeek: 7, daysPerYear: 365 }];
        const process = vi.spyOn(vault.adapter, 'process'); // SAFE: the test's own fake adapter
        for (let i = 0; i < 4; i++) {
            await vault.syncBrings(data => { data.books[1].title = `Second ${i}`; }, { from, date: Date.now() + 60_000 * (i + 1) });
            await plugin.onExternalSettingsChange();
        }
        expect(process).not.toHaveBeenCalled();
        expect(vault.read().planetaryProfiles[0].looksLike).toBe('from a newer version');
        expect(titles(plugin.settings)[1]).toBe('Second 3');
    });

    it('takes in a file whose older format is changed as it loads', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        syncAsWriting(vault, path => path === DATA, data => { data.backdropYamlTemplates = { base: 'Class: Backdrop\nSynopsis:', advanced: '' }; });
        const process = vi.spyOn(vault.adapter, 'process'); // SAFE: the test's own fake adapter
        await plugin.saveSettings();
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(vault.read().backdropYamlTemplates.base).toContain('Context:');
        expect(process.mock.calls.filter(([path]) => path === DATA)).toHaveLength(2);
    });

    it('keeps a file Sync brings while a missing data.json is being made again', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        vault.files.delete(DATA);
        plugin.settings.sceneOpenDestination = 'current';
        vault.hooks.beforeWrite = path => {
            if (path !== DATA) return;
            vault.hooks.beforeWrite = () => {};
            void vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        };
        await plugin.saveSettings();
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it('the same setting changed on both: the arriving one loads, with a Notice and a copy of this computer’s', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.books[0].title = 'Named here';
        syncAsWriting(vault, path => path === DATA, data => { data.books[0].title = 'Named on the laptop'; });
        await plugin.saveSettings();

        expect(titles(vault.read())[0]).toBe('Named on the laptop');
        expect(titles(plugin.settings)[0]).toBe('Named on the laptop');
        expect(notices).toContain(t('ui.main.settingsChangedElsewhere'));
        expect(syncCopies(vault).map(copy => titles(copy)[0])).toEqual(['Named here']);
    });

    it('each computer gave a different book the same folder: the arriving book keeps it, with a Notice and a copy of this computer’s', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        plugin.settings.books[0].sourceFolder = 'Third';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].sourceFolder = 'Third'; }, { from });
        await plugin.onExternalSettingsChange();

        for (const settings of [vault.read(), plugin.settings]) expect(folders(settings)).toEqual(['Book', 'Third']);
        // A scene in that folder has one book again (Saga, the scene's book).
        expect(getBookIdForPath(plugin.settings.books, 'Third/1 Opening.md')).toBe('book-2');
        expect(notices).toEqual([t('ui.main.settingsChangedElsewhere')]);
        expect(syncCopies(vault).map(folders)).toEqual([['Third', 'Second']]);
    });

    it('each computer gave a different book the same folder, and their files crossed: one book has it on both after the next save', async () => {
        const sides = ['desktop', 'laptop'].map(name => {
            const vault = makeVault(twoBooks());
            return { vault, plugin: makePlugin(vault, {}, name) };
        });
        for (const { plugin } of sides) await plugin.loadSettings();
        for (const [i, { plugin }] of sides.entries()) {
            plugin.settings.books[i].sourceFolder = 'Third';
            await plugin.saveSettings();
        }
        const bring = async (from: number) => {
            sides[1 - from].vault.files.set(DATA, sides[from].vault.files.get(DATA)!);
            await sides[1 - from].plugin.onExternalSettingsChange();
        };
        const [desktop, laptop] = sides.map(({ vault }) => vault.files.get(DATA)!);
        sides[0].vault.files.set(DATA, laptop);
        sides[1].vault.files.set(DATA, desktop);
        for (const { plugin } of sides) await plugin.onExternalSettingsChange();
        // Each took the other's book for that folder, and put its own back.
        expect(sides.map(({ plugin }) => folders(plugin.settings))).toEqual([['Book', 'Third'], ['Third', 'Second']]);

        sides[0].plugin.settings.sceneOpenDestination = 'current';
        await sides[0].plugin.saveSettings();
        for (let turn = 0; turn < 4; turn++) await bring(turn % 2);
        for (const settings of sides.flatMap(({ vault, plugin }) => [vault.read(), plugin.settings])) expect(folders(settings)).toEqual(['Book', 'Third']);
    });

    it('on iPad, keeps the Mac’s AI choice that arrives while the iPad saves', async () => {
        Platform.isMobile = true;
        const { vault, plugin } = await openVault();
        plugin.settings.books[0].title = 'Renamed on the iPad';
        syncAsWriting(vault, path => path === DATA, data => { data.enableAiSceneAnalysis = false; });
        await plugin.saveSettings();

        expect(vault.read().enableAiSceneAnalysis).toBe(false);
        expect(titles(vault.read())[0]).toBe('Renamed on the iPad');
        expect(plugin.settings.enableAiSceneAnalysis).toBe(false);
    });

    it('on iPad, a merge never writes the iPad’s own AI off', async () => {
        Platform.isMobile = true;
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        syncAsWriting(vault, path => path === DATA, data => { data.books[1].title = 'Second, renamed on the Mac'; });
        await plugin.saveSettings();

        expect(vault.read()).toMatchObject({ enableAiSceneAnalysis: true, sceneOpenDestination: 'current' });
        expect(titles(vault.read())[1]).toBe('Second, renamed on the Mac');
        expect(plugin.settings.enableAiSceneAnalysis).toBe(false);
    });
});

describe('Sync brings another computer’s settings while a change here is not written yet', () => {
    it('keeps a change whose save was held while the file loads', async () => {
        const { vault, plugin } = await openVault();
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; });
        const arriving = plugin.onExternalSettingsChange();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        await arriving;

        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it('a setting changed again while the copy before sync is written is in a copy too', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.books[0].title = 'Named here';
        await vault.syncBrings(data => { data.books[0].title = 'Named on the laptop'; });
        vault.hooks.beforeWrite = path => {
            if (!path.endsWith('before sync.json')) return;
            vault.hooks.beforeWrite = () => {};
            plugin.settings.books[0].title = 'Named here again';
        };
        await plugin.onExternalSettingsChange();
        expect(titles(plugin.settings)[0]).toBe('Named on the laptop');
        expect(syncCopies(vault).map(copy => titles(copy)[0]).sort()).toEqual(['Named here', 'Named here again']);
    });

    it('a setting changed again while the file loads is in a copy too', async () => {
        const { vault, plugin } = await openVault();
        const load = plugin.loadSettings.bind(plugin);
        const live = plugin.settings;
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
            await load(read);
            live.books[0].title = 'Named here just now';
        });
        live.inquirySessionCache = { sessions: [] } as never; // SAFE: only its presence is read
        await vault.syncBrings(data => { data.books[0].title = 'Named on the laptop'; });
        await plugin.onExternalSettingsChange();
        expect(titles(plugin.settings)[0]).toBe('Named on the laptop');
        expect(syncCopies(vault).map(copy => titles(copy)[0])).toContain('Named here just now');
        // Inquiry sessions have their own file, so no settings copy holds them.
        expect(syncCopies(vault).some(copy => 'inquirySessionCache' in copy)).toBe(false);
    });

    it.each(['hydrateInquirySessionsFromVault', 'moveWaitingKeys'])('keeps a change made in Settings during %s when a second file is right behind', async step => {
        const { vault, plugin } = await openVault();
        const steps = plugin as unknown as Record<string, (...args: unknown[]) => Promise<void>>; // SAFE: private steps of the real plugin
        const real = steps[step].bind(plugin);
        let second: Promise<void> | undefined;
        vi.spyOn(steps, step).mockImplementationOnce(async (...args) => {
            await real(...args);
            // A control sets the plugin's settings, whichever object they are now.
            plugin.settings.sceneOpenDestination = 'current';
            void plugin.saveSettings();
            await vault.syncBrings(data => { data.books[0].title = 'First, renamed on the laptop'; });
            second = plugin.onExternalSettingsChange();
        });
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; });
        await plugin.onExternalSettingsChange();
        await second;
        await look(plugin);

        expect(plugin.settings.sceneOpenDestination).toBe('current');
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())).toEqual(['First, renamed on the laptop', 'Second, renamed on the laptop']);
    });

    it('keeps a change made while the arriving file is being loaded', async () => {
        const { vault, plugin } = await openVault();
        const load = plugin.loadSettings.bind(plugin);
        const live = plugin.settings;
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
            await load(read);
            // A panel that holds the settings object changes it now.
            live.sceneOpenDestination = 'current';
            void plugin.saveSettings();
        });
        await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; });
        await plugin.onExternalSettingsChange();

        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });
});

describe('an ordinary save', () => {
    it('counts itself in the file only when a setting changed', async () => {
        const { vault, plugin } = await openVault();
        const count = () => vault.read().savedBy?.here ?? 0;
        const before = count();
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        expect(count()).toBe(before + 1);
        const text = vault.files.get(DATA);
        await plugin.saveSettings();
        expect(vault.files.get(DATA)).toBe(text);
    });

    it('writes once and says nothing', async () => {
        const { vault, plugin } = await openVault();
        const process = vi.spyOn(vault.adapter, 'process'); // SAFE: the test's own fake adapter
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        expect(process.mock.calls.filter(([path]) => path === DATA)).toHaveLength(1);
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(notices).toEqual([]);
    });

    it('a file found on disk that will not load is said, and this save does not replace it', async () => {
        const { vault, plugin } = await openVault();
        plugin.settings.sceneOpenDestination = 'current';
        syncAsWriting(vault, path => path === DATA, data => { data.books = [null]; });
        await expect(plugin.saveSettings()).rejects.toThrow();
        expect(vault.read().books).toEqual([null]);
        expect(notices).toContain(t('ui.main.settingsChangedElsewhereFailed'));
        // The Notice says a change made here before reloading replaces them.
        await plugin.saveSettings();
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())).toEqual(['First', 'Second']);
    });
});

describe('two computers, with Sync bringing files late, out of step and unannounced', () => {
    /** The same numbers each time, so a failure can be run again. */
    const numbers = (seed: number) => () => {
        seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
        return seed / 4_294_967_296;
    };
    const RUNS = Number(process.env.SYNC_RUNS ?? 25);

    it('a setting changed on one only ends as that one left it, on both; one changed on both is never lost without a copy', async () => {
        for (let seed = 1; seed <= RUNS; seed++) {
            const next = numbers(seed);
            const pick = (count: number) => Math.floor(next() * count);
            const start = twoBooks();
            start.books.push({ id: 'shared', title: 'Shared', sourceFolder: 'Shared' });
            // In the file, so the two don't share the plugin's one default object.
            start.writingSessions = { records: [] };
            const sides = ['desktop', 'laptop'].map(name => {
                const vault = makeVault(start);
                return { name, vault, plugin: makePlugin(vault, {}, name), uploads: [] as string[], last: '' };
            });
            for (const side of sides) await side.plugin.loadSettings();
            // Each changes its own book's title, sets and clears its time zone, and adds books of its own.
            const mine = [
                { title: '', shared: '', zone: undefined as string | undefined, added: [] as string[], removed: [] as string[] },
                { title: '', shared: '', zone: undefined as string | undefined, added: [] as string[], removed: [] as string[] },
            ];
            let words = 0;
            const story: string[] = [];
            /** Each one's saves that renamed the shared book, the one that removed it, and what each knew of the other's saves. */
            const renames: Array<Array<{ save: number; knew: number; title: string; stood: boolean }>> = [[], []];
            const names: Array<Array<{ save: number; title: string }>> = [[], []];
            const noteName = (i: number) => {
                const { books, savedBy } = sides[i].plugin.settings;
                const title = books.find(book => book.id === 'shared')?.title;
                if (title && !removed) names[i].push({ save: savedBy?.[sides[i].name] ?? 0, title });
            };
            let removed: { by: number; knew: number; title: string } | null = null;
            const upload = (i: number) => {
                const text = sides[i].vault.files.get(DATA)!;
                if (text === sides[i].last) return;
                sides[i].last = text;
                sides[i].uploads.push(text);
            };
            const bring = async (from: number) => {
                const { uploads } = sides[from];
                if (!uploads.length) return;
                // Sync may skip versions, but never goes back.
                const text = uploads.splice(0, 1 + pick(uploads.length)).pop()!;
                const to = sides[1 - from];
                to.vault.files.set(DATA, text);
                to.last = text;
                story.push(`${to.name} gets ${JSON.stringify(JSON.parse(text).savedBy)}`);
                if (pick(3)) await to.plugin.onExternalSettingsChange();
                noteName(1 - from);
                upload(1 - from);
            };
            for (let step = 0; step < 30; step++) {
                const i = pick(2);
                const { plugin, name } = sides[i];
                const action = pick(14);
                let renamed = false;
                if (action < 3) {
                    mine[i].title = `${name} ${step}`;
                    plugin.settings.books.find(book => book.id === `book-${i + 1}`)!.title = mine[i].title;
                } else if (action === 3) {
                    // One of few names, so a name also comes back.
                    const shared = plugin.settings.books.find(book => book.id === 'shared');
                    if (!shared) continue;
                    mine[i].shared = ['Alpha', 'Beta', 'Gamma'].filter(title => title !== shared.title)[pick(2)];
                    shared.title = mine[i].shared;
                    renamed = true;
                } else if (action === 9 && step > 20 && !removed) {
                    const at = plugin.settings.books.findIndex(book => book.id === 'shared');
                    const [{ title }] = plugin.settings.books.splice(at, 1);
                    removed = { by: i, knew: plugin.settings.savedBy?.[sides[1 - i].name] ?? 0, title };
                    mine[i].shared = '';
                } else if (action === 4 && mine[i].added.length) {
                    const id = mine[i].added.shift()!;
                    mine[i].removed.push(id);
                    plugin.settings.books.splice(plugin.settings.books.findIndex(book => book.id === id), 1);
                } else if (action === 5) {
                    // The author writes on the desktop; the laptop only shows the session and notes the time.
                    const { active } = plugin.settings.writingSessions!;
                    const now = new Date(Date.UTC(2026, 11, 21, 9, step)).toISOString();
                    if (i === 0) plugin.settings.writingSessions!.active = { id: 's', startedAt: now, lastActivityAt: now, typedWords: ++words } as never; // SAFE: only these are read
                    else if (active) active.lastSeenAt = now;
                } else if (action === 8) {
                    const book = plugin.settings.books.find(({ id }) => id === `book-${i + 1}`)!;
                    mine[i].zone = mine[i].zone ? undefined : 'Europe/London';
                    if (mine[i].zone) book.homeTimeZone = mine[i].zone;
                    else delete book.homeTimeZone;
                } else if (action === 7) {
                    plugin.settings.books.unshift(plugin.settings.books.pop()!);
                } else if (action === 6) {
                    mine[i].added.push(`${name}-${step}`);
                    plugin.settings.books.push({ id: `${name}-${step}`, title: name, sourceFolder: name });
                } else {
                    await bring(i);
                    continue;
                }
                await plugin.saveSettings();
                noteName(i);
                const { savedBy, books } = sides[i].vault.read();
                if (renamed) renames[i].push({
                    save: savedBy[name], knew: savedBy[sides[1 - i].name] ?? 0, title: mine[i].shared,
                    // A file this save found may have brought another name, or none, which stands then.
                    stood: (books as Data[]).some(book => book.id === 'shared' && book.title === mine[i].shared),
                });
                story.push(`${name}${renamed ? ` names it ${mine[i].shared},` : ''}${removed?.by === i && action === 9 ? ' removes it,' : ''} saves ${JSON.stringify(sides[i].vault.read().savedBy)}`);
                if (pick(3)) upload(i);
            }
            const catchUp = async () => {
                for (let turn = 0; turn < 12; turn++) {
                    for (const i of [0, 1]) {
                        await sides[i].plugin.onExternalSettingsChange();
                        await look(sides[i].plugin);
                        upload(i);
                        while (sides[i].uploads.length) await bring(i);
                    }
                }
            };
            await catchUp();
            const told = `seed ${seed}: ${story.join('; ')}`;
            for (const { vault } of sides) {
                const { books } = vault.read() as { books: Array<{ id: string; title: string; homeTimeZone?: string }> };
                for (const i of [0, 1]) {
                    expect(books.find(book => book.id === `book-${i + 1}`)?.homeTimeZone, told).toBe(mine[i].zone);
                    if (mine[i].title) expect(books.find(book => book.id === `book-${i + 1}`)?.title, told).toBe(mine[i].title);
                    const ids = books.map(book => book.id);
                    expect(ids, told).toEqual(expect.arrayContaining(mine[i].added));
                    expect(ids.filter(id => mine[i].removed.includes(id)), told).toEqual([]);
                }
            }
            if (removed) {
                // It stays only if the other one renamed it by a save the remover didn't know.
                const { by, knew, title: removedAs } = removed;
                const unknown = renames[1 - by].filter(({ save }) => save > knew);
                const there = sides.map(({ vault }) => (vault.read().books as Data[]).some(book => book.id === 'shared'));
                // Or if both renamed it, neither knowing the other's: then nothing in a file tells a name taken in from one
                // typed since, so the book may stay or come back.
                const crossed = renames[0].some(a => renames[1].some(b => a.save > b.knew && b.save > a.knew));
                if (!unknown.length && !crossed) expect(there, told).toEqual([false, false]);
                // It must stay when the other one's last rename, unknown to the remover, gave it another name than the one it
                // was removed under, and no rename of the remover's own crossed that. Only where renames crossed can a name
                // the remover had seen before be one taken in, not typed.
                const last = unknown[unknown.length - 1];
                const seen = last && (last.title === removedAs || (crossed && names[by].some(({ title }) => title === last.title)));
                if (last?.stood && !seen && renames[by].every(({ save }) => save <= last.knew)) expect(there, told).toEqual([true, true]);
                if (there[0] !== there[1]) {
                    // Each took the other's side of it. The next save, of anything, brings them together.
                    const { plugin } = sides[pick(2)];
                    plugin.settings.sceneOpenDestination = 'current';
                    await plugin.saveSettings();
                    await catchUp();
                    const [one, other] = sides.map(({ vault }) => (vault.read().books as Data[]).some(book => book.id === 'shared'));
                    expect(one, told).toBe(other);
                }
            }
            const onlyOne = !removed && mine.filter(({ shared }) => shared).length === 1 ? mine[0].shared || mine[1].shared : null;
            sides.forEach(({ vault, name }, i) => {
                if (words) expect(vault.read().writingSessions.active?.typedWords, told).toBe(words);
                const shared = (data: Data) => (data.books as Array<{ id: string; title: string }>).find(book => book.id === 'shared')?.title;
                if (mine[i].shared) expect([vault.read(), ...syncCopies(vault)].map(shared), `${name}, ${told}`).toContain(mine[i].shared);
                if (onlyOne) expect(shared(vault.read()), told).toBe(onlyOne);
            });
            // Both know all that happened to this book, whatever crossed before: removed on one, it is gone on both.
            const remover = sides[pick(2)].plugin;
            remover.settings.books = remover.settings.books.filter(book => book.id !== 'shared');
            await remover.saveSettings();
            await catchUp();
            for (const { vault } of sides) expect((vault.read().books as Data[]).map(book => book.id), told).not.toContain('shared');
            // Each may hold the other's title for the book both renamed, and books added on both at one moment can be in
            // either order: the next save settles it.
            sides[0].plugin.settings.books.find(book => book.id === 'book-1')!.title = 'Settled';
            await sides[0].plugin.saveSettings();
            await catchUp();
            expect(sides[0].vault.read().books, told).toEqual(sides[1].vault.read().books);
        }
    }, 120_000);
});

describe('a save that changes nothing on disk', () => {
    it('fails, and is made once the disk takes it', async () => {
        const { vault, plugin } = await openVault();
        const before = vault.files.get(DATA)!;
        plugin.settings.sceneOpenDestination = 'current';
        vault.hooks.afterProcess = () => { vault.files.set(DATA, before); };
        await expect(plugin.saveSettings()).rejects.toThrow(t('ui.main.settingsWriteNotConfirmed'));
        expect(plugin.settings.sceneOpenDestination).toBe('current');
        expect(notices).toEqual([t('ui.main.settingsSaveFailed', { reason: t('ui.main.settingsWriteNotConfirmed') })]);
        vault.hooks.afterProcess = () => {};
        await look(plugin);
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(syncCopies(vault)).toEqual([]);
    });
});

describe('a save that is read back too early', () => {
    it.each([['old once', 1, true], ['old, then missing, then cut short', 3, true], ['old, then missing, and never written', 3, false], ['old until it fails', 3, true]])('is this computer’s own file, and the next change is kept: %s', async (what, times, taken) => {
        const { vault, plugin } = await openVault();
        const text = vault.files.get(DATA)!;
        const [before, looks] = [vault.read(), [] as number[]];
        vi.spyOn(plugin, 'loadData').mockImplementation(async () => {
            if (looks.push(1) > times) return vault.read();
            if (looks.length === 1 || !what.includes('missing')) return before;
            if (looks.length === 2) return null;
            throw new SyntaxError('cut short');
        });
        if (!taken) vault.hooks.afterProcess = () => { vault.files.set(DATA, text); };
        plugin.settings.books[0].title = 'Novel';
        const saved = plugin.saveSettings();
        void saved.catch(() => undefined).then(() => { vault.hooks.afterProcess = () => {}; });
        if (times === 3) await expect(saved).rejects.toThrow();
        else await saved;
        notices.length = 0;
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[0]).toBe('Novel');
        expect(notices).toEqual([]);
        expect(syncCopies(vault)).toEqual([]);
    });
});

describe('Restore settings while another computer’s file is there and Obsidian has said nothing', () => {
    it('keeps this computer’s last change in the copy from before the restore, and what the other computer wrote', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        const from = vault.read();
        plugin.settings.books[0].title = 'First, renamed here';
        await plugin.saveSettings();
        const session = { id: 's', startedAt: '2026-12-21T09:00:00.000Z', lastActivityAt: '2026-12-21T09:10:00.000Z', typedWords: 12 };
        await vault.syncBrings(data => {
            data.books[1].title = 'Second, renamed on the laptop';
            data.writingSessions = { ...data.writingSessions, active: session };
        }, { from });
        const { before } = await plugin.restoreSettingsSnapshot(copy);

        expect(titles(vault.read())).toEqual(['First', 'Second']);
        expect(titles(JSON.parse(vault.files.get(before)!))).toEqual(['First, renamed here', 'Second, renamed on the laptop']);
        expect(vault.read().writingSessions.active).toMatchObject({ typedWords: 12 });
        expect(savedOn(vault.files.get(DATA)!).laptop).toBe(1);
    });

    it('keeps a change in that copy that waits in memory after many files in a row', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        const from = vault.read();
        plugin.settings.books[0].title = 'First, renamed here';
        await plugin.saveSettings();
        // Each file lacks the change here, so each is answered with a save, until the plugin waits for its next look.
        for (let i = 0; i < 8; i++) {
            await vault.syncBrings(data => { data.books[1].title = `Second ${i}`; }, { from });
            await plugin.onExternalSettingsChange();
        }
        expect(titles(vault.read())[0]).toBe('First');
        const { before } = await plugin.restoreSettingsSnapshot(copy);
        expect(titles(JSON.parse(vault.files.get(before)!))).toEqual(['First, renamed here', 'Second 7']);
        expect(titles(vault.read())).toEqual(['First', 'Second']);
    });

    it('keeps a change in that copy that could not be saved', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        const process = vi.spyOn(vault.adapter, 'process').mockRejectedValue(new Error('locked')); // SAFE: the test's own fake adapter
        plugin.settings.books[0].title = 'First, renamed here';
        await expect(plugin.saveSettings()).rejects.toThrow('locked');
        const { before, saved } = await plugin.restoreSettingsSnapshot(copy);
        expect(saved).toBe(false);
        expect(titles(JSON.parse(vault.files.get(before)!))[0]).toBe('First, renamed here');
        process.mockRestore();
        await plugin.saveSettings();
        expect(titles(vault.read())[0]).toBe('First');
    });

    it('keeps a change in that copy that is made while the copy is written', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        vault.hooks.beforeWrite = path => {
            if (!path.endsWith('before restore.json')) return;
            vault.hooks.beforeWrite = () => {};
            plugin.settings.books[0].title = 'First, renamed here';
            void plugin.saveSettings();
        };
        const { before } = await plugin.restoreSettingsSnapshot(copy);
        expect(titles(JSON.parse(vault.files.get(before)!))[0]).toBe('First, renamed here');
        expect(titles(vault.read())[0]).toBe('First');
    });

    it('saves a change made meanwhile when the file cannot be read and the restore stops', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        vault.hooks.beforeWrite = path => {
            if (!path.endsWith('before restore.json')) return;
            vault.hooks.beforeWrite = () => {};
            plugin.settings.books[0].title = 'First, renamed here';
            void plugin.saveSettings();
            const read = plugin.readPersistedSettings.bind(plugin);
            vi.spyOn(plugin, 'readPersistedSettings').mockImplementationOnce(async () => ({ kind: 'unreadable', error: new Error('busy') })).mockImplementation(read);
        };
        await expect(plugin.restoreSettingsSnapshot(copy)).rejects.toThrow(t('ui.main.settingsRestoreChanged'));
        expect(titles(plugin.settings)[0]).toBe('First, renamed here');
        expect(titles(vault.read())[0]).toBe('First, renamed here');
    });

    it('puts a change back that was not saved yet when another file stops the restore', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        const load = plugin.loadSettings.bind(plugin);
        plugin.settings.books[0].title = 'First, renamed here';
        vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
            await load(read);
            await vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; });
        });
        await expect(plugin.restoreSettingsSnapshot(copy)).rejects.toThrow(t('ui.main.settingsRestoreChanged'));
        expect(titles(plugin.settings)).toEqual(['First, renamed here', 'Second, renamed on the laptop']);
        expect(titles(vault.read())).toEqual(['First, renamed here', 'Second, renamed on the laptop']);
    });
});

describe('a data.json that stays damaged', () => {
    it('is written over with the settings in memory, which are whole', async () => {
        const { vault, plugin } = await openVault();
        vault.files.set(DATA, '{"books": [');
        plugin.settings.sceneOpenDestination = 'current';
        const waits = vi.spyOn(window, 'setTimeout');
        await plugin.saveSettings();
        const waited = waits.mock.calls.reduce((sum, [, ms]) => sum + (ms ?? 0), 0);
        waits.mockRestore();
        expect(waited).toBe(2000);
        expect(vault.read()).toMatchObject({ sceneOpenDestination: 'current' });
        expect(titles(vault.read())).toEqual(['First', 'Second']);
        expect(notices).toEqual([]);
        expect([...vault.files.keys()].filter(path => path.includes('damaged'))).toEqual([]);
    });

    it.each([['with a change of its own', true], ['with nothing changed here', false]])('loses nothing of the other computer’s, which writes its change again: written over %s', async (_what, changed) => {
        const { vault, plugin: laptop } = await openVault();
        const desktop = makePlugin(vault, {}, 'desktop');
        await desktop.loadSettings();
        // Both have held the same file, as each writes it.
        await desktop.saveSettings();
        await laptop.onExternalSettingsChange();
        laptop.settings.books[1].title = 'Second, renamed on the laptop';
        await laptop.saveSettings();
        // Sync brings the desktop only the start of that file.
        const whole = vault.files.get(DATA)!;
        vault.files.set(DATA, whole.slice(0, 40));
        if (changed) desktop.settings.sceneOpenDestination = 'current';
        await desktop.saveSettings();
        expect(titles(vault.read())[1]).toBe('Second');
        await laptop.onExternalSettingsChange();
        expect(vault.read().sceneOpenDestination).toBe(changed ? 'current' : 'beside');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it('is given time: Sync may still be writing it', async () => {
        const { vault, plugin } = await openVault();
        const from = vault.read();
        const cutShort = '{"books": [';
        vault.files.set(DATA, cutShort);
        plugin.settings.sceneOpenDestination = 'current';
        // Sync writes the rest once this save has looked at the file three times.
        const seen: string[] = [];
        vault.hooks.afterProcess = () => {
            seen.push(vault.files.get(DATA)!);
            if (seen.length === 3) void vault.syncBrings(data => { data.books[1].title = 'Second, renamed on the laptop'; }, { from });
        };
        await plugin.saveSettings();
        expect(seen.slice(0, 3)).toEqual([cutShort, cutShort, cutShort]);
        expect(vault.read().sceneOpenDestination).toBe('current');
        expect(titles(vault.read())[1]).toBe('Second, renamed on the laptop');
    });

    it.each([['removed', null], ['cut short', '{"books": [']])('a file %s just after the write is not a finished save', async (_what, text) => {
        const { vault, plugin } = await openVault();
        vi.spyOn(plugin, 'loadData').mockImplementation(async () => vault.files.has(DATA) ? vault.read() : null);
        vault.hooks.afterProcess = () => { void vault.inTurn(() => { if (text === null) vault.files.delete(DATA); else vault.files.set(DATA, text); }); };
        plugin.settings.sceneOpenDestination = 'current';
        await expect(plugin.saveSettings()).rejects.toThrow(t('ui.main.settingsWriteNotConfirmed'));
        vault.hooks.afterProcess = () => {};
        // The change is still here for the next save.
        vault.files.delete(DATA);
        await plugin.saveSettings();
        expect(vault.read().sceneOpenDestination).toBe('current');
    });
});

describe('an old field that moves to secret storage', () => {
    const FIELD = 'openaiApiKey';
    const withField = () => ({ ...twoBooks(), [FIELD]: 'old-value' });
    /** Secret storage that keeps, drops or refuses what it is given. */
    function storage(kind: 'keeps' | 'drops' | 'refuses', saved: Record<string, string> = {}) {
        return {
            getSecret: (id: string) => saved[id] ?? null,
            setSecret: (id: string, value: string) => {
                if (kind === 'refuses') throw new Error('refused');
                if (kind === 'keeps') saved[id] = value;
            },
            listSecrets: () => Object.keys(saved),
        };
    }

    it.each([['is missing', undefined], ['refuses it', storage('refuses')], ['does not keep it', storage('drops')]])(
        'stays in data.json through a save when secret storage %s',
        async (_what, secretStorage) => {
            const { vault, plugin } = await openVault(withField(), { secretStorage });
            plugin.settings.sceneOpenDestination = 'current';
            await plugin.saveSettings();
            expect(vault.read()).toMatchObject({ [FIELD]: 'old-value', sceneOpenDestination: 'current' });
            // No copy in the vault ever holds it.
            const copies = [...vault.files].filter(([path]) => path.startsWith(SETTINGS_SNAPSHOT_FOLDER));
            expect(copies).toHaveLength(2);
            for (const [, text] of copies) expect(text).not.toContain('old-value');
        }
    );

    it('leaves data.json once secret storage has it', async () => {
        const saved: Record<string, string> = {};
        const { vault } = await openVault(withField(), { secretStorage: storage('keeps', saved) });
        expect(Object.values(saved)).toEqual(['old-value']);
        expect(vault.read()).not.toHaveProperty(FIELD);
    });

    it('moves on a later launch, when secret storage works again', async () => {
        const { vault } = await openVault(withField());
        const saved: Record<string, string> = {};
        const next = makePlugin(vault, { secretStorage: storage('keeps', saved) });
        await next.loadSettings();
        expect(Object.values(saved)).toEqual(['old-value']);
        expect(vault.read()).not.toHaveProperty(FIELD);
    });

    it('never replaces a newer one already in secret storage', async () => {
        const saved: Record<string, string> = {};
        await openVault(withField(), { secretStorage: storage('keeps', saved) });
        const [id] = Object.keys(saved);
        saved[id] = 'newer-value';
        const { vault } = await openVault(withField(), { secretStorage: storage('keeps', saved) });
        expect(saved[id]).toBe('newer-value');
        expect(vault.read()).not.toHaveProperty(FIELD);
    });

    it('stays, and replaces nothing, while secret storage can not be read', async () => {
        const saved: Record<string, string> = {};
        const working = storage('keeps', saved);
        await openVault(withField(), { secretStorage: working });
        const [id] = Object.keys(saved);
        saved[id] = 'newer-value';
        const { vault } = await openVault(withField(), {
            secretStorage: { ...working, getSecret: () => { throw new Error('locked'); } },
        });
        expect(saved[id]).toBe('newer-value');
        expect(vault.read()[FIELD]).toBe('old-value');
    });

    it('stays for the Mac when the iPad opens the vault first', async () => {
        Platform.isMobile = true;
        const saved: Record<string, string> = {};
        const { vault, plugin } = await openVault(withField(), { secretStorage: storage('keeps', saved) });
        await plugin.saveSettings();
        expect(saved).toEqual({});
        expect(vault.read()[FIELD]).toBe('old-value');
    });

    describe.each([['a Mac', false], ['an iPad', true]])('for a Local server, on %s', (_device, iPad) => {
        const [ITS_OWN, ANOTHER] = ['http://localhost:1111', 'http://localhost:2222'];
        /** A key that waits here for ITS_OWN, as an older version left it, and an earlier file and copy that name `earlier`. */
        async function waiting(earlier: string, oneLaunch = false) {
            const saved: Record<string, string> = {};
            const { vault, plugin: before } = await openVault();
            before.settings.aiSettings!.localLlm.baseUrl = earlier;
            await before.saveSettings();
            const copy = await before.backUpSettingsNow();
            // Opened once more, so that no older format is left for the next launch to tidy and save.
            await makePlugin(vault).loadSettings();
            const file = vault.files.get(DATA)!;
            Platform.isMobile = iPad;
            const plugin = makePlugin(vault);
            if (oneLaunch) await plugin.loadSettings();
            await vault.syncBrings(data => {
                data.aiSettings.localLlm.baseUrl = ITS_OWN;
                data.localApiKey = 'old-value';
                data.sceneOpenDestination = 'current';
            });
            if (oneLaunch) await plugin.onExternalSettingsChange();
            else await plugin.loadSettings();
            expect(vault.read()).toMatchObject({ localApiKey: 'old-value' });
            // Nothing is saved for an arriving file, or at launch on the iPad, so the file doesn't say yet for which server the key is.
            if (iPad || oneLaunch) expect(vault.read()).not.toHaveProperty('localApiKeyServer');
            notices.length = 0;
            return { vault, plugin, saved, file, copy };
        }
        /** Secret storage works at the next launch, on a Mac. */
        async function relaunch(vault: ReturnType<typeof makeVault>, saved: Record<string, string>) {
            Platform.isMobile = false;
            await makePlugin(vault, { secretStorage: storage('keeps', saved) }).loadSettings();
            expect(vault.read()).not.toHaveProperty('localApiKey');
            expect(vault.read()).not.toHaveProperty('localApiKeyServer');
            return Object.values(saved);
        }

        describe.each([
            ['Restore settings', false, (async ({ plugin, copy }) => { await plugin.restoreSettingsSnapshot(copy); })],
            ['an earlier data.json put back', true, (async ({ plugin, vault, file }) => {
                const { settingsFileHistory } = plugin as unknown as { settingsFileHistory: SettingsFileHistory }; // SAFE: only to see that this is the way through it
                expect(settingsFileHistory.held(JSON.stringify(JSON.parse(file)))).toBe(true);
                vault.files.set(DATA, file);
                await plugin.onExternalSettingsChange();
            })],
        ] as Array<[string, boolean, (setup: Awaited<ReturnType<typeof waiting>>) => Promise<void>]>)('through %s', (_way, oneLaunch, bringBack) => {
            it.each([['goes with its own server', ITS_OWN, ['old-value']], ['never goes to another server', ANOTHER, []]])('%s', async (_what, earlier, stored) => {
                const setup = await waiting(earlier, oneLaunch);
                await bringBack(setup);
                expect(setup.vault.read()).toMatchObject({ sceneOpenDestination: 'beside', aiSettings: { localLlm: { baseUrl: oneLaunch ? earlier : ITS_OWN } } });
                // Only replacing data.json changes the connection. A portable restore keeps the live server.
                expect(await relaunch(setup.vault, setup.saved)).toEqual(oneLaunch ? stored : ['old-value']);
            });
        });

        it('stays when a restore to another server is stopped by an arriving file', async () => {
            const { vault, plugin, saved, copy } = await waiting(ANOTHER);
            const load = plugin.loadSettings.bind(plugin);
            vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
                // Secret storage works just then. The restore can still be stopped, so the key is neither moved nor cleared.
                Object.assign(plugin.app, { secretStorage: storage('keeps', saved) });
                await load(read);
                expect(plugin.settings).toMatchObject({ localApiKey: 'old-value' });
                vault.files.set(DATA, JSON.stringify({ ...vault.read(), activeBookId: 'book-2' }));
            });
            await expect(plugin.restoreSettingsSnapshot(copy)).rejects.toThrow('changed');
            expect(await relaunch(vault, saved)).toEqual(['old-value']);
        });

        it.each([true, false])('keeps the live server and never moves the wrong key on restore (interrupted: %s)', async stopped => {
            const { vault, plugin, saved, copy } = await waiting(ITS_OWN);
            plugin.settings.aiSettings!.localLlm.baseUrl = ANOTHER;
            await plugin.saveSettings();
            const load = plugin.loadSettings.bind(plugin);
            vi.spyOn(plugin, 'loadSettings').mockImplementationOnce(async read => {
                Object.assign(plugin.app, { secretStorage: storage('keeps', saved) });
                await load(read);
                if (stopped) vault.files.set(DATA, JSON.stringify({ ...vault.read(), activeBookId: 'book-2' }));
            });
            const restore = plugin.restoreSettingsSnapshot(copy);
            if (stopped) await expect(restore).rejects.toThrow('changed');
            else await restore;
            expect(plugin.settings.aiSettings!.localLlm.baseUrl).toBe(ANOTHER);
            // Nothing is stored for a server that is not the one in use.
            expect(Object.values(saved)).toEqual([]);
            expect(await relaunch(vault, saved)).toEqual([]);
        });

        it.each([['', false], [', and a file arrives before that is saved', true]])('never goes to another server that is chosen here while it waits%s', async (_when, arrives) => {
            const { vault, plugin, saved } = await waiting(ANOTHER);
            plugin.settings.aiSettings!.localLlm.baseUrl = ANOTHER;
            if (arrives) await vault.syncBrings(data => { data.books[1].title = 'Renamed on the laptop'; });
            await plugin.saveSettings();
            expect(vault.read()).toMatchObject({ localApiKey: 'old-value', aiSettings: { localLlm: { baseUrl: ANOTHER } } });
            if (arrives) expect(titles(vault.read())[1]).toBe('Renamed on the laptop');
            expect(await relaunch(vault, saved)).toEqual([]);
        });

        it.each([['comes with it when that file replaces this one', true, ITS_OWN, ['old-value']], ['stays behind when this server stays', false, ANOTHER, []]])('in an old-format file with its server, %s', async (_what, known, server, stored) => {
            const saved: Record<string, string> = {};
            const { vault, plugin } = await openVault();
            plugin.settings.aiSettings!.localLlm.baseUrl = ANOTHER;
            await plugin.saveSettings();
            Object.assign(plugin.app, { secretStorage: storage('keeps', saved) });
            vault.files.set(DATA, JSON.stringify({ ...twoBooks(), ...(known ? { savedBy: vault.read().savedBy } : {}), localBaseUrl: ITS_OWN, localApiKey: 'old-value' }));
            await plugin.onExternalSettingsChange();
            expect(plugin.settings.aiSettings!.localLlm.baseUrl).toBe(server);
            expect(await relaunch(vault, saved)).toEqual(stored);
        });
    });

    it('does not migrate deleted Inquiry sessions back from memory during restore', async () => {
        const { vault, plugin } = await openVault();
        const copy = await plugin.backUpSettingsNow();
        Object.assign(plugin.settings, { inquirySessionCache: { sessions: [{ key: 'deleted' }], max: 10 } });
        await plugin.restoreSettingsSnapshot(copy);
        expect(plugin.settings.inquirySessionCache?.sessions).toEqual([]);
        expect([...vault.files.keys()].some(path => path.endsWith('/sessions.json'))).toBe(false);
    });

    it('stays through Restore settings', async () => {
        const { vault, plugin } = await openVault(withField());
        const copy = await plugin.backUpSettingsNow();
        await plugin.restoreSettingsSnapshot(copy);
        expect(vault.read()[FIELD]).toBe('old-value');
    });
});

describe('each book’s own acts, with a laptop on an older version', () => {
    const acts = (settings: Data) => (settings.books as Array<{ id: string }>).map(({ id }) => bookSetup(settings, id).actCount);
    /** A vault updated here, with book 1 at 7 acts and book 2 at the shared 3. */
    async function openUpdated() {
        const { vault, plugin } = await openVault({ ...twoBooks(), actCount: 3 });
        changeBookSetup(plugin.settings, 'book-1', { actCount: 7 });
        await plugin.saveSettings();
        return { vault, plugin };
    }

    it('keeps a choice made here after the laptop’s change came in, when the laptop then updates and saves', async () => {
        const { vault, plugin } = await openVault({ ...twoBooks(), actCount: 3 });
        plugin.settings.sceneOpenDestination = 'current';
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.actCount = 5; });
        const onLaptop = vault.read();
        await plugin.onExternalSettingsChange();
        expect(acts(plugin.settings)).toEqual([5, 5]);
        // Back to what the file still says the book had.
        changeBookSetup(plugin.settings, 'book-1', { actCount: 3 });
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books[1].title = 'Renamed'; }, { from: withBookSetups(onLaptop) });
        await plugin.onExternalSettingsChange();

        expect(acts(plugin.settings)).toEqual([3, 5]);
        expect(acts(vault.read())).toEqual([3, 5]);
        expect(titles(vault.read())[1]).toBe('Renamed');
    });

    it('keeps a choice made here before it is saved, when another file arrives', async () => {
        const { vault, plugin } = await openUpdated();
        await vault.syncBrings(data => { data.actCount = 5; });
        await plugin.onExternalSettingsChange();
        changeBookSetup(plugin.settings, 'book-2', { actCount: 3 });
        await vault.syncBrings(data => { data.books[0].title = 'Renamed'; });
        await plugin.onExternalSettingsChange();
        expect(acts(plugin.settings)).toEqual([7, 3]);
    });

    it('shows a book added on the laptop with the acts it had there, now and after a restart', async () => {
        const { vault, plugin } = await openUpdated();
        await vault.syncBrings(data => { data.actCount = 5; data.books.push({ id: 'book-3', title: 'Third', sourceFolder: 'Third' }); });
        await plugin.onExternalSettingsChange();
        expect(acts(plugin.settings)).toEqual([7, 5, 5]);

        const restarted = makePlugin(vault);
        await restarted.loadSettings();
        expect(acts(restarted.settings)).toEqual([7, 5, 5]);
    });

    it('starts a book added while a file arrives from the book that was open', async () => {
        const { vault, plugin } = await openUpdated();
        await vault.syncBrings(data => { data.books[1].title = 'Renamed'; });
        const taken = plugin.onExternalSettingsChange();
        plugin.settings.books.push({ id: 'book-3', title: 'Third', sourceFolder: 'Third' });
        plugin.settings.activeBookId = 'book-3';
        const saved = plugin.saveSettings();
        await taken;
        await saved;
        expect(acts(plugin.settings)).toEqual([7, 3, 7]);
        expect(titles(vault.read())).toEqual(['First', 'Renamed', 'Third']);
    });

    it('does not write the file only to give each book its own', async () => {
        const { vault } = await openUpdated();
        await makePlugin(vault).loadSettings(); // The one-time changes of a second launch.
        const { bookSetups: _own, ...before } = vault.read();
        vault.files.set(DATA, JSON.stringify({ ...before, actCount: 5 }, null, 2));
        const file = vault.files.get(DATA);
        const plugin = makePlugin(vault);
        await plugin.loadSettings();
        expect(acts(plugin.settings)).toEqual([5, 5]);
        expect(vault.files.get(DATA)).toBe(file);
    });

    it('starts the next book from the last one, after both computers have no book and Obsidian restarts', async () => {
        const { vault, plugin } = await openUpdated();
        plugin.settings.books = plugin.settings.books.slice(0, 1);
        await plugin.saveSettings();
        plugin.settings.books = [];
        plugin.settings.activeBookId = undefined;
        await plugin.saveSettings();
        // The laptop is updated too, and changes something else.
        await vault.syncBrings(data => { data.sceneOpenDestination = 'current'; });
        await plugin.onExternalSettingsChange();

        const restarted = makePlugin(vault);
        await restarted.loadSettings();
        expect(restarted.settings.actCount).toBe(3);
        restarted.settings.books = [{ id: 'book-3', title: 'Third', sourceFolder: 'Third' }];
        restarted.settings.activeBookId = 'book-3';
        await restarted.saveSettings();
        expect(acts(vault.read())).toEqual([7]);
    });

    /** A vault updated here whose only book had 7 acts, and has none now. */
    async function openEmptied() {
        const { vault, plugin } = await openUpdated();
        plugin.settings.books = plugin.settings.books.slice(0, 1);
        await plugin.saveSettings();
        plugin.settings.books = [];
        plugin.settings.activeBookId = undefined;
        await plugin.saveSettings();
        return { vault, plugin };
    }
    const third = { id: 'book-3', title: 'Third', sourceFolder: 'Third' };

    it('gives the next book the acts typed here while there was none, also when the laptop adds it at the same time', async () => {
        const { vault, plugin } = await openEmptied();
        const both = vault.read();
        changeBookSetup(plugin.settings, undefined, { actCount: 5 });
        await plugin.saveSettings();
        await vault.syncBrings(data => { data.books = [third]; }, { from: both });
        await plugin.onExternalSettingsChange();
        expect(acts(plugin.settings)).toEqual([5]);
        expect(acts(vault.read())).toEqual([5]);
    });

    it('gives the next book the acts typed on the laptop, also when it is added here at the same time', async () => {
        const { vault, plugin } = await openEmptied();
        const both = vault.read();
        plugin.settings.books = [{ ...third }];
        plugin.settings.activeBookId = 'book-3';
        await plugin.saveSettings();
        expect(acts(plugin.settings)).toEqual([7]);
        await vault.syncBrings(data => { data.actCount = 5; }, { from: both });
        await plugin.onExternalSettingsChange();
        expect(acts(plugin.settings)).toEqual([5]);
    });

    it('starts the next book from the one the laptop removed last, not from one removed before it', async () => {
        // The shared acts are 5, and the book with 7 went first.
        const { vault, plugin } = await openVault({ ...twoBooks(), actCount: 5 });
        changeBookSetup(plugin.settings, 'book-2', { actCount: 7 });
        await plugin.saveSettings();
        plugin.settings.books = plugin.settings.books.slice(0, 1);
        plugin.settings.activeBookId = 'book-1';
        await plugin.saveSettings();
        // Obsidian is closed here meanwhile.
        vault.files.set(DATA, JSON.stringify({ ...vault.read(), books: [], sourcePath: '' }, null, 2));
        const restarted = makePlugin(vault);
        await restarted.loadSettings();
        restarted.settings.books = [{ ...third }];
        restarted.settings.activeBookId = 'book-3';
        await restarted.saveSettings();
        expect(acts(vault.read())).toEqual([5]);
    });
});
