import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { TFile } from 'obsidian';
import { RadialTimelineView } from '../view/TimeLineView';
import type RadialTimelinePlugin from '../main';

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
    const svg = { querySelectorAll: () => [], setAttribute: vi.fn(), classList: { toggle: vi.fn() } };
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
        expect(source).toMatch(/root\.toggleClass\('is-pinned', !!file\);\s*this\.syncHost\(\);/);
        expect(source).toMatch(/root\.classList\.toggle\('is-right', this\.right\);\s*this\.syncHost\(\);/);
        expect(source).toMatch(/this\.root\.hidden = true;\s*this\.syncHost\(\);/);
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
        // Class, attribute and pseudo-class count; the selectors compared have no ids.
        const specificity = (selector: string) =>
            (selector.replace(/\[[^\]]*\]/g, ' [a] ').match(/\.[\w-]+|\[a\]|:(?!:)[\w-]+/g) ?? []).length;
        const scenes = css('scenes.css');
        const timeline = css('timeline.css');
        const dim = scenes.match(/([^{}]+)\{\s*opacity: 0\.13;/)![1].split(',').map(s => s.trim());
        const shift = timeline.match(/([^{}]+)\{\s*opacity: 1;\s*transition: none;/)![1].split(',').map(s => s.trim());
        expect(shift).toContain('.radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked');
        const strongestShift = Math.max(...shift.map(specificity));
        for (const selector of dim) expect(specificity(selector)).toBeGreaterThanOrEqual(strongestShift);
        // A tie goes to the later file.
        const bundle = readFileSync(resolve(__dirname, '../../scripts/bundle-css.mjs'), 'utf8');
        expect(bundle.indexOf("'scenes.css'")).toBeGreaterThan(bundle.indexOf("'timeline.css'"));
    });
});
