import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { MarkdownView, type TFile, type WorkspaceLeaf } from 'obsidian';
import * as readingPane from '../timetable/readingPane';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';
import { RadialTimelineView } from '../view/TimeLineView';
import type RadialTimelinePlugin from '../main';

// Labels need a real document; these tests are about which scene is shown and pinned.
vi.mock('../utils/domTooltip', async original => ({
    ...await original<typeof import('../utils/domTooltip')>(), setAccessibleLabel: vi.fn(), setTooltip: vi.fn()
}));

// Obsidian's community scan flags :has() because it re-matches broadly on every change.
// The wheel's dimming and the pinned-title weight read a data-ert-preview attribute that
// the Scene Details panel stamps on the timeline container instead.

type Host = { dataset: Record<string, string>; ownerDocument: unknown; createDiv: () => Root };
type Root = { hidden: boolean; parentElement: Host; remove: () => void };
type Panel = { root?: Root; right: boolean; pinned?: TFile; syncHost: () => void };

function mountPanel() {
    const plugin = {
        settings: { currentMode: 'narrative' },
        openScenePaths: new Set<string>(),
        getRendererService: () => undefined,
        searchState: { active: false }
    } as unknown as RadialTimelinePlugin; // SAFE: the constructor and mount read only these members
    const view = new RadialTimelineView({} as never, plugin);
    view.load();
    Object.assign(view.app, { vault: { on: vi.fn() }, workspace: { on: vi.fn(), getLeavesOfType: () => [] } });
    const doc = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const host: Host = {
        dataset: {},
        ownerDocument: doc,
        createDiv: () => {
            const root: Root = { hidden: true, parentElement: host, remove: vi.fn() };
            return root;
        }
    };
    const svg = { querySelectorAll: () => [], setAttribute: vi.fn(), getBoundingClientRect: () => ({ left: 0, width: 100 }), classList: { toggle: vi.fn() } };
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    view.sceneDetails.mount(host as unknown as HTMLElement, svg as unknown as SVGSVGElement);
    // SAFE: reaching the private state the CSS reads, without rendering a scene
    const panel = view.sceneDetails as unknown as Panel;
    return { view, host, panel };
}

describe('Scene Details tells the timeline container what it shows', () => {
    it('names the side of an open preview, a pinned panel, and nothing when hidden', () => {
        const { view, host, panel } = mountPanel();
        try {
            const root = panel.root!;
            expect(host.dataset.ertPreview).toBeUndefined();
            root.hidden = false;
            panel.right = true;
            panel.syncHost();
            expect(host.dataset.ertPreview).toBe('right');
            panel.right = false;
            panel.syncHost();
            expect(host.dataset.ertPreview).toBe('left');
            panel.pinned = { path: 'a.md' } as TFile;
            panel.syncHost();
            expect(host.dataset.ertPreview).toBe('pinned');
            panel.pinned = undefined;
            view.sceneDetails.leave();
            expect(root.hidden).toBe(true);
            expect(host.dataset.ertPreview).toBeUndefined();
        } finally {
            view.unload();
            vi.unstubAllGlobals();
        }
    });

    it('hands a pin between the container and the dense shade across redraws and resizes', () => {
        const { view, host, panel } = mountPanel();
        try {
            panel.root!.hidden = false;
            panel.pinned = { path: 'a.md' } as TFile;
            panel.syncHost();
            expect(host.dataset.ertPreview).toBe('pinned');
            const preview = vi.fn();
            view.sceneDetails.onPreviewChange = preview;
            expect(host.dataset.ertPreview).toBeUndefined();
            expect(preview).toHaveBeenLastCalledWith('pinned');
            view.sceneDetails.onPreviewChange = undefined;
            expect(host.dataset.ertPreview).toBe('pinned');
            view.sceneDetails.onPreviewChange = preview;
            panel.pinned = undefined;
            view.sceneDetails.leave();
            expect(preview).toHaveBeenLastCalledWith(undefined);
            expect(host.dataset.ertPreview).toBeUndefined();
            view.sceneDetails.onPreviewChange = undefined;
            expect(host.dataset.ertPreview).toBeUndefined();
        } finally {
            view.unload();
            vi.unstubAllGlobals();
        }
    });

    it('clears the mark when the wheel is redrawn or the view closes', () => {
        const { view, host, panel } = mountPanel();
        try {
            panel.root!.hidden = false;
            panel.syncHost();
            expect(host.dataset.ertPreview).toBe('left');
        } finally {
            view.unload();
            vi.unstubAllGlobals();
        }
        expect(host.dataset.ertPreview).toBeUndefined();
    });

    it('updates the mark wherever the panel shows, hides, pins or changes side', () => {
        const source = readFileSync(resolve(__dirname, 'SceneDetailsPanel.ts'), 'utf8');
        expect(source).toMatch(/root\.hidden = false;\s*this\.syncHost\(\);/);
        expect(source).toMatch(/root\.classList\.toggle\('is-right', this\.right\);\s*this\.syncHost\(\);/);
        expect(source).toMatch(/this\.root\.hidden = true;\s*this\.syncHost\(\);/);
    });
});

