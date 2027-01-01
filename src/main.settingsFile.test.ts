/*
 * The 2026-11-26 incident, replayed through the real loadSettings: a vault that
 * has used Radial Timeline (its `Radial Timeline/` folder came down through
 * Obsidian Sync) loads the plugin before its data.json arrives. The plugin used
 * to seed defaults and write them at once; when Sync delivered the real file
 * it was older than the local one and lost. Now nothing is written until the
 * file arrives or the author chooses new settings.
 * (Command Center/Agent Runs/2026-11-30 Lost Community connection on a new Mac.md)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'obsidian';

const notices: Array<{ message: unknown; timeout?: number; hidden: boolean }> = [];

vi.mock('../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    class Notice {
        hidden = false;
        constructor(public message: unknown, public timeout?: number) { notices.push(this); }
        hide(): void { this.hidden = true; }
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

type Link = { text: string; click: () => void };
const links: Link[] = [];
function fakeFragment() {
    const texts: string[] = [];
    return {
        texts,
        createDiv: ({ text }: { text: string }) => { texts.push(text); },
        createSpan: ({ text }: { text: string }) => { texts.push(text); },
        createEl: (_tag: string, { text }: { text: string }) => {
            const link: Link = { text, click: () => undefined };
            links.push(link);
            return { onClickEvent: (handler: (event: { preventDefault: () => void }) => void) => { link.click = () => handler({ preventDefault: () => undefined }); } };
        },
    };
}

const addIds = vi.hoisted(() => vi.fn(async () => 0));
vi.mock('./migrations/sceneIds', () => ({ migrateSceneFrontmatterIds: addIds }));

import RadialTimelinePlugin from './main';
import { t } from './i18n';
import { SETTINGS_SNAPSHOT_FOLDER } from './settings/settingsSnapshots';

const DATA = '.obsidian/plugins/radial-timeline/data.json';
/** Writes to data.json itself: the copy kept before another computer's settings load is checked in its own test. */
const saves = (writes: string[]) => writes.filter(path => !path.startsWith(`${SETTINGS_SNAPSHOT_FOLDER}/`));

function makePlugin(files: Map<string, string>, folders: Set<string>, { realSave = false } = {}) {
    const writes: string[] = [];
    const adapter = {
        exists: async (path: string) => files.has(path) || folders.has(path),
        read: async (path: string) => {
            const body = files.get(path);
            if (body === undefined) throw new Error(`no file ${path}`);
            return body;
        },
        write: async (path: string, body: string) => { writes.push(path); files.set(path, body); },
        // Obsidian writes nothing when the text comes back unchanged.
        process: async (path: string, change: (body: string) => string) => {
            const before = files.get(path)!;
            const next = change(before);
            if (next !== before) { writes.push(path); files.set(path, next); }
            return next;
        },
        append: async (path: string, body: string) => { files.set(path, (files.get(path) ?? '') + body); },
        stat: async () => ({ mtime: Date.now() + 60_000 }),
        list: async () => ({ files: [], folders: [] }),
        mkdir: async () => undefined,
    };
    const plugin = new RadialTimelinePlugin(undefined as never, undefined as never);
    Object.assign(plugin, {
        app: {
            loadLocalStorage: () => 'here',
            saveLocalStorage: () => undefined,
            vault: {
                adapter,
                create: adapter.write,
                configDir: '.obsidian',
                getMarkdownFiles: () => [],
                getFiles: () => [],
                getAbstractFileByPath: () => null,
                getRoot: () => ({ children: [] }),
                // As in onload: the file list is not ready yet, so only the adapter sees folders.
                getFolderByPath: () => null,
                on: () => ({}),
            },
            metadataCache: { getFileCache: () => null, on: () => ({}) },
            workspace: { getLeavesOfType: () => [], on: () => ({}) },
        },
        manifest: { id: 'radial-timeline', dir: '.obsidian/plugins/radial-timeline', version: '8.5.0' },
    });
    // Views and colours are not built in these tests; their redraws only need to be asked for.
    Object.assign(plugin, { themeService: {} }); // As after onload; the redraws below do nothing.
    const settings = vi.fn();
    Object.assign(plugin, { settingsTab: { redrawIfOpen: settings } });
    const redraws = {
        settings,
        timeline: vi.spyOn(plugin, 'refreshTimelineIfNeeded').mockImplementation(() => undefined),
        colours: vi.spyOn(plugin, 'setCSSColorVariables').mockImplementation(() => undefined),
    };
    if (realSave) {
        // Obsidian's saveData writes data.json as the plugin's own (pretty-printed) file.
        vi.spyOn(plugin, 'saveData').mockImplementation(async (data: unknown) => {
            writes.push(DATA);
            files.set(DATA, JSON.stringify(data, null, 2));
        });
        vi.spyOn(plugin, 'loadData').mockImplementation(async () => JSON.parse(files.get(DATA)!));
        return { plugin, writes, redraws };
    }
    // The save path under test is saveSettings' hold; what a real save writes is not.
    vi.spyOn(plugin as unknown as { performSave: () => Promise<void> }, 'performSave') // SAFE: spying on a private method to count real writes
        .mockImplementation(async () => { writes.push(DATA); });
    return { plugin, writes, redraws };
}

