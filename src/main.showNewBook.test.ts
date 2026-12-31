/* A new book is on show before the Timetable's question about its file is answered. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    // main.ts imports every view; what the shared mock lacks only needs to exist here.
    const classes = ['BasesView', 'ButtonComponent', 'ColorComponent', 'DataAdapter', 'ExtraButtonComponent', 'Keymap', 'MarkdownRenderChild', 'MetadataCache', 'SliderComponent', 'TextAreaComponent', 'TextComponent', 'ToggleComponent', 'WorkspaceLeaf'];
    const functions = ['addIcon', 'arrayBufferToBase64', 'debounce', 'getIcon', 'getIconIds', 'parsePropertyId', 'requireApiVersion'];
    return {
        ...Object.fromEntries(classes.map(name => [name, class {}])),
        ...Object.fromEntries(functions.map(name => [name, () => undefined])),
        editorInfoField: {},
        ...actual,
    };
});

import RadialTimelinePlugin from './main';
import { addBookToManager } from './onboarding/addBook';

function plugin(followTimeline: () => Promise<void>): RadialTimelinePlugin {
    const made = Object.create(RadialTimelinePlugin.prototype) as RadialTimelinePlugin;
    return Object.assign(made, {
        settings: { books: [], activeBookId: 'old', timelineScope: 'book' },
        timetableService: { followTimeline },
        saveSettings: async () => {},
        persistBookSettings: async () => {},
        syncLegacySourcePathFromActiveBook: () => {},
        setCSSColorVariables: () => {},
        maybeAutoAdoptBeatSystems: () => {},
        refreshTimelineIfNeeded: () => {},
        updateTimelineBookHeaders: () => {},
    });
}

describe('a new book while a Timetable is open', () => {
    it('is added and shown while the Timetable still asks about its file', async () => {
        const follow = vi.fn(() => new Promise<void>(() => {}));
        const made = plugin(follow);
        const book = await addBookToManager(made, { title: 'Harbor', sourceFolder: 'Harbor RT' });
        expect(made.settings.activeBookId).toBe(book.id);
        expect(follow).toHaveBeenCalledOnce();
    });

    it('is added when the Timetable can’t follow', async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        await addBookToManager(plugin(async () => { throw new Error('no file'); }), { title: 'Harbor', sourceFolder: 'Harbor RT' });
        await vi.waitFor(() => expect(said).toHaveBeenCalledOnce());
    });

    it('switching to a book that is there still waits for the Timetable', async () => {
        let answer = (): void => {};
        const switched = plugin(() => new Promise<void>(done => { answer = done; })).setActiveBookId('other');
        const first = await Promise.race([switched.then(() => 'switched'), new Promise(done => setTimeout(() => done('waiting'), 20))]);
        expect(first).toBe('waiting');
        answer();
        await switched;
    });
});
