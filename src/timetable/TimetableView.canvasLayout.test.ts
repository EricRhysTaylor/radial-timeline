/*
 * Story map → Open remembers the layout a new Timetable opens in. With the
 * Book Designer open, the view shows a temporary Outline; that override must
 * not become the remembered layout.
 */
import { describe, expect, it, vi } from 'vitest';

type Entry = { title: string; click?: () => void };
const menus: Array<{ items: Entry[] }> = [];

vi.mock('../../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    class Menu {
        items: Entry[] = [];
        constructor() { menus.push(this); }
        setUseNativeMenu() { return this; }
        addItem(callback: (item: unknown) => void) {
            const entry: Entry = { title: '' };
            const item = {
                setTitle: (title: string) => { entry.title = title; return item; },
                setIcon: () => item,
                setChecked: () => item,
                onClick: (click: () => void) => { entry.click = click; return item; },
            };
            callback(item);
            this.items.push(entry);
            return this;
        }
        addSeparator() { return this; }
    }
    const classes = ['BasesView', 'ButtonComponent', 'ColorComponent', 'DataAdapter', 'ExtraButtonComponent', 'Keymap', 'MarkdownRenderChild', 'MetadataCache', 'SliderComponent', 'TextAreaComponent', 'TextComponent', 'ToggleComponent', 'WorkspaceLeaf'];
    const functions = ['addIcon', 'arrayBufferToBase64', 'debounce', 'getIcon', 'getIconIds', 'parsePropertyId', 'requireApiVersion'];
    return {
        ...Object.fromEntries(classes.map(name => [name, class {}])),
        ...Object.fromEntries(functions.map(name => [name, () => undefined])),
        editorInfoField: {},
        ...actual,
        Menu,
    };
});

const picked: { open?: (file: unknown) => void } = {};
vi.mock('./CanvasWorkspacePicker', () => ({
    CanvasWorkspacePicker: class {
        constructor(_app: unknown, open: (file: unknown) => void) { picked.open = open; }
        open() {}
    },
}));

import { TimetableView } from './TimetableView';
import { requestDesigner } from './designerSession';

describe('Timetable Story map menu', () => {
    it('remembers the saved layout, not the Book Designer\'s temporary Outline', async () => {
        let stored: unknown;
        const map = { path: 'Maps/Book.canvas', extension: 'canvas' };
        const leaf = {};
        requestDesigner(leaf as never, 'Book.base');
        const app = {
            vault: { getFiles: () => [] },
            workspace: {
                getLeavesOfType: () => [{ view: { file: map }, getViewState: () => ({ state: { file: map.path } }) }],
                revealLeaf: vi.fn(async () => undefined),
                setActiveLeaf: vi.fn(),
            },
            loadLocalStorage: () => stored,
            saveLocalStorage: (_key: string, value: unknown) => { stored = value; },
        };
        const fake = Object.assign(Object.create(TimetableView.prototype) as object, {
            panelEditing: false,
            plugin: { app, settings: { books: [] } },
            config: { get: (key: string) => (key === 'panels' ? true : key === 'outline' ? false : undefined) },
            bookIdsInView: () => [],
            tableLeaf: () => leaf,
            tableFile: () => ({ path: 'Book.base' }),
            showLayoutMenu: () => undefined,
        }) as unknown as { openCanvasMenu(button: unknown): void; currentLayout(): string };

        expect(fake.currentLayout()).toBe('outline');
        fake.openCanvasMenu({});
        menus.at(-1)?.items[0]?.click?.();
        picked.open?.(map);
        await vi.waitFor(() => expect(stored).toBeDefined());
        expect(stored).toEqual({ layout: 'panels', source: 'Book.base', canvas: map.path });
    });
});