describe('Pinned scene exchange', () => {
    it('outlines the painted arc without the extra pointer target at a spoke', () => {
        const { view, panel } = mountPanel();
        try {
            const file = { path: '887.md' } as TFile;
            vi.spyOn(readingPane, 'visibleCompanion').mockReturnValue({ leaf: view.leaf, file, pinned: false });
            const attrs = new Map([['d', 'arc Z pointer'], ['data-ert-painted-d', 'arc']]);
            const path = { getAttribute: (name: string) => attrs.get(name) };
            const outline = { classList: { add: vi.fn() }, setAttribute: vi.fn(), removeAttribute: vi.fn() };
            const layer = { appendChild: vi.fn(), replaceChildren: vi.fn() };
            const svg = { querySelector: () => layer, ownerDocument: { win: { createSvg: () => outline } } };
            let covered = false;
            const group = { querySelector: () => path, getAttribute: (name: string) => name === 'display' && covered ? 'none' : null };
            Object.assign(panel, { svg, groups: new Map([[file.path, [group]]]) });
            let sync = () => {};
            vi.stubGlobal('MutationObserver', class {
                constructor(callback: () => void) { sync = callback; }
                observe() {}
                disconnect() {}
            });
            view.sceneDetails.mark();
            expect(outline.setAttribute).toHaveBeenLastCalledWith('d', 'arc');
            attrs.set('display', 'none');
            sync();
            expect(outline.setAttribute).toHaveBeenLastCalledWith('display', 'none');
            attrs.delete('display');
            covered = true;
            sync();
            expect(outline.setAttribute).toHaveBeenLastCalledWith('display', 'none');
            covered = false;
            attrs.delete('data-ert-painted-d');
            attrs.set('d', 'resting arc');
            sync();
            expect(outline.removeAttribute).toHaveBeenCalledWith('display');
            expect(outline.setAttribute).toHaveBeenLastCalledWith('d', 'resting arc');
        } finally {
            view.unload();
            vi.restoreAllMocks();
            vi.unstubAllGlobals();
        }
    });

    it.each(['success', 'failure', 'repinned'])('follows the editor before openFile settles (%s)', async result => {
        const { view, panel } = mountPanel();
        try {
            const reference = { path: '679.md' } as TFile;
            const previous = { path: '696.md' } as TFile;
            const other = { path: '680.md' } as TFile;
            const editor = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { file: previous });
            const leaf = { view: editor } as WorkspaceLeaf;
            let paint = () => {};
            const win = { requestAnimationFrame: (fn: () => void) => { paint = fn; return 1; }, cancelAnimationFrame: vi.fn() };
            Object.assign(panel.root!, { ownerDocument: { win } });
            Object.assign(panel, { pinned: reference, isScene: () => true });
            vi.spyOn(view.sceneDetails, 'refresh').mockImplementation(() => {});
            vi.spyOn(view.sceneDetails, 'mark').mockImplementation(() => {});
            vi.spyOn(readingPane, 'visibleCompanion').mockReturnValue({ leaf, file: previous, pinned: false });
            let finish!: () => void;
            const pending = new Promise<void>(resolve => { finish = resolve; });
            vi.spyOn(readingPane, 'exchangeCompanion').mockImplementation(async () => {
                await pending;
                return result === 'success' ? { file: previous, state: {} } : undefined;
            });
            // SAFE: exercise the same handler as the swap button without an Obsidian window.
            const swapping = (view.sceneDetails as unknown as { swap(): Promise<void> }).swap();
            await Promise.resolve();
            expect(panel.pinned).toBe(reference);
            editor.file = reference;
            paint();
            expect(panel.pinned).toBe(previous);
            if (result === 'repinned') panel.pinned = other;
            finish();
            await swapping;
            expect(panel.pinned).toBe(result === 'success' ? previous : result === 'failure' ? reference : other);
            expect(win.cancelAnimationFrame).toHaveBeenCalledWith(1);
        } finally {
            view.unload();
            vi.restoreAllMocks();
            vi.unstubAllGlobals();
        }
    });
});

