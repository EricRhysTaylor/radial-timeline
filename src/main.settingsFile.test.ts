/*
 * The 2026-11-26 incident, replayed through the real loadSettings: a vault that
 * has used Radial Timeline (its `Radial Timeline/` folder came down through
 * Obsidian Sync) loads the plugin before its data.json arrives. The plugin used
 * to seed defaults and write them at once; when Sync delivered the real file
 * it was older than the local one and lost. Now nothing is written until the
 * file arrives or the author chooses new settings.
 * (Command Center/Agent Runs/2026-11-30 Lost Community connection on a new Mac.md)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./communityShare/communityShareClient', async importOriginal => ({
    ...await importOriginal<typeof import('./communityShare/communityShareClient')>(),
    syncCommunityProjectsIfConnected: vi.fn(async () => undefined),
}));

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

import RadialTimelinePlugin from './main';
import { syncCommunityProjectsIfConnected } from './communityShare/communityShareClient';
import { t } from './i18n';

const DATA = '.obsidian/plugins/radial-timeline/data.json';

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
        list: async () => ({ files: [], folders: [] }),
        mkdir: async () => undefined,
    };
    const plugin = new RadialTimelinePlugin(undefined as never, undefined as never);
    Object.assign(plugin, {
        app: {
            vault: {
                adapter,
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
    const redraws = {
        timeline: vi.spyOn(plugin, 'refreshTimelineIfNeeded').mockImplementation(() => undefined),
        colours: vi.spyOn(plugin, 'setCSSColorVariables').mockImplementation(() => undefined),
    };
    if (realSave) {
        // Obsidian's saveData writes data.json as the plugin's own (pretty-printed) file.
        vi.spyOn(plugin, 'saveData').mockImplementation(async (data: unknown) => {
            writes.push(DATA);
            files.set(DATA, JSON.stringify(data, null, 2));
        });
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

    it('starts book sync immediately when the paired connection arrives with the vault settings', async () => {
        const connectionId = '0b4f1d0e-6a1c-4d55-9a37-1f3c9d2e7a10';
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin } = makePlugin(files, new Set(['Radial Timeline']));
        Object.assign(plugin.app, { loadLocalStorage: () => ({ connectionId, checkedIn: true }) });
        vi.mocked(syncCommunityProjectsIfConnected).mockClear();
        await plugin.loadSettings();
        files.set(DATA, JSON.stringify({
            ...JSON.parse(settingsFile('Written elsewhere')),
            communityShare: { connection: { status: 'connected', connectionId } },
        }));

        await plugin.onExternalSettingsChange();

        expect(syncCommunityProjectsIfConnected).toHaveBeenCalledExactlyOnceWith(plugin);
    });

    it('loads it into the same settings object, redraws, says so, and saves nothing', async () => {
        const files = new Map([[DATA, settingsFile('Written here')]]);
        const { plugin, writes, redraws } = makePlugin(files, new Set(['Radial Timeline']), { realSave: true });
        await plugin.loadSettings();
        const held = plugin.settings;
        writes.length = 0;

        files.set(DATA, settingsFile('Written on the other computer'));
        await plugin.onExternalSettingsChange();

        expect(plugin.settings).toBe(held);
        expect(plugin.settings.books[0].title).toBe('Written on the other computer');
        expect(writes).toEqual([]);
        expect(notices.map(n => n.message)).toEqual([elsewhere()]);
        expect(redraws.timeline).toHaveBeenCalled();
        expect(redraws.colours).toHaveBeenCalled();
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

        expect(writes).toEqual([DATA]);
        expect(JSON.parse(files.get(DATA)!).books[0].title).toBe('Written on the other computer');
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
