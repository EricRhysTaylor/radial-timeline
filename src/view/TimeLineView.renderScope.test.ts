import { CHRONOLOGUE_MODE } from '../modes/definitions/ChronologueMode';
import { NARRATIVE_MODE } from '../modes/definitions/AllScenesMode';
import { describe, expect, it, vi } from 'vitest';
import { Component, type TFile } from 'obsidian';
import { RadialTimelineView } from './TimeLineView';
import type { LegendSection } from './interactions/LegendPanel';
import type RadialTimelinePlugin from '../main';

// Every render replaces the SVG. Listeners, cleanups, and timers bound to the
// old SVG used to be registered on the view itself, so they survived until the
// view closed — one full generation per render. The render scope is a child
// Component that is unloaded at the top of the next render and with the view.

function makeView(): RadialTimelineView {
    const plugin = {
        settings: { currentMode: 'narrative' },
        openScenePaths: new Set<string>(),
        getRendererService: () => undefined
    } as unknown as RadialTimelinePlugin; // SAFE: the constructor reads only these three members; the rest of the plugin is never touched here
    const view = new RadialTimelineView({} as never, plugin);
    view.load();
    return view;
}

function resetRenderScope(view: RadialTimelineView): void {
    (view as unknown as { resetRenderScope: () => void }).resetRenderScope(); // SAFE: exercising the private reset that renderTimeline calls first
}

describe('RadialTimelineView render scope', () => {
    it('keeps Chronologue modes isolated across views and stable across rerenders', () => {
        const first = makeView();
        const second = makeView();
        first.chronologueState.shift = true;
        second.chronologueState.alien = true;
        resetRenderScope(first);
        expect(first.chronologueState).toEqual({ shift: true, alien: false });
        expect(second.chronologueState).toEqual({ shift: false, alien: true });
        first.unload();
        second.unload();
    });

    it('keeps the Narrative runtime view per view and stable across rerenders', () => {
        const first = makeView();
        const second = makeView();
        first.narrativeState.runtime = true;
        resetRenderScope(first);
        expect(first.narrativeState).toEqual({ runtime: true });
        expect(second.narrativeState).toEqual({ runtime: false });
        first.unload();
        second.unload();
    });

    it('exiting Narrative turns off only the departing view\'s runtime view', async () => {
        const first = makeView();
        const second = makeView();
        first.narrativeState.runtime = true;
        second.narrativeState.runtime = true;
        await NARRATIVE_MODE.onExit?.(first);
        expect(first.narrativeState.runtime).toBe(false);
        expect(second.narrativeState.runtime).toBe(true);
        first.unload();
        second.unload();
    });

    it('exiting Chronologue resets only the departing view', async () => {
        const first = makeView();
        const second = makeView();
        first.chronologueState.alien = true;
        second.chronologueState.shift = true;
        first._chronologueShiftCleanup = vi.fn();
        const cleanup = first._chronologueShiftCleanup;
        // This fixture has no SVG: the state lifecycle is independent of mounted markup.
        Object.defineProperty(first, 'containerEl', { value: { querySelector: () => null } });
        await CHRONOLOGUE_MODE.onExit?.(first);
        expect(cleanup).toHaveBeenCalledOnce();
        expect(first._chronologueShiftCleanup).toBeUndefined();
        expect(first.chronologueState).toEqual({ shift: false, alien: false });
        expect(second.chronologueState.shift).toBe(true);
        first.unload();
        second.unload();
    });

    it('is a loaded child Component of the view', () => {
        const view = makeView();
        const scope = view.renderScope;
        expect(scope).toBeInstanceOf(Component);
        expect(view.renderScope).toBe(scope);
    });

    it('runs every registration from the previous render when the next render begins', () => {
        const view = makeView();
        const cleanup = vi.fn();
        const target = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
        const handler = () => {};

        view.renderScope.register(cleanup);
        view.renderScope.registerDomEvent(target as unknown as HTMLElement, 'pointerover', handler);
        expect(target.addEventListener).toHaveBeenCalledWith('pointerover', handler);
        expect(cleanup).not.toHaveBeenCalled();

        resetRenderScope(view);

        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(target.removeEventListener).toHaveBeenCalledWith('pointerover', handler);
    });

    it('hands out a fresh scope after a reset, so the next render starts empty', () => {
        const view = makeView();
        const first = view.renderScope;
        const staleCleanup = vi.fn();
        first.register(staleCleanup);

        resetRenderScope(view);
        const second = view.renderScope;

        expect(second).not.toBe(first);
        expect(staleCleanup).toHaveBeenCalledTimes(1);

        resetRenderScope(view);
        // The stale registration belonged to the first generation only.
        expect(staleCleanup).toHaveBeenCalledTimes(1);
    });

    it('keeps a separate scope for the writing-session panel that resets when the panel is rebuilt', () => {
        const view = makeView();
        const panelCleanup = vi.fn();
        const renderCleanup = vi.fn();
        const v = view as unknown as { sessionPanelScope: Component; resetSessionPanelScope: () => void }; // SAFE: exercising the private panel scope the panel renderer resets
        v.sessionPanelScope.register(panelCleanup);
        view.renderScope.register(renderCleanup);

        v.resetSessionPanelScope();
        expect(panelCleanup).toHaveBeenCalledTimes(1);
        // A panel rebuild must not tear down the SVG's listeners, and vice versa.
        expect(renderCleanup).not.toHaveBeenCalled();
        resetRenderScope(view);
        expect(renderCleanup).toHaveBeenCalledTimes(1);
        expect(panelCleanup).toHaveBeenCalledTimes(1);
    });

    it('unloads the current scope with the view', () => {
        const view = makeView();
        const cleanup = vi.fn();
        view.renderScope.register(cleanup);

        view.unload();

        expect(cleanup).toHaveBeenCalledTimes(1);
    });
});