describe('Timeline CSS has no :has() rules', () => {
    const css = (name: string) => readFileSync(resolve(__dirname, '../styles', name), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '');

    it.each(['scenes.css', 'grid.css'])('%s matches by classes and siblings', name => {
        expect(css(name)).not.toContain(':has(');
    });

    it('dims the far half of the wheel from the container mark', () => {
        const scenes = css('scenes.css');
        expect(scenes).toContain('.radial-timeline-container[data-ert-preview="right"] > .radial-timeline-svg[data-ert-preview-sides] [data-ert-preview-side="right"]');
        expect(scenes).toContain('.radial-timeline-container[data-ert-preview="left"] > .radial-timeline-svg[data-ert-preview-sides] [data-ert-preview-side="left"]');
        expect(scenes).toContain('.radial-timeline-container[data-ert-preview="pinned"] .rt-scene-group:hover .rt-scene-title');
    });

    it("still dims Shift's hovered and locked scenes under the panel", () => {
        // Run the bundled rules so :is() specificity and file order both count.
        const svg = {
            ...cascadeNode('svg', 'radial-timeline-svg'),
            attributes: { 'data-shift-mode': 'active', 'data-ert-preview-sides': 'true' },
        };
        for (const side of ['left', 'right']) {
            const host = { ...cascadeNode('div', 'radial-timeline-container'), attributes: { 'data-ert-preview': side } };
            for (const state of ['rt-shift-hover', 'rt-shift-locked']) {
                const opacity = (position: string) => cascade([host, svg, {
                    ...cascadeNode('g', 'rt-scene-group', state),
                    attributes: { 'data-item-type': 'Scene', 'data-ert-preview-side': position },
                }], ['opacity']).won.opacity;
                expect(opacity(side)).toBe('0.13');
                expect(opacity(side === 'left' ? 'right' : 'left')).toBe('1');
            }
        }
    });
});

describe('The header button after a finger tap', () => {
    const tapped = { path: 'Book/3 Tragedy.md' } as TFile;
    const sceneGroup = { getAttribute: (name: string) => name === 'data-path' ? tapped.path : 'Scene' } as unknown as Element;

    function pressButton(pointerType: string, stillShowing: boolean) {
        const { view, panel } = mountPanel();
        try {
            let press = () => undefined as unknown;
            const el = { dataset: {}, addClass: vi.fn(), setAttribute: vi.fn(), createSpan: vi.fn(() => ({})), set onclick(run: () => unknown) { press = run; } };
            Object.assign(view.app, { workspace: { ...view.app.workspace, setActiveLeaf: vi.fn(), getLeavesOfType: () => [] },
                vault: { on: vi.fn(), getFileByPath: (path: string) => path === tapped.path ? tapped : { path } } });
            const details = view.sceneDetails;
            const toggle = vi.spyOn(details, 'toggle').mockImplementation(() => undefined);
            vi.spyOn(details, 'refresh').mockImplementation(() => undefined);
            Object.assign(panel, { narrative: ['Book/1 Warning.md'] });
            details.addToolbarButton({ createEl: () => el } as unknown as HTMLElement);
            details.hover(sceneGroup, { pointerType, clientX: 0 } as unknown as MouseEvent);
            if (!stillShowing) details.leave();
            press();
            return (toggle.mock.calls[0]?.[0] as TFile | undefined)?.path;
        } finally {
            view.unload();
            vi.unstubAllGlobals();
        }
    }

    it('pins the scene the finger brought up', () => {
        expect(pressButton('touch', true)).toBe(tapped.path);
    });

    it('still pins the first scene with a mouse, whose hover ends before it reaches the button', () => {
        expect(pressButton('mouse', false)).toBe('Book/1 Warning.md');
    });
});

describe('Scene Details beside a timeline in another mode', () => {
    it('steps through Progress in story order when Chronologue was chosen last', () => {
        const { view, panel } = mountPanel();
        try {
            view.currentMode = 'progress';
            view.plugin.settings.currentMode = 'chronologue';
            view.sceneData = [
                { itemType: 'Scene', title: '1 Later', path: '1.md', date: '', actNumber: 1, when: new Date(2026, 4, 1) },
                { itemType: 'Scene', title: '2 Earlier', path: '2.md', date: '', actNumber: 1, when: new Date(2026, 0, 1) },
            ];
            expect((panel as unknown as { ordered(): string[] }).ordered()).toEqual(['1.md', '2.md']); // SAFE: the order the panel's arrows step through
        } finally { view.unload(); vi.unstubAllGlobals(); }
    });
});
