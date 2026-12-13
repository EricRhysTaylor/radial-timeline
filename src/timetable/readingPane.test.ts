import { type App, MarkdownView, type TFile, type WorkspaceLeaf } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { adjacentPaneIndex, exchangeCompanion, openFromWheel, pickStackedPane, visibleCompanion } from './readingPane';
import { type LiveTimetable, trackTimetable } from './timetableRegistry';

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe('pickStackedPane', () => {
    // The table fills the top of the right-hand column.
    const table = box(1000, 0, 2000, 600);

    it('finds the note pane below the table in its column', () => {
        expect(pickStackedPane(table, [box(1000, 604, 2000, 1200)])).toBe(0);
    });

    it('also finds one the author moved above the table', () => {
        expect(pickStackedPane(box(1000, 600, 2000, 1200), [box(1000, 0, 2000, 596)])).toBe(0);
    });

    it('ignores panes in another column, and hidden tabs', () => {
        expect(pickStackedPane(table, [box(0, 0, 996, 1200), box(0, 0, 0, 0)])).toBe(-1);
    });

    it('ignores a pane overlapping the table (a tab in the table’s own group)', () => {
        expect(pickStackedPane(table, [box(1000, 40, 2000, 600)])).toBe(-1);
    });

    it('takes the nearest when several are stacked', () => {
        expect(pickStackedPane(table, [box(1000, 900, 2000, 1200), box(1000, 604, 2000, 896)])).toBe(1);
    });

    it('counts a narrower pane that sits mostly under the table', () => {
        expect(pickStackedPane(table, [box(1200, 604, 1800, 1200)])).toBe(0);
    });
});

describe('companion pane', () => {
    it('prefers the nearby right group and ignores hidden tabs', () => {
        const wheel = box(400, 0, 1100, 720);
        expect(adjacentPaneIndex(wheel, [box(0, 0, 399, 720), box(0, 0, 0, 0), box(1104, 0, 1450, 720)])).toBe(2);
        expect(adjacentPaneIndex(wheel, [box(0, 0, 0, 0)])).toBe(-1);
        expect(adjacentPaneIndex(wheel, [box(0, 0, 399, 720)])).toBe(0);
    });
});

describe('opening a scene with a visible Timetable', () => {
    it.each(['wheel', 'table', 'editor'] as const)('keeps both tools visible with an existing copy in the %s group', async group => {
        const root = {};
        const doc = {};
        const file = { path: 'scene.md' } as TFile;
        const element = { ownerDocument: doc, isConnected: true };
        const pane = (bounds: ReturnType<typeof box>) => ({
            parent: {}, getRoot: () => root,
            view: { containerEl: {
                ownerDocument: doc, getBoundingClientRect: () => ({ ...bounds, width: bounds.right - bounds.left }),
                contains: (el: unknown) => el === element
            } }
        });
        const wheel = pane(box(0, 0, 600, 900));
        const table = pane(box(600, 0, 1200, 440));
        const editor = { ...pane(box(600, 445, 1200, 900)), openFile: vi.fn(), getViewState: () => ({}) };
        const existing = pane(box(0, 0, 0, 0));
        existing.parent = { wheel, table, editor }[group].parent;
        Object.setPrototypeOf(existing.view, MarkdownView.prototype);
        Object.assign(existing.view, { file });
        const revealLeaf = vi.fn();
        // SAFE: model only the workspace geometry and tab operations used by openFromWheel.
        const app = { workspace: {
            getLeavesOfType: (type: string) => type === 'bases' ? [table] : type === 'markdown' ? [existing, editor] : [],
            revealLeaf, setActiveLeaf: vi.fn()
        } } as unknown as App;
        const untrack = trackTimetable({ rootEl: element } as unknown as LiveTimetable);
        try {
            await openFromWheel(app, file, element as unknown as Element, undefined, undefined, wheel as unknown as WorkspaceLeaf);
            if (group === 'editor') {
                expect(revealLeaf).toHaveBeenCalledWith(existing);
                expect(editor.openFile).not.toHaveBeenCalled();
            } else {
                expect(revealLeaf).not.toHaveBeenCalled();
                expect(editor.openFile).toHaveBeenCalledWith(file, { active: true });
            }
        } finally {
            untrack();
        }
    });
});

