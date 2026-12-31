import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Component, Platform } from 'obsidian';
import { dirtyState } from './sections/beats/dirtyState';
import { renderBeatPropertiesSection } from './sections/BeatPropertiesSection';
import { renderPublishSection } from './sections/PublishSection';
import { renderProgressSection } from './sections/ProgressSection';
import { renderBonusVaultsSection } from './sections/BonusVaultsSection';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { revealPublishWorkspace } from '../utils/publishingProgress';
import { RadialTimelineSettingsTab } from './SettingsTab';

vi.mock('./FolderSuggest', () => ({ FolderSuggest: class {} }));
vi.mock('../utils/domTooltip', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../utils/domTooltip')>()),
    // The fake DOM has no window to make the hidden label span in.
    setAccessibleLabel: (el: FakeElement, text: string) => el.setAttribute('aria-label', text),
}));

vi.mock('../../tests/mocks/obsidian', async (importOriginal) => ({
    ...(await importOriginal<typeof import('obsidian')>()),
    ButtonComponent: class {
        setButtonText() { return this; }
        setCta() { return this; }
        onClick() { return this; }
    },
}));

vi.mock('./sections/BeatPropertiesSection', () => ({ renderBeatPropertiesSection: vi.fn() }));

vi.mock('./sections/GeneralSection', () => ({ renderGeneralSection: vi.fn() }));
vi.mock('./sections/ProgressSection', () => ({ renderCompletionEstimatePreview: vi.fn(), renderProgressSection: vi.fn() }));
vi.mock('./sections/ChronologueSection', () => ({ renderChronologueSection: vi.fn() }));
vi.mock('./sections/BackdropSection', () => ({ renderBackdropSection: vi.fn() }));
vi.mock('./sections/AuthorProgressSection', () => ({ renderAuthorProgressSection: vi.fn() }));
vi.mock('./sections/CommunityShareSection', () => ({ renderCommunityShareSection: vi.fn() }));
vi.mock('./sections/InquirySection', () => ({ renderInquirySection: vi.fn() }));
vi.mock('./sections/ColorsSection', () => ({ renderColorsSection: vi.fn() }));
vi.mock('./sections/ConfigurationSection', () => ({ renderConfigurationSection: vi.fn() }));
vi.mock('./sections/AiSection', () => ({ renderAiSection: vi.fn() }));
vi.mock('./sections/ReleaseNotesSection', () => ({ renderReleaseNotesSection: vi.fn() }));
vi.mock('./sections/PovSection', () => ({ renderPovSection: vi.fn() }));
vi.mock('./sections/PlanetaryTimeSection', () => ({ renderPlanetaryTimeSection: vi.fn() }));
vi.mock('./sections/RuntimeSection', () => ({ renderRuntimeSection: vi.fn() }));
vi.mock('./sections/GoalsSessionsSection', () => ({ renderGoalsSessionsSection: vi.fn() }));
vi.mock('./sections/BonusVaultsSection', () => ({ renderBonusVaultsSection: vi.fn() }));
vi.mock('./sections/PublishSection', () => ({ renderPublishSection: vi.fn() }));

const tabs: RadialTimelineSettingsTab[] = [];
afterEach(() => {
    tabs.forEach(tab => tab.disposeAsyncWork());
    tabs.length = 0;
    vi.clearAllMocks();
});

function fakePanel(isConnected = true) {
    return {
        isConnected, empty: vi.fn(), querySelector: () => null, contains: () => true,
        ownerDocument: { activeElement: null as { tagName: string; type: string } | null },
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
    };
}

function mountPanels(settings: { activeBookId?: string } = {}, isConnected = true) {
    const tab = new RadialTimelineSettingsTab({} as never, { settings } as never);
    tabs.push(tab);
    const progressStack = fakePanel(isConnected);
    const beatsWrapper = fakePanel(isConnected);
    // SAFE: supply only the mounted panels used by the public refresh entry point.
    Object.assign(tab as unknown as Record<string, unknown>, { _progressStatusStack: progressStack, _beatsWrapper: beatsWrapper });
    return { tab, progressStack, beatsWrapper };
}

