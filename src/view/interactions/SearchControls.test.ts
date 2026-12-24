import { TooltipElement } from '../../../tests/mocks/tooltipDom';
import { describe, expect, it, vi } from 'vitest';
import { Platform } from 'obsidian';
import { SearchPanelController } from './SearchPanelController';
import { RadialTimelineView } from '../TimeLineView';
import type RadialTimelinePlugin from '../../main';
import { RendererService } from '../../services/RendererService';
import { createSearchState } from '../../services/searchState';
import { addHighlightRectangles } from './SearchInteractions';

vi.mock('../../services/VersionCheckService', () => ({
    getVersionCheckService: () => ({ isUpdateAvailable: () => false })
}));

function availabilityHarness(options = { timelineFields: true, body: false, llmAssist: true, semanticIndex: true }) {
    const panel = Object.create(SearchPanelController.prototype); // SAFE: exercise the controller state machine without an Obsidian leaf
    const checkbox = () => ({ disabled: false, checked: false, parentElement: Object.assign(new TooltipElement(), { classList: { toggle: vi.fn() } }) });
    const localProbe = vi.fn(async () => ({ available: true, modelId: 'model' }));
    const setSearchOptions = vi.fn((next: typeof options) => { options = next; });
    Object.assign(panel, { statusProbeId: 0, scopeRows: [], assistSection: { hidden: true }, assistOffNote: Object.assign(new TooltipElement(), { hidden: true }), assistCheckbox: checkbox(), indexCheckbox: checkbox(),
        assistHint: { textContent: '' }, indexHint: { textContent: '' },
        assistIndicator: { hidden: true }, indexIndicator: { hidden: true },
        host: { getLocalModelStatus: localProbe,
            getSearchState: () => ({ options }), setSearchOptions } });
    return { panel, localProbe, setSearchOptions, options: () => options };
}

