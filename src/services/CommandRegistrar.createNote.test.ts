import { describe, expect, it } from 'vitest';
import { createInMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { TimelineItem } from '../types';
import { CommandRegistrar } from './CommandRegistrar';

describe('Note create', () => {
    it.each([
        ['basic-scene', '1 Basic Scene.md', '2 Basic Scene.md'],
        ['advanced-scene', '1 Advanced Scene.md', '2 Advanced Scene.md'],
        ['screenplay-scene', 'Screenplay Scene.md', 'Screenplay Scene 2.md'],
        ['podcast-scene', 'Podcast Scene.md', 'Podcast Scene 2.md'],
        ['front-matter', '0.01 Front Matter.md', '0.02 Front Matter.md'],
        ['back-matter', '200.01 Back Matter.md', '200.02 Back Matter.md'],
        ['backdrop', '1 Backdrop.md', '2 Backdrop.md'],
        ['bookmeta', '000 BookMeta.md', '000 BookMeta (copy).md'],
        ['beat', 'Beat.md', 'Beat (copy).md'],
    ] as const)('makes a %s twice', async (kind, first, second) => {
        const app = createInMemoryApp({ 'Book/Notes.txt': '' });
        Object.assign(app, { workspace: { getLeaf: () => ({ openFile: async () => {} }) } });
        const items = (): TimelineItem[] => app.vault.getFiles().filter(file => /Basic|Advanced/.test(file.name))
            .map(file => ({ path: file.path, title: file.basename, date: '', itemType: 'Scene', act: '1', actNumber: 1 }));
        const settings = { ...DEFAULT_SETTINGS, books: [{ id: 'one', title: 'Book', sourceFolder: 'Book' }], activeBookId: 'one' };
        const registrar = new CommandRegistrar({ app, settings, getSceneData: async () => items() } as never, app as never); // SAFE: only these are read
        await registrar['createNoteFromSubtype'](kind);
        await registrar['createNoteFromSubtype'](kind);
        expect(app.vault.getFiles().map(file => file.name).filter(name => name !== 'Notes.txt').sort()).toEqual([first, second].sort());
    });
});
