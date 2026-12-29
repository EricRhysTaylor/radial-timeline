import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { renderConfigurationSection } from './ConfigurationSection';
import { renderMetadataSection } from './MetadataSection';

vi.mock('../../../tests/mocks/obsidian', async original => {
    const dom = await import('../../../tests/mocks/fakeDom');
    return {
        ...await original<typeof import('../../../tests/mocks/obsidian')>(),
        Setting: dom.FakeSetting,
        ButtonComponent: dom.FakeButton,
        DropdownComponent: dom.FakeDropdown,
        Notice: dom.FakeNotice,
        setIcon: (el: FakeElement, name: string) => {
            el.setAttribute('data-icon', name);
        },
    };
});

vi.mock('../../utils/domTooltip', () => ({
    setAccessibleLabel: (el: FakeElement, label: string) => { el.setAttribute('aria-label', label); },
    withAccessibleLabel: (el: FakeElement, label: string) => {
        el.setAttribute('aria-label', label);
        return el;
    },
    withTooltip: (el: FakeElement, label: string) => {
        el.setAttribute('data-tooltip', label);
        return el;
    },
}));

const planBookRenumberMock = vi.fn(async () => ({ needRename: 0 }));
const openBookRenumberMock = vi.fn(async () => {});
vi.mock('../../services/BookRenumberService', () => ({
    planBookRenumber: (...args: unknown[]) => planBookRenumberMock(...args),
    openBookRenumber: (...args: unknown[]) => openBookRenumberMock(...args),
}));

vi.mock('../../ai/log', () => ({
    countContentLogFiles: vi.fn(() => 4),
    resolveLogsRoot: vi.fn(() => '_Radial Timeline/Logs'),
}));

const confirmMock = vi.fn(async () => true);
vi.mock('../../modals/ErtConfirmModal', () => ({
    confirmWithErtModal: (...args: unknown[]) => confirmMock(...args),
}));

vi.mock('../../writingStudio/openWritingStudio', () => ({
    refreshWritingStudios: vi.fn(),
}));

const fitSelectMock = vi.fn();
vi.mock('../selectSizing', () => ({
    fitSelectToSelectedLabel: (...args: unknown[]) => fitSelectMock(...args),
}));

const originalCreateSpan = (globalThis as Record<string, unknown>).createSpan;
const originalCreateDiv = (globalThis as Record<string, unknown>).createDiv;
const originalWindow = (globalThis as Record<string, unknown>).window;

function makePlugin(overrides: Record<string, unknown> = {}) {
    let activeTitle = 'The Odyssey';
    const settings: Record<string, unknown> = {
        books: [{ id: 'odyssey', title: 'The Odyssey', sourceFolder: 'Odyssey' }],
        activeBookId: 'odyssey',
        showSceneTimeCueBar: true,
        sceneTimeShows: 'both',
        enableSceneTitleAutoExpand: true,
        sceneOpenDestination: 'beside',
        showChapterMarkers: true,
        showRecentMovesOverlay: true,
        readabilityScale: 'normal',
        enableCustomMetadataMapping: false,
        frontmatterMappings: {},
        enableManuscriptRippleRename: true,
        manuscriptOutputFolder: '_Radial Timeline/Export',
        logApiInteractions: false,
        ...(overrides.settings as Record<string, unknown> | undefined),
    };
    const plugin = {
        app: {} as App,
        settings,
        getActiveBookTitle: vi.fn(() => activeTitle),
        setActiveTitle(next: string) { activeTitle = next; },
        getSceneData: vi.fn(async () => [
            { itemType: 'Scene', path: 'Odyssey/Ch 1/1 Opening.md', chapter: 'Chapter 1' },
        ]),
        saveSettings: vi.fn(async () => {}),
        onSettingChanged: vi.fn(),
        registerDomEvent: vi.fn(),
        listSettingsSnapshots: vi.fn(async () => [
            { path: 'Radial Timeline/Recover/Settings/settings 2026-12-16 14.05.09 by hand.json', kind: 'by-hand', day: '2026-12-16', time: '14:05' },
            { path: 'Radial Timeline/Recover/Settings/settings 2026-12-15.json', kind: 'daily', day: '2026-12-15', time: null },
        ]),
        backUpSettingsNow: vi.fn(async () => 'Radial Timeline/Recover/Settings/settings 2026-12-16 15.00.00 by hand.json'),
        previewSettingsSnapshot: vi.fn(async () => ({ books: [] })),
        restoreSettingsSnapshot: vi.fn(async () => ({ before: 'Radial Timeline/Recover/Settings/settings 2026-12-16 15.01.00 before restore.json', saved: true })),
        ...overrides,
    };
    return plugin;
}