describe('single-server local search availability', () => {
    it('mutes unavailable options without changing modes, but lets a selected option be turned off', async () => {
        const h = availabilityHarness();
        h.localProbe.mockResolvedValue({ available: false, reason: 'Server not detected' } as never);
        await h.panel.refreshLocalModelStatus();
        expect(h.setSearchOptions).not.toHaveBeenCalled();
        expect(h.panel.assistIndicator.hidden).toBe(false);
        expect(h.panel.indexIndicator.hidden).toBe(false);
        expect(h.panel.assistCheckbox.disabled).toBe(false);
        expect(h.panel.indexCheckbox.disabled).toBe(false);
        expect(h.panel.assistCheckbox.parentElement.getAttribute('aria-label')).toContain('Uncheck');
        h.panel.assistCheckbox.checked = false; h.panel.indexCheckbox.checked = true;
        h.panel.commitOptions(); h.panel.syncAvailability();
        expect(h.options().llmAssist).toBe(false);
        expect(h.options().semanticIndex).toBe(true);
        expect(h.panel.assistCheckbox.disabled).toBe(true);
    });
    it('shows the local-model rows only while the model answers or Local LLM assist is on', async () => {
        const h = availabilityHarness({ timelineFields: true, body: true, llmAssist: false, semanticIndex: true });
        h.panel.syncAvailability();
        expect(h.panel.assistSection.hidden).toBe(true); // not yet checked
        expect(h.panel.assistOffNote.hidden).toBe(true); // no note before the check answers
        h.localProbe.mockResolvedValueOnce({ available: false, reason: 'Server not detected' } as never);
        await h.panel.refreshLocalModelStatus();
        expect(h.panel.assistSection.hidden).toBe(true); // down, and the index does nothing without assist
        expect(h.panel.assistOffNote.hidden).toBe(false);
        expect(h.panel.assistOffNote.getAttribute('aria-label')).toBe('Server not detected');
        await h.panel.refreshLocalModelStatus();
        expect(h.panel.assistSection.hidden).toBe(false); // the model is back
        expect(h.panel.assistOffNote.hidden).toBe(true);

        const on = availabilityHarness();
        on.localProbe.mockResolvedValueOnce({ available: false, reason: 'Server not detected' } as never);
        await on.panel.refreshLocalModelStatus();
        expect(on.panel.assistSection.hidden).toBe(false); // assist is on: say why it can't run and allow turning it off
        expect(on.setSearchOptions).not.toHaveBeenCalled();
    });
    it('never looks for a model on iPad or iPhone, and shows neither its rows nor a note', async () => {
        Platform.isMobile = true;
        try {
            const h = availabilityHarness({ timelineFields: true, body: false, llmAssist: false, semanticIndex: false });
            await h.panel.refreshLocalModelStatus();
            h.panel.syncAvailability();
            expect(h.localProbe).not.toHaveBeenCalled();
            expect(h.panel.assistSection.hidden).toBe(true);
            expect(h.panel.assistOffNote.hidden).toBe(true);
        } finally { Platform.isMobile = false; }
    });
    it('uses the same configured server for index availability and recovers without changing preferences', async () => {
        const h = availabilityHarness({ timelineFields: true, body: false, llmAssist: true, semanticIndex: false });
        h.localProbe.mockResolvedValueOnce({ available: false, reason: 'Server not detected' } as never);
        await h.panel.refreshLocalModelStatus();
        expect(h.panel.assistIndicator.hidden).toBe(false); expect(h.panel.indexIndicator.hidden).toBe(false);
        expect(h.panel.indexCheckbox.disabled).toBe(true);
        await h.panel.refreshLocalModelStatus();
        expect(h.panel.indexIndicator.hidden).toBe(true); expect(h.panel.indexCheckbox.disabled).toBe(false);
        expect(h.panel.indexHint.textContent).toContain('server and model selected in AI settings');
        expect(h.setSearchOptions).not.toHaveBeenCalled();
    });
    it('keeps an unselected index disabled when assist is off, even when both servers respond', async () => {
        const h = availabilityHarness({ timelineFields: true, body: true, llmAssist: false, semanticIndex: false });
        await h.panel.refreshLocalModelStatus();
        expect(h.panel.assistCheckbox.disabled).toBe(false);
        expect(h.panel.indexCheckbox.disabled).toBe(true);
        expect(h.panel.indexHint.textContent).toContain('Turn on Local LLM assist');
    });
    it('does not let a late failed probe overwrite a newer healthy result', async () => {
        const h = availabilityHarness(); let finish!: (value: { available: boolean }) => void;
        h.localProbe.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const stale = h.panel.refreshLocalModelStatus();
        await h.panel.refreshLocalModelStatus(); finish({ available: false }); await stale;
        expect(h.panel.assistIndicator.hidden).toBe(true);
    });
    it('rechecks while open and stops checking on collapse or disposal', async () => {
        vi.useFakeTimers();
        try {
            const h = availabilityHarness();
            Object.assign(h.panel, { expanded: false, panel: { hidden: true }, shell: { ownerDocument: Object.assign(new EventTarget(), { win: window }), classList: { add: vi.fn(), remove: vi.fn() } },
                input: { setAttribute: vi.fn() }, syncFromState: vi.fn(), applyEdgeAnchor: vi.fn() });
            h.panel.expand(); await vi.advanceTimersByTimeAsync(5000);
            expect(h.localProbe).toHaveBeenCalledTimes(2);
            h.panel.collapse(); await vi.advanceTimersByTimeAsync(10000);
            expect(h.localProbe).toHaveBeenCalledTimes(2);
            expect(vi.getTimerCount()).toBe(0);
        } finally { vi.useRealTimers(); }
    });
    it('closes on a press outside it in the window the search is in now, a popout included', () => {
        vi.useFakeTimers();
        try {
            const h = availabilityHarness();
            const inside = {};
            const shell = { ownerDocument: Object.assign(new EventTarget(), { win: window }), contains: (node: unknown) => node === inside, classList: { add: vi.fn(), remove: vi.fn() } };
            Object.assign(h.panel, { expanded: false, panel: { hidden: true }, shell,
                input: { setAttribute: vi.fn() }, syncFromState: vi.fn(), applyEdgeAnchor: vi.fn() });
            const press = (doc: EventTarget, target: unknown) => doc.dispatchEvent(Object.defineProperty(new Event('pointerdown'), 'target', { value: target }));
            const mainDoc = shell.ownerDocument;
            // The timeline, and its search with it, moves to a popout window.
            shell.ownerDocument = Object.assign(new EventTarget(), { win: window });
            h.panel.expand();
            press(mainDoc, {});
            expect(h.panel.isExpanded()).toBe(true);
            press(shell.ownerDocument, inside);
            expect(h.panel.isExpanded()).toBe(true);
            press(shell.ownerDocument, {});
            expect(h.panel.isExpanded()).toBe(false);
        } finally { vi.useRealTimers(); }
    });
    it('shows a rejected health check and ignores an answer after closing', async () => {
        const h = availabilityHarness();
        h.localProbe.mockRejectedValueOnce(new Error('Connection refused'));
        await h.panel.refreshLocalModelStatus();
        expect(h.panel.assistHint.textContent).toContain('Connection refused');
        let finish!: (value: { available: boolean }) => void;
        h.localProbe.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const pending = h.panel.refreshLocalModelStatus();
        h.panel.statusProbeId += 1; finish({ available: true }); await pending;
        expect(h.panel.assistHint.textContent).toContain('Connection refused');
    });
});

