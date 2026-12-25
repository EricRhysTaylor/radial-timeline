import { designerSession, requestDesigner } from './designerSession';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimetableService } from './TimetableService';
import { timetableInElement } from './timetableRegistry';
import { buildBookTimetableContent, buildSagaTimetableContent } from './timetableFiles';
import { parse, stringify } from 'yaml';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { RadialTimelineSettings } from '../types';
import { ensureActiveBookFolder } from '../modals/EnsureFirstBookModal';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';

vi.mock('./TimetableView', () => ({ TimetableView: class {}, timetableViewOptions: [] }));
vi.mock('../view/TimeLineView', () => ({ TIMELINE_VIEW_TYPE: 'radial-timeline' }));
vi.mock('../modals/EnsureFirstBookModal', () => ({ ensureActiveBookFolder: vi.fn() }));
vi.mock('../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn() }));
vi.mock('./timetableRegistry', () => ({
    activeTimetable: vi.fn(), refreshTimetableViews: vi.fn(), timetableInElement: vi.fn(),
}));

describe('opening the first Timetable', () => {
    it('adopts a portable matching timetable without creating or rewriting it', async () => {
        const file = { path: 'Radial Timeline/Timetables/Book.base' };
        const plugin = {
            settings: { timetableFiles: {} },
            app: { vault: { getFileByPath: vi.fn(() => file), cachedRead: vi.fn().mockResolvedValue('filters:\n  and:\n    - file.inFolder("Story")\nviews:\n  - type: radial-timeline-timetable\n    name: Timetable\n') } },
            saveSettings: vi.fn().mockResolvedValue(undefined),
        };
        const service = new TimetableService(plugin as never);
        const ensureFile = (service as unknown as { ensureFile: (target: unknown) => Promise<unknown> }).ensureFile.bind(service);
        expect(await ensureFile({ key: 'book-id', title: 'Book', folders: ['Story'] })).toBe(file);
        expect(plugin.settings.timetableFiles).toEqual({ 'book-id': { path: file.path, folders: ['Story'] } });
        expect(confirmWithErtModal).not.toHaveBeenCalled();
    });

    describe('when the file with the book’s name has no Timetable view and is not known to be its table', () => {
        const own = '# Research only\nfilters:\n  and:\n    - file.inFolder("Story")\nviews:\n  - type: table\n    name: Research\n';
        const setUp = (timetableFiles: Record<string, unknown> = {}) => {
            const file = { path: 'Radial Timeline/Timetables/Book.base' };
            let stored = own;
            const process = vi.fn(async (_file: unknown, change: (text: string) => string) => { stored = change(stored); return stored; });
            const plugin = {
                settings: { timetableFiles },
                app: {
                    vault: {
                        getFileByPath: vi.fn((path: string) => (path === file.path ? file : null)), getAbstractFileByPath: (path: string) => (path === file.path ? file : null),
                        cachedRead: vi.fn(async () => stored), read: vi.fn(async () => stored), process,
                    },
                    workspace: { getLeavesOfType: () => [] },
                },
                saveSettings: vi.fn().mockResolvedValue(undefined),
            };
            const service = new TimetableService(plugin as never);
            const ensureFile = (service as unknown as { ensureFile: (target: unknown) => Promise<unknown> }).ensureFile.bind(service);
            return { file, plugin, process, read: () => stored, open: () => ensureFile({ key: 'book-id', title: 'Book', folders: ['Story'] }) };
        };
        afterEach(() => { vi.mocked(confirmWithErtModal).mockReset(); });

        it('leaves it alone when the author says no, and asks nothing more', async () => {
            const h = setUp();
            vi.mocked(confirmWithErtModal).mockResolvedValue(false);
            expect(await h.open()).toBeNull();
            expect(h.read()).toBe(own);
            expect(h.process).not.toHaveBeenCalled();
            expect(h.plugin.settings.timetableFiles).toEqual({});
            expect(vi.mocked(confirmWithErtModal).mock.calls.map(call => call[1].title)).toEqual(['Restore Radial Timetable view']);
        });

        it('adds the view and uses it when the author says yes, and keeps their comment', async () => {
            const h = setUp();
            vi.mocked(confirmWithErtModal).mockResolvedValue(true);
            expect(await h.open()).toBe(h.file);
            expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
            expect(h.plugin.settings.timetableFiles).toEqual({ 'book-id': { path: h.file.path, folders: ['Story'] } });
            expect(h.read()).toContain('# Research only\n');
            expect(h.read()).toContain('type: radial-timeline-timetable');
        });

        it('after a no, opening it again offers a table of its own instead of the same question', async () => {
            const h = setUp();
            vi.mocked(confirmWithErtModal).mockResolvedValue(false);
            await h.open();
            await h.open();
            expect(vi.mocked(confirmWithErtModal).mock.calls.map(call => call[1].title)).toEqual(['Restore Radial Timetable view', 'Create the Timetable for Book?']);
            expect(vi.mocked(confirmWithErtModal).mock.calls[1][1].message).toContain('Book 2.base');
        });

        it('writes nothing when another book takes the file while the question is open', async () => {
            const h = setUp();
            vi.mocked(confirmWithErtModal).mockImplementationOnce(async () => {
                h.plugin.settings.timetableFiles = { other: { path: h.file.path, folders: ['Story'] } };
                return true;
            });
            expect(await h.open()).toBeNull();
            expect(h.read()).toBe(own);
            expect(Object.keys(h.plugin.settings.timetableFiles)).toEqual(['other']);
            expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
        });

        it('writes nothing when the file is renamed while the question is open', async () => {
            const h = setUp();
            vi.mocked(confirmWithErtModal).mockImplementationOnce(async () => { h.file.path = 'Research.md'; return true; });
            expect(await h.open()).toBeNull();
            expect(h.read()).toBe(own);
            expect(h.plugin.settings.timetableFiles).toEqual({});
        });

        it('offers no second table when the view could not be added', async () => {
            const h = setUp();
            h.plugin.app.vault.read.mockRejectedValue(new Error('disk'));
            expect(await h.open()).toBeNull();
            expect(confirmWithErtModal).not.toHaveBeenCalled();
        });

        it('a damaged record stops nothing', async () => {
            const h = setUp({ 'book-id': { folders: ['Story'] }, gone: null, other: { path: 5 } });
            vi.mocked(confirmWithErtModal).mockResolvedValue(true);
            expect(await h.open()).toBe(h.file);
        });

        it('a file saved for two books belongs to the one whose folder it lists', async () => {
            const h = setUp({ 'book-id': { path: 'Radial Timeline/Timetables/Book.base', folders: ['Before'] }, other: { path: 'Radial Timeline/Timetables/Book.base', folders: ['Story'] } });
            expect(await h.open()).toBe(h.file); // it lists this book's folder

            const service = new TimetableService(h.plugin as never);
            const ensureFile = (service as unknown as { ensureFile: (target: unknown) => Promise<unknown> }).ensureFile.bind(service);
            vi.mocked(confirmWithErtModal).mockResolvedValue(false);
            expect(await ensureFile({ key: 'other', title: 'Other', folders: ['Moved'] })).toBeNull();
            expect(h.read()).toBe(own);
        });

        it('never takes another book’s table', async () => {
            const h = setUp({ other: { path: 'Radial Timeline/Timetables/Book.base', folders: ['Story'] } });
            vi.mocked(confirmWithErtModal).mockResolvedValue(false);
            expect(await h.open()).toBeNull();
            expect(vi.mocked(confirmWithErtModal).mock.calls.map(call => call[1].title)).toEqual(['Create the Timetable for Book?']);
        });

        it('does not follow a record that names something other than a Base', async () => {
            const h = setUp({ 'book-id': { path: 'Config.json', folders: ['Old'] } });
            h.plugin.app.vault.getFileByPath.mockImplementation(((path: string) => ({ path })) as never);
            vi.mocked(confirmWithErtModal).mockResolvedValue(false);
            expect(await h.open()).toBeNull();
            expect(h.process).not.toHaveBeenCalled();
        });
    });

    it('does not offer a duplicate when an existing timetable cannot be read', async () => {
        const file = { path: 'Radial Timeline/Timetables/Book.base' };
        const plugin = { settings: { timetableFiles: {} }, app: { vault: { getFileByPath: () => file, cachedRead: vi.fn().mockRejectedValue(new Error('read failed')) } } };
        const service = new TimetableService(plugin as never);
        const ensureFile = (service as unknown as { ensureFile: (target: unknown) => Promise<unknown> }).ensureFile.bind(service);
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(await ensureFile({ key: 'book-id', title: 'Book', folders: ['Story'] })).toBeNull();
        expect(confirmWithErtModal).not.toHaveBeenCalled();
        log.mockRestore();
    });

    it('asks for a book before opening and stops if setup is cancelled', async () => {
        const plugin = { settings: { books: [], timelineScope: 'book' }, registerBasesView: vi.fn(() => true) };
        const service = new TimetableService(plugin as never);
        vi.mocked(ensureActiveBookFolder).mockResolvedValueOnce(null);
        await service.open();
        expect(ensureActiveBookFolder).toHaveBeenCalledWith(plugin);
    });

    it('opens the table after first-book setup succeeds', async () => {
        const plugin = { app: { loadLocalStorage: () => null }, settings: { books: [], timelineScope: 'book' }, registerBasesView: vi.fn(() => true) };
        const service = new TimetableService(plugin as never);
        const internals = service as unknown as { resolveTarget: ReturnType<typeof vi.fn>; ensureFile: ReturnType<typeof vi.fn>; show: ReturnType<typeof vi.fn> };
        internals.resolveTarget = vi.fn(() => ({ key: 'book', folders: ['Story'] }));
        internals.ensureFile = vi.fn().mockResolvedValue({ path: 'book.base' });
        internals.show = vi.fn().mockResolvedValue(undefined);
        vi.mocked(ensureActiveBookFolder).mockResolvedValueOnce({ id: 'book' } as never);
        await service.open();
        expect(internals.show).toHaveBeenCalledWith({ path: 'book.base' }, ['Story']);
    });

    it('honors Show in Timetable even when a Canvas map is remembered', async () => {
        const plugin = {
            settings: { books: [{ id: 'book', sourceFolder: 'Story' }], activeBookId: 'book' },
            app: { loadLocalStorage: vi.fn() },
            registerBasesView: () => true,
        };
        const service = new TimetableService(plugin as never);
        const ensureFile = vi.fn().mockResolvedValue({ path: 'Story.base' });
        const show = vi.fn();
        Object.assign(service, { ensureFile, show });
        await service.open('manuscript');
        expect(show).toHaveBeenCalledWith({ path: 'Story.base' }, ['Story']);
        expect(plugin.app.loadLocalStorage).not.toHaveBeenCalled();
    });
});

describe('a table whose Radial Timetable view was deleted', () => {
    const spreadsheetOnly = 'filters:\n  and:\n    - file.inFolder("Story")\nviews:\n  - type: table\n    name: Spreadsheet\n    order:\n      - file.name\n';
    const setUp = (content: string, openLeaf = true) => {
        const file = { path: 'Radial Timeline/Timetables/Book.base' };
        let stored = content;
        const leaf = {
            getViewState: () => ({ type: 'bases', state: { file: file.path } }),
            setViewState: vi.fn().mockResolvedValue(undefined),
            getRoot: () => null,
        };
        const plugin = {
            settings: { timetableFiles: { book: { path: file.path, folders: ['Story'] } } },
            app: {
                vault: {
                    process: vi.fn(async (_file: unknown, change: (text: string) => string) => { stored = change(stored); return stored; }),
                    cachedRead: vi.fn(async () => stored),
                    read: vi.fn(async () => stored),
                },
                workspace: {
                    getLeavesOfType: (type: string) => (type === 'bases' && openLeaf ? [leaf] : []),
                    revealLeaf: vi.fn().mockResolvedValue(undefined),
                    setActiveLeaf: vi.fn(),
                    getLeaf: () => leaf,
                    rootSplit: {},
                },
            },
        };
        const service = new TimetableService(plugin as never);
        const internals = service as unknown as { show: (target: unknown, folders: string[]) => Promise<void> };
        const show = (target: unknown) => internals.show(target, ['Story']);
        return { file, leaf, show, read: () => stored };
    };

    it('gets the view back, first in the list, when the Timetable is opened, and the open tab moves to it', async () => {
        const { file, leaf, show, read } = setUp(spreadsheetOnly);
        await show(file);
        expect(read()).toMatch(/views:\n\s+- type: radial-timeline-timetable\n\s+name: Radial Timetable\n/);
        // The author's other view and the Base's filter are kept.
        expect(read()).toContain('name: Spreadsheet');
        expect(read()).toContain('file.inFolder("Story")');
        expect(leaf.setViewState).toHaveBeenCalledWith({ type: 'bases', state: { file: file.path, viewName: 'Radial Timetable' }, active: true });
        expect(confirmWithErtModal).not.toHaveBeenCalled();
    });

    it('opens a closed table on the view it put back', async () => {
        const { file, leaf, show } = setUp(spreadsheetOnly, false);
        await show(file);
        expect(leaf.setViewState).toHaveBeenCalledWith({ type: 'bases', state: { file: file.path, viewName: 'Radial Timetable' }, active: true });
    });

    it('keeps the author’s comments and layout', async () => {
        const mine = `# Research only. Keep these filters for the next draft.\n${spreadsheetOnly}\n# end\n`;
        const { file, show, read } = setUp(mine);
        await show(file);
        const start = read().indexOf('  - type: radial-timeline-timetable');
        expect(read().slice(0, start) + read().slice(start + read().length - mine.length)).toBe(mine);
    });

    it('asks first when the author has changed what the table lists', async () => {
        const changed = spreadsheetOnly.replace('file.inFolder("Story")', 'file.inFolder("Story/Act 1")');
        const no = setUp(changed);
        vi.mocked(confirmWithErtModal).mockResolvedValueOnce(false);
        await no.show(no.file);
        expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
        expect(no.read()).toBe(changed);

        const yes = setUp(changed);
        vi.mocked(confirmWithErtModal).mockResolvedValueOnce(true);
        await yes.show(yes.file);
        expect(yes.read()).toContain('name: Radial Timetable');
        expect(yes.read()).toContain('file.inFolder("Story/Act 1")');
        vi.mocked(confirmWithErtModal).mockReset();
    });

    it('gets the view back when the timeline switches to its book, and the tab that follows opens on it', async () => {
        const table = 'Radial Timeline/Timetables/Two.base';
        let stored = spreadsheetOnly.replace('Story', 'Two');
        let shown = { file: 'Radial Timeline/Timetables/One.base', viewName: 'Radial Timetable' };
        const container = { contains: () => true };
        const leaf = {
            view: { containerEl: container },
            getViewState: () => ({ type: 'bases', state: shown }),
            setViewState: vi.fn(async (state: { state: typeof shown }) => { shown = state.state; }),
        };
        const plugin = {
            settings: {
                books: [{ id: 'one', title: 'One', sourceFolder: 'One' }, { id: 'two', title: 'Two', sourceFolder: 'Two' }], activeBookId: 'one', timelineScope: 'book',
                timetableFiles: { one: { path: shown.file, folders: ['One'] }, two: { path: table, folders: ['Two'] } },
            },
            app: {
                vault: {
                    getFileByPath: (path: string) => ({ path }),
                    process: vi.fn(async (_file: unknown, change: (text: string) => string) => { stored = change(stored); return stored; }),
                    cachedRead: async () => stored,
                },
                workspace: { getLeavesOfType: (type: string) => (type === 'bases' ? [leaf] : []) },
            },
            setActiveBookId: vi.fn(),
        };
        const service = new TimetableService(plugin as never);
        // As in main.ts: switching the book moves the tables that follow the timeline.
        plugin.setActiveBookId.mockImplementation(async (id: string) => { plugin.settings.activeBookId = id; await service.followTimeline(); });
        vi.mocked(timetableInElement).mockReturnValue({ setLayout: vi.fn() } as never);

        await service.selectBook('two', {} as HTMLElement, 'table');
        expect(stored).toContain('type: radial-timeline-timetable');
        expect(shown).toEqual({ file: table, viewName: 'Radial Timetable' });
        expect(confirmWithErtModal).not.toHaveBeenCalled();
    });

    it('asks once about a changed table when the timeline switches to its book, and opens one that no longer parses', async () => {
        let stored = spreadsheetOnly.replace('file.inFolder("Story")', 'file.inFolder("Two/Act 1")');
        let shown = { file: 'One.base', viewName: 'Radial Timetable' as string | undefined };
        const leaf = {
            view: { containerEl: { contains: () => true } },
            getViewState: () => ({ type: 'bases', state: shown }),
            setViewState: vi.fn(async (state: { state: typeof shown }) => { shown = state.state; }),
        };
        const plugin = {
            settings: {
                books: [{ id: 'two', title: 'Two', sourceFolder: 'Two' }], activeBookId: 'two', timelineScope: 'book',
                timetableFiles: { one: { path: 'One.base', folders: ['One'] }, two: { path: 'Two.base', folders: ['Two'] } },
            },
            app: {
                vault: {
                    getFileByPath: (path: string) => ({ path }),
                    process: vi.fn(async (_file: unknown, change: (text: string) => string) => { stored = change(stored); return stored; }),
                    cachedRead: async () => stored, read: async () => stored,
                },
                workspace: { getLeavesOfType: (type: string) => (type === 'bases' ? [leaf] : []), revealLeaf: vi.fn() },
            },
        };
        const service = new TimetableService(plugin as never);
        (service as unknown as { following: Set<unknown> }).following.add(leaf);
        const switchToTwo = async () => { shown = { file: 'One.base', viewName: 'Radial Timetable' }; await service.followTimeline(); };

        vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(false);
        await switchToTwo();
        await switchToTwo();
        expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
        expect(shown).toEqual({ file: 'Two.base', viewName: undefined });
        expect(stored).not.toContain('radial-timeline-timetable');

        const fresh = new TimetableService(plugin as never);
        (fresh as unknown as { following: Set<unknown> }).following.add(leaf);
        shown = { file: 'One.base', viewName: 'Radial Timetable' };
        vi.mocked(confirmWithErtModal).mockResolvedValue(true);
        await fresh.followTimeline();
        expect(shown).toEqual({ file: 'Two.base', viewName: 'Radial Timetable' });

        // While the question is open, the timeline goes to another book, or the file is renamed: the tab stays where it was.
        const start = { file: 'One.base', viewName: 'Radial Timetable' };
        const twoFile = { path: 'Two.base' };
        plugin.app.vault.getFileByPath = (path: string) => (path === 'Two.base' ? twoFile : { path });
        Object.assign(plugin, { setActiveBookId: async (id: string) => { plugin.settings.activeBookId = id; } });
        plugin.settings.books.push({ id: 'three', title: 'Three', sourceFolder: 'Three' });
        for (const meanwhile of [() => { plugin.settings.activeBookId = 'three'; }, () => { twoFile.path = 'Research.md'; }]) {
            for (const answer of [true, false]) {
                for (const go of [(s: TimetableService) => s.followTimeline(), (s: TimetableService) => s.selectBook('two', {} as HTMLElement, 'table')]) {
                    stored = spreadsheetOnly.replace('file.inFolder("Story")', 'file.inFolder("Two/Act 1")');
                    plugin.settings.activeBookId = 'two';
                    twoFile.path = 'Two.base';
                    shown = start;
                    const asked = new TimetableService(plugin as never);
                    (asked as unknown as { following: Set<unknown> }).following.add(leaf);
                    vi.mocked(confirmWithErtModal).mockReset().mockImplementationOnce(async () => { meanwhile(); return answer; });
                    await go(asked);
                    expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
                    expect(shown).toBe(start);
                }
            }
        }
        plugin.settings.activeBookId = 'two';
        twoFile.path = 'Two.base';

        stored = 'views: [*missing]\n';
        await switchToTwo();
        expect(shown).toEqual({ file: 'Two.base', viewName: undefined });
        vi.mocked(confirmWithErtModal).mockReset();
    });

    it('leaves a whole table, and one that no longer parses, exactly as they are', async () => {
        const whole = 'views:\n  - type: radial-timeline-timetable\n    name: My timetable\n    order:\n      - file.name\n';
        const first = setUp(whole);
        await first.show(first.file);
        expect(first.read()).toBe(whole);
        expect(first.leaf.setViewState).not.toHaveBeenCalled();

        const broken = 'views: [\n  - type: table\n';
        const second = setUp(broken);
        await second.show(second.file);
        expect(second.read()).toBe(broken);
    });
});

describe('a book folder that moves while the table file is broken', () => {
    const table = (group: string) => `filters:\n  and:\n${group}views:\n  - type: radial-timeline-timetable\n    name: Timetable\n`;
    const book = (folder: string) => table(`    - file.inFolder("${folder}")\n`);
    const saga = (folder: string) => table(`    - or:\n        - file.inFolder("${folder}")\n        - file.inFolder("Two")\n`);
    // The tables as Radial Timeline writes them, with every view.
    const names = { timetable: 'Timetable', table: 'Table', notOnTimeline: 'Not on the timeline', actBoard: 'Act board', statusBoard: 'Status board' };
    const realBook = (folder: string) => stringify(buildBookTimetableContent({ sourceFolder: folder }, DEFAULT_SETTINGS as RadialTimelineSettings, names, true));
    const realSaga = (folder: string) => stringify(buildSagaTimetableContent([{ sourceFolder: folder }, { sourceFolder: 'Two' }], DEFAULT_SETTINGS as RadialTimelineSettings, names));

    it.each([
        ['a book', 'one', book, (folder: string) => [folder]],
        ['the saga', 'saga', saga, (folder: string) => [folder, 'Two']],
        ['a book, as written with every view', 'one', realBook, (folder: string) => [folder]],
        ['the saga, as written with every view', 'saga', realSaga, (folder: string) => [folder, 'Two']],
    ])('follows it once the file of %s is repaired, wherever the folder is by then', async (_name, key, content, folders) => {
        const file = { path: 'Table.base' };
        const whole = content('Story');
        const views = whole.slice(whole.indexOf('views:'));
        const unfinished = [
            'filters:\n', 'filters: {}\n', "filters: ''\n", 'filters:\n  and:\n', 'filters:\n  and: []\n', 'filters:\n  and:\n    -\n',
            'filters:\n  and:\n    - or:\n', 'filters:\n  and:\n    - or: []\n', 'filters:\n  and:\n    - or:\n        -\n',
            // The folder is there, but the group after it is cut off.
            whole.slice(0, whole.indexOf('views:')) + '    - or:\n', whole.slice(0, whole.indexOf('views:')) + '    -\n',
        ].map(filters => filters + views);
        // The folder filter alone is missing; the file and view filters around it are there.
        const noFolder = [stringify({ ...parse(whole), filters: { and: ['file.ext == "md"'] } }), stringify({ ...parse(whole), filters: { and: [{ or: [] }, 'file.ext == "md"'] } })];
        // One folder's filter is cut off, at every possible place, or gone: a saga then still names its other book.
        const term = 'file.inFolder("Story")';
        const cutOffText = Array.from({ length: term.length }, (_, length) => stringify(parse(whole, (_key, value: unknown) => value === term ? term.slice(0, length) : value)));
        const missingTerm = key === 'saga' ? [whole.replace(/ *- file\.inFolder\("Story"\)\n/, ''), whole.replace(/ *- file\.inFolder\("Two"\)\n/, '')] : [];
        const cutOffView = [whole + '  - type:\n', whole + '  -\n', whole + '    filters:\n', whole + '    filters:\n      and:\n'];
        // Not YAML, empty, or valid YAML that is only part of the table.
        for (const broken of ['filters: [', 'views: [*missing]\n', '', 'filters:\n', 'views: invalid\n', 'views:\n', whole.slice(0, whole.indexOf('views:')), views, ...unfinished, ...noFolder, ...cutOffText, ...missingTerm, ...cutOffView]) {
            let stored = broken;
            const plugin = {
                settings: { timetableFiles: { [key]: { path: file.path, folders: folders('Story') } } },
                saveSettings: vi.fn(),
                app: { vault: {
                    getFileByPath: () => file,
                    process: async (_file: unknown, change: (text: string) => string) => { stored = change(stored); },
                } },
            };
            const service = new TimetableService(plugin as never) as unknown as { ensureFile: (target: unknown) => Promise<unknown> };
            const open = (folder: string) => service.ensureFile({ key, title: 'Book', folders: folders(folder) });
            await open('Moved');
            expect(stored).toBe(broken);
            await open('Moved again');
            expect(stored).toBe(broken);
            stored = content('Story');
            await open('Moved again');
            expect(stored).toContain('file.inFolder("Moved again")');
            expect(stored).not.toContain('"Story"');
            expect(plugin.settings.timetableFiles[key].folders).toEqual(folders('Moved again'));
        }
    });

    it.each([
        ['an emptied group in a view', (folder: string) => book(folder) + '    filters:\n      and: []\n'],
        ['a bracket in a pattern beside the folder', (folder: string) => table(`    - file.inFolder("${folder}") && !file.name.matches(/^\\(draft/)\n`)],
        ['an apostrophe in a pattern beside the folder', (folder: string) => table(`    - file.inFolder("${folder}") && !file.name.matches(/don't/)\n`)],
    ])('follows at once when the file is whole, %s included', async (_name, content) => {
        let stored = content('Story');
        const file = { path: 'Table.base' };
        const plugin = {
            settings: { timetableFiles: { one: { path: file.path, folders: ['Story'] } } }, saveSettings: vi.fn(),
            app: { vault: { getFileByPath: () => file, process: async (_file: unknown, change: (text: string) => string) => { stored = change(stored); } } },
        };
        const service = new TimetableService(plugin as never) as unknown as { ensureFile: (target: unknown) => Promise<unknown> };
        await service.ensureFile({ key: 'one', title: 'Book', folders: ['Moved'] });
        expect(stored).toBe(content('Moved'));
        expect(plugin.settings.timetableFiles.one.folders).toEqual(['Moved']);
    });

    it('follows the saga again after the author took a book out by hand and the saga did the same', async () => {
        const one = (folder: string) => table(`    - or:\n        - file.inFolder("${folder}")\n`);
        let stored = one('Story');
        const file = { path: 'Table.base' };
        const plugin = {
            settings: { timetableFiles: { saga: { path: file.path, folders: ['Story', 'Two'] } } }, saveSettings: vi.fn(),
            app: { vault: { getFileByPath: () => file, process: async (_file: unknown, change: (text: string) => string) => { stored = change(stored); } } },
        };
        const service = new TimetableService(plugin as never) as unknown as { ensureFile: (target: unknown) => Promise<unknown> };
        await service.ensureFile({ key: 'saga', title: 'Saga', folders: ['Story'] });
        expect(plugin.settings.timetableFiles.saga.folders).toEqual(['Story']);
        await service.ensureFile({ key: 'saga', title: 'Saga', folders: ['Moved'] });
        expect(parse(stored)).toEqual(parse(one('Moved')));
    });

    it.each([
        ['another folder', book('Story/Act 1')],
        ['a condition of their own, brackets and quotes in it', table('    - (file.inFolder("Story (old)") || file.name.contains("(")) && Words > 0\n    - file.name.matches(/"\\(/)\n')],
    ])('still leaves a readable file alone for good when the author changed its filter to %s', async (_name, mine) => {
        let stored = mine;
        const file = { path: 'Table.base' };
        const plugin = {
            settings: { timetableFiles: { one: { path: file.path, folders: ['Story'] } } }, saveSettings: vi.fn(),
            app: { vault: { getFileByPath: () => file, process: async (_file: unknown, change: (text: string) => string) => { stored = change(stored); } } },
        };
        const service = new TimetableService(plugin as never) as unknown as { ensureFile: (target: unknown) => Promise<unknown> };
        await service.ensureFile({ key: 'one', title: 'Book', folders: ['Moved'] });
        expect(stored).toBe(mine);
        expect(plugin.settings.timetableFiles.one.folders).toEqual(['Moved']);
    });
});

describe('selecting a book in a Timetable', () => {
    it('opens the target book in a manually opened table and retains Outline', async () => {
        const source = {} as HTMLElement;
        const container = { contains: vi.fn(() => true) } as unknown as HTMLElement;
        let currentPath = 'custom.base';
        const leaf = {
            view: { containerEl: container },
            getViewState: () => ({ type: 'bases', state: { file: currentPath } }),
            setViewState: vi.fn(async (state: { state: { file: string } }) => { currentPath = state.state.file; }),
        };
        const plugin = {
            app: { workspace: { getLeavesOfType: () => [leaf] } },
            settings: { books: [], activeBookId: 'old', timelineScope: 'book' },
            setActiveBookId: vi.fn(async (id: string) => { plugin.settings.activeBookId = id; }),
        };
        const service = new TimetableService(plugin as never);
        const internals = service as unknown as { resolveTarget: ReturnType<typeof vi.fn>; ensureFile: ReturnType<typeof vi.fn>; timetableViewName: ReturnType<typeof vi.fn> };
        internals.resolveTarget = vi.fn(() => ({ key: 'new' }));
        internals.ensureFile = vi.fn().mockResolvedValue({ path: 'new.base' });
        internals.timetableViewName = vi.fn().mockResolvedValue('Timetable');
        const setLayout = vi.fn();
        vi.mocked(timetableInElement).mockReturnValue({ setLayout } as never);
        await service.selectBook('new', source, 'outline');
        expect(plugin.setActiveBookId).toHaveBeenCalledWith('new');
        expect(leaf.setViewState).toHaveBeenCalledWith(expect.objectContaining({ state: { file: 'new.base', viewName: 'Timetable' } }));
        expect(setLayout).toHaveBeenCalledWith('outline');
    });

    it('carries Book Designer’s temporary Outline to the next book without saving it there', async () => {
        const container = { contains: vi.fn(() => true) } as unknown as HTMLElement;
        let currentPath = 'book-one.base';
        const leaf = {
            view: { containerEl: container },
            getViewState: () => ({ type: 'bases', state: { file: currentPath } }),
            setViewState: vi.fn(async (state: { state: { file: string } }) => { currentPath = state.state.file; }),
        };
        // Book Designer opened Book One in Outline; Book Two's Timetable is saved as Table.
        requestDesigner(leaf as never, 'book-one.base');
        const plugin = {
            app: { workspace: { getLeavesOfType: () => [leaf] }, vault: { getFileByPath: () => null } },
            settings: { books: [], activeBookId: 'one', timelineScope: 'book' },
            setActiveBookId: vi.fn(async (id: string) => { plugin.settings.activeBookId = id; }),
        };
        const service = new TimetableService(plugin as never);
        const internals = service as unknown as { resolveTarget: ReturnType<typeof vi.fn>; ensureFile: ReturnType<typeof vi.fn>; timetableViewName: ReturnType<typeof vi.fn> };
        internals.resolveTarget = vi.fn(() => ({ key: 'two' }));
        internals.ensureFile = vi.fn().mockResolvedValue({ path: 'book-two.base' });
        internals.timetableViewName = vi.fn().mockResolvedValue('Timetable');
        const setLayout = vi.fn();
        const refresh = vi.fn();
        vi.mocked(timetableInElement).mockReturnValue({ setLayout, refresh } as never);
        await service.selectBook('two', {} as HTMLElement, 'outline', 'one');
        expect(setLayout).not.toHaveBeenCalled();
        expect(designerSession(leaf as never).outlinePath).toBe('book-two.base');
        expect(refresh).toHaveBeenCalled();
    });

    it('does not switch the active book when table creation is cancelled', async () => {
        const leaf = { view: { containerEl: { contains: () => true } } };
        const plugin = { app: { workspace: { getLeavesOfType: () => [leaf] } }, settings: {}, setActiveBookId: vi.fn() };
        const service = new TimetableService(plugin as never);
        const internals = service as unknown as { resolveTarget: ReturnType<typeof vi.fn>; ensureFile: ReturnType<typeof vi.fn> };
        internals.resolveTarget = vi.fn(() => ({}));
        internals.ensureFile = vi.fn().mockResolvedValue(null);
        await service.selectBook('new', {} as HTMLElement, 'outline');
        expect(plugin.setActiveBookId).not.toHaveBeenCalled();
    });

    it('remembers a directly opened source timetable without replacing an existing registration', async () => {
        const leaf = {
            view: { containerEl: { contains: () => true } },
            getViewState: () => ({ type: 'bases', state: { file: 'custom.base' } }),
            setViewState: vi.fn().mockResolvedValue(undefined),
        };
        const plugin = {
            app: { workspace: { getLeavesOfType: () => [leaf] }, vault: { getFileByPath: () => ({}) } },
            settings: { books: [{ id: 'old', sourceFolder: 'Story' }], activeBookId: 'old', timelineScope: 'book', timetableFiles: {} },
            setActiveBookId: vi.fn().mockResolvedValue(undefined),
        };
        const service = new TimetableService(plugin as never);
        const internals = service as unknown as { resolveTarget: ReturnType<typeof vi.fn>; ensureFile: ReturnType<typeof vi.fn>; timetableViewName: ReturnType<typeof vi.fn>; remember: ReturnType<typeof vi.fn> };
        internals.resolveTarget = vi.fn(() => ({}));
        internals.ensureFile = vi.fn().mockResolvedValue({ path: 'custom.base' });
        internals.remember = vi.fn().mockResolvedValue(undefined);
        await service.selectBook('new', {} as HTMLElement, 'outline', 'old');
        expect(internals.remember).toHaveBeenCalledWith('old', { path: 'custom.base', folders: ['Story'] });
        internals.remember.mockClear();
        Object.assign(plugin.settings.timetableFiles, { old: { path: 'existing.base', folders: ['Story'] } });
        await service.selectBook('new', {} as HTMLElement, 'outline', 'old');
        expect(internals.remember).not.toHaveBeenCalled();
    });
});

describe('Book Designer destination', () => {
    it('resumes a live Designer in place, preserving selection, filters, layout and an unfinished idea', async () => {
        const leaf = { view:{ containerEl:{} } };
        const workspace = { getLeavesOfType:() => [leaf], getMostRecentLeaf:() => leaf, revealLeaf:vi.fn(), setActiveLeaf:vi.fn() };
        const service = new TimetableService({ app:{ workspace }, registerBasesView:() => true } as never);
        vi.mocked(timetableInElement).mockReturnValue({} as never);
        const state = designerSession(leaf as never);
        Object.assign(state,{ open:true, matrix:true, selected:'thread', query:'mirror', draft:'What if' });
        const before = { ...state };
        expect(await service.openDesigner()).toBe(true);
        expect(workspace.revealLeaf).toHaveBeenCalledWith(leaf);
        expect(state).toEqual(before);
    });
    it('targets the created book and stages the selected note before an asynchronous Bases mount', async () => {
        const leaf = { view:{ containerEl:{} }, setViewState:vi.fn() };
        const workspace = { getLeavesOfType:() => [], getLeaf:() => leaf, revealLeaf:vi.fn(), setActiveLeaf:vi.fn() };
        const plugin = { app:{ workspace }, registerBasesView:() => true, setActiveBookId:vi.fn(),
            settings:{ books:[{ id:'six', title:'VI', sourceFolder:'Six' }], activeBookId:'one' } };
        const service = new TimetableService(plugin as never);
        const ensureFile = vi.fn().mockResolvedValue({ path:'Six.base' });
        Object.assign(service,{ ensureFile, timetableViewName:async () => 'Radial Timetable' });
        vi.mocked(timetableInElement).mockReturnValue(undefined);
        expect(await service.openDesigner('six','scn_abcdef12')).toBe(true);
        expect(ensureFile).toHaveBeenCalledWith(expect.objectContaining({ key:'six' }),true);
        expect(plugin.setActiveBookId).toHaveBeenCalledWith('six');
        expect(leaf.setViewState).toHaveBeenCalledWith(expect.objectContaining({ state:{ file:'Six.base', viewName:'Radial Timetable' } }));
        expect(designerSession(leaf as never)).toMatchObject({ open:true, matrix:false, selected:'scn_abcdef12', revealOnOpen:'scn_abcdef12', outlinePath:'Six.base' });
    });
    it('only changes the destination session and retains a pending idea', () => {
        const first = {} as HTMLElement;
        const second = {} as never;
        designerSession(first).selected = 'keep';
        Object.assign(designerSession(second),{ pick:'old', query:'draft', draft:'Idea' });
        requestDesigner(second,'Story.base');
        expect(designerSession(first).selected).toBe('keep');
        expect(designerSession(second)).toMatchObject({ open:true, pick:undefined, query:'', draft:'Idea' });
    });
});