function mount() {
    const { tab } = mountPanels();
    const listeners: ReturnType<typeof vi.fn>[] = [];
    const cleanups: ReturnType<typeof vi.fn>[] = [];
    vi.mocked(renderBeatPropertiesSection).mockImplementation(({ scope }) => {
        expect(scope).toBeInstanceOf(Component);
        const listener = vi.fn();
        const cleanup = vi.fn();
        listeners.push(listener);
        cleanups.push(cleanup);
        scope.register(dirtyState.subscribe(listener));
        scope.register(cleanup);
    });
    tab.refreshActiveBookSections();
    return { tab, listeners, cleanups };
}

describe('panels that follow the active book, while the author types in one', () => {
    function typing() {
        const settings = { activeBookId: 'book-1', books: [{ id: 'book-1', sourceFolder: 'First' }, { id: 'book-2', sourceFolder: 'Second' }] };
        const mounted = mountPanels(settings);
        mounted.tab.refreshActiveBookSections();
        mounted.beatsWrapper.empty.mockClear();
        mounted.beatsWrapper.ownerDocument.activeElement = { tagName: 'INPUT', type: 'text' };
        return { settings, ...mounted };
    }

    it('waits when the same book is saved', () => {
        const { tab, beatsWrapper } = typing();
        tab.refreshActiveBookSections();
        expect(beatsWrapper.empty).not.toHaveBeenCalled();
    });

    it('draws at once when the book changes, so no field writes to the other book', () => {
        const { tab, beatsWrapper, settings } = typing();
        settings.activeBookId = 'book-2';
        tab.refreshActiveBookSections();
        expect(beatsWrapper.empty).toHaveBeenCalledOnce();
    });

    it('draws at once when the book’s folder changes', () => {
        const { tab, beatsWrapper, settings } = typing();
        settings.books[0].sourceFolder = 'Moved';
        tab.refreshActiveBookSections();
        expect(beatsWrapper.empty).toHaveBeenCalledOnce();
    });

    it('keeps a ring color being typed when the same book is saved, and shows the other book’s when it changes', () => {
        const { tab, settings } = typing();
        const colors = fakePanel();
        colors.ownerDocument.activeElement = { tagName: 'INPUT', type: 'text' };
        const redrawColors = vi.fn();
        Object.assign(tab as unknown as Record<string, unknown>, { dashboardEl: { isConnected: true }, _colorsSection: colors, _redrawRingColors: redrawColors }); // SAFE: only the panel this redraw reads
        tab.refreshActiveBookSections();
        expect(redrawColors).not.toHaveBeenCalled();
        settings.activeBookId = 'book-2';
        tab.refreshActiveBookSections();
        expect(redrawColors).toHaveBeenCalledOnce();
    });
});

describe('an open Settings page while data.json changes', () => {
    function open(isConnected: boolean) {
        const { tab } = mountPanels();
        // SAFE: the page Obsidian hands the dashboard, and the private draw the test counts.
        const internal = tab as unknown as { renderDashboard(): void; dashboardEl: unknown };
        internal.dashboardEl = { isConnected };
        return { tab, draw: vi.spyOn(internal, 'renderDashboard').mockImplementation(() => {}), list: vi.spyOn(tab, 'getSettingDefinitions') };
    }

    it('is not drawn again when Obsidian takes a save made here for another computer’s change', () => {
        const { tab, draw, list } = open(true);
        tab.update();
        expect(list).not.toHaveBeenCalled();
        expect(draw).not.toHaveBeenCalled();
    });

    it('is drawn again when another computer’s settings are in', () => {
        const { tab, draw } = open(true);
        tab.redrawIfOpen();
        expect(draw).toHaveBeenCalledOnce();
    });

    it('is listed for Obsidian while it is closed', () => {
        const { tab, list } = open(false);
        tab.update();
        expect(list).toHaveBeenCalledOnce();
    });
});