describe('search controls during pending runs', () => {
    it('clears a run before its first result', () => {
        const view = Object.create(RadialTimelineView.prototype); // SAFE: hydrate the control facade without creating an Obsidian leaf
        const clearSearch = vi.fn();
        Object.assign(view, { timelineSearchInput: { value: 'concept', focus: vi.fn() }, setTimelineSearchButtonMode: vi.fn(),
            plugin: { searchState: { ...createSearchState(), pendingTerm: 'concept', status: 'running' }, clearSearch } });
        view.clearTimelineSearchFromControl(); expect(clearSearch).toHaveBeenCalledOnce();
    });
    it('supersedes a pending run immediately when scopes change, before saving completes', async () => {
        const view = Object.create(RadialTimelineView.prototype); // SAFE: hydrate the control facade without a rendered view
        let saved!: () => void;
        const performSearch = vi.fn();
        Object.assign(view, { plugin: { searchState: { ...createSearchState(), pendingTerm: 'concept', status: 'running' }, settings: {},
            saveSettings: () => new Promise<void>(resolve => { saved = resolve; }), performSearch } });
        const pending = view.applySearchOptions({ timelineFields: false, body: true, llmAssist: true });
        expect(performSearch).toHaveBeenCalledWith('concept'); saved(); await pending;
    });
    it('shows the submitted query rather than previous results during progress', () => {
        const view = Object.create(RadialTimelineView.prototype); // SAFE: hydrate only the input and state used by sync
        const input = { value: 'old query' };
        Object.assign(view, { timelineSearchInput: input, timelineSearchButton: {}, setTimelineSearchButtonMode: vi.fn(),
            plugin: { searchState: { ...createSearchState(), term: 'old query', pendingTerm: 'new concept', active: true, status: 'running' } } });
        view.syncTimelineSearchControl(); expect(input.value).toBe('new concept');
        input.value = 'a draft still being typed'; view.syncTimelineSearchControl(); expect(input.value).toBe('a draft still being typed');
    });
    it('does not count old committed matches as discoveries in a new run', () => {
        const panel = Object.create(SearchPanelController.prototype); // SAFE: status formatting needs no DOM construction
        const state = { ...createSearchState(), active: true, status: 'running', runningHitCount: 0,
            progress: { chunk: 1, chunkCount: 3 }, hits: new Map([['old.md', { path: 'old.md', source: 'body', evidence: [] }]]) };
        expect(panel.describeStatus(state)).toBe('Reading scene 1 of 3');
    });
});

