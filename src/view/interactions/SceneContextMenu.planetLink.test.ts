import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import type { PlanetaryProfile } from '../../types';
import { createMarsPlanetaryProfile } from '../../utils/planetaryMars';
import { TIME_ZONE_KEY } from '../../utils/sceneClock';
import { showSceneContextMenu, type SceneMenuHost } from './SceneContextMenu';

// The menu as the author sees it: each item's title, and a click on it.
const shown = vi.hoisted(() => ({ items: [] as Array<{ title: string; click: () => void }> }));
vi.mock('../../../tests/mocks/obsidian', async importOriginal => {
    const actual = await importOriginal<typeof import('obsidian')>();
    class RecordedItem {
        title = '';
        click: () => void = () => undefined;
        setTitle(title: string) { this.title = title; return this; }
        setIcon() { return this; }
        setDisabled() { return this; }
        onClick(callback: () => void) { this.click = callback; return this; }
    }
    return {
        ...actual,
        Menu: class {
            addItem(build: (item: RecordedItem) => void) {
                const item = new RecordedItem();
                build(item);
                shown.items.push(item);
                return this;
            }
            addSeparator() { return this; }
            showAtMouseEvent() { return this; }
        },
    };
});
const opened = vi.hoisted(() => vi.fn());
vi.mock('../../utils/openPlanetaryTime', () => ({ openPlanetaryTime: opened }));
const sceneTimeOpened = vi.hoisted(() => vi.fn());
vi.mock('../../sceneTime/SceneWhenModal', () => ({ openSceneWhen: sceneTimeOpened }));

const mars = (): PlanetaryProfile => ({
    ...createMarsPlanetaryProfile(),
    zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }],
});

/** Winter Letters: an Earth scene, and a scene at Tharsis Gate with a When on Mars's calendar. */
const LETTER = { path: 'Book/12 The Letter.md', frontmatter: { Class: 'Scene', When: '2025-12-09 06:00', [TIME_ZONE_KEY]: 'America/Chicago' } };
const EDITION = { path: 'Book/18 Morning Edition.md', frontmatter: { Class: 'Scene', When: 'Sol Year 30, Aries 26, 16:00', [TIME_ZONE_KEY]: 'Mars / Tharsis Gate' } };
const HOUSTON = { path: 'Book/5 Houston.md', frontmatter: { Class: 'Scene', When: '2025-12-10 09:00', [TIME_ZONE_KEY]: 'America/Chicago' } };

function host(notes: Array<{ path: string; frontmatter: Record<string, unknown> }>, profiles: PlanetaryProfile[]): SceneMenuHost {
    const files = notes.map(note => new TFile(note.path));
    const byPath = new Map(notes.map(note => [note.path, note.frontmatter]));
    return {
        plugin: {
            settings: {
                ...DEFAULT_SETTINGS, sourcePath: 'Book', planetaryProfiles: profiles,
                books: [{ id: 'winter', title: 'Winter Letters', sourceFolder: 'Book' }], activeBookId: 'winter',
            },
            app: {
                vault: { getMarkdownFiles: () => files, getAbstractFileByPath: (path: string) => files.find(file => file.path === path) ?? null },
                metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: byPath.get(file.path) }) },
            },
        },
    } as unknown as SceneMenuHost;
}

function rightClick(view: SceneMenuHost, path: string, itemType: 'Scene' | 'Backdrop' = 'Scene'): string[] {
    shown.items = [];
    showSceneContextMenu(view, { file: new TFile(path), itemType, ringSubplot: null, knownSubplots: [] }, {} as MouseEvent);
    return shown.items.map(item => item.title);
}

describe('Edit scene time on the timeline’s right-click menu', () => {
    beforeEach(() => sceneTimeOpened.mockReset());

    it('shows on a scene, next to the Link item, and opens Scene time for that scene', () => {
        const view = host([LETTER, EDITION], [mars()]);
        const titles = rightClick(view, LETTER.path);
        expect(titles).toContain('Edit scene time');
        expect(titles.indexOf('Link Mars through this scene…')).toBe(titles.indexOf('Edit scene time') + 1);
        shown.items.find(item => item.title === 'Edit scene time')!.click();
        expect(sceneTimeOpened).toHaveBeenCalledTimes(1);
        expect(sceneTimeOpened.mock.calls[0][0]).toBe(view.plugin);
        expect((sceneTimeOpened.mock.calls[0][1] as TFile).path).toBe(LETTER.path);
    });

    it('shows in a book set only on Earth too', () => {
        expect(rightClick(host([LETTER, HOUSTON], []), HOUSTON.path)).toContain('Edit scene time');
    });

    it('doesn’t show on a backdrop', () => {
        expect(rightClick(host([LETTER], []), LETTER.path, 'Backdrop')).not.toContain('Edit scene time');
    });
});

describe('Link Mars through this scene… on the timeline’s right-click menu', () => {
    beforeEach(() => opened.mockReset());

    it('shows on a scene on Mars, and on an Earth scene in a book that uses Mars', () => {
        const view = host([LETTER, EDITION], [mars()]);
        expect(rightClick(view, EDITION.path)).toContain('Link Mars through this scene…');
        expect(rightClick(view, LETTER.path)).toContain('Link Mars through this scene…');
    });

    it('doesn’t show in a book set only on Earth, or with no world set up', () => {
        expect(rightClick(host([LETTER, HOUSTON], [mars()]), LETTER.path).some(title => title.startsWith('Link '))).toBe(false);
        expect(rightClick(host([LETTER, EDITION], []), EDITION.path).some(title => title.startsWith('Link '))).toBe(false);
    });

    it('opens Planet time’s Link panel with the clicked scene picked', () => {
        const view = host([LETTER, EDITION], [mars()]);
        rightClick(view, EDITION.path);
        shown.items.find(item => item.title === 'Link Mars through this scene…')!.click();
        return vi.waitFor(() => expect(opened).toHaveBeenCalledWith(view.plugin, { profileId: 'mars-template', scenePath: EDITION.path }));
    });
});

it.each(['narrative', 'chronologue'])('restores a shared scene when no Main Plot color remains in %s', async mode => {
    const notes = [LETTER, HOUSTON].map(note => ({
        ...note, frontmatter: { ...note.frontmatter, Subplot: ['Main Plot', 'Letters'] },
    }));
    const view = host(notes, []);
    view.currentMode = mode;
    view.plugin.saveSettings = vi.fn(async () => {});
    view.plugin.refreshTimelineIfNeeded = vi.fn();
    view.plugin.settings.dominantSubplots = { [LETTER.path]: 'Letters', [HOUSTON.path]: 'Letters' };
    const label = 'Restore default subplot color';
    expect(rightClick(view, LETTER.path)).toContain(label);
    shown.items.find(item => item.title === label)!.click();
    await vi.waitFor(() => expect(view.plugin.refreshTimelineIfNeeded).toHaveBeenCalledWith(null));
    expect(view.plugin.settings.dominantSubplots).toEqual({ [HOUSTON.path]: 'Letters' });
    expect(view.plugin.saveSettings).toHaveBeenCalledTimes(1);
    expect(rightClick(view, LETTER.path)).not.toContain(label);
    expect(rightClick(view, HOUSTON.path)).toContain(label);
});