it('remounts one scene panel and one scoped keyboard handler across redraws', () => {
    const view = makeView();
    const other = makeView();
    const handlers = new Set<unknown>();
    const panels = new Set<object>();
    const doc = {
        addEventListener: (_type: string, handler: unknown) => handlers.add(handler),
        removeEventListener: (_type: string, handler: unknown) => handlers.delete(handler)
    };
    const host = {
        ownerDocument: doc,
        createDiv: () => {
            const root = { remove: () => panels.delete(root) };
            panels.add(root);
            return root;
        }
    };
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
        observe() {}
        disconnect = disconnect;
    });
    const svg = { querySelectorAll: () => [], classList: { toggle: vi.fn() } };
    Object.assign(view.app, { vault: { on: vi.fn() }, workspace: { on: vi.fn(), getLeavesOfType: () => [] } });
    Object.assign(view.plugin, { searchState: { active: false } });
    try {
        for (let render = 0; render < 3; render++) {
            resetRenderScope(view);
            // SAFE: the fixture has no scenes and exercises only the lifecycle of the empty panel.
            view.sceneDetails.mount(host as unknown as HTMLElement, svg as unknown as SVGSVGElement);
            expect(panels.size).toBe(1);
            expect(handlers.size).toBe(1);
        }
        expect(view.sceneDetails).not.toBe(other.sceneDetails);
        view.unload();
        expect(panels.size).toBe(0);
        expect(handlers.size).toBe(0);
        expect(disconnect).toHaveBeenCalledTimes(3);
    } finally {
        vi.unstubAllGlobals();
        other.unload();
    }
});

it('targets the hovered wedge while keeping the reference unchanged until P is pressed', () => {
    const view = makeView();
    const first = { path: 'first.md' } as TFile;
    const second = { path: 'second.md' } as TFile;
    Object.assign(view.app, { vault: { getFileByPath: () => second } });
    const details = view.sceneDetails;
    details.pinned = first;
    const group = (type: string) => ({
        getAttribute: (name: string) => name === 'data-path' ? second.path : type
    }) as Element;
    details.hover(group('Scene'));
    expect(details.target).toBe(second);
    expect(details.pinned).toBe(first);
    details.hover(group('Beat'));
    expect(details.target).toBeUndefined();
    details.leave();
    expect(details.target).toBe(first);
    details.toggle(second);
    expect(details.pinned).toBe(second);
    details.toggle(second);
    expect(details.pinned).toBeUndefined();
    view.unload();
});

it('keeps the Narrative hover target when closing and repinning Scene Details', () => {
    const view = makeView();
    const first = { path: 'first.md' } as TFile;
    const second = { path: 'second.md' } as TFile;
    Object.assign(view.app, { vault: { getFileByPath: () => second } });
    view.sceneData = [{ path: second.path, title: 'Second scene' }];
    const details = view.sceneDetails;
    details.toggle(first);
    details.hover({
        getAttribute: (name: string) => name === 'data-path' ? second.path : 'Scene'
    } as Element);
    expect(details.target).toBe(second);
    expect(details.pinned).toBe(first);

    details.toggle(first);
    expect(details.pinned).toBeUndefined();
    expect(details.target).toBe(second);
    details.toggle(second);
    expect(details.pinned).toBe(second);
    view.unload();
});

it('keeps Timeline Key swatches, pin and missing When warning aligned with the active mode', () => {
    const view = makeView();
    // SAFE: inspect the same sections used by the key without mounting Obsidian chrome.
    const legend = view as unknown as { getTimelineLegendSections(mode: string): LegendSection[] };
    for (const mode of ['progress', 'narrative', 'chronologue']) {
        const rows = legend.getTimelineLegendSections(mode).flatMap(section => section.rows);
        const swatches = rows.map(row => row.swatch).filter(Boolean);
        expect(rows.some(row => row.scenePin)).toBe(true);
        expect(swatches.some(item => item?.fill === 'var(--rt-color-due)')).toBe(mode === 'chronologue');
        expect(swatches).toContainEqual(expect.objectContaining({
            fill: 'var(--interactive-accent)', textColor: 'var(--rt-color-empty)'
        }));
        for (const grade of ['a', 'b', 'c']) {
            expect(swatches).toContainEqual(expect.objectContaining({
                fill: 'var(--rt-grade-' + grade + '-color)', stroke: 'var(--rt-number-grade-border)', textColor: 'var(--rt-color-empty)'
            }));
        }
    }
    view.unload();
});