describe('settings-owned beat render lifetime', () => {
    it('opens a searchable destination in the existing dashboard and disposes it on close', () => {
        const { tab } = mountPanels();
        const internal = tab as unknown as { renderDashboard(): void; dashboardEl: HTMLElement | null };
        const render = vi.spyOn(internal, 'renderDashboard').mockImplementation(() => {});
        const reveal = vi.spyOn(tab, 'revealSettingsSection').mockImplementation(() => {});
        const groups = tab.getSettingDefinitions();
        const group = groups.find(item => 'type' in item && item.type === 'group');
        if (!group || !('items' in group)) throw new Error('Search destinations missing');
        const ai = group.items?.find(item => item.name === 'AI provider and API keys');
        if (!ai || !('page' in ai) || !ai.page) throw new Error('AI search page missing');
        const page = ai.page();
        page.display();
        expect(render).toHaveBeenCalledOnce();
        expect(reveal).toHaveBeenCalledWith('ai', 'ai', { force: true });
        expect(internal.dashboardEl).toBe(page.containerEl);
        page.hide();
        expect(internal.dashboardEl).toBeNull();
    });
    it('on iPad, finds and opens only the settings that are there', () => {
        const names = (tab: { getSettingDefinitions(): unknown[] }) => (tab.getSettingDefinitions()
            .find(item => (item as { type?: string }).type === 'group') as { items: Array<{ name: string }> }).items.map(item => item.name);
        const { tab } = mount();
        const onMac = names(tab);
        Platform.isMobile = true;
        try {
            const onIpad = names(tab);
            for (const name of ['AI provider and API keys', 'OpenAI API key', 'Pandoc manuscript export']) {
                expect(onMac).toContain(name);
                expect(onIpad).not.toContain(name);
            }
            expect(onIpad).toContain('Resources and bonus vaults');
            // A link to a tab that isn't on the iPad opens Core, and looks for no section.
            tab.revealSettingsSection('publishing', 'book-details');
            const internal = tab as unknown as { _activeTab: string; _revealRequest: unknown }; // SAFE: read the private tab and request
            expect(internal._activeTab).toBe('core');
            expect(internal._revealRequest).toBeNull();
        } finally {
            Platform.isMobile = false;
        }
    });
    it('unsubscribes the old render before mounting a replacement', () => {
        const { tab, listeners, cleanups } = mount();
        tab.refreshActiveBookSections();
        dirtyState.notify();
        expect(listeners[0]).not.toHaveBeenCalled();
        expect(listeners[1]).toHaveBeenCalledTimes(1);
        expect(cleanups[0]).toHaveBeenCalledTimes(1);
        expect(cleanups[1]).not.toHaveBeenCalled();
    });

    it.each(['hide', 'disposeAsyncWork'] as const)('disposes the current render on %s and supports reopening', (method) => {
        const { tab, listeners, cleanups } = mount();
        tab[method]();
        tab[method]();
        dirtyState.notify();
        expect(listeners[0]).not.toHaveBeenCalled();
        expect(cleanups[0]).toHaveBeenCalledTimes(1);
        tab.refreshActiveBookSections();
        dirtyState.notify();
        expect(listeners[1]).toHaveBeenCalledTimes(1);
        expect(listeners[0]).not.toHaveBeenCalled();
    });

    it('disposes both AI and beat work before rebuilding the full settings DOM', () => {
        const { tab, cleanups } = mount();
        const disposeAi = vi.fn();
        // SAFE: inject the existing AI lifecycle to verify the shared teardown boundary.
        (tab as unknown as { _aiSectionLifecycle: unknown })._aiSectionLifecycle = { dispose: disposeAi };
        const stop = new Error('stop before unrelated settings UI');
        tab.containerEl = { empty: () => {
            expect(cleanups[0]).toHaveBeenCalledTimes(1);
            expect(disposeAi).toHaveBeenCalledTimes(1);
            throw stop;
        } } as unknown as HTMLElement;
        // SAFE: exercise the same dashboard renderer used by both settings and search pages.
        expect(() => (tab as unknown as { renderDashboard(): void }).renderDashboard()).toThrow(stop);
    });
});

