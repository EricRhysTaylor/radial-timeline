import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { showSceneContextMenu, type SceneMenuHost } from './SceneContextMenu';

const state = vi.hoisted(() => ({ version: '1.16.1', items: [] as Array<{ title: string; submenu?: { items: Array<{ title: string }> } }> }));
vi.mock('../../../tests/mocks/obsidian', async importOriginal => {
    const actual = await importOriginal<typeof import('obsidian')>();
    class RecordedMenu {
        items: RecordedItem[] = [];
        addItem(build: (item: RecordedItem) => void) { const item = new RecordedItem(); build(item); this.items.push(item); return this; }
        addSeparator() { return this; }
        showAtMouseEvent() { state.items = this.items; return this; }
    }
    class RecordedItem {
        title = '';
        submenu?: RecordedMenu;
        setTitle(title: string) { this.title = title; return this; }
        setIcon() { return this; }
        setDisabled() { return this; }
        onClick() { return this; }
        setSubmenu() { this.submenu = new RecordedMenu(); return this.submenu; }
    }
    return {
        ...actual,
        Menu: RecordedMenu,
        requireApiVersion: (needed: string) => needed.localeCompare(state.version, undefined, { numeric: true }) <= 0,
    };
});
vi.mock('../../sceneTime/SceneWhenModal', () => ({ openSceneWhen: vi.fn() }));

const scene = new TFile('Book/12 The Letter.md');

function rightClick(itemType: 'Scene' | 'Backdrop' = 'Scene') {
    const trigger = vi.fn((_event: string, menu: { addItem(build: (item: { setTitle(title: string): unknown }) => void): void }) => {
        for (const title of ['Open in new tab', 'Open to the right', 'Rename...', 'Move file to...']) menu.addItem(item => item.setTitle(title));
    });
    const view = {
        plugin: {
            settings: { ...DEFAULT_SETTINGS, sourcePath: 'Book', planetaryProfiles: [], books: [{ id: 'winter', title: 'Winter Letters', sourceFolder: 'Book' }], activeBookId: 'winter' },
            app: {
                workspace: { trigger },
                vault: { getMarkdownFiles: () => [scene], getAbstractFileByPath: () => scene },
                metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }) },
            },
        },
    } as unknown as SceneMenuHost;
    showSceneContextMenu(view, { file: scene, itemType, ringSubplot: null, knownSubplots: [] }, {} as MouseEvent);
    return trigger;
}

describe('File actions on the scene right-click menu', () => {
    beforeEach(() => { state.version = '1.16.1'; });

    it('asks Obsidian to fill the submenu for the clicked scene, with no Delete', () => {
        const trigger = rightClick();
        const item = state.items.find(entry => entry.title === 'File actions')!;
        expect(item.submenu!.items.map(entry => entry.title)).toEqual(['Open in new tab', 'Open to the right', 'Rename...', 'Move file to...']);
        // Obsidian adds Delete for every source except this one.
        expect(trigger).toHaveBeenCalledExactlyOnceWith('file-menu', item.submenu, scene, 'link-context-menu');
        const titles = state.items.map(entry => entry.title);
        expect(titles.indexOf('Remove from timeline')).toBe(titles.indexOf('File actions') + 1);
    });

    it('is left out before Obsidian 1.16.1, which adds no file actions itself', () => {
        state.version = '1.16.0';
        expect(rightClick()).not.toHaveBeenCalled();
        expect(state.items.map(entry => entry.title)).not.toContain('File actions');
    });

    it('is left out on a backdrop', () => {
        rightClick('Backdrop');
        expect(state.items.map(entry => entry.title)).not.toContain('File actions');
    });
});