/** A data.json as a computer that has used Radial Timeline writes it. */
function settingsFile(bookTitle: string): string {
    return JSON.stringify({ books: [{ id: 'book-1', title: bookTitle, sourceFolder: 'Book' }], activeBookId: 'book-1', sourcePath: 'Book' }, null, 2);
}

beforeEach(() => {
    notices.length = 0;
    links.length = 0;
    // window is globalThis in tests (tests/setup/window-shim.ts).
    vi.stubGlobal('createFragment', fakeFragment);
    // The build defines this; the real save path reads it.
    vi.stubGlobal('__RT_DEV__', false);
});

describe('scenes without an ID, as the plugin starts', () => {
    afterEach(() => { Platform.isMobile = false; });
    // This device's name in the harness is "here".
    const start = async (mobile: boolean, files: Map<string, string>, folders: string[] = []) => {
        Platform.isMobile = mobile;
        addIds.mockClear();
        const { plugin } = makePlugin(files, new Set(folders));
        await plugin.loadSettings();
        await (plugin as unknown as { addMissingSceneIds(): Promise<void> }).addMissingSceneIds(); // SAFE: the private step onload runs once the vault is ready
        return addIds.mock.calls.length;
    };
    const savedBy = (devices: Record<string, number>) => new Map([[DATA, JSON.stringify({ ...JSON.parse(settingsFile('Book')), savedBy: devices })]]);

    it('get none from a tablet when another device also saves this vault', async () => {
        expect(await start(true, savedBy({ here: 3, mac: 12 }))).toBe(0);
        expect(await start(true, savedBy({ mac: 12 }))).toBe(0);
    });

    it('get theirs from a tablet that is the only device', async () => {
        expect(await start(true, savedBy({ here: 3 }))).toBe(1);
        expect(await start(true, new Map())).toBe(1);
    });

    it('get none from a tablet whose settings have not arrived or cannot be read', async () => {
        expect(await start(true, new Map(), ['Radial Timeline'])).toBe(0);
        expect(await start(true, new Map([[DATA, '{']]))).toBe(0);
    });

    it('get theirs from a computer, whoever else uses the vault', async () => {
        expect(await start(false, savedBy({ here: 3, ipad: 12 }))).toBe(1);
    });
});

