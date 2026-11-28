import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import { createInMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { RadialTimelineSettings, TimelineItem } from '../types';
import { createSubplot, listSubplotNames, listSubplotScenes, subplotNameProblem } from './SubplotCreation';
import { subplotLosingLastScene } from './SubplotMembership';

function scene(path: string, subplot = 'Main Plot', actNumber = 1): TimelineItem {
    return { path, title: path.split('/').pop()?.replace(/\.md$/, '') ?? path, date: '', itemType: 'Scene', subplot, act: String(actNumber), actNumber };
}

function settings(overrides: Partial<RadialTimelineSettings> = {}): RadialTimelineSettings {
    return {
        ...DEFAULT_SETTINGS,
        sceneYamlTemplates: { ...DEFAULT_SETTINGS.sceneYamlTemplates! },
        beatYamlTemplates: { ...DEFAULT_SETTINGS.beatYamlTemplates! },
        sceneAdvancedPropertiesEnabled: false,
        books: [{ id: 'book', title: 'Book', sourceFolder: 'Book' }],
        activeBookId: 'book',
        ...overrides,
    } as RadialTimelineSettings;
}

/** The in-memory vault, with the lookup the service uses and a count of the files written. */
function vaultApp(files: Record<string, string>): { app: App; read: (path: string) => Promise<string>; paths: () => string[] } {
    const memory = createInMemoryApp(files);
    const getFileByPath = (path: string): TFile | null => {
        const file = memory.vault.getAbstractFileByPath(path);
        return file instanceof TFile ? file : null;
    };
    const app = { ...memory, vault: Object.assign(memory.vault, { getFileByPath }) } as unknown as App;
    return {
        app,
        read: path => memory.vault.read(getFileByPath(path) as TFile),
        paths: () => memory.vault.getMarkdownFiles().map(file => file.path).sort(),
    };
}

describe('listSubplotScenes', () => {
    it('lists each scene once, in act then scene-number order, with every subplot it is in', () => {
        const scenes = listSubplotScenes([
            scene('Book/10 Late.md', 'Main Plot', 2),
            scene('Book/2 Second.md', 'Main Plot'),
            scene('Book/2 Second.md', 'Romance'),
            scene('Book/1 First.md', 'Romance'),
            { ...scene('Book/0.5 Beat.md'), itemType: 'Beat' },
        ]);
        expect(scenes).toEqual([
            { path: 'Book/1 First.md', title: '1 First', memberships: ['Romance'] },
            { path: 'Book/2 Second.md', title: '2 Second', memberships: ['Main Plot', 'Romance'] },
            { path: 'Book/10 Late.md', title: '10 Late', memberships: ['Main Plot'] },
        ]);
    });

    it('is empty for a book with no scenes', () => {
        expect(listSubplotScenes([{ ...scene('Book/0.5 Beat.md'), itemType: 'Beat' }])).toEqual([]);
    });
});

describe('subplotNameProblem', () => {
    const existing = listSubplotNames(listSubplotScenes([scene('Book/1 First.md', 'Romance')]));

    it('counts the main plot and every listed name as existing', () => {
        expect(existing).toEqual(['Main Plot', 'Romance']);
    });
    it('accepts a new name', () => {
        expect(subplotNameProblem('The Shipwreck', existing)).toBeNull();
    });
    it('rejects a name another subplot has, whatever its letter case or spacing', () => {
        expect(subplotNameProblem(' romance ', existing)).toEqual({ kind: 'taken', name: 'Romance' });
        expect(subplotNameProblem('MAIN PLOT', existing)).toEqual({ kind: 'taken', name: 'Main Plot' });
    });
    it('rejects the names the timeline gives its backdrop rings', () => {
        expect(subplotNameProblem('Backdrop', existing)).toEqual({ kind: 'reserved' });
        expect(subplotNameProblem('microbackdrop', existing)).toEqual({ kind: 'reserved' });
    });
    it('has nothing to say about an empty name', () => {
        expect(subplotNameProblem('   ', existing)).toBeNull();
    });
});

describe('subplotLosingLastScene', () => {
    const items = [
        scene('Book/1 First.md', 'Main Plot'),
        scene('Book/2 Second.md', 'Romance'),
        scene('Book/3 Third.md', 'Mystery'),
        scene('Book/4 Fourth.md', 'Mystery'),
    ];

    it('names the subplot a move empties', () => {
        expect(subplotLosingLastScene(items, 'Book/2 Second.md', ['Romance'], { kind: 'move', from: 'Romance', to: 'Mystery' })).toBe('Romance');
    });
    it('names the subplot a removal empties', () => {
        expect(subplotLosingLastScene(items, 'Book/2 Second.md', ['Romance'], { kind: 'remove', from: 'Romance' })).toBe('Romance');
    });
    it('says nothing while another scene stays in the subplot', () => {
        expect(subplotLosingLastScene(items, 'Book/3 Third.md', ['Mystery'], { kind: 'move', from: 'Mystery', to: 'Romance' })).toBeNull();
    });
    it('says nothing for an add, or a change that does nothing', () => {
        expect(subplotLosingLastScene(items, 'Book/2 Second.md', ['Romance'], { kind: 'add', to: 'Mystery' })).toBeNull();
        expect(subplotLosingLastScene(items, 'Book/2 Second.md', ['Romance'], { kind: 'move', from: 'Mystery', to: 'Romance' })).toBeNull();
    });
    it('never names the main plot, which always exists', () => {
        expect(subplotLosingLastScene(items, 'Book/1 First.md', [], { kind: 'move', from: 'Main Plot', to: 'Romance' })).toBeNull();
    });
});

describe('createSubplot', () => {
    beforeEach(() => {
        vi.stubGlobal('activeWindow', {
            createFragment: () => ({ createSpan: () => {}, createEl: () => ({ onClickEvent: () => {} }) }),
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    const first = ['---', 'Class: Scene', 'Act: 1', 'When: 2024-01-01', 'Subplot:', '  - Main Plot', '  - Romance', 'Mood: stormy', '---', 'Body'].join('\n');
    const second = ['---', 'Class: Scene', 'Act: 1', 'When: 2024-01-02', '---', 'Body'].join('\n');

    it('adds the subplot to an existing scene and keeps every subplot it had', async () => {
        const { app, read, paths } = vaultApp({ 'Book/1 First.md': first, 'Book/2 Second.md': second });
        const file = app.vault.getFileByPath('Book/1 First.md') as TFile;
        const onChanged = vi.fn();

        await createSubplot({ app, settings: settings(), getSceneData: async () => [] }, 'Mystery', { kind: 'existing', file, itemLabel: 'Scene 1 First' }, onChanged);

        const content = await read('Book/1 First.md');
        expect(content).toContain('Main Plot');
        expect(content).toContain('Romance');
        expect(content).toContain('Mystery');
        expect(content).toContain('Mood: stormy');
        expect(paths()).toEqual(['Book/1 First.md', 'Book/2 Second.md']);
        expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('fails, writing nothing, when the scene already lists the subplot', async () => {
        const { app, read } = vaultApp({ 'Book/1 First.md': first });
        const file = app.vault.getFileByPath('Book/1 First.md') as TFile;
        const onChanged = vi.fn();

        await expect(createSubplot({ app, settings: settings(), getSceneData: async () => [] }, 'Romance', { kind: 'existing', file, itemLabel: 'Scene 1 First' }, onChanged))
            .rejects.toThrow();
        expect(await read('Book/1 First.md')).toBe(first);
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('creates a new scene after the last scene of the book, in the new subplot only', async () => {
        const { app, read, paths } = vaultApp({ 'Book/1 First.md': first, 'Book/2 Second.md': second });
        const items = [scene('Book/1 First.md'), scene('Book/1 First.md', 'Romance'), scene('Book/2 Second.md')];

        await createSubplot({ app, settings: settings(), getSceneData: async () => items }, 'Mystery', { kind: 'new' }, vi.fn());

        expect(paths()).toEqual(['Book/1 First.md', 'Book/2 Second.md', 'Book/3 New Scene.md']);
        const content = await read('Book/3 New Scene.md');
        expect(content).toContain('Class: Scene');
        expect(content).toContain('Subplot: Mystery');
        expect(content).toContain('When: 2024-01-02');
        expect(await read('Book/1 First.md')).toBe(first);
        expect(await read('Book/2 Second.md')).toBe(second);
    });

    it('starts an empty book with scene 1, in the main plot and the new subplot', async () => {
        const { app, read, paths } = vaultApp({});

        await createSubplot({ app, settings: settings(), getSceneData: async () => [] }, 'Mystery', { kind: 'new' }, vi.fn());

        expect(paths()).toEqual(['Book/1 New Scene.md']);
        const content = await read('Book/1 New Scene.md');
        expect(content).toContain('Class: Scene');
        expect(content).toContain('Act: 1');
        expect(content).toMatch(/Subplot: \["Main Plot", "Mystery"\]/);
    });

    it('uses the Advanced template when the book keeps advanced properties', async () => {
        const { app, read } = vaultApp({});

        await createSubplot({ app, settings: settings({ sceneAdvancedPropertiesEnabled: true }), getSceneData: async () => [] }, 'Mystery', { kind: 'new' }, vi.fn());

        const content = await read('Book/1 New Scene.md');
        expect(content).toContain('Place:');
        expect(content).toContain('Iteration:');
    });

    it('fails, creating nothing, when the vault refuses the new note', async () => {
        const { app, paths } = vaultApp({ 'Book/1 First.md': first });
        app.vault.create = () => Promise.reject(new Error('disk full'));
        const onChanged = vi.fn();

        await expect(createSubplot({ app, settings: settings(), getSceneData: async () => [scene('Book/1 First.md')] }, 'Mystery', { kind: 'new' }, onChanged))
            .rejects.toThrow('disk full');
        expect(paths()).toEqual(['Book/1 First.md']);
        expect(onChanged).not.toHaveBeenCalled();
    });
});