describe('settings panels that read the active book', () => {
    it('re-renders Progress and status in place when the active book changes', () => {
        const settings = { activeBookId: 'broken-draft' };
        const { tab, progressStack } = mountPanels(settings);
        const refreshAdvanced = vi.fn();
        const disposeAdvanced = vi.fn();
        Object.assign(tab as unknown as Record<string, unknown>, {
            dashboardEl: { isConnected: true },
            _activeTab: 'advanced',
            _advancedSectionLifecycle: { refreshActiveBook: refreshAdvanced, dispose: disposeAdvanced },
        });
        const renderedFor: Array<string | undefined> = [];
        vi.mocked(renderProgressSection).mockImplementation(({ plugin, containerEl }) => {
            expect(containerEl).toBe(progressStack);
            renderedFor.push(plugin.settings.activeBookId);
        });
        tab.refreshActiveBookSections();
        settings.activeBookId = 'harbor-book';
        tab.refreshActiveBookSections();
        expect(renderedFor).toEqual(['broken-draft', 'harbor-book']);
        expect(progressStack.empty).toHaveBeenCalledTimes(2);
        expect(renderBeatPropertiesSection).toHaveBeenCalledTimes(2);
        expect(refreshAdvanced).toHaveBeenCalledTimes(2);
        tab.disposeAsyncWork();
        expect(disposeAdvanced).toHaveBeenCalledOnce();
    });

    it('waits to rescan Advanced for the active book until its tab is shown', () => {
        const { tab } = mountPanels({ activeBookId: 'harbor-book' });
        vi.mocked(renderProgressSection).mockImplementation(() => {});
        const refreshAdvanced = vi.fn();
        Object.assign(tab as unknown as Record<string, unknown>, {
            dashboardEl: { isConnected: true },
            _activeTab: 'core',
            _advancedSectionLifecycle: { refreshActiveBook: refreshAdvanced, dispose: vi.fn() },
            updateRenderedTabState: vi.fn(),
        });
        // Book Manager saves while Core is shown: no scan.
        tab.refreshActiveBookSections();
        tab.refreshActiveBookSections();
        expect(refreshAdvanced).not.toHaveBeenCalled();
        // Showing Advanced runs one scan for everything it missed; showing it again runs none.
        tab.setActiveTab('advanced');
        expect(refreshAdvanced).toHaveBeenCalledOnce();
        tab.setActiveTab('core');
        tab.setActiveTab('advanced');
        expect(refreshAdvanced).toHaveBeenCalledOnce();
        // A link that reveals an Advanced section runs the missed refresh too.
        tab.setActiveTab('core');
        tab.refreshActiveBookSections();
        const win = window as unknown as { requestAnimationFrame?: unknown };
        const originalRaf = win.requestAnimationFrame;
        win.requestAnimationFrame = vi.fn(() => 0);
        try {
            tab.revealSettingsSection('advanced', 'advanced-schema');
        } finally {
            win.requestAnimationFrame = originalRaf;
        }
        expect(refreshAdvanced).toHaveBeenCalledTimes(2);
    });

    it('drops the previous Progress render listeners before mounting a replacement', () => {
        const { tab } = mountPanels();
        const cleanups: ReturnType<typeof vi.fn>[] = [];
        vi.mocked(renderProgressSection).mockImplementation(({ scope }) => {
            const cleanup = vi.fn();
            cleanups.push(cleanup);
            scope.register(cleanup);
        });
        tab.refreshActiveBookSections();
        tab.refreshActiveBookSections();
        expect(cleanups[0]).toHaveBeenCalledTimes(1);
        expect(cleanups[1]).not.toHaveBeenCalled();
    });

    it('does nothing while the Core panels are not displayed', () => {
        const { tab, progressStack } = mountPanels({}, false);
        tab.refreshActiveBookSections();
        expect(progressStack.empty).not.toHaveBeenCalled();
        expect(renderProgressSection).not.toHaveBeenCalled();
        expect(renderBeatPropertiesSection).not.toHaveBeenCalled();
    });

    it.each(['setActiveBookId', 'persistBookSettings'])('plugin %s refreshes the open panels', (method) => {
        const mainSrc = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
        const body = mainSrc.match(new RegExp(`public async ${method}\\([^)]*\\): Promise<void> \\{[\\s\\S]+?\\n {4}\\}`))?.[0] ?? '';
        expect(body).toContain('this.settingsTab?.refreshActiveBookSections();');
    });
});