describe('scene exchange', () => {
    function setup() {
        const root = {};
        const doc = {};
        const first = { path: 'first.md' } as TFile;
        const second = { path: 'second.md' } as TFile;
        const pane = (left: number, width: number) => ({
            parent: {}, getRoot: () => root, getViewState: () => ({ pinned: false }),
            view: Object.assign(Object.create(MarkdownView.prototype) as object, {
                file: first, getEphemeralState: () => ({ scroll: 34 }),
                containerEl: { ownerDocument: doc, getBoundingClientRect: () => box(left, 0, left + width, 720) }
            })
        });
        const wheel = pane(0, 600);
        const hidden = pane(601, 0);
        const editor = pane(601, 500);
        const open = vi.fn(async (file: TFile) => { editor.view.file = file; });
        Object.assign(editor, { openFile: open });
        const leaves = [wheel, hidden, editor];
        // SAFE: only pane geometry, current file and openFile are used by the exchange.
        const app = { workspace: { getLeavesOfType: (type: string) => type === 'markdown' ? leaves : [] } } as unknown as App;
        return { app, wheel: wheel as unknown as WorkspaceLeaf, first, second, editor, open, leaves };
    }

    it('reuses the visible tab and passes back the previous reading position', async () => {
        const { app, wheel, first, second, open } = setup();
        const target = visibleCompanion(app, wheel)!;
        const back = await exchangeCompanion(app, wheel, target, second);
        expect(back).toEqual({ file: first, state: { scroll: 34 } });
        await exchangeCompanion(app, wheel, visibleCompanion(app, wheel)!, first, back?.state);
        expect(open).toHaveBeenLastCalledWith(first, { active: true, eState: { scroll: 34 } });
    });

    it('rejects a no-op, a pinned tab, a changed file and an editor closed during a prompt', async () => {
        const { app, wheel, first, second, editor, open, leaves } = setup();
        const target = visibleCompanion(app, wheel)!;
        expect(await exchangeCompanion(app, wheel, target, first)).toBeUndefined();
        editor.getViewState = () => ({ pinned: true });
        expect(await exchangeCompanion(app, wheel, target, second)).toBeUndefined();
        editor.getViewState = () => ({ pinned: false });
        editor.view.file = { path: 'third.md' } as TFile;
        expect(await exchangeCompanion(app, wheel, target, second)).toBeUndefined();
        leaves.pop();
        expect(await exchangeCompanion(app, wheel, target, second)).toBeUndefined();
        expect(open).not.toHaveBeenCalled();
    });

    it('does not trade the reference when the editor fails to load the requested file', async () => {
        const { app, wheel, second, open } = setup();
        open.mockResolvedValueOnce(undefined);
        expect(await exchangeCompanion(app, wheel, visibleCompanion(app, wheel)!, second)).toBeUndefined();
    });
});

describe('opening a scene from a narrow timeline', () => {
    // A timeline pane too narrow to split, with no note open beside it.
    function workspace() {
        const rect = { left: 0, top: 0, right: 600, bottom: 700, width: 600, height: 700 };
        const opened: { leaf: string; file: string }[] = [];
        const leaf = (name: string, parent: object): WorkspaceLeaf => {
            const view = Object.assign(new MarkdownView(), {
                file: undefined as TFile | undefined,
                containerEl: { isConnected: true, ownerDocument: undefined, getBoundingClientRect: () => rect }
            });
            const self = {
                view, parent, getRoot: () => 'root', getViewState: () => ({ type: 'markdown', pinned: false, state: {} }),
                openFile: async (file: TFile) => { view.file = file; opened.push({ leaf: name, file: file.path }); }
            };
            return self as unknown as WorkspaceLeaf;
        };
        const group = {};
        const wheel = leaf('wheel', group);
        const tabs: WorkspaceLeaf[] = [];
        const app = {
            workspace: {
                getLeavesOfType: () => [],
                getLeaf: () => { const tab = leaf('tab' + (tabs.length + 1), group); tabs.push(tab); return tab; },
                createLeafBySplit: () => leaf('split', {}),
                setActiveLeaf: () => {}
            }
        } as unknown as App;
        return { app, wheel, opened };
    }
    const file = (path: string) => ({ path, basename: path }) as TFile;
    const from = { ownerDocument: undefined } as unknown as Element;

    it('opens the scene in a tab and keeps the timeline, then reuses that tab', async () => {
        const { app, wheel, opened } = workspace();
        await openFromWheel(app, file('1 The Warning.md'), from, undefined, undefined, wheel);
        await openFromWheel(app, file('2 The Cipher.md'), from, undefined, undefined, wheel);
        expect(opened).toEqual([{ leaf: 'tab1', file: '1 The Warning.md' }, { leaf: 'tab1', file: '2 The Cipher.md' }]);
    });
});
