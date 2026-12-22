import { designerSession, requestDesigner } from './designerSession';
import { describe, expect, it, vi } from 'vitest';
import { TimetableService } from './TimetableService';
import { timetableInElement } from './timetableRegistry';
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

    it('adopts the table of the book even after its Timetable view was deleted, and offers no second file', async () => {
        const file = { path: 'Radial Timeline/Timetables/Book.base' };
        const plugin = {
            settings: { timetableFiles: {} },
            app: { vault: { getFileByPath: vi.fn(() => file), cachedRead: vi.fn().mockResolvedValue('filters:\n  and:\n    - file.inFolder("Story")\nviews:\n  - type: table\n    name: Spreadsheet\n') } },
            saveSettings: vi.fn().mockResolvedValue(undefined),
        };
        const service = new TimetableService(plugin as never);
        const ensureFile = (service as unknown as { ensureFile: (target: unknown) => Promise<unknown> }).ensureFile.bind(service);
        expect(await ensureFile({ key: 'book-id', title: 'Book', folders: ['Story'] })).toBe(file);
        expect(plugin.settings.timetableFiles).toEqual({ 'book-id': { path: file.path, folders: ['Story'] } });
        expect(confirmWithErtModal).not.toHaveBeenCalled();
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
        internals.resolveTarget = vi.fn(() => ({ key: 'book' }));
        internals.ensureFile = vi.fn().mockResolvedValue({ path: 'book.base' });
        internals.show = vi.fn().mockResolvedValue(undefined);
        vi.mocked(ensureActiveBookFolder).mockResolvedValueOnce({ id: 'book' } as never);
        await service.open();
        expect(internals.show).toHaveBeenCalledWith({ path: 'book.base' });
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
        expect(show).toHaveBeenCalledWith({ path: 'Story.base' });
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
        const show = (service as unknown as { show: (target: unknown) => Promise<void> }).show.bind(service);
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
            setActiveBookId: vi.fn().mockResolvedValue(undefined),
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
            setActiveBookId: vi.fn().mockResolvedValue(undefined),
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
        expect(designerSession(leaf as never)).toMatchObject({ open:true, matrix:false, selected:'scn_abcdef12', outlinePath:'Six.base' });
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