function fakeDispatch(el: FakeElement, eventName: string, payload?: unknown): void {
    const map = (el as unknown as { listeners: Map<string, Array<(e?: unknown) => void>> }).listeners;
    for (const listener of [...(map.get(eventName) ?? [])]) {
        listener(payload);
    }
}

beforeEach(() => {
    resetFakeDom();
    planBookRenumberMock.mockReset();
    planBookRenumberMock.mockResolvedValue({ needRename: 0 });
    openBookRenumberMock.mockReset();
    fitSelectMock.mockReset();
    (globalThis as Record<string, unknown>).createSpan = (opts?: { cls?: string | string[]; text?: string; attr?: Record<string, string> }) => {
        const host = new FakeElement();
        return host.createSpan(opts);
    };
    (globalThis as Record<string, unknown>).createDiv = (opts?: { cls?: string | string[]; text?: string; attr?: Record<string, string> }) => {
        const host = new FakeElement();
        return host.createDiv(opts);
    };
    (globalThis as Record<string, unknown>).window = {
        setTimeout: (fn: () => void, ms?: number) => globalThis.setTimeout(fn, ms),
        clearTimeout: (id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id),
        requestIdleCallback: (fn: () => void) => { fn(); return 1; },
        cancelIdleCallback: vi.fn(),
    };
});

afterEach(() => {
    (globalThis as Record<string, unknown>).createSpan = originalCreateSpan;
    (globalThis as Record<string, unknown>).createDiv = originalCreateDiv;
    (globalThis as Record<string, unknown>).window = originalWindow;
});