describe('Core quick links', () => {
    it('follows the visible section order, skips unlisted anchors and resolves rebuilt sections on click', () => {
        const { tab } = mountPanels();
        const createSpan = vi.fn(() => ({}));
        const buttons: { text: string; onclick?: () => void }[] = [];
        const nav = { createEl: (tagName: string, options: { text: string }) => {
            expect(tagName).toBe('button');
            const button = { ...options, createSpan };
            buttons.push(button);
            return button;
        } };
        const keys = ['general', 'progress-status', 'goals-sessions', 'runtime', 'scene-properties',
            'beats-story', 'beats-acts', 'chronologue', 'pov', 'planetary', 'backdrop', 'colors-working-pattern', 'release-notes'];
        const makeTarget = (key: string) => ({
            getAttribute: () => key, isShown: () => true, scrollIntoView: vi.fn(),
        });
        const targets = keys.map(makeTarget);
        const page = {
            querySelectorAll: () => targets,
            querySelector: (selector: string) => targets.find(t => selector === `[data-ert-section="${t.getAttribute()}"]`),
        };
        const expandCalendar = vi.fn();
        Object.assign(tab, { dashboardEl: page, expandCalendar });
        // SAFE: exercise the private renderer with the dashboard's section anchors.
        const internal = tab as unknown as {
            renderCoreQuickLinks(root: typeof nav, content: typeof page): void;
            markSettingsSectionRevealed(target: unknown): void;
        };
        const reveal = vi.spyOn(internal, 'markSettingsSectionRevealed').mockImplementation(() => {});
        internal.renderCoreQuickLinks(nav, page);
        expect(buttons.map(button => button.text)).toEqual([
            'Books', 'Progress', 'Sessions', 'Runtime', 'Properties', 'Beats',
            'Chronology', 'Narration', 'Planet', 'Backdrop', 'Colors', 'Release',
        ]);
        expect(createSpan).toHaveBeenCalledTimes(buttons.length);
        expect(createSpan).toHaveBeenCalledWith(expect.objectContaining({ attr: { 'aria-hidden': 'true' } }));
        const old = targets[4];
        targets[4] = makeTarget('scene-properties');
        for (const button of buttons) button.onclick?.();
        expect(old.scrollIntoView).not.toHaveBeenCalled();
        const linked = targets.filter(target => target.getAttribute() !== 'beats-acts');
        expect(reveal.mock.calls.map(([target]) => target)).toEqual(linked);
        for (const target of linked) expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' });
        expect(expandCalendar).toHaveBeenCalledOnce();
    });
});

describe('Settings → Resources', () => {
    it('puts the Learn more links above the story vault rows', () => {
        const { tab } = mountPanels();
        vi.mocked(renderBonusVaultsSection).mockImplementation((containerEl) => {
            containerEl.createDiv({ cls: 'ert-bonus-section' });
        });
        const page = new FakeElement();
        // SAFE: exercise the private Resources renderer on the fake DOM.
        (tab as unknown as { renderResourcesPage(el: unknown): void }).renderResourcesPage(page);
        const order = page.all().filter(el => el.classList.contains('ert-resource-links') || el.classList.contains('ert-bonus-section'));
        expect(order.map(el => el.cls)).toEqual(['ert-resource-links', 'ert-bonus-section']);
    });
});