describe('a missing data.json in a vault that has used Radial Timeline', () => {
    it('loads defaults, writes nothing, and says why', async () => {
        const { plugin, writes } = makePlugin(new Map(), new Set(['Radial Timeline']));
        await plugin.loadSettings();

        expect(writes).toEqual([]);
        expect(plugin.isSettingsPersistenceBlocked()).toBe(true);
        // Later saves anywhere in the plugin are held too, without a second Notice.
        await plugin.saveSettings();
        expect(writes).toEqual([]);
        expect(notices).toHaveLength(1);
        expect(notices[0].timeout).toBe(0);
        expect(links.map(link => link.text)).toEqual([t('ui.main.settingsMissingStartNew')]);
    });

    it('Start with new settings saves the defaults and closes the Notice', async () => {
        const { plugin, writes } = makePlugin(new Map(), new Set(['Radial Timeline']));
        await plugin.loadSettings();
        links[0].click();
        await vi.waitFor(() => expect(writes).toEqual([DATA]));
        expect(plugin.isSettingsPersistenceBlocked()).toBe(false);
        expect(notices[0].hidden).toBe(true);
    });

    it('Start with new settings never writes over a file that arrived meanwhile', async () => {
        const files = new Map<string, string>();
        const { plugin, writes } = makePlugin(files, new Set(['Radial Timeline']));
        await plugin.loadSettings();
        files.set(DATA, JSON.stringify({ books: [] }));
        links[0].click();
        await vi.waitFor(() => expect(links.map(link => link.text)).toContain(t('ui.main.settingsArrivedReload')));
        expect(writes).toEqual([]);
        expect(plugin.isSettingsPersistenceBlocked()).toBe(true);
    });

    it('when Sync delivers the file, asks for a reload and still writes nothing', async () => {
        const files = new Map<string, string>();
        const { plugin, writes } = makePlugin(files, new Set(['Radial Timeline']));
        await plugin.loadSettings();
        files.set(DATA, JSON.stringify({ books: [] }));
        await plugin.onExternalSettingsChange();

        expect(notices[0].hidden).toBe(true);
        expect(links.map(link => link.text)).toContain(t('ui.main.settingsArrivedReload'));
        await plugin.saveSettings();
        expect(writes).toEqual([]);
    });
});

/*
 * One data.json serves the Mac and the iPad through Sync. AI is off on the
 * iPad, but a save there must never turn it off on the Mac.
 */