it('makes coverage failures inspectable and resets Cancel for a replacement run', () => {
    const panel = Object.create(SearchPanelController.prototype); // SAFE: status synchronization uses this minimal control facade
    const state = { ...createSearchState(), runId: 2, status: 'running', pendingTerm: 'same query',
        options: { timelineFields: true, body: false, llmAssist: true },
        unreadableNotes: [{ path: 'missing.md', reason: 'read failed' }] };
    const statusText = new TooltipElement(), cancelButton = { hidden: true, disabled: true };
    Object.assign(panel, { syncAvailability: vi.fn(), cancelRequested: true, cancelRunId: 1, scopeRows: [], indexCheckbox: { checked: false, disabled: false }, assistCheckbox: { checked: true }, statusText, cancelButton,
        host: { getSearchState: () => state } });
    panel.syncFromState();
    expect(statusText.getAttribute('aria-label')).toBe('missing.md: read failed'); expect(statusText.textContent).toBe('Searching…');
    expect(cancelButton.disabled).toBe(false); expect(cancelButton.hidden).toBe(false);
});


it('discloses indexed excerpt coverage and indexing progress in the existing status line', () => {
    const panel = Object.create(SearchPanelController.prototype); // SAFE: status formatting needs no rendered Obsidian leaf
    const state = createSearchState({ timelineFields: true, body: true, llmAssist: true, semanticIndex: true });
    state.status = 'running'; state.indexProgress = { done: 2, total: 7 };
    expect(panel.describeStatus(state)).toBe('Updating index: 2 of 7 scenes');
    state.status = 'ready'; state.active = true; state.indexProgress = undefined;
    state.retrieval = { candidates: 12, total: 84, updatedNotes: 0, passages: 100, elapsedMs: 10 };
    expect(panel.describeStatus(state)).toContain('12 of 84 scenes reviewed');
    expect(panel.describeStatus(state)).toContain('other matches may be missed');
});

