import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHRONOLOGUE_MODE } from '../modes/definitions/ChronologueMode';
import { NARRATIVE_MODE } from '../modes/definitions/AllScenesMode';
import { describe, expect, it, vi } from 'vitest';
import { Component, type TFile } from 'obsidian';
import { en } from '../i18n/locales/en';
import { RadialTimelineView } from './TimeLineView';
import { SceneHoverShade } from './interactions/SceneHoverShade';
import { openLens } from './interactions/SceneLens';
import { SceneInteractionManager } from './interactions/SceneInteractionManager';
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

    it.each([false, true])('opens Heatmap directly from Runtime with saved Heatmap %s', async saved => {
        const view = makeView();
        const refresh = vi.spyOn(view, 'refreshTimeline').mockImplementation(() => {});
        const save = vi.fn().mockResolvedValue(undefined);
        Object.assign(view.plugin, { saveSettings: save });
        Object.assign(view.app, { workspace: { getLeavesOfType: () => [{ view }] } });
        view.plugin.settings.pulseHeatmap = saved;
        const button = () => ({ classList: { toggle: vi.fn() }, setAttribute: vi.fn() });
        const heatmap = button();
        Object.assign(view, { narrativeRuntimeBtn: button(), narrativeHeatmapBtn: heatmap });
        view.narrativeState.runtime = true;
        view.syncNarrativeSubNav(view.narrativeState);
        expect(heatmap.setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'false');
        view.narrativeSubNav = {
            toggleRuntime: ({ refresh: redraw = true } = {}) => {
                view.narrativeState.runtime = !view.narrativeState.runtime;
                view.syncNarrativeSubNav(view.narrativeState);
                if (redraw) view.refreshTimeline();
            }
        };
        // SAFE: exercise the private header action without creating a workspace tab.
        const nav = view as unknown as { setPulseHeatmap(on: boolean): Promise<void> };
        await nav.setPulseHeatmap(true);
        expect(view.narrativeState.runtime).toBe(false);
        expect(view.plugin.settings.pulseHeatmap).toBe(true);
        expect(heatmap.setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'true');
        expect(save).toHaveBeenCalledTimes(saved ? 0 : 1);
        expect(refresh).toHaveBeenCalledOnce();
        await nav.setPulseHeatmap(false);
        expect(heatmap.setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'false');
        expect(view.plugin.settings.pulseHeatmap).toBe(false);
        view.unload();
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
    const svg = {
        querySelectorAll: () => [],
        setAttribute: vi.fn(),
        classList: { toggle: vi.fn() },
        getBoundingClientRect: () => ({ left: 0, width: 100 })
    };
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

it('keeps P (including CapsLock) and Escape working when a timeline header control has focus', () => {
    const view = makeView();
    const sceneFile = { path: 'first.md' } as TFile;
    let keydown: ((event: KeyboardEvent) => void) | undefined;
    const headerButton = { closest: () => null } as unknown as HTMLElement;
    const containerEl = { contains: (node: unknown) => node === headerButton } as unknown as HTMLElement;
    Object.defineProperty(view, 'containerEl', { value: containerEl });
    const doc = {
        body: { closest: () => null },
        querySelector: () => null,
        addEventListener: (type: string, handler: (event: KeyboardEvent) => void) => {
            if (type === 'keydown') keydown = handler;
        },
        removeEventListener: vi.fn()
    };
    const host = {
        ownerDocument: doc,
        contains: () => false,
        createDiv: () => ({ contains: () => false, remove: vi.fn() })
    };
    const svg = {
        querySelectorAll: () => [],
        setAttribute: vi.fn(),
        classList: { toggle: vi.fn(), remove: vi.fn() },
        getBoundingClientRect: () => ({ left: 0, width: 100 })
    };
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    Object.assign(view.app, {
        vault: { on: vi.fn(), getFileByPath: () => sceneFile },
        workspace: { on: vi.fn(), getLeavesOfType: () => [], getActiveViewOfType: () => view }
    });
    Object.assign(view.plugin, { searchState: { active: false } });
    try {
        view.sceneDetails.mount(host as unknown as HTMLElement, svg as unknown as SVGSVGElement);
        vi.spyOn(view.sceneDetails as unknown as { refresh: () => void }, 'refresh').mockImplementation(() => {});
        view.sceneDetails.hover({ getAttribute: (name: string) => name === 'data-path' ? sceneFile.path : 'Scene' } as Element);
        const toggleSpy = vi.spyOn(view.sceneDetails, 'toggle').mockImplementation(file => {
            view.sceneDetails.pinned = view.sceneDetails.pinned === file ? undefined : file;
        });
        const makeKey = (key: string, target: unknown = headerButton) => ({
            key, target, defaultPrevented: false, isComposing: false,
            altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false,
            preventDefault: vi.fn(), stopPropagation: vi.fn()
        }) as unknown as KeyboardEvent;

        // Non-element target (Document) must not throw.
        expect(() => keydown?.(makeKey('p', doc))).not.toThrow();
        expect(toggleSpy).not.toHaveBeenCalled();
        // CapsLock P while focus is on a header button pins the hovered scene.
        keydown?.(makeKey('P'));
        expect(view.sceneDetails.pinned).toBe(sceneFile);
        // Escape while focus is on a header button unpins it.
        keydown?.(makeKey('Escape'));
        expect(view.sceneDetails.pinned).toBeUndefined();
    } finally {
        view.unload();
        vi.unstubAllGlobals();
    }
});

it('only measures the Chronologue rim on a live shade change, never on teardown', () => {
    const view = makeView();
    setMode(view, 'chronologue');
    const getBBox = vi.fn(() => ({ x: 20, width: 5 }));
    const tick = { getBBox, setAttribute: vi.fn() };
    const win = { createSvg: () => ({ classList: { add: vi.fn() } }) };
    const svg = {
        isConnected: true, ownerDocument: { defaultView: win, win },
        getAttribute: () => null, appendChild: vi.fn(), querySelector: () => null,
        querySelectorAll: (selector: string) => selector.includes('.rt-chronological-outer-ticks') ? [tick] : []
    } as unknown as SVGSVGElement; // SAFE: a connected wheel with one measurable rim tick
    Object.assign(view.sceneDetails, { svg });
    const create = vi.spyOn(SceneHoverShade, 'create').mockReturnValue({ preview: vi.fn() } as unknown as SceneHoverShade);
    try {
        new SceneInteractionManager(view, svg, 3);
        expect(view.sceneDetails.onPreviewChange).toBeDefined();
        resetRenderScope(view);
        expect(view.sceneDetails.onPreviewChange).toBeUndefined();
        expect(getBBox).not.toHaveBeenCalled();

        new SceneInteractionManager(view, svg, 3);
        view.sceneDetails.onPreviewChange = undefined;
        expect(getBBox).toHaveBeenCalledTimes(1);
    } finally {
        view.unload();
        create.mockRestore();
    }
});

it.each(['sweep', 'pause', 'late timer'])('uses only a real pause to reset the sweep boundary (%s)', motion => {
    const items = Array.from({ length: 1000 }, (_, i) => ({
        startAngle: i * Math.PI / 500, endAngle: (i + 1) * Math.PI / 500,
    }));
    const groups = items.map(() => ({ contains: () => true }));
    const stretch = { items, groups };
    let angle = items[115].startAngle + Math.PI / 1000;
    let lens = openLens(items, 115, angle, 0.18);
    const lenses = new Map([[stretch, lens]]);
    const reset = vi.fn();
    let clock = 0;
    let fire: (() => void) | undefined;
    const win = {
        performance: { now: () => clock },
        setTimeout: (fn: () => void) => { fire = fn; return 1; },
        clearTimeout: () => { fire = undefined; },
    };
    // SAFE: use the real pointer boundary check with a synthetic ring and no paint.
    const manager = Object.assign(Object.create(SceneInteractionManager.prototype), {
        svg: { ownerDocument: { defaultView: win } }, isExpansionOn: () => true,
        lenses, ringStretch: () => stretch, pointerAngle: () => angle, rafId: 1, lensTimer: null,
        resetAngularRedistribution: reset, restingScene: () => null,
    }) as SceneInteractionManager;
    for (const index of [115, 116, 117, 118, 117, 116, 115]) {
        const target = lens.slices.find(s => s.index === index)!;
        angle = (target.startAngle + target.endAngle) / 2;
        Object.assign(manager, { currentGroup: groups[index] });
        manager.onMouseMove({ timeStamp: clock } as MouseEvent);
        if (reset.mock.calls.length) break;
        lens = openLens(items, index, angle, 0.18, lens);
        lenses.set(stretch, lens);
        clock += motion === 'sweep' ? 20 : motion === 'pause' ? 120 : 300;
        if (motion !== 'sweep') fire?.();
    }
    expect(reset).toHaveBeenCalledTimes(motion === 'pause' ? 0 : 1);
});

it('resolves a lane mark after a lens closes and leaves the highlight on an empty gap', () => {
    const group = { querySelector: () => ({ id: 'scene-7' }) };
    const lane = { getAttribute: () => '2' };
    const mark = { getAttribute: () => '7.md', closest: (s: string): unknown =>
        s === '.rt-scene-group' ? null : s === '.ert-character-lanes' ? lane : mark };
    const hit = vi.fn().mockReturnValueOnce(mark).mockReturnValue(null);
    const svg = {
        ownerDocument: { elementFromPoint: hit },
        contains: (el: unknown) => el === group || el === mark,
        querySelector: (selector: string) => selector.includes('[data-ring="2"][data-path="7.md"]') ? group : null,
    };
    const onSceneHover = vi.fn(), onSceneLeave = vi.fn();
    // SAFE: exercise the actual exit hit-test, with a lens already open, without painting the wheel.
    const manager = Object.assign(Object.create(SceneInteractionManager.prototype), {
        svg, currentGroup: { contains: () => true }, lenses: new Map([[1, {}]]), outsideLens: () => true,
        resetAngularRedistribution: vi.fn(), onSceneHover, onSceneLeave,
    }) as SceneInteractionManager;
    const event = { clientX: 5, clientY: 4 } as MouseEvent;
    manager.onMouseMove(event);
    expect(onSceneHover).toHaveBeenCalledWith(group, 'scene-7', event);
    manager.onMouseMove(event);
    expect(onSceneLeave).toHaveBeenCalledOnce();
});

it('does not leak renderScope cleanups per pointermove frame in SceneInteractionManager', () => {
    const view = makeView();
    const registerSpy = vi.spyOn(view.renderScope, 'register');
    let nextFrame = 1;
    const queued: FrameRequestCallback[] = [];
    const popoutWin = {
        requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
            queued.push(cb);
            return nextFrame++;
        }),
        cancelAnimationFrame: vi.fn(),
        createSvg: () => ({ classList: { add: vi.fn() } })
    };
    const svg = {
        getAttribute: () => null,
        appendChild: vi.fn(),
        querySelector: () => null,
        querySelectorAll: () => [],
        ownerDocument: { defaultView: popoutWin, win: popoutWin }
    } as unknown as SVGSVGElement;

    const manager = new SceneInteractionManager(view, svg, 3);
    const initialRegistrations = registerSpy.mock.calls.length;

    for (let i = 0; i < 5; i++) {
        manager.onMouseMove({} as MouseEvent);
        queued.shift()?.(0);
    }

    expect(popoutWin.requestAnimationFrame).toHaveBeenCalledTimes(5);
    expect(registerSpy.mock.calls.length).toBe(initialRegistrations);

    // Queue an in-flight popout frame, then unload: cancels on popoutWin (never main window).
    manager.onMouseMove({} as MouseEvent);
    view.unload();
    expect(popoutWin.cancelAnimationFrame).toHaveBeenCalledWith(6);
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
        const sections = legend.getTimelineLegendSections(mode);
        const rows = sections.flatMap(section => section.rows);
        const swatches = rows.map(row => row.swatch).filter(Boolean);
        expect(sections.at(-1)?.rows[0].scenePin).toBe(true);
        const controls = sections.find(section => section.rows.some(row => row.icon === 'panel-left'))?.rows;
        expect(controls).toEqual(expect.arrayContaining([
            expect.objectContaining({ scenePin: true }),
            expect.objectContaining({ icon: 'chevron-left', pairedIcon: 'chevron-right' }),
            expect.objectContaining({ icon: 'arrow-left-right' }),
            expect.objectContaining({ icon: 'panel-left', pairedIcon: 'panel-right' }),
            expect.objectContaining({ icon: 'x', detail: 'Esc' }),
        ]));
        expect(swatches.some(item => item?.fill === 'var(--rt-color-due)')).toBe(mode === 'chronologue');
        // Each detail is the locale's own string, so a translation reaches the key.
        expect(controls?.find(row => row.scenePin)?.detail).toBe(en.ui.timeLineView.legendPinDetail.replace('{{rightClick}}', en.ui.sceneDetails.rightClick));
        expect(controls?.find(row => row.icon === 'x')?.detail).toBe(en.ui.timeLineView.legendCloseDetail);
        if (mode === 'chronologue') {
            expect(rows.find(row => row.label === en.ui.timeLineView.legendMissingDate)?.detail).toBe(en.ui.timeLineView.legendMissingDateDetail);
        }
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

// Progress shares the Narrative hover. Each test goes through the real call site.
function setMode(view: RadialTimelineView, mode: string) {
    (view as unknown as { _currentMode: string })._currentMode = mode; // SAFE: the setter redraws the key and mode buttons, which this fixture has none of
}

/** One scene wedge on the wheel, drawn once. */
function sceneWedge(path: string) {
    const wedge = { id: 'scene-1', classList: { add: vi.fn(), remove: vi.fn() }, getAttribute: (name: string) => name === 'd' ? 'M 0 0 L 1 1' : null };
    const attrs: Record<string, string> = { 'data-item-type': 'Scene', 'data-path': path };
    return {
        getAttribute: (name: string) => attrs[name] ?? null, // SAFE: the DOM answers null for a missing attribute
        querySelector: (selector: string) => selector === '.rt-scene-path' ? wedge : null
    } as unknown as Element;
}

it('marks the Progress wheel to dim by side, as Narrative and Chronologue do, and leaves Gossamer to its half-disc', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    try {
        for (const [mode, marked] of [['progress', true], ['narrative', true], ['chronologue', true], ['gossamer', false]] as const) {
            const view = makeView();
            setMode(view, mode);
            Object.assign(view.app, { vault: { on: vi.fn() }, workspace: { on: vi.fn(), getLeavesOfType: () => [] } });
            Object.assign(view.plugin, { searchState: { active: false } });
            const attrs = new Map<string, string>();
            const svg = {
                querySelectorAll: () => [],
                setAttribute: (key: string, value: string) => attrs.set(key, value),
                classList: { toggle: vi.fn() },
                getBoundingClientRect: () => ({ left: 0, width: 100 })
            };
            const host = { ownerDocument: { addEventListener: vi.fn(), removeEventListener: vi.fn() }, createDiv: () => ({ remove: vi.fn() }) };
            view.sceneDetails.mount(host as unknown as HTMLElement, svg as unknown as SVGSVGElement);
            expect(attrs.has('data-ert-preview-sides')).toBe(marked);
            view.unload();
        }
    } finally {
        vi.unstubAllGlobals();
    }
});

it('traces the hovered scene in Progress, Narrative and Chronologue, and traces it again when the details unpin', () => {
    for (const [mode, traced, relit] of [['progress', true, true], ['narrative', true, true], ['chronologue', true, true], ['gossamer', false, false]] as const) {
        const view = makeView();
        setMode(view, mode);
        const group = sceneWedge('first.md');
        const outlines: unknown[] = [];
        const edges = new Set<unknown>();
        const layer = { insertBefore: (outline: unknown) => outlines.push(outline), querySelector: () => null };
        const win = {
            requestAnimationFrame: vi.fn(() => 1),
            cancelAnimationFrame: vi.fn(),
            createSvg: () => {
                const el = { classList: { add: vi.fn() }, setAttribute: vi.fn(), appendChild: (edge: unknown) => edges.add(edge), remove: () => edges.delete(el) };
                return el;
            }
        };
        const svg = {
            getAttribute: () => null,
            appendChild: vi.fn(),
            classList: { add: vi.fn(), remove: vi.fn(), contains: () => false },
            querySelector: (selector: string) => selector === '#timeline-scene-layer' ? layer : null,
            querySelectorAll: (selector: string) => selector.startsWith('.rt-scene-group[data-path=') ? [group] : [],
            ownerDocument: { defaultView: win, win }
        } as unknown as SVGSVGElement;
        Object.assign(view.plugin.settings, { enableSceneTitleAutoExpand: false });
        const manager = new SceneInteractionManager(view, svg, 3);
        manager.onSceneHover(group, 'scene-1');
        expect(edges.size).toBe(traced ? 1 : 0);
        manager.onSceneLeave();
        expect(edges.size).toBe(0);
        view.sceneDetails.onPinStateChange?.('unpinned', group);
        expect(edges.size).toBe(relit ? 1 : 0);
        // One group for the life of the wheel: adding or removing it restyles every layer drawn after it.
        expect(outlines).toHaveLength(traced ? 1 : 0);
        view.unload();
    }
});

type Made = { tag: string; attrs: Record<string, string>; children: Made[]; removed: boolean };

/** Hover a scene over bands drawn above the scenes; reports where the outline and its copy went. */
function hoverOverBands(mode: string, bands: Array<{ r: string; width: string; group: unknown }>) {
    const view = makeView();
    setMode(view, mode);
    const group = sceneWedge('first.md');
    const make = (tag: string, attrs: Record<string, string> = {}): Made & Record<string, unknown> => {
        const el: Made & Record<string, unknown> = { tag, attrs: { ...attrs }, children: [], removed: false };
        Object.assign(el, {
            classList: { add: (c: string) => { el.attrs.class = c; } },
            setAttribute: (k: string, v: string) => { el.attrs[k] = v; },
            getAttribute: (k: string) => el.attrs[k] ?? null,
            appendChild: (child: Made) => { el.children.push(child); },
            prepend: (child: Made) => { el.children.unshift(child); },
            remove: () => { el.removed = true; },
            cloneNode: () => {
                const copy = make(tag, el.attrs);
                copy.children = [...el.children];
                return copy;
            }
        });
        return el;
    };
    const win = {
        requestAnimationFrame: vi.fn(() => 1),
        cancelAnimationFrame: vi.fn(),
        createSvg: (tag: string, options?: { attr?: Record<string, string> }) => make(tag, options?.attr)
    };
    const inLayer: Made[] = [];
    const layer = { insertBefore: (el: Made) => inLayer.push(el), querySelector: () => null };
    const bandEls = bands.map(band => ({
        getAttribute: (name: string) => ({ r: band.r, 'stroke-width': band.width } as Record<string, string>)[name] ?? null,
        closest: () => band.group
    }));
    const svg = {
        getAttribute: () => null,
        appendChild: vi.fn(),
        classList: { add: vi.fn(), remove: vi.fn(), contains: () => false },
        querySelector: (selector: string) => selector === '#timeline-scene-layer' ? layer : null,
        querySelectorAll: (selector: string) => selector.startsWith('.rt-scene-group[data-path=') ? [group]
            : selector.includes('.rt-backdrop-ring-background') ? bandEls : [],
        ownerDocument: { defaultView: win, win }
    } as unknown as SVGSVGElement;
    Object.assign(view.plugin.settings, { enableSceneTitleAutoExpand: false });
    const manager = new SceneInteractionManager(view, svg, 3);
    manager.onSceneHover(group, 'scene-1');
    return { view, manager, inLayer, group };
}

/** A band's group, which records what is placed right after it. */
function bandGroup() {
    const next = { tag: 'next' };
    const placed: Array<[Made, unknown]> = [];
    return { next, placed, group: { nextSibling: next, parentNode: { insertBefore: (el: Made, ref: unknown) => placed.push([el, ref]) } } };
}

/** The copy's clip, checked, and its path. */
function clipOf(copy: Made): string {
    const clip = copy.children[0];
    expect(clip.tag).toBe('clipPath');
    expect(copy.attrs['clip-path']).toBe(`url(#${clip.attrs.id})`);
    expect(clip.children[0].attrs['clip-rule']).toBe('evenodd');
    expect(copy.attrs.class).toBe('ert-scene-expansion-outline');
    expect(copy.children.slice(1).map(edge => edge.attrs.d)).toEqual(['M 0 0 L 1 1']);
    return clip.children[0].attrs.d;
}

it("draws the hovered scene's edges on Chronologue's backdrop band above the band, and clears them on leave", () => {
    const ring = bandGroup();
    // Drawn before the backdrop ring, so the copy still goes after the ring.
    const micro = { group: { parentNode: { insertBefore: () => { throw new Error('placed under the backdrop ring'); } } } };
    const { view, manager, inLayer } = hoverOverBands('chronologue', [
        { r: '505', width: '15', group: micro.group },
        { r: '563.33', width: '20', group: ring.group }
    ]);

    // The outline stays under the number badges; a copy goes right above the band.
    expect(inLayer).toHaveLength(1);
    expect(ring.placed).toHaveLength(1);
    const [copy, ref] = ring.placed[0];
    expect(ref).toBe(ring.next);
    // Clipped to the bands, half a unit either side: the ring outside a band and the ring inside it both meet it.
    const d = clipOf(copy);
    expect(d).toContain('M 573.83 0');
    expect(d).toContain('M 552.83 0');
    // The micro-backdrop band is clipped in too.
    expect(d).toContain('M 513 0');
    expect(d).toContain('M 497 0');

    manager.onSceneLeave();
    expect(inLayer[0].children.every(edge => edge.removed)).toBe(true);
    expect(copy.children.slice(1).every(edge => edge.removed)).toBe(true);
    expect([inLayer[0].removed, copy.removed]).toEqual([false, false]);
    view.unload();
});

it("draws the hovered scene's edges on Narrative's character-lane band above the lanes, and clears them on leave", () => {
    const lanes = bandGroup();
    const { view, manager, inLayer } = hoverOverBands('narrative', [{ r: '658.33', width: '40', group: lanes.group }]);

    expect(inLayer).toHaveLength(1);
    expect(lanes.placed).toHaveLength(1);
    const [copy, ref] = lanes.placed[0];
    expect(ref).toBe(lanes.next);
    // The All Scenes ring above the lanes and the ring below them both meet the band.
    const d = clipOf(copy);
    expect(d).toContain('M 678.83 0');
    expect(d).toContain('M 637.83 0');

    manager.onSceneLeave();
    expect(copy.children.slice(1).every(edge => edge.removed)).toBe(true);
    view.unload();
});

it('clears the scene outline when a displaced beat takes focus inside the same lens', () => {
    const { view, manager, inLayer } = hoverOverBands('narrative', []);
    const edges = inLayer[0].children.filter(edge => !edge.removed);
    expect(edges.length).toBeGreaterThan(0);
    // SAFE: isolate the outline transition without triggering the pointer timer.
    const state = manager as unknown as { showHoverOutline(group: Element): void };
    state.showHoverOutline({ getAttribute: () => 'Beat' } as unknown as Element);
    expect(edges.every(edge => edge.removed)).toBe(true);
    view.unload();
});

it('restores the time scale when a displaced wide Chronologue neighbor takes focus', () => {
    const groups = Array.from({ length: 301 }, () => ({ getAttribute: () => null }));
    let angle = 0;
    const items = groups.map((_, i) => {
        const startAngle = angle;
        angle += i === 151 ? 0.6 : (2 * Math.PI - 0.6) / 300;
        return { startAngle, endAngle: angle };
    });
    const stretch = { items, groups, crowded: true };
    const lens = openLens(items, 150, undefined, 0.2);
    expect(lens.slices.some(slice => slice.index === 151)).toBe(true);
    const closeLens = vi.fn(), drawLens = vi.fn();
    const manager = Object.assign(Object.create(SceneInteractionManager.prototype), {
        view: { currentMode: 'chronologue' }, svg: { dataset: { mode: 'chronologue' } },
        lenses: new Map([[stretch, lens]]), ringStretch: () => stretch,
        clearPointerAnchor: vi.fn(), closeLens, drawLens
    });
    expect(manager.outsideLens(groups[150])).toBe(false);
    expect(manager.outsideLens(groups[151])).toBe(true);
    // A timer or keyboard hover must respect the same boundary without a pointer.
    manager.openLensAt(groups[151]);
    expect(closeLens).toHaveBeenCalledOnce();
    expect(drawLens).not.toHaveBeenCalled();
});

it('opens each shared Progress subplot independently within the hovered act', () => {
    const cell = (ring: number, act: number, path = 'shared.md') => ({
        getAttribute: (name: string) => ({ 'data-path': path, 'data-act': String(act), 'data-ring': String(ring) } as Record<string, string>)[name],
        querySelector: (selector: string) => selector === '.rt-scene-title' ? {} : null
    });
    const outer = cell(5, 2), inner = cell(0, 2), third = cell(3, 2);
    const cells = [outer, inner, third, cell(1, 1), cell(4, 2, 'other.md')];
    const drawLens = vi.fn();
    const manager = Object.assign(Object.create(SceneInteractionManager.prototype), {
        view: { currentMode: 'progress' },
        svg: {
            dataset: { mode: 'progress' },
            querySelectorAll: (s: string) => s === '.rt-scene-group[data-path]' ? cells : []
        },
        anchoredPaths: new Map(), lenses: new Map(), drawLens,
        ringStretch: (member: typeof outer) => member.getAttribute('data-ring'),
        canMagnify: () => true
    });
    manager.openLensAt(outer);
    expect(drawLens.mock.calls).toEqual([['5', outer, true], ['0', inner, false], ['3', third, false]]);
    drawLens.mockClear();
    manager.openLensAt(inner);
    expect(drawLens.mock.calls).toEqual([['0', inner, true], ['5', outer, false], ['3', third, false]]);
});

it('traces only dense title slots under the focused outline, using the painted edge at a spoke', () => {
    const { view, manager, inLayer, group } = hoverOverBands('progress', []);
    const member = (d: string, dense = true) => {
        const arc = { getAttribute: () => d };
        return { hasAttribute: () => dense, querySelector: () => arc };
    };
    const displaced = member('hit target');
    const groups = [member('trail'), member('left'), group, displaced, member('normal', false)];
    // SAFE: supply the geometry normally settled by the delayed lens timer.
    const state = manager as unknown as {
        lenses: Map<unknown, unknown>;
        anchoredPaths: Map<unknown, unknown>;
        showHoverOutline(group: Element): void;
    };
    state.lenses.set({ groups }, { slices: [1, 2, 3, 4].map(index => ({ index })) });
    state.anchoredPaths.set(displaced.querySelector(), { getAttribute: () => 'right' });
    state.showHoverOutline(group);
    const active = inLayer[0].children.filter(edge => !edge.removed);
    expect(active.map(edge => edge.attrs.d)).toEqual(['left right', 'M 0 0 L 1 1']);
    expect(active[0].attrs['data-ert-preview-side']).toBe('lens');
    state.anchoredPaths.clear();
    state.lenses.clear();
    manager.onSceneLeave();
    expect(active.every(edge => edge.removed)).toBe(true);
    view.unload();
});

it('draws no copy in Progress, which has no band above its scenes', () => {
    const lanes = bandGroup();
    const { view, inLayer } = hoverOverBands('progress', [{ r: '658.33', width: '40', group: lanes.group }]);
    expect(inLayer).toHaveLength(1);
    expect(lanes.placed).toHaveLength(0);
    view.unload();
});

it("mutes Chronologue's title copies with their titles on hover, and lifts them on leave", () => {
    const view = makeView();
    setMode(view, 'chronologue');
    const classes = () => {
        const set = new Set<string>();
        return { add: (...c: string[]) => c.forEach(x => set.add(x)), remove: (...c: string[]) => c.forEach(x => set.delete(x)),
            contains: (c: string) => set.has(c), toggle: (c: string, on: boolean) => { if (on) set.add(c); else set.delete(c); } };
    };
    const title = (id: string) => ({ id: `scene-title-${id}`, classList: classes() });
    const titles = { a: title('a'), b: title('b') };
    const copy = (id: string) => ({ classList: classes(), getAttribute: () => id });
    const copies = { a: copy('a'), b: copy('b') };
    const group = { getAttribute: (name: string) => name === 'data-item-type' ? 'Scene' : null,
        querySelector: (selector: string) => selector === '.rt-scene-title' ? titles.a : null } as unknown as Element;
    const win = { requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn(), createSvg: () => ({ classList: { add: vi.fn() } }) };
    const svg = {
        getAttribute: () => null,
        appendChild: vi.fn(),
        classList: classes(),
        querySelector: () => null,
        querySelectorAll: (selector: string) => selector.startsWith('.rt-scene-title-use') ? Object.values(copies)
            : selector.includes('.rt-scene-title') ? Object.values(titles) : [],
        getElementById: (id: string) => Object.values(titles).find(t => t.id === id) ?? null,
        ownerDocument: { defaultView: win, win }
    } as unknown as SVGSVGElement;
    Object.assign(view.plugin.settings, { enableSceneTitleAutoExpand: false });
    const manager = new SceneInteractionManager(view, svg, 3);
    // Timetable left B lit. Entering A should retire the spotlight and its painted copy.
    svg.classList.add('ert-scene-spotlight');
    titles.b.classList.add('rt-selected');
    copies.b.classList.add('rt-selected');
    manager.onSceneHover(group, 'a');
    expect(svg.classList.contains('ert-scene-spotlight')).toBe(false);
    expect(copies.b.classList.contains('rt-selected')).toBe(false);
    expect(copies.a.classList.contains('rt-non-selected')).toBe(false);
    expect(copies.b.classList.contains('rt-non-selected')).toBe(true);
    manager.onSceneLeave();
    expect(copies.b.classList.contains('rt-non-selected')).toBe(false);
    view.unload();
    // The copy passes the muted colour into its shadow copy of the title.
    const css = readFileSync(resolve(__dirname, '../styles/scenes.css'), 'utf8');
    expect(css).toMatch(/\.radial-timeline-svg\.scene-hover:not\(\[data-shift-mode\]\) \.rt-scene-title-use\.rt-non-selected \{\s*--ert-scene-title-fill: var\(--text-muted\);/);
    // Shift or Alt pressed mid-hover hides the outline at once.
    expect(css).toMatch(/\.radial-timeline-svg\[data-shift-mode\] \.ert-scene-expansion-outline \{\s*display: none;/);
});

it('with a scene pinned, hovering another mutes the rest and keeps the pinned one lit, in Narrative, Progress and Chronologue', () => {
    for (const [mode, hovers] of [['narrative', true], ['progress', true], ['chronologue', true], ['gossamer', false]] as const) {
        const view = makeView();
        setMode(view, mode);
        const classes = () => {
            const set = new Set<string>();
            return { add: (...c: string[]) => c.forEach(x => set.add(x)), remove: (...c: string[]) => c.forEach(x => set.delete(x)),
                contains: (c: string) => set.has(c), toggle: (c: string, on?: boolean) => { if (on ?? !set.has(c)) set.add(c); else set.delete(c); } };
        };
        const scene = (path: string, n: number) => {
            const wedge = { id: '', classList: classes(), getAttribute: () => null };
            const title = { id: `scene-title-scene-${n}`, classList: classes() };
            // Chronologue paints the title through a <use> copy that carries its marks.
            const copy = { classList: classes(), getAttribute: () => `scene-${n}` };
            const group = { getAttribute: (name: string) => name === 'data-item-type' ? 'Scene' : name === 'data-path' ? encodeURIComponent(path) : null,
                querySelector: (selector: string) => selector === '.rt-scene-path' ? wedge : selector === '.rt-scene-title' ? title : null } as unknown as Element;
            return { group, wedge, title, copy };
        };
        const pinned = scene('first.md', 1);
        const hovered = scene('second.md', 2);
        const other = scene('third.md', 3);
        const scenes = [pinned, hovered, other];
        // Chronologue's own hover can mute the pinned scene before the shared hover runs.
        pinned.wedge.classList.add('rt-non-selected');
        const win = { requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn(), createSvg: () => ({ classList: { add: vi.fn() } }) };
        const svg = {
            getAttribute: () => null,
            appendChild: vi.fn(),
            classList: classes(),
            querySelector: () => null,
            querySelectorAll: (selector: string) => {
                if (selector === '.rt-scene-group[data-path]') return scenes.map(s => s.group);
                if (selector.startsWith('.rt-scene-title-use')) return scenes.map(s => s.copy);
                return selector.includes('.rt-scene-path') ? scenes.flatMap(s => [s.wedge, s.title]) : [];
            },
            getElementById: (id: string) => scenes.find(s => s.title.id === id)?.title ?? null,
            ownerDocument: { defaultView: win, win }
        } as unknown as SVGSVGElement;
        Object.assign(view.plugin.settings, { enableSceneTitleAutoExpand: false });
        view.sceneDetails.pinned = { path: 'first.md' } as TFile;
        const manager = new SceneInteractionManager(view, svg, 3);
        manager.onSceneHover(hovered.group, 'scene-2');
        expect(hovered.wedge.classList.contains('rt-selected')).toBe(hovers);
        expect(other.wedge.classList.contains('rt-non-selected')).toBe(hovers);
        expect(pinned.wedge.classList.contains('rt-non-selected')).toBe(!hovers);
        // The copy Chronologue paints carries the selected mark, so its title turns bold.
        expect(hovered.copy.classList.contains('rt-selected')).toBe(mode === 'chronologue');
        // Straight to another scene: only what differs changes, and nothing stays lit behind.
        if (hovers) {
            manager.onSceneHover(other.group, 'scene-3');
            expect([hovered, other].map(s => [s.wedge.classList.contains('rt-selected'), s.wedge.classList.contains('rt-non-selected')]))
                .toEqual([[false, true], [true, false]]);
            expect(hovered.title.classList.contains('rt-selected')).toBe(false);
            manager.onSceneHover(hovered.group, 'scene-2');
            expect(other.wedge.classList.contains('rt-non-selected')).toBe(true);
        }
        // The arrow keys move the pin: the new pinned scene lights, the old one mutes.
        if (hovers) {
            view.sceneDetails.pinned = { path: 'third.md' } as TFile;
            view.sceneDetails.onPinStateChange?.('stepped');
            expect(other.wedge.classList.contains('rt-non-selected')).toBe(false);
            expect(pinned.wedge.classList.contains('rt-non-selected')).toBe(true);
            expect(hovered.wedge.classList.contains('rt-selected')).toBe(true);
        }
        view.unload();
    }
    // The hovered title is bold in each of those modes, as in Narrative.
    const css = readFileSync(resolve(__dirname, '../styles/scenes.css'), 'utf8');
    expect(css).toContain('[data-ert-preview="pinned"] :is([data-mode=narrative], [data-mode=progress]) .rt-scene-title.rt-selected');
    expect(css).toContain('[data-ert-preview="pinned"] [data-mode=chronologue] .rt-scene-title-use.rt-selected');
});

it('relights the Progress scene under the pointer when Escape unpins the details', () => {
    for (const mode of ['progress', 'narrative']) {
        const view = makeView();
        setMode(view, mode);
        const pinned = { path: 'first.md' } as TFile;
        const hoveredFile = { path: 'second.md' } as TFile;
        Object.assign(view.app, { vault: { getFileByPath: (path: string) => path === hoveredFile.path ? hoveredFile : pinned } });
        view.sceneData = [{ path: pinned.path, title: 'First scene' }, { path: hoveredFile.path, title: 'Second scene' }];
        const details = view.sceneDetails;
        const relit = vi.fn();
        details.onPinStateChange = relit;
        const group = sceneWedge(hoveredFile.path);
        details.hover(group);
        details.toggle(pinned);
        details.toggle(pinned);
        expect(details.pinned).toBeUndefined();
        expect(relit).toHaveBeenLastCalledWith('unpinned', group);
        expect(details.target).toBe(hoveredFile);
        view.unload();
    }
});