describe('AI on iPad or iPhone', () => {
    const withAi = (on: boolean) => JSON.stringify({ books: [{ id: 'book-1', title: 'Book', sourceFolder: 'Book' }], activeBookId: 'book-1', sourcePath: 'Book', enableAiSceneAnalysis: on }, null, 2);
    afterEach(() => { Platform.isMobile = false; });

    it.each([true, false])('is off while the plugin runs, and a save keeps the Mac’s choice (%s)', async choice => {
        Platform.isMobile = true;
        const files = new Map([[DATA, withAi(choice)]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        expect(plugin.settings.enableAiSceneAnalysis).toBe(false);

        plugin.settings.books[0].title = 'Renamed on the iPad';
        await plugin.saveSettings();
        const saved = JSON.parse(files.get(DATA)!);
        expect(saved.books[0].title).toBe('Renamed on the iPad');
        expect(saved.enableAiSceneAnalysis).toBe(choice);
        expect(plugin.settings.enableAiSceneAnalysis).toBe(false);
    });

    it('follows the Mac when its choice arrives through Sync', async () => {
        Platform.isMobile = true;
        const files = new Map([[DATA, withAi(true)]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        files.set(DATA, withAi(false));
        await plugin.onExternalSettingsChange();
        expect(plugin.settings.enableAiSceneAnalysis).toBe(false);
        await plugin.saveSettings();
        expect(JSON.parse(files.get(DATA)!).enableAiSceneAnalysis).toBe(false);
    });

    it('keeps the Mac’s choice when a settings copy fails to restore on the iPad', async () => {
        Platform.isMobile = true;
        const files = new Map([[DATA, withAi(false)]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        // The copy says AI is on, and is damaged further in.
        const damaged = { kind: 'loaded', data: { books: [null], enableAiSceneAnalysis: true } };
        // SAFE: the private step behind Restore settings, so the failure happens where it does for an author
        const restore = plugin as unknown as { loadSettingsFromAnotherComputer(read: unknown, source: 'restore'): Promise<void> };
        await expect(restore.loadSettingsFromAnotherComputer(damaged, 'restore')).rejects.toThrow();
        await plugin.saveSettings();
        expect(JSON.parse(files.get(DATA)!).enableAiSceneAnalysis).toBe(false);
    });

    it('on a Mac or PC the setting loads and saves as it is', async () => {
        const files = new Map([[DATA, withAi(true)]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        expect(plugin.settings.enableAiSceneAnalysis).toBe(true);
        await plugin.saveSettings();
        expect(JSON.parse(files.get(DATA)!).enableAiSceneAnalysis).toBe(true);
    });
});

describe('a missing data.json in a vault that has never used Radial Timeline', () => {
    it('is a fresh install: defaults are saved at once, with no Notice', async () => {
        const { plugin, writes } = makePlugin(new Map(), new Set());
        await plugin.loadSettings();
        expect(writes).toEqual([DATA]);
        expect(plugin.isSettingsPersistenceBlocked()).toBe(false);
        expect(notices).toHaveLength(0);
    });
});

/*
 * The vault open on two computers: Sync brings the other computer's data.json
 * while this one runs. The plugin used to keep its own settings in memory and
 * write them over the other computer's at its next save.
 */
describe('data.json changed by another computer while this one runs', () => {
    const elsewhere = () => t('ui.main.settingsChangedElsewhere');

    it('loads it into the same settings object, redraws, says so, and saves nothing', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin, writes, redraws } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        const held = plugin.settings;
        writes.length = 0;

        // The other computer had this one's file, with what loading added to it.
        files.set(DATA, files.get(DATA)!.replace('Written here', 'Written on the other computer'));
        await plugin.onExternalSettingsChange();

        expect(plugin.settings).toBe(held);
        expect(plugin.settings.books[0].title).toBe('Written on the other computer');
        expect(saves(writes)).toEqual([]);
        // The only write is the copy of this computer's settings, kept before the other computer's loaded.
        expect(writes.map(path => JSON.parse(files.get(path)!).books[0].title)).toEqual(['Written here']);
        expect(notices.map(n => n.message)).toEqual([elsewhere()]);
        expect(redraws.timeline).toHaveBeenCalled();
        expect(redraws.colours).toHaveBeenCalled();
    });

    /** Two books, the timeline on Chronologue showing book 1, and a Community send stamp. */
    function viewFile(): string {
        return JSON.stringify({
            books: [{ id: 'book-1', title: 'First', sourceFolder: 'Book' }, { id: 'book-2', title: 'Second', sourceFolder: 'Second' }],
            activeBookId: 'book-1', sourcePath: 'Book', currentMode: 'chronologue', timelineScope: 'book',
            communityShare: { connection: { status: 'connected', lastSyncedAt: '2026-12-01T10:00:00.000Z' },
                timelineShares: { 'book-1': { profileId: 'p', enabled: true, lastSentAt: '2026-12-01T10:00:00.000Z', documentRevision: 3 } } },
        }, null, 2);
    }
    /** The other computer's save: this computer's file, as loaded and saved here, with its changes. */
    function savedElsewhere(files: Map<string, string>, change: (data: Record<string, any>) => void): string { // SAFE: the file is plain JSON
        const data = JSON.parse(files.get(DATA)!) as Record<string, any>; // SAFE: the file is plain JSON
        change(data);
        return JSON.stringify(data, null, 2);
    }

    it('a mode switch, another book and a send on the other computer load quietly, and this timeline stays where it is', async () => {
        const files = new Map([[DATA, viewFile()]]);
        const { plugin, writes, redraws } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        writes.length = 0;

        files.set(DATA, savedElsewhere(files, data => {
            data.currentMode = 'narrative';
            data.activeBookId = 'book-2';
            data.sourcePath = 'Second';
            data.timelineScope = 'saga';
            data.communityShare.connection.lastSyncedAt = '2026-12-01T11:00:00.000Z';
            data.communityShare.timelineShares['book-1'].lastSentAt = '2026-12-01T11:00:00.000Z';
            data.communityShare.timelineShares['book-1'].documentRevision = 4;
        }));
        await plugin.onExternalSettingsChange();

        expect(notices.map(n => n.message)).toEqual([]);
        expect(redraws.timeline).not.toHaveBeenCalled();
        // An open Settings page held the settings from before: it is drawn again, or an edit there would be lost.
        expect(redraws.settings).toHaveBeenCalledOnce();
        expect(writes).toEqual([]);
        // This computer's view.
        expect(plugin.settings.currentMode).toBe('chronologue');
        expect(plugin.settings.activeBookId).toBe('book-1');
        expect(plugin.settings.sourcePath).toBe('Book');
        expect(plugin.settings.timelineScope).toBe('book');
        // The other computer's send, so this one doesn't send it again.
        expect(plugin.settings.communityShare?.connection.lastSyncedAt).toBe('2026-12-01T11:00:00.000Z');
        expect(plugin.settings.communityShare?.timelineShares?.['book-1'].documentRevision).toBe(4);
    });

    it('a setting the author changed on the other computer says so, and this timeline still stays where it is', async () => {
        const files = new Map([[DATA, viewFile()]]);
        const { plugin, redraws } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();

        files.set(DATA, savedElsewhere(files, data => {
            data.currentMode = 'narrative';
            data.books[1].title = 'Second, renamed';
        }));
        await plugin.onExternalSettingsChange();

        expect(notices.map(n => n.message)).toEqual([elsewhere()]);
        expect(redraws.timeline).toHaveBeenCalled();
        expect(plugin.settings.books[1].title).toBe('Second, renamed');
        expect(plugin.settings.currentMode).toBe('chronologue');
    });

    it('a later save here keeps the other computer’s change', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        files.set(DATA, settingsFile('Written on the other computer'));
        await plugin.onExternalSettingsChange();

        await plugin.saveSettings();
        expect(JSON.parse(files.get(DATA)!).books[0].title).toBe('Written on the other computer');
    });

    it('the file this computer loaded, coming back unchanged, does nothing', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        await plugin.onExternalSettingsChange();
        expect(notices).toHaveLength(0);
    });

    it('the file this computer just saved, coming back, does nothing', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        plugin.settings.books[0].title = 'Renamed here';
        await plugin.saveSettings();
        await plugin.onExternalSettingsChange();
        expect(notices).toHaveLength(0);
        expect(plugin.settings.books[0].title).toBe('Renamed here');
    });

    it('a save asked for during the load runs once, after the new settings are in', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin, writes } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        writes.length = 0;
        const load = plugin.loadSettings.bind(plugin);
        vi.spyOn(plugin, 'loadSettings').mockImplementation(async read => {
            void plugin.saveSettings();
            await load(read);
        });

        files.set(DATA, settingsFile('Written on the other computer'));
        await plugin.onExternalSettingsChange();

        expect(saves(writes)).toEqual([DATA]);
        expect(JSON.parse(files.get(DATA)!).books[0].title).toBe('Written on the other computer');
    });

    it('a save asked for while the arriving file is read waits, and never writes over it', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin, writes } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        writes.length = 0;
        const adapter = (plugin.app.vault as unknown as { adapter: { read: (path: string) => Promise<string> } }).adapter;
        const read = adapter.read;
        let saved = false;
        adapter.read = async (path: string) => {
            // A background save on this computer, while Obsidian reads the file Sync brought.
            if (!saved) {
                saved = true;
                await plugin.saveSettings();
            }
            return read(path);
        };

        files.set(DATA, settingsFile('Written on the other computer'));
        await plugin.onExternalSettingsChange();

        expect(JSON.parse(files.get(DATA)!).books[0].title).toBe('Written on the other computer');
        expect(plugin.settings.books[0].title).toBe('Written on the other computer');
        expect(saves(writes)).toEqual([DATA]);
    });

    it('a file still arriving (half written) is left alone', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        files.set(DATA, '{"books": [');
        await plugin.onExternalSettingsChange();
        expect(notices).toHaveLength(0);
        expect(plugin.settings.books[0].title).toBe('Written here');
    });
});