describe('search and Gossamer (Eric, 2026-12-17)', () => {
    function searchBox() {
        const view = Object.create(RadialTimelineView.prototype); // SAFE: hydrate only the search box the mode sync touches
        const shell = Object.assign(new TooltipElement(), { classList: new Set<string>() });
        const classes = shell.classList;
        Object.assign(shell.classList, { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } });
        const input = { disabled: false, parentElement: shell, focus: vi.fn(), select: vi.fn() };
        const button = { disabled: false };
        const collapse = vi.fn();
        Object.assign(view, { timelineSearchInput: input, timelineSearchButton: button, searchPanel: { collapse },
            ensureBookSwitcher: vi.fn() });
        return { view, shell, input, button, collapse };
    }

    it('turns search off in Gossamer and says why, then back on in the other modes', () => {
        const box = searchBox();
        box.view._currentMode = 'gossamer';
        box.view.syncSearchAvailability();
        expect(box.input.disabled).toBe(true);
        expect(box.button.disabled).toBe(true);
        expect(box.collapse).toHaveBeenCalledOnce();
        expect(box.shell.classList.has('is-disabled')).toBe(true);
        expect(box.shell.getAttribute('aria-label')).toContain('Gossamer shows beats only');

        for (const mode of ['narrative', 'progress', 'chronologue']) {
            box.view._currentMode = mode;
            box.view.syncSearchAvailability();
            expect(box.input.disabled).toBe(false);
            expect(box.button.disabled).toBe(false);
            expect(box.shell.classList.has('is-disabled')).toBe(false);
        }
    });

    it('starts no search in Gossamer, even from a stray Enter', () => {
        const box = searchBox();
        const performSearch = vi.fn();
        Object.assign(box.view, { plugin: { searchState: createSearchState(), performSearch, clearSearch: vi.fn() },
            setTimelineSearchButtonMode: vi.fn() });
        Object.assign(box.input, { value: 'Ferrier' });
        box.view._currentMode = 'gossamer';
        box.view.commitTimelineSearchFromInput();
        expect(performSearch).not.toHaveBeenCalled();
        box.view._currentMode = 'progress';
        box.view.commitTimelineSearchFromInput();
        expect(performSearch).toHaveBeenCalledWith('Ferrier');
    });

    it('does not open the search box from the command in Gossamer', () => {
        const box = searchBox();
        box.view._currentMode = 'gossamer';
        box.view.focusTimelineSearchInput();
        expect(box.input.focus).not.toHaveBeenCalled();
        box.view._currentMode = 'narrative';
        box.view.focusTimelineSearchInput();
        expect(box.input.focus).toHaveBeenCalledOnce();
    });

    it('turns search off when the mode changes through the view, not only when asked directly', () => {
        const box = searchBox();
        Object.assign(box.view, { modeNavButtons: new Map(), updateTimelineLegend: vi.fn(), publishModeToTimetables: vi.fn(),
            hideChronologueSubNav: vi.fn(), hideNarrativeSubNav: vi.fn(), syncAlignmentToggle: vi.fn() });
        box.view.currentMode = 'gossamer';
        expect(box.input.disabled).toBe(true);
        box.view.currentMode = 'chronologue';
        expect(box.input.disabled).toBe(false);
    });

    function wheel(mode: string, paths = ['Scene.md']) {
        const number = (id: string, type: string) => {
            const cls = new Set([type]);
            return {
                cls,
                getAttribute: (name: string) => name === 'data-scene-id' ? id : null,
                classList: {
                    contains: (name: string) => cls.has(name),
                    remove: (name: string) => cls.delete(name),
                    toggle: (name: string, on: boolean) => on ? cls.add(name) : cls.delete(name)
                }
            };
        };
        const groups = [...paths, 'Beat.md'].map((path, i) => ({
            getAttribute: (name: string) => name === 'data-path' ? encodeURIComponent(path) : null,
            querySelector: () => ({ id: 'scene-' + i })
        }));
        const nodes = paths.flatMap((_, i) => [
            number('scene-' + i, 'rt-number-square'), number('scene-' + i, 'rt-number-text')
        ]);
        const svg = new TooltipElement();
        svg.setAttribute('data-mode', mode);
        const querySelectorAll = vi.fn((selector: string) => {
            if (selector === '.rt-scene-group') return groups;
            if (selector === '.rt-number-square, .rt-number-text') return nodes;
            if (selector === '.rt-search-result') return nodes.filter(el => el.cls.has('rt-search-result'));
            throw Error('Unexpected wheel scan ' + selector);
        });
        Object.assign(svg, { querySelectorAll });
        return { svg, nodes, square: nodes[0], text: nodes[1], querySelectorAll };
    }
    function mark(svg: TooltipElement, hits: string[], active = true) {
        const search = createSearchState();
        search.active = active;
        search.term = 'x';
        for (const path of hits) search.hits.set(path, { path, source: 'timelineFields', evidence: [] });
        addHighlightRectangles(svg as unknown as SVGSVGElement, search); // SAFE: the test wheel provides the SVG lookup methods.
    }

    it('updates both memberships and preserves non-search state through a changed query and clear', () => {
        const path = 'Book/50% "Day" #3.md';
        const w = wheel('chronologue', [path, 'Other.md', path]);
        const keep = ['rt-grade-A', 'rt-scene-is-open', 'rt-has-edits', 'rt-missing-when', 'rt-selected'];
        w.nodes.forEach(node => keep.forEach(name => node.cls.add(name)));
        const original = w.nodes.map(node => new Set(node.cls));
        const marked = () => w.nodes.map(node => node.cls.has('rt-search-result'));

        mark(w.svg, [path]);
        expect(marked()).toEqual([true, true, false, false, true, true]);
        mark(w.svg, ['Other.md']);
        expect(marked()).toEqual([false, false, true, true, false, false]);
        mark(w.svg, [], false);
        expect(w.nodes.map(node => node.cls)).toEqual(original);
        expect(w.svg.hasAttribute('data-search-active')).toBe(false);
    });

    it('bounds wheel scans regardless of hit count and clears only marked elements', () => {
        const paths = Array.from({ length: 500 }, (_, i) => i + '.md');
        const w = wheel('narrative', paths);
        mark(w.svg, paths);
        expect(w.querySelectorAll).toHaveBeenCalledTimes(2);
        expect(w.nodes.every(node => node.cls.has('rt-search-result'))).toBe(true);
        w.querySelectorAll.mockClear();
        mark(w.svg, []);
        expect(w.querySelectorAll).toHaveBeenCalledTimes(1);
        expect(w.querySelectorAll).toHaveBeenCalledWith('.rt-search-result');
        expect(w.nodes.some(node => node.cls.has('rt-search-result'))).toBe(false);
    });

    it('refreshes an existing wheel and Scene Details through a mixed search and open-file change', async () => {
        const w = wheel('narrative');
        const container = {
            children: [{}, { querySelector: () => null }], // an overlay after the wheel
            querySelector: vi.fn((): TooltipElement | null => w.svg),
            createDiv: vi.fn(() => ({ remove: vi.fn() })),
            appendChild: vi.fn(), empty: vi.fn()
        };
        const searchState = createSearchState();
        const plugin = {
            settings: { books: [] }, searchState, openScenePaths: new Set<string>(),
            getTimelineService: () => ({ deferRefresh: () => false }),
            getTimelineSceneData: async () => []
        };
        const service = new RendererService(plugin as unknown as RadialTimelinePlugin); // SAFE: only searchState is read here.
        const open = vi.spyOn(service, 'updateOpenClasses').mockReturnValue(true);
        const view = Object.create(RadialTimelineView.prototype); // SAFE: hydrate the refresh path without an Obsidian leaf.
        Object.assign(view, {
            plugin, rendererService: service, containerEl: { children: [{}, container] },
            _currentMode: 'narrative', narrativeState: { runtime: false },
            updateOpenFilesTracking: vi.fn(), syncClockToggle: vi.fn(), renderTimeline: vi.fn(() => true),
            sceneDetails: { mark: vi.fn(), refresh: vi.fn(), refreshIfChanged: vi.fn() }
        });
        view.refreshTimeline();
        await Promise.resolve();
        expect(view.renderTimeline).toHaveBeenCalledTimes(1);

        searchState.active = true;
        searchState.hits.set('Scene.md', { path: 'Scene.md', source: 'timelineFields', evidence: [] });
        plugin.openScenePaths.add('Scene.md');
        view.refreshTimeline();
        await Promise.resolve();
        expect(open).toHaveBeenCalledOnce();
        expect(w.square.cls.has('rt-search-result')).toBe(true);
        expect(view.sceneDetails.refresh).toHaveBeenCalledOnce();
        expect(view.renderTimeline).toHaveBeenCalledTimes(1);

        // A missing wheel must still trigger a rebuild if the open-file pass succeeded.
        container.querySelector.mockReturnValueOnce(null);
        plugin.openScenePaths.clear();
        searchState.active = false;
        searchState.hits.clear();
        view.refreshTimeline();
        await Promise.resolve();
        expect(view.renderTimeline).toHaveBeenCalledTimes(2);
    });

    it('marks the wheel only when one of its squares lights up', () => {
        const w = wheel('progress');
        mark(w.svg, ['Scene.md']);
        expect(w.square.cls.has('rt-search-result')).toBe(true);
        expect(w.svg.getAttribute('data-search-active')).toBe('true');
        // A match on a beat has no square: nothing lights, so nothing dims.
        mark(w.svg, ['Beat.md']);
        expect(w.square.cls.has('rt-search-result')).toBe(false);
        expect(w.svg.hasAttribute('data-search-active')).toBe(false);
        // Another book's matches, kept while a book switch re-runs the search.
        mark(w.svg, ['Other book/Scene.md']);
        expect(w.svg.hasAttribute('data-search-active')).toBe(false);
        mark(w.svg, ['Scene.md']);
        mark(w.svg, [], false);
        expect(w.svg.hasAttribute('data-search-active')).toBe(false);
    });

    it('lights nothing on a wheel in Gossamer, even when another tab searches', () => {
        const w = wheel('gossamer');
        w.square.cls.add('rt-search-result'); // drawn by the renderer from the shared search
        mark(w.svg, ['Scene.md']);
        expect(w.square.cls.has('rt-search-result')).toBe(false);
        expect(w.svg.hasAttribute('data-search-active')).toBe(false);
    });
});
