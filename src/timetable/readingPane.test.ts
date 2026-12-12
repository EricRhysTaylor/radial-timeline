import { type App, MarkdownView, type TFile, type WorkspaceLeaf } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { adjacentPaneIndex, exchangeCompanion, pickStackedPane, visibleCompanion } from './readingPane';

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