describe('Settings → Adv Instrument Panel', () => {
    it('offers Normal and Follow Obsidian and saves each change', async () => {
        const plugin = makePlugin();
        const root = new FakeElement();
        const section = renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });
        const menu = root.settings.find(row => row.name === 'Readability size')!.dropdown!;
        expect(menu.options.map(option => option.label)).toEqual(['Normal', 'Follow Obsidian']);
        expect(menu.getValue()).toBe('normal');
        await menu.choose('follow');
        expect(plugin.settings.readabilityScale).toBe('follow');
        await menu.choose('normal');
        expect(plugin.settings.readabilityScale).toBe('normal');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
        expect(plugin.onSettingChanged).toHaveBeenCalledTimes(2);
        section.dispose();
    });


    it('renders the Instrument Panel header and four balanced zones without mailbox/desk-lamp toggles or legacy cards', async () => {
        const plugin = makePlugin();
        const root = new FakeElement();

        renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        await vi.waitFor(() => expect(root.content).toContain('Already in order'));

        // Instrument Panel title bar
        expect(root.find('ert-modal-header')).toHaveLength(1);
        expect(root.find('ert-modal-title')[0]?.content).toBe('Advanced');
        expect(root.find('ert-modal-context')[0]?.content).toBe('The Odyssey');
        expect(root.find('ert-modal-badge__wikiLink')[0]?.href).toContain('Settings-Advanced');
        expect(root.find('ert-modal-subtitle')[0]?.content).toContain('Timeline display');

        // No legacy hero card, config group, or dashed remap box
        expect(root.find('ert-card--hero')).toHaveLength(0);
        expect(root.find('ert-config-group')).toHaveLength(0);
        expect(root.find('ert-frontmatter-remap-panel')).toHaveLength(0);

        // Four balanced Instrument Panel zones
        const zoneTitles = root.find('ert-adv-zone__title').map(el => el.content);
        expect(zoneTitles).toEqual(['Timeline display', 'Chapters & scene notes', 'Schema & manuscript', 'Files & logs']);

        const sections = root.find('ert-adv-zone').map(el => el.getAttribute('data-ert-section'));
        expect(sections).toEqual(['advanced-display', 'advanced-chapters-notes', 'advanced-schema', 'advanced-logs']);

        // Mailbox and Desk Lamps turn-off toggles are removed (always on when connected)
        expect(root.content).not.toContain('Show community mailbox');
        expect(root.content).not.toContain('Show desk lamps');

        // Combined time margin notation ticks row pairs the dropdown and toggle
        const timeTicksRow = root.settings.find(s => s.name === 'Show time margin notation ticks in scene notes');
        expect(timeTicksRow?.dropdown).toBeDefined();
        expect(timeTicksRow?.toggle).toBeDefined();
        expect(timeTicksRow!.dropdown!.selectEl.getAttribute('aria-label')).toBe('Time margin notation shows');
        expect(timeTicksRow!.dropdown!.disabled).toBe(false);
        expect(timeTicksRow!.dropdown!.selectEl.classList.contains('ert-adv-control--muted')).toBe(false);
        await timeTicksRow!.dropdown!.choose('clock');
        expect(plugin.settings.sceneTimeShows).toBe('clock');
        await timeTicksRow!.toggle!.flip(false);
        expect(plugin.settings.showSceneTimeCueBar).toBe(false);
        expect(timeTicksRow!.dropdown!.disabled).toBe(true);
        expect(timeTicksRow!.dropdown!.selectEl.classList.contains('ert-adv-control--muted')).toBe(true);
        await timeTicksRow!.toggle!.flip(true);
        expect(timeTicksRow!.dropdown!.disabled).toBe(false);
        expect(timeTicksRow!.dropdown!.selectEl.classList.contains('ert-adv-control--muted')).toBe(false);

        // Initial render with showSceneTimeCueBar: false starts disabled and muted
        const offRoot = new FakeElement();
        const offLifecycle = renderConfigurationSection({
            app: {} as App,
            plugin: makePlugin({ settings: { showSceneTimeCueBar: false } }) as unknown as RadialTimelinePlugin,
            containerEl: offRoot as unknown as HTMLElement,
        });
        const offTimeRow = offRoot.settings.find(s => s.name === 'Show time margin notation ticks in scene notes');
        expect(offTimeRow!.dropdown!.disabled).toBe(true);
        expect(offTimeRow!.dropdown!.selectEl.classList.contains('ert-adv-control--muted')).toBe(true);
        offLifecycle.dispose();

        // Content logs chip count populated
        expect(root.find('ert-path-chip__count').some(el => el.content === '4')).toBe(true);

        // A narrow panel stacks a toggle row that also holds a dropdown or folder chips.
        // Classes mark those rows, not :has(), which Obsidian's plugin scanner flags.
        expect(timeTicksRow!.settingEl.hasClass('ert-adv-row--select')).toBe(true);
        const contentLogsRow = root.settings.find(s => s.name === 'Enable AI content logs');
        expect(contentLogsRow!.settingEl.hasClass('ert-setting--with-chips')).toBe(true);
        expect(contentLogsRow!.settingEl.hasClass('ert-adv-row--select')).toBe(false);
        const rippleRow = root.settings.find(s => s.toggle && !s.dropdown && !s.settingEl.find('ert-path-chips').length);
        expect(rippleRow!.settingEl.hasClass('ert-adv-row--select')).toBe(false);
        expect(rippleRow!.settingEl.hasClass('ert-setting--with-chips')).toBe(false);

        // All 5 dropdowns use fitSelectToSelectedLabel (first render: 5 + 1 on choose + 1 when the
        // settings copies arrive; off render: 5, disposed before its copies arrive)
        expect(fitSelectMock).toHaveBeenCalledTimes(12);
    });

    it('backs up the settings, and restores a copy the author picks after asking', async () => {
        const plugin = makePlugin();
        const root = new FakeElement();
        renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });
        const restoreRow = root.settings.find(s => s.name === 'Restore settings')!;
        await vi.waitFor(() => expect(restoreRow.dropdown!.getValue()).toContain('by hand'));

        // The copies are listed newest first, by date, time and why.
        const labels = restoreRow.dropdown!.options.map(option => option.label);
        // Dates follow the computer's own format ("16 December 2026" or "December 16, 2026").
        expect(labels.slice(-2)).toEqual([
            expect.stringMatching(/^(16 December 2026|December 16, 2026), 14:05, backed up by hand$/),
            expect.stringMatching(/^(15 December 2026|December 15, 2026)$/),
        ]);

        const backUpRow = root.settings.find(s => s.name === 'Back up settings')!;
        expect(backUpRow.settingEl.find('ert-path-chip')).toHaveLength(1);
        await backUpRow.controlEl.find('ert-adv-action-btn')[0].button!.click();
        expect(plugin.backUpSettingsNow).toHaveBeenCalledOnce();

        await restoreRow.dropdown!.choose('Radial Timeline/Recover/Settings/settings 2026-12-15.json');
        confirmMock.mockResolvedValueOnce(false);
        const restore = restoreRow.controlEl.find('ert-adv-action-btn')[0].button!;
        await restore.click();
        expect(plugin.restoreSettingsSnapshot).not.toHaveBeenCalled();
        await restore.click();
        expect(confirmMock).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ title: expect.stringMatching(/^Restore settings from (15 December 2026|December 15, 2026)\?$/) }));
        expect(plugin.restoreSettingsSnapshot).toHaveBeenCalledWith('Radial Timeline/Recover/Settings/settings 2026-12-15.json', { books: [] });
    });

    it('keeps the newest list of copies when an earlier listing arrives late', async () => {
        const older = [{ path: 'Radial Timeline/Recover/Settings/settings 2026-12-15.json', kind: 'daily', day: '2026-12-15', time: null }];
        const newer = [{ path: 'Radial Timeline/Recover/Settings/settings 2026-12-16 15.00.00 by hand.json', kind: 'by-hand', day: '2026-12-16', time: '15:00' }, ...older];
        let finishFirst!: (value: typeof older) => void;
        const listSettingsSnapshots = vi.fn()
            .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
            .mockImplementation(async () => newer);
        const plugin = makePlugin({ listSettingsSnapshots });
        const root = new FakeElement();
        renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });
        const restoreRow = root.settings.find(s => s.name === 'Restore settings')!;
        const backUpRow = root.settings.find(s => s.name === 'Back up settings')!;
        await backUpRow.controlEl.find('ert-adv-action-btn')[0].button!.click();
        await vi.waitFor(() => expect(restoreRow.dropdown!.getValue()).toContain('by hand'));
        finishFirst(older);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(restoreRow.dropdown!.getValue()).toContain('by hand');
    });

    it('keeps Restore off until there is a copy', async () => {
        const plugin = makePlugin({ listSettingsSnapshots: vi.fn(async () => []) });
        const root = new FakeElement();
        renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });
        await vi.waitFor(() => expect(plugin.listSettingsSnapshots).toHaveBeenCalled());
        const restoreRow = root.settings.find(s => s.name === 'Restore settings')!;
        expect(restoreRow.dropdown!.options.map(option => option.label)).toContain('No copies yet');
        expect(restoreRow.controlEl.find('ert-adv-action-btn')[0].button!.disabled).toBe(true);
    });

    it('refreshes the title bar context, chapter source, and renumber count on active-book change without cross-cancelling independent tasks', async () => {
        let resolveFirstRenumber!: (value: { needRename: number }) => void;
        planBookRenumberMock
            .mockImplementationOnce(() => new Promise(resolve => { resolveFirstRenumber = resolve; }))
            .mockResolvedValueOnce({ needRename: 3 });

        let deferredIdle: (() => void) | null = null;
        ((globalThis as Record<string, unknown>).window as Record<string, unknown>).requestIdleCallback = (fn: () => void) => {
            deferredIdle = fn;
            return 42;
        };

        const plugin = makePlugin({
            getSceneData: vi.fn(async (opts?: { sourcePath?: string }) => {
                if (opts?.sourcePath === 'Iliad') {
                    return [{ itemType: 'Scene', path: 'Iliad/Book I/1 Rage.md', chapter: 'Book I' }];
                }
                return [{ itemType: 'Scene', path: 'Odyssey/Ch 1/1 Opening.md', chapter: 'Chapter 1' }];
            }),
        });
        const root = new FakeElement();

        const lifecycle = renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        // Wait for initial Chapter source to load Odyssey's folder level
        const chapterSourceSetting = root.settings.find(s => s.name === 'Chapter source');
        expect(chapterSourceSetting?.dropdown).toBeDefined();
        await vi.waitFor(() => expect(chapterSourceSetting!.dropdown!.options.some(o => o.label.includes('Ch 1'))).toBe(true));

        // Changing Chapter source while planBookRenumber is still in flight must NOT cancel renumber or log count
        await chapterSourceSetting!.dropdown!.choose('folder:1');
        resolveFirstRenumber({ needRename: 2 });
        await vi.waitFor(() => expect(root.content).toContain('Renumber 2 notes'));

        // Deferred idle log count still populates after independent refreshes
        deferredIdle?.();
        expect(root.find('ert-path-chip__count').some(el => el.content === '4')).toBe(true);

        // Switch active book: updates header, chapter source options, and renumber count
        plugin.setActiveTitle('The Iliad');
        plugin.settings.books = [{ id: 'iliad', title: 'The Iliad', sourceFolder: 'Iliad' }];
        plugin.settings.activeBookId = 'iliad';
        lifecycle.refreshActiveBook();

        await vi.waitFor(() => expect(root.content).toContain('Renumber 3 notes'));
        expect(root.find('ert-modal-context')[0]?.content).toBe('The Iliad');
        await vi.waitFor(() => expect(chapterSourceSetting!.dropdown!.options.some(o => o.label.includes('Book I'))).toBe(true));

        lifecycle.dispose();
    });

    it('says so when the Chapter source scan fails, keeps the saved folder level locked, and cancels the pending idle count on dispose', async () => {
        const cancelIdle = vi.fn();
        ((globalThis as Record<string, unknown>).window as Record<string, unknown>).requestIdleCallback = () => 99;
        ((globalThis as Record<string, unknown>).window as Record<string, unknown>).cancelIdleCallback = cancelIdle;
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const plugin = makePlugin({
            settings: {
                books: [{ id: 'odyssey', title: 'The Odyssey', sourceFolder: 'Odyssey', chapterSource: { kind: 'folder', depth: 2 } }],
            },
            getSceneData: vi.fn(async () => { throw new Error('vault read error'); }),
        });
        const root = new FakeElement();

        const lifecycle = renderConfigurationSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        const chapterSourceSetting = root.settings.find(s => s.name === 'Chapter source')!;
        await vi.waitFor(() => expect(chapterSourceSetting.desc).toContain('couldn\'t read this book\'s scenes'));
        const drop = chapterSourceSetting.dropdown!;
        // The saved choice is shown, not a "Chapter property" stand-in, and it can't be changed blind.
        expect(drop.options.map(o => o.value)).toEqual(['folder:2']);
        expect(drop.value).toBe('folder:2');
        expect(drop.disabled).toBe(true);
        // The marker count says the scan failed, not "No active chapter markers."
        const markerSetting = root.settings.find(s => s.name === 'Show part and chapter markers')!;
        await vi.waitFor(() => expect(markerSetting.desc).toContain('markers can\'t be counted'));
        expect(markerSetting.desc).not.toContain('No active chapter markers');

        lifecycle.dispose();
        expect(cancelIdle).toHaveBeenCalledWith(99);
        consoleErrorSpy.mockRestore();
    });

    it('keeps frontmatter remapping flat when off, expands with accessible controls, and updates/deletes persisted rows cleanly', async () => {
        const plugin = makePlugin();
        const root = new FakeElement();

        renderMetadataSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        // Collapsed when off; no legacy dashed panel
        const box = root.find('ert-adv-remap-box')[0];
        expect(box?.classList.contains('ert-settings-hidden')).toBe(true);
        expect(root.find('ert-frontmatter-remap-panel')).toHaveLength(0);

        // Turn on frontmatter remapping
        const toggle = root.all().find(el => el.setting)?.setting?.toggle;
        expect(toggle).toBeDefined();
        await toggle!.flip(true);

        expect(box?.classList.contains('ert-settings-hidden')).toBe(false);
        expect(root.find('ert-adv-remap-empty')).toHaveLength(1);

        // Add a draft mapping
        const addBtn = root.find('ert-adv-action-btn')[0];
        expect(addBtn).toBeDefined();
        addBtn!.click();

        expect(root.find('ert-adv-mapping-cols')).toHaveLength(1);
        expect(root.find('ert-adv-mapping-row')).toHaveLength(1);

        const input = root.find('ert-adv-mapping-input')[0] as FakeElement & { value?: string };
        const select = root.find('ert-adv-mapping-select')[0] as FakeElement & { value?: string };
        expect(input.getAttribute('aria-label')).toBe('Your property');
        expect(select.getAttribute('aria-label')).toBe('Radial Timeline property');

        // Moving focus straight to the row's select must NOT flash an empty-key error
        fakeDispatch(input, 'blur', { relatedTarget: select });
        expect(input.classList.contains('ert-setting-input-error')).toBe(false);

        // Commit the draft key on blur
        input.value = 'StoryLine';
        fakeDispatch(input, 'blur', { relatedTarget: null });
        await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalledTimes(2));

        const mappings = plugin.settings.frontmatterMappings as Record<string, string>;
        expect(Object.keys(mappings)).toEqual(['StoryLine']);

        // Transient listeners only: never retained on plugin.registerDomEvent
        expect(plugin.registerDomEvent).not.toHaveBeenCalled();
    });

    it('handles persisted rename + immediate delete without stale key resurrection, and rejects duplicate keys', async () => {
        const plugin = makePlugin({
            settings: {
                enableCustomMetadataMapping: true,
                frontmatterMappings: { StoryLine: 'Subplot' },
            },
        });
        const root = new FakeElement();

        renderMetadataSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        // Add a draft and enter a duplicate key
        root.find('ert-adv-action-btn')[0]!.click();
        const inputs = root.find('ert-adv-mapping-input') as Array<FakeElement & { value?: string }>;
        expect(inputs).toHaveLength(2);
        const draftInput = inputs[1]!;
        draftInput.value = 'StoryLine';
        fakeDispatch(draftInput, 'blur', { relatedTarget: null });
        await Promise.resolve();

        // Duplicate must be rejected and not overwrite the existing mapping
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect((plugin.settings.frontmatterMappings as Record<string, string>).StoryLine).toBe('Subplot');

        // Clicking Discard removes the draft row cleanly (with mousedown preventing premature blur)
        const deleteButtons = root.find('ert-adv-mapping-delete');
        const preventDefault = vi.fn();
        fakeDispatch(deleteButtons[1]!, 'mousedown', { preventDefault });
        expect(preventDefault).toHaveBeenCalledOnce();
        deleteButtons[1]!.click();
        expect(root.find('ert-adv-mapping-row')).toHaveLength(1);

        // Rename persisted key and delete immediately (within the 600ms success window): must delete the NEW key, not leave an orphan
        const persistedInput = root.find('ert-adv-mapping-input')[0] as FakeElement & { value?: string };
        persistedInput.value = 'PlotArc';
        fakeDispatch(persistedInput, 'blur');
        await vi.waitFor(() => expect((plugin.settings.frontmatterMappings as Record<string, string>).PlotArc).toBe('Subplot'));

        const persistedDelete = root.find('ert-adv-mapping-delete')[0]!;
        persistedDelete.click();
        await vi.waitFor(() => expect(Object.keys(plugin.settings.frontmatterMappings as Record<string, string>)).toHaveLength(0));
    });

    it('saves a typed draft key when focus goes to its property menu and then leaves without a change', async () => {
        const plugin = makePlugin({ settings: { enableCustomMetadataMapping: true } });
        const root = new FakeElement();
        renderMetadataSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        root.find('ert-adv-action-btn')[0]!.click();
        const input = root.find('ert-adv-mapping-input')[0] as FakeElement & { value?: string };
        const select = root.find('ert-adv-mapping-select')[0] as FakeElement & { value?: string };
        const defaultTarget = select.value;

        // Type a key, tab into the menu (nothing saved yet), then leave the menu unchanged.
        input.value = 'StoryLine';
        fakeDispatch(input, 'input');
        fakeDispatch(input, 'blur', { relatedTarget: select });
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        // Back to its own input: still waiting.
        fakeDispatch(select, 'blur', { relatedTarget: input });
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        fakeDispatch(input, 'blur', { relatedTarget: select });
        fakeDispatch(select, 'blur', { relatedTarget: null });

        await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalledTimes(1));
        expect(plugin.settings.frontmatterMappings).toEqual({ StoryLine: defaultTarget });
    });

    it('lets Discard drop a draft when the keyboard moves from its menu to Discard', async () => {
        const plugin = makePlugin({ settings: { enableCustomMetadataMapping: true } });
        const root = new FakeElement();
        renderMetadataSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        root.find('ert-adv-action-btn')[0]!.click();
        const input = root.find('ert-adv-mapping-input')[0] as FakeElement & { value?: string };
        const select = root.find('ert-adv-mapping-select')[0] as FakeElement & { value?: string };
        const discard = root.find('ert-adv-mapping-delete')[0]!;
        // Type "Thread", Tab into the menu, Tab onto Discard, press it.
        input.value = 'Thread';
        fakeDispatch(input, 'input');
        fakeDispatch(input, 'blur', { relatedTarget: select });
        fakeDispatch(select, 'blur', { relatedTarget: discard });
        discard.click();
        await Promise.resolve();
        await Promise.resolve();

        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect(plugin.settings.frontmatterMappings ?? {}).toEqual({});
        expect(root.find('ert-adv-mapping-row')).toHaveLength(0);
    });

    it('saves a draft once when its menu changes and then blurs', async () => {
        const plugin = makePlugin({ settings: { enableCustomMetadataMapping: true } });
        const root = new FakeElement();
        renderMetadataSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        root.find('ert-adv-action-btn')[0]!.click();
        const input = root.find('ert-adv-mapping-input')[0] as FakeElement & { value?: string };
        const select = root.find('ert-adv-mapping-select')[0] as FakeElement & { value?: string };
        input.value = 'Thread';
        fakeDispatch(input, 'input');
        fakeDispatch(input, 'blur', { relatedTarget: select });
        select.value = 'Character';
        fakeDispatch(select, 'change');
        fakeDispatch(select, 'blur', { relatedTarget: null });

        await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalledTimes(1));
        expect(plugin.settings.frontmatterMappings).toEqual({ Thread: 'Character' });
        expect(input.classList.contains('ert-setting-input-error')).toBe(false);
    });

    it('never saves an edited key when Discard or Delete removes the row and its input then blurs', async () => {
        const plugin = makePlugin({
            settings: {
                enableCustomMetadataMapping: true,
                frontmatterMappings: { StoryLine: 'Subplot' },
            },
        });
        const root = new FakeElement();
        renderMetadataSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: root as unknown as HTMLElement,
        });

        // Discard a typed draft: the removed input's blur must not save it.
        root.find('ert-adv-action-btn')[0]!.click();
        const draftInput = root.find('ert-adv-mapping-input')[1] as FakeElement & { value?: string };
        draftInput.value = 'Thread';
        fakeDispatch(draftInput, 'input');
        root.find('ert-adv-mapping-delete')[1]!.click();
        fakeDispatch(draftInput, 'blur', { relatedTarget: null });
        await Promise.resolve();
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect(plugin.settings.frontmatterMappings).toEqual({ StoryLine: 'Subplot' });

        // Edit a saved key, then Delete: the removed input's blur must not bring it back renamed.
        const persistedInput = root.find('ert-adv-mapping-input')[0] as FakeElement & { value?: string };
        persistedInput.value = 'PlotArc';
        root.find('ert-adv-mapping-delete')[0]!.click();
        await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(root.find('ert-adv-remap-empty')).toHaveLength(1));
        fakeDispatch(persistedInput, 'blur');
        await Promise.resolve();
        await Promise.resolve();
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
        expect(plugin.settings.frontmatterMappings).toEqual({});
    });
});
