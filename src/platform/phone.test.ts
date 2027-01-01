/*
 * A phone gets a message and nothing else; a tablet starts as it always has,
 * even with Obsidian in a narrow Split View.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'obsidian';

const notices: string[] = [];

vi.mock('../../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    // main.ts imports every view; what the shared mock lacks only needs to exist here.
    const classes = ['BasesView', 'ButtonComponent', 'ColorComponent', 'DataAdapter', 'ExtraButtonComponent', 'Keymap', 'MarkdownRenderChild', 'MetadataCache', 'SliderComponent', 'TextAreaComponent', 'TextComponent', 'ToggleComponent', 'WorkspaceLeaf'];
    const functions = ['addIcon', 'arrayBufferToBase64', 'debounce', 'getIcon', 'getIconIds', 'parsePropertyId', 'requireApiVersion'];
    return {
        ...Object.fromEntries(classes.map(name => [name, class {}])),
        ...Object.fromEntries(functions.map(name => [name, () => undefined])),
        editorInfoField: {},
        ...actual,
        Notice: class { constructor(message: string) { notices.push(message); } },
    };
});

import RadialTimelinePlugin from '../main';
import { isPhoneScreen } from './phone';

const MESSAGE = 'Radial Timeline needs a bigger screen. Open this vault on a computer or a tablet to use it.';
const IPHONE = { width: 402, height: 874 };
const IPAD_MINI = { width: 744, height: 1133 };

/** `innerWidth` is Obsidian's window; `screen` is the device. */
function device(screen: { width: number; height: number }, innerWidth = screen.width): void {
    vi.stubGlobal('window', { screen, innerWidth, innerHeight: screen.height });
}

function makePlugin(stored = new Map<string, unknown>()) {
    const plugin = new RadialTimelinePlugin(undefined as never, undefined as never);
    const links = new Map<string, () => void>();
    const tabs: unknown[] = [];
    Object.assign(plugin, {
        app: {
            loadLocalStorage: (key: string) => stored.get(key) ?? null,
            saveLocalStorage: (key: string, value: unknown) => { stored.set(key, value); },
        },
        addSettingTab: (tab: unknown) => { tabs.push(tab); },
        registerObsidianProtocolHandler: (action: string, handler: () => void) => { links.set(action, handler); },
        registerView: vi.fn(),
    });
    const loadSettings = vi.spyOn(plugin, 'loadSettings').mockRejectedValue(new Error('settings read'));
    const saveData = vi.spyOn(plugin, 'saveData');
    return { plugin, links, tabs, loadSettings, saveData };
}

beforeEach(() => { notices.length = 0; Platform.isMobile = true; });
afterEach(() => { Platform.isMobile = false; vi.unstubAllGlobals(); });

describe('isPhoneScreen', () => {
    it('is true on a phone, upright or on its side', () => {
        device(IPHONE);
        expect(isPhoneScreen()).toBe(true);
        device({ width: IPHONE.height, height: IPHONE.width });
        expect(isPhoneScreen()).toBe(true);
    });

    it('is false on the smallest iPad, even in a narrow Split View', () => {
        device(IPAD_MINI, 320);
        expect(isPhoneScreen()).toBe(false);
    });

    it('is false on a computer, however small its screen', () => {
        Platform.isMobile = false;
        device({ width: 1024, height: 576 });
        expect(isPhoneScreen()).toBe(false);
    });
});

describe('the plugin on a phone', () => {
    it('says so once per phone and starts nothing else', async () => {
        device(IPHONE);
        const stored = new Map<string, unknown>();
        const first = makePlugin(stored);
        await first.plugin.onload();
        expect(notices).toEqual([MESSAGE]);
        expect(first.tabs).toHaveLength(1);
        expect(first.loadSettings).not.toHaveBeenCalled();

        await makePlugin(stored).plugin.onload();
        expect(notices).toHaveLength(1);
    });

    it('says it in its settings, where the search finds it too', async () => {
        device(IPHONE);
        const { plugin, tabs } = makePlugin();
        await plugin.onload();
        const [row, ...others] = (tabs[0] as { getSettingDefinitions(): Array<{ name: string; desc: string }> }).getSettingDefinitions();
        expect(`${row.name} ${row.desc}`).toBe(MESSAGE);
        expect(others).toEqual([]);
    });

    it('shows it in a tab left open on a tablet, and hands that tab back as it came', async () => {
        device(IPHONE);
        const { plugin } = makePlugin();
        await plugin.onload();
        const views = vi.mocked(plugin.registerView).mock.calls;
        expect(views.map(([type]) => type)).toEqual(['radial-timeline', 'radial-timeline-writing-studio']);
        const view = views[0][1]({} as never) as unknown as { getViewType(): string; getState(): unknown; setState(state: unknown): Promise<void> };
        expect(view.getViewType()).toBe('radial-timeline');
        await view.setState({ mode: 'chronologue' });
        expect(view.getState()).toEqual({ mode: 'chronologue' });
    });

    it('says it again when a Community link opens Obsidian', async () => {
        device(IPHONE);
        const { plugin, links } = makePlugin();
        await plugin.onload();
        expect([...links.keys()].sort()).toEqual(['radial-timeline-book-name', 'radial-timeline-release', 'radial-timeline-transfer']);
        links.get('radial-timeline-release')?.();
        expect(notices).toEqual([MESSAGE, MESSAGE]);
    });

    it('leaves settings arriving through Sync alone, and unloads cleanly', async () => {
        device(IPHONE);
        const { plugin, loadSettings, saveData } = makePlugin();
        await plugin.onload();
        await plugin.onExternalSettingsChange();
        expect(() => plugin.onunload()).not.toThrow();
        expect(loadSettings).not.toHaveBeenCalled();
        expect(saveData).not.toHaveBeenCalled();
    });

    it('starts in full on a tablet', async () => {
        device(IPAD_MINI, 320);
        const { plugin, loadSettings } = makePlugin();
        // It gets past the phone check to its settings; the rest of a start needs Obsidian itself.
        await plugin.onload().catch(() => undefined);
        expect(notices).not.toContain(MESSAGE);
        expect(loadSettings).toHaveBeenCalledOnce();
    });
});