describe('opening Settings at a section', () => {
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;
    const host = (scrollTop: number, clientHeight: number, scrollHeight: number) =>
        ({ getBoundingClientRect: () => rect(0, clientHeight), scrollTop, clientHeight, scrollHeight }) as unknown as HTMLElement;
    const section = (top: number) => ({ getBoundingClientRect: () => rect(top, 120) }) as unknown as HTMLElement;

    // Publish → Export tools focuses Auto locate while it is revealed; the reveal must not take that focus back.
    const publishTarget = (focusInside: boolean) => {
        const autoLocate = {};
        const ownerDocument = { activeElement: null as unknown };
        const target = {
            dispatchEvent: vi.fn(() => { if (focusInside) ownerDocument.activeElement = autoLocate; return true; }),
            closest: () => null,
            contains: (el: unknown) => el === autoLocate,
            ownerDocument,
            focus: vi.fn(),
            isShown: () => true,
            scrollIntoView: vi.fn(),
            addClass: vi.fn(), removeClass: vi.fn(), hasAttribute: () => true, setAttr: vi.fn(),
            tabIndex: 0,
        };
        return target;
    };
    it.each([true, false])('keeps focus a Publish tab placed inside the section (%s) and focuses the section otherwise', (focusInside) => {
        const { tab } = mountPanels();
        const target = publishTarget(focusInside);
        // SAFE: supply only the dashboard and Publish host the reveal reads.
        Object.assign(tab as unknown as Record<string, unknown>, {
            dashboardEl: { querySelector: () => target },
            publishHost: { contains: () => true, dataset: {} },
        });
        // SAFE: exercise the private reveal step used by every "Open export tools" button.
        (tab as unknown as { scrollToSettingsSection(key: string, mode: string): string }).scrollToSettingsSection('export-check', 'jump');
        expect(target.dispatchEvent).toHaveBeenCalled();
        if (focusInside) expect(target.focus).not.toHaveBeenCalled();
        else expect(target.focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    // A first Settings open: Paths opens and Auto locate takes focus below the pane's edge.
    const pathsReveal = ({ height = 30, inPublish = true } = {}) => {
        vi.stubGlobal('HTMLElement', class {});
        onTestFinished(() => { vi.unstubAllGlobals(); });
        const pane = { clientHeight: 600, getBoundingClientRect: () => rect(0, 600), instanceOf: () => true, scrollTop: 0, scrollHeight: 3000 };
        let autoLocateTop = 650;
        const autoLocate = { getBoundingClientRect: () => rect(autoLocateTop, height), scrollIntoView: vi.fn(() => { autoLocateTop = 500; }) };
        const target = {
            ...publishTarget(true),
            ownerDocument: { activeElement: autoLocate },
            contains: (el: unknown) => el === autoLocate,
            closest: (selector: string) => (selector === 'details' ? null : pane),
            getBoundingClientRect: () => rect(0, 200),
        };
        const { tab } = mountPanels();
        // SAFE: supply only the dashboard and Publish host the reveal reads.
        Object.assign(tab as unknown as Record<string, unknown>, {
            dashboardEl: { querySelector: () => target },
            publishHost: { contains: () => inPublish, dataset: {} },
        });
        // SAFE: exercise the private reveal step the retry loop runs.
        const check = () => (tab as unknown as { scrollToSettingsSection(key: string, mode: string): string }).scrollToSettingsSection('pandoc-paths', 'check');
        return { pane, autoLocate, check };
    };
    it('scrolls a focused Auto locate into view before counting the section as shown', () => {
        const { autoLocate, check } = pathsReveal();
        // The section's top is in view, but Auto locate is below the edge.
        expect(check()).toBe('scrolled');
        expect(autoLocate.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
        expect(check()).toBe('visible');
    });
    it('waits for the pane to stop changing height before counting Auto locate as shown', () => {
        const { pane, autoLocate, check } = pathsReveal();
        autoLocate.scrollIntoView();
        expect(check()).toBe('scrolled');
        pane.clientHeight = 640;
        expect(check()).toBe('scrolled');
        expect(check()).toBe('visible');
    });
    it.each([
        ['taller than the pane', { height: 900 }],
        ['not drawn', { height: 0 }],
        ['outside Publish (the cursor in a Core field)', { inPublish: false }],
    ])('counts the section top as shown, on the first check, when the focused control is %s', (_case, options) => {
        const { autoLocate, check } = pathsReveal(options);
        expect(check()).toBe('visible');
        expect(autoLocate.scrollIntoView).not.toHaveBeenCalled();
    });

    it.each([
        ['the author clicks', (listeners: Map<string, () => void>) => { listeners.get('pointerdown')?.(); }],
        ['Settings closes', (_listeners: Map<string, () => void>, tab: RadialTimelineSettingsTab) => {
            tab.hide();
            // A hide with no draw after it is a close.
            vi.advanceTimersByTime(0);
        }],
    ])('stops retrying, and stops taking focus, once %s', (_case, end) => {
        vi.useFakeTimers();
        vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { fn(); return 0; });
        try {
            const listeners = new Map<string, () => void>();
            const settingsWindow = {
                activeElement: null,
                addEventListener: vi.fn((type: string, fn: () => void) => listeners.set(type, fn)),
                removeEventListener: vi.fn((type: string) => listeners.delete(type)),
            };
            const target = { ...publishTarget(false), isShown: () => false };
            const { tab } = mountPanels();
            // SAFE: supply only the dashboard and Publish host the reveal reads.
            Object.assign(tab as unknown as Record<string, unknown>, {
                dashboardEl: { querySelector: () => target, ownerDocument: settingsWindow },
                publishHost: { contains: () => true, dataset: {} },
            });
            tab.revealSettingsSection('publishing', 'pandoc-paths', { force: true });
            vi.advanceTimersByTime(180);
            expect(target.dispatchEvent).toHaveBeenCalledTimes(2);
            end(listeners, tab);
            expect(vi.getTimerCount()).toBe(0);
            expect(listeners.size).toBe(0);
            vi.advanceTimersByTime(3000);
            expect(target.dispatchEvent).toHaveBeenCalledTimes(2);
        } finally {
            vi.unstubAllGlobals();
            vi.useRealTimers();
        }
    });

    it('lets a search page end only the tab request it made', () => {
        vi.stubGlobal('requestAnimationFrame', () => 0);
        try {
            const { tab } = mountPanels({ lastSettingsTab: 'inquiry' } as never);
            // SAFE: read the private request state and open a search page the way Obsidian does.
            const internal = tab as unknown as {
                renderDashboard(): void; searchPage(tab: string, section: string): import('obsidian').SettingPage;
                _hasExplicitTabRequest: boolean; _revealRequest: unknown; _activeTab: string;
            };
            vi.spyOn(internal, 'renderDashboard').mockImplementation(() => {});
            const page = internal.searchPage('core', 'general');

            // The page's own request ends when the page goes.
            page.display();
            page.hide();
            expect(internal._hasExplicitTabRequest).toBe(false);
            expect(internal._revealRequest).toBeNull();

            // The export dialog asks for Export tools, then opens Settings:
            // Obsidian's openTab hides the search page first.
            page.display();
            tab.revealSettingsSection('publishing', 'pandoc-paths');
            page.hide();
            expect(internal._hasExplicitTabRequest).toBe(true);
            expect(internal._revealRequest).not.toBeNull();
            expect(internal._activeTab).toBe('publishing');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('ends a running section reveal when the plugin unloads', () => {
        const main = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
        expect(main).toMatch(/this\.settingsTab\?\.disposeAsyncWork\(\);[\s\S]{0,200}this\.settingsTab\?\.endSectionReveal\(\);/);
    });

    it('keeps a requested tab and section through both of the draws Obsidian makes on open', () => {
        vi.useFakeTimers();
        const frames: Array<() => void> = [];
        vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frames.push(fn); return 0; });
        try {
            const settings = { lastSettingsTab: 'inquiry' };
            const { tab } = mountPanels(settings as never);
            const drawn = new Error('tabs chosen');
            // The draw picks its tab before it builds the tab bar; stop it there.
            tab.containerEl = { empty() {}, addClass() {}, closest: () => null, createDiv: () => { throw drawn; } } as unknown as HTMLElement;
            // SAFE: exercise the private dashboard draw and read the tab it chose.
            const internal = tab as unknown as { renderDashboard(): void; _activeTab: string };
            const draw = () => expect(() => internal.renderDashboard()).toThrow(drawn);

            // "Open export tools" in the export dialog, then Obsidian's open():
            // a draw, a hide, and the draw openTabById makes.
            tab.revealSettingsSection('publishing', 'pandoc-paths', { force: true });
            draw();
            tab.hide();
            draw();
            vi.advanceTimersByTime(0);
            expect(internal._activeTab).toBe('publishing');
            // Each draw looks for Paths again.
            expect(frames).toHaveLength(3);

            // Closing Settings ends the request: the next open shows the last tab.
            tab.hide();
            vi.advanceTimersByTime(0);
            draw();
            expect(internal._activeTab).toBe('inquiry');
            expect(frames).toHaveLength(3);
        } finally {
            vi.unstubAllGlobals();
            vi.useRealTimers();
        }
    });

    it('puts "Return to" at the top of Export tools when a dialog in Settings asks for Paths', () => {
        const doc = {};
        const exportTools = { createDiv: vi.fn(() => ({})), prepend: vi.fn() };
        const paths = { parentElement: exportTools, createDiv: vi.fn(), prepend: vi.fn() };
        const { tab } = mountPanels();
        // SAFE: supply only the dashboard the hand-off reads.
        Object.assign(tab as unknown as Record<string, unknown>, {
            dashboardEl: { isConnected: true, ownerDocument: doc, querySelector: () => paths },
        });
        const reveal = vi.spyOn(tab, 'revealSettingsSection').mockImplementation(() => {});
        const dialog = { contentEl: { ownerDocument: doc, querySelector: () => ({ textContent: 'Import template' }) }, close: vi.fn(), open: vi.fn() };
        expect(tab.revealBehindDialog('publishing', 'pandoc-paths', dialog as never)).toBe(true);
        expect(reveal).toHaveBeenCalledWith('publishing', 'pandoc-paths', { force: true });
        expect(exportTools.prepend).toHaveBeenCalledOnce();
        expect(paths.prepend).not.toHaveBeenCalled();
    });

    it('counts a short last section as shown once the page is scrolled to its end', () => {
        const { tab } = mountPanels();
        // SAFE: exercise the private visibility check the reveal loop uses.
        const visible = (tab as unknown as { isSectionVisibleWithinHost(target: HTMLElement, host: HTMLElement): boolean }).isSectionVisibleWithinHost.bind(tab);
        // In the top third: shown.
        expect(visible(section(100), host(0, 900, 3000))).toBe(true);
        // Lower on the page, with more page below to scroll: not yet.
        expect(visible(section(700), host(1000, 900, 3000))).toBe(false);
        // Lower on the page, but the page is at its end: shown.
        expect(visible(section(700), host(2100, 900, 3000))).toBe(true);
        // Scrolled past: not shown.
        expect(visible(section(-200), host(2100, 900, 3000))).toBe(false);
    });
});

describe("Publish's open tab", () => {
    /** The Mac-only tabs drawn as a settings redraw does; Publish starts on Styles unless its panel names another tab, as PublishSection does. */
    function openSettings() {
        const { tab } = mountPanels();
        const page = new FakeElement();
        vi.mocked(renderPublishSection).mockImplementation(({ containerEl }) => {
            containerEl.dataset.workspace ??= 'pdf-style';
            const activate = (key: string) => { containerEl.dataset.workspace = key; };
            const panel = containerEl.createDiv({ attr: { 'data-ert-section': 'export-check' } });
            // SAFE: the fake element has only what a link reads: PublishSection answers its event by opening the tab.
            Object.assign(panel, {
                dispatchEvent: () => revealPublishWorkspace('export-check', false, { activate } as never),
                closest: () => null, isShown: () => true, ownerDocument: { activeElement: null },
            });
        });
        // SAFE: call the private steps every settings draw takes, and read Publish's panel.
        const internal = tab as unknown as {
            publishHost: HTMLElement; _settingsShown: boolean;
            renderDesktopOnlyTabs(inquiry: unknown, publish: unknown, ai: unknown): void;
            scrollToSettingsSection(key: string, mode: string): string;
            markSettingsSectionRevealed(target: unknown): void;
        };
        vi.spyOn(internal, 'markSettingsSectionRevealed').mockImplementation(() => {});
        Object.assign(tab, { dashboardEl: page });
        const draw = () => {
            tab.disposeAsyncWork();
            internal._settingsShown = true;
            page.empty();
            internal.renderDesktopOnlyTabs(new FakeElement(), page, new FakeElement());
        };
        draw();
        return { tab, internal, draw };
    }
    it('stays open when Obsidian draws Settings again', () => {
        const { internal, draw } = openSettings();
        const before = internal.publishHost;
        expect(before.dataset.workspace).toBe('pdf-style');
        before.dataset.workspace = 'book-details';
        draw();
        expect(internal.publishHost).not.toBe(before);
        expect(internal.publishHost.dataset.workspace).toBe('book-details');
    });
    it('gives way to a link that opens Publish at another tab', () => {
        const { internal, draw } = openSettings();
        internal.publishHost.dataset.workspace = 'book-details';
        draw();
        internal.scrollToSettingsSection('export-check', 'force');
        expect(internal.publishHost.dataset.workspace).toBe('export-check');
        // Obsidian draws Settings twice on open: the linked tab stays.
        draw();
        expect(internal.publishHost.dataset.workspace).toBe('export-check');
    });
    it('stays open when Obsidian hides Settings to draw it again, and is forgotten once Settings closes', () => {
        vi.useFakeTimers();
        try {
            const { tab, internal, draw } = openSettings();
            internal.publishHost.dataset.workspace = 'book-details';
            tab.hide();
            draw();
            vi.advanceTimersByTime(0);
            expect(internal.publishHost.dataset.workspace).toBe('book-details');
            tab.hide();
            vi.advanceTimersByTime(0);
            draw();
            expect(internal.publishHost.dataset.workspace).toBe('pdf-style');
        } finally {
            vi.useRealTimers();
        }
    });
});
