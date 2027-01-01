import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component, TFile, TFolder } from 'obsidian';
import { FakeElement, notices, resetFakeDom } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../defaults';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import { normalizeBookProfile } from '../../utils/books';
import { confirmPropertyReset } from '../propertyRows';
import { renderBeatPropertiesSection } from './BeatPropertiesSection';

// The section builds many Obsidian controls this test does not read. A loose
// Setting takes every call; its text boxes, buttons and menus are fake elements.
vi.mock('../../../tests/mocks/obsidian', async original => {
    const dom = await import('../../../tests/mocks/fakeDom');
    const loose = (el: InstanceType<typeof dom.FakeElement>): unknown => new Proxy({}, {
        get: (_t, key) => {
            if (key === 'inputEl' || key === 'buttonEl' || key === 'selectEl' || key === 'toggleEl' || key === 'sliderEl' || key === 'extraSettingsEl') return el;
            if (key === 'then') return undefined;
            return (..._args: unknown[]) => loose(el);
        },
    });
    class LooseSetting extends dom.FakeSetting {
        constructor(parent: InstanceType<typeof dom.FakeElement>) {
            super(parent);
            return new Proxy(this, {
                get: (target, key, receiver) => {
                    if (key in target) return Reflect.get(target, key, receiver);
                    if (typeof key === 'string' && key.startsWith('add')) {
                        return (build: (c: unknown) => unknown) => { build(loose(target.controlEl.createEl('input'))); return receiver; };
                    }
                    return () => receiver;
                },
            });
        }
        addText(build: (c: unknown) => unknown): this { build(loose(this.controlEl.createEl('input'))); return this; }
    }
    class LooseButton { buttonEl: InstanceType<typeof dom.FakeElement>; constructor(parent: InstanceType<typeof dom.FakeElement>) { this.buttonEl = parent.createEl('button'); return loose(this.buttonEl) as LooseButton; } }
    return { ...await original<typeof import('../../../tests/mocks/obsidian')>(), Setting: LooseSetting, Notice: dom.FakeNotice, ButtonComponent: LooseButton, Modal: dom.FakeModal };
});
vi.mock('../../utils/domTooltip', async original => ({
    ...await original<typeof import('../../utils/domTooltip')>(),
    setAccessibleLabel: (el: FakeElement, text: string) => el.setAttribute('aria-label', text),
    setTooltip: vi.fn(),
    withAccessibleLabel: (el: FakeElement, text: string) => { el.setAttribute('aria-label', text); return el; },
    withTooltip: (el: FakeElement) => el,
}));

vi.mock('../wikiLink', () => ({ addHeadingIcon: vi.fn(), addVideoLink: vi.fn(), addWikiLink: vi.fn(), applyErtHeaderLayout: vi.fn() }));
vi.mock('./beats/YamlAuditPanel', () => ({ renderYamlAuditPanel: vi.fn(() => ({ refreshPrimaryAction: vi.fn(), reset: vi.fn(), refreshDefaultsPlan: vi.fn(), refreshDefaults: vi.fn() })) }));
vi.mock('./scene/ScenePropertiesSection', () => ({ renderScenePropertiesSection: vi.fn(() => ({})) }));
vi.mock('./scene/SceneNormalizerSection', () => ({ renderSceneNormalizerSection: vi.fn() }));
vi.mock('../propertyRows', async original => ({
    ...await original<typeof import('../propertyRows')>(),
    confirmPropertyReset: vi.fn(),
}));

vi.mock('../../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn() }));

const MYSTERY = [
    { name: '1.01 The Coded Warning', act: 1, id: 'b1' },
    { name: '3.01 The Birlstone Murder', act: 1, id: 'b2' },
];

function tab(tabId: string, name: string, beats: { name: string; act: number; id?: string }[]) {
    return { tabId, sourceKind: 'blank', name, description: '', beats: beats.map(b => ({ ...b })), config: { beatYamlAdvanced: '', beatHoverMetadataFields: [] }, dirty: false };
}

function makeSettings() {
    return {
        ...DEFAULT_SETTINGS,
        books: [{
            id: 'valley', title: 'Valley', sourceFolder: 'Valley',
            beatWorkspace: {
                loadedTabIds: ['tab-a', 'tab-b'],
                activeTabId: 'tab-a',
                tabsById: {
                    'tab-a': tab('tab-a', 'Mystery', MYSTERY),
                    // Another set in the same book, with no beat notes of its own.
                    'tab-b': tab('tab-b', 'Heist', [{ name: '3.01 The Birlstone Murder at the Manor', act: 1, id: 'h1' }]),
                },
            },
        }],
        activeBookId: 'valley',
        // The backdrop settings in picture 06: Chapter in the base template and, from
        // older builds, in the custom properties too; Season and Sky added by hand.
        backdropYamlTemplates: { ...BACKDROP_STORED },
        backdropHoverMetadataFields: BACKDROP_HOVER(),
        enableBackdropYamlEditor: true,
    };
}

const BACKDROP_STORED = {
    base: 'Class: Backdrop\nWhen: {{When}}\nEnd: {{End}}\nContext:\nChapter:',
    advanced: 'Season:\nChapter:\nSky: Clear',
};
const BACKDROP_HOVER = () => [
    { key: 'Chapter', label: 'Chapter', icon: 'book-open', enabled: true },
    { key: 'Sky', label: 'Sky', icon: 'cloud', enabled: true },
    { key: 'Season', label: 'Season', icon: 'leaf', enabled: false },
];

type Settings = ReturnType<typeof makeSettings>;

function mount(settings: Settings = makeSettings(), otherNotes: string[] = []) {
    resetFakeDom();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const note = (path: string) => Object.assign(new TFile(path), { parent: new TFolder('Valley') });
    const notes = [note('Valley/1.01 The Coded Warning.md'), note('Valley/3.01 The Birlstone Murder.md'), ...otherNotes.map(note)];
    const app = {
        vault: {
            getMarkdownFiles: () => notes,
            getAbstractFileByPath: (path: string) => path === 'Valley' ? new TFolder('Valley') : notes.find(note => note.path === path) ?? null,
            on: () => ({}),
        },
        metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: otherNotes.includes(file.path) ? { Class: 'Scene' } : { Class: 'Beat', Act: 1, 'Beat Model': 'Mystery' } }), on: () => ({}) },
        fileManager: { renameFile: vi.fn(async (file: TFile, path: string) => { notes[notes.indexOf(file)] = note(path); }) },
        workspace: { on: () => ({}) },
    };
    const plugin = {
        settings,
        saveSettings: vi.fn(async () => {}),
        registerDomEvent: (el: FakeElement, type: string, handler: (event?: unknown) => void) => el.addEventListener(type, handler),
        lastSceneData: [],
        getSceneData: vi.fn(async () => []),
        refreshTimelineIfNeeded: vi.fn(),
    };
    const container = new FakeElement();
    const backdropEl = new FakeElement();
    renderBeatPropertiesSection({
        app: app as never,
        plugin: plugin as unknown as RadialTimelinePlugin,
        containerEl: container as unknown as HTMLElement,
        backdropYamlTargetEl: backdropEl as unknown as HTMLElement,
        scope: new Component(),
        onMigrationComplete: () => {},
    });
    const row = (prefix: string) => {
        const hit = container.find('ert-custom-beat-row').find(r => r.find('ert-beat-name-input')[0]?.value.includes(prefix));
        if (!hit) throw new Error();
        return hit;
    };
    const rename = (prefix: string, name: string) => row(prefix).find('ert-beat-name-input')[0].typeAndLeave(name);
    const relinkLine = (prefix: string) => row(prefix).find('ert-custom-beat-relink')[0]?.content ?? '';
    const backdropCard = () => backdropEl.find('ert-advanced-template-card')[0];
    const backdropPills = () => backdropCard().find('ert-template-base-pill').map(el => el.text);
    const backdropRows = () => backdropCard().find('ert-prop-row')
        .filter(r => !r.classList.contains('ert-prop-row--header') && !r.classList.contains('ert-prop-row--draft'))
        .map(r => r.find('ert-prop-row__input--name')[0]?.value || r.find('ert-prop-row__nameText')[0]?.text);
    return { container, settings, plugin, app, row, rename, relinkLine, backdropCard, backdropPills, backdropRows };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('Story beats Design tab', () => {
    // Every element of the open Settings page is on screen.
    beforeAll(() => { Object.defineProperty(FakeElement.prototype, 'isConnected', { get: () => true, configurable: true }); });
    beforeEach(() => vi.mocked(confirmWithErtModal).mockReset());

    it('says when a renamed beat no longer matches its note, still after Settings closes, and only in its own beat set', async () => {
        const settings = makeSettings();
        const first = mount(settings);
        expect(first.row('Birlstone').classList.contains('ert-custom-beat-row--synced')).toBe(true);
        first.rename('Birlstone', '3.01 The Birlstone Murder at the Manor');
        await settle();
        expect(first.relinkLine('Birlstone')).toContain('3.01 The Birlstone Murder');
        expect(first.relinkLine('Birlstone')).toContain('Rename note');

        // Settings closes and opens again: the record went through save and load.
        settings.books[0] = normalizeBookProfile(JSON.parse(JSON.stringify(settings.books[0])));
        const reopened = mount(settings);
        expect(reopened.relinkLine('Birlstone')).toContain('“3.01 The Birlstone Murder”');

        // The Heist set has a beat with the same new name and no note: it offers nothing.
        settings.books[0].beatWorkspace!.activeTabId = 'tab-b';
        const otherSet = mount(settings);
        expect(otherSet.relinkLine('Birlstone')).toBe('');
    });

    it('keeps the cursor in the field the author moves to after a rename', async () => {
        const view = mount();
        await settle();
        const range = view.row('Birlstone').find('ert-beat-range-input')[0];
        view.rename('Birlstone', '3.01 The Birlstone Murder at the Manor');
        range.focus();
        await settle();
        const drawn = view.row('Birlstone').find('ert-beat-range-input')[0];
        expect(drawn).not.toBe(range);
        expect(FakeElement.focused).toBe(drawn);
    });

    it('follows a beat without an ID that the rename moves to another act', async () => {
        const settings = makeSettings();
        const tabA = settings.books[0].beatWorkspace.tabsById['tab-a'];
        tabA.beats = [{ name: 'Untitled death', act: 1 }, { name: '1.01 The Coded Warning', act: 1 }] as typeof tabA.beats; // SAFE: beats found in the manuscript can lack an ID
        const view = mount(settings);
        view.app.metadataCache.getFileCache = (file: TFile) => ({ frontmatter: { Class: 'Beat', Act: file.path.includes('Birlstone') ? 2 : 1, 'Beat Model': 'Mystery' } });
        await settle();
        view.row('Untitled').find('ert-beat-range-input')[0].focus();
        view.rename('Untitled', '3.01 The Birlstone Murder');
        await settle();
        const names = view.container.find('ert-beat-name-input').map(input => input.value).filter(Boolean);
        expect(names).toEqual(['1.01 The Coded Warning', '3.01 The Birlstone Murder']);
        expect(FakeElement.focused).toBe(view.row('Birlstone').find('ert-beat-range-input')[0]);
    });

    it('keeps a new beat that is typed and not added while the list is drawn again', async () => {
        const view = mount();
        await settle();
        const type = (cls: string, text: string) => {
            const field = view.container.find('ert-custom-beat-add-row')[0].find(cls)[0];
            field.value = text;
            field.dispatch('input');
        };
        type('ert-beat-name-input', 'The Second Cipher');
        type('ert-beat-range-input', '40-50');
        view.rename('Birlstone', '3.01 The Birlstone Murder at the Manor');
        await settle();
        const addRow = view.container.find('ert-custom-beat-add-row')[0];
        expect(addRow.find('ert-beat-name-input')[0].value).toBe('The Second Cipher');
        expect(addRow.find('ert-beat-range-input')[0].value).toBe('40-50');
        // Added, it leaves the row empty for the next one.
        addRow.find('ert-beat-name-input')[0].dispatch('keydown', { key: 'Enter' });
        await settle();
        expect(view.row('Second Cipher').find('ert-beat-range-input')[0].value).toBe('40-50');
        expect(view.container.find('ert-custom-beat-add-row')[0].find('ert-beat-name-input')[0].value).toBe('');
    });

    it('keeps a renamed beat when the same tap adds or deletes another', async () => {
        const names = (view: ReturnType<typeof mount>) => view.settings.books[0].beatWorkspace.tabsById['tab-a'].beats.map(beat => beat.name);
        const renamed = '3.01 The Birlstone Murder at the Manor';
        const press = (button: FakeElement | undefined) => (button as FakeElement & { onclick: () => void }).onclick();
        // A tap leaves the field and presses the button before the list is drawn again.
        const adding = mount();
        adding.rename('Birlstone', renamed);
        press(adding.container.find('ert-beat-add-btn')[0]);
        await settle();
        expect(names(adding)).toContain(renamed);
        expect(names(adding)).toHaveLength(3);
        const deleting = mount();
        vi.mocked(confirmWithErtModal).mockResolvedValue(true);
        const trash = deleting.row('Coded Warning').find('ert-iconBtn').at(-1);
        deleting.rename('Birlstone', renamed);
        press(trash);
        await settle();
        expect(names(deleting)).toEqual([renamed]);
    });

    it('keeps it while all of Settings is drawn again, as when another computer\'s settings arrive', async () => {
        const first = mount();
        await settle();
        const name = first.container.find('ert-custom-beat-add-row')[0].find('ert-beat-name-input')[0];
        name.value = 'The Second Cipher';
        name.dispatch('input');
        const again = mount(first.settings);
        await settle();
        const row = again.container.find('ert-custom-beat-add-row')[0];
        expect(row.find('ert-beat-name-input')[0].value).toBe('The Second Cipher');
        row.find('ert-beat-name-input')[0].dispatch('keydown', { key: 'Enter' });
        await settle();
        expect(mount(first.settings).container.find('ert-custom-beat-add-row')[0].find('ert-beat-name-input')[0].value).toBe('');
    });

    it('starts another beat set with an empty row, whatever was typed for this one', async () => {
        const view = mount();
        await settle();
        const name = view.container.find('ert-custom-beat-add-row')[0].find('ert-beat-name-input')[0];
        name.value = 'The Second Cipher';
        name.dispatch('input');
        const birlstone = view.row('Birlstone').find('ert-beat-name-input')[0];
        view.settings.books[0].beatWorkspace.activeTabId = 'tab-b';
        birlstone.typeAndLeave('3.01 The Birlstone Murder at the Manor');
        await settle();
        expect(view.container.find('ert-custom-beat-add-row')[0].find('ert-beat-name-input')[0].value).toBe('');
    });

    it('keeps the first note through a second rename', async () => {
        const view = mount();
        view.rename('Birlstone', '3.01 The Birlstone Murder at the Manor');
        await settle();
        view.rename('Birlstone', '3.01 Murder at Birlstone Manor');
        await settle();
        expect(view.relinkLine('Birlstone')).toContain('“3.01 The Birlstone Murder”');
        expect(view.relinkLine('Birlstone')).toContain('“3.01 Murder at Birlstone Manor”');
    });

    it('renames the note only on Rename note, and then the beat matches it', async () => {
        const view = mount();
        view.rename('Birlstone', 'The Birlstone Murder at the Manor');
        await settle();
        expect(view.app.fileManager.renameFile).not.toHaveBeenCalled();
        view.row('Birlstone').find('ert-custom-beat-relink__btn')[0].click();
        await settle();
        expect(view.app.fileManager.renameFile).toHaveBeenCalledWith(expect.anything(), 'Valley/3.01 The Birlstone Murder at the Manor.md');
        await vi.waitFor(() => expect(view.row('Birlstone').classList.contains('ert-custom-beat-row--synced')).toBe(true));
        expect(view.relinkLine('Birlstone')).toBe('');
        expect(view.settings.books[0].beatWorkspace!.tabsById['tab-a'].beatEdits).toBeUndefined();
    });

    it('leaves the note alone when its new name is already taken, and says so', async () => {
        // A scene note already has the name the beat note would take.
        const view = mount(makeSettings(), ['Valley/3.01 The Birlstone Murder at the Manor.md']);
        view.rename('Birlstone', '  The Birlstone Murder at the Manor  ');
        await settle();
        view.row('Birlstone').find('ert-custom-beat-relink__btn')[0].click();
        await settle();
        expect(view.app.fileManager.renameFile).not.toHaveBeenCalled();
        expect(notices).toContain('Can’t rename the note. “3.01 The Birlstone Murder at the Manor” already exists.');
        expect(view.relinkLine('Birlstone')).toContain('“3.01 The Birlstone Murder”');
    });

    it('asks before Delete and names the beat; the count changes at once', async () => {
        const view = mount();
        const status = () => view.container.find('ert-beat-template-status')[0]?.content ?? '';
        expect(status()).toContain('2 beats');
        const trash = () => view.row('Birlstone').find('ert-iconBtn').pop() as FakeElement & { onclick: () => void };

        vi.mocked(confirmWithErtModal).mockResolvedValue(false);
        trash().onclick();
        await settle();
        expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
        expect(vi.mocked(confirmWithErtModal).mock.calls[0][1].message).toContain('“3.01 The Birlstone Murder”');
        expect(view.settings.books[0].beatWorkspace.tabsById['tab-a'].beats).toHaveLength(2);

        vi.mocked(confirmWithErtModal).mockResolvedValue(true);
        trash().onclick();
        await settle();
        expect(view.settings.books[0].beatWorkspace.tabsById['tab-a'].beats.map(b => b.name)).toEqual(['1.01 The Coded Warning']);
        expect(status()).not.toContain('2 beats');
        expect(status()).toMatch(/^1 beat/);
        expect(view.settings.books[0].beatWorkspace.tabsById['tab-a']).toMatchObject({
            beatEdits: { schema: 1, deletedNoteKeys: ['the birlstone murder'] },
        });
    });
});

describe('Beat properties', () => {
    beforeEach(() => vi.mocked(confirmPropertyReset).mockReset());

    it.each([true, false])('keeps Chapter\'s hover choice (%s) on Reset, says so, and drops the custom properties with theirs', async enabled => {
        vi.mocked(confirmPropertyReset).mockResolvedValue(true);
        const settings = makeSettings();
        const chapter = { key: 'Chapter', label: 'Chapter', icon: 'book-open', enabled };
        const config = settings.books[0].beatWorkspace.tabsById['tab-a'].config as { beatYamlAdvanced: string; beatHoverMetadataFields: unknown[] };
        config.beatYamlAdvanced = 'Mood: Dark';
        config.beatHoverMetadataFields = [chapter, { key: 'Mood', label: 'Mood', icon: 'cloud', enabled: true }];
        const view = mount(settings);
        view.container.find('ert-prop-table__reset')[0].click();
        await settle();
        const after = view.settings.books[0].beatWorkspace.tabsById['tab-a'].config;
        expect(after.beatYamlAdvanced).toBe('');
        expect(after.beatHoverMetadataFields).toEqual([chapter]);
        expect(vi.mocked(confirmPropertyReset).mock.calls[0][1].subtitle).toBe('Resetting will remove all custom beat properties and their hover icons, and restore the defaults. Chapter keeps its hover choice.');
    });
});

describe('Backdrop properties', () => {
    beforeEach(() => vi.mocked(confirmPropertyReset).mockReset());

    it('shows Chapter once, as a locked row that keeps its hover checkbox', () => {
        const view = mount();
        expect([...view.backdropPills(), ...view.backdropRows()].filter(name => name === 'Chapter')).toHaveLength(1);
        expect(view.backdropPills()).toEqual(['Class', 'When', 'End', 'Context']);
        expect(view.backdropRows()).toEqual(['Chapter', 'Season', 'Sky']);
        const chapter = view.backdropCard().find('ert-prop-row--locked');
        expect(chapter).toHaveLength(1);
        expect(chapter[0].checkboxes).toHaveLength(1);
    });

    it('asks before Reset to built-in, and names what will be lost', async () => {
        vi.mocked(confirmPropertyReset).mockResolvedValue(false);
        const view = mount();
        view.backdropCard().find('ert-prop-table__reset')[0].click();
        await settle();
        expect(confirmPropertyReset).toHaveBeenCalledTimes(1);
        const copy = vi.mocked(confirmPropertyReset).mock.calls[0][1];
        expect(copy.subtitle).toBe('Reset removes the custom properties Season and Sky. Built-in properties stay, and your backdrop notes keep everything typed in them.');
        expect(copy.warning).toBeUndefined();
        expect(view.settings.backdropYamlTemplates).toEqual(BACKDROP_STORED);
        expect(view.settings.backdropHoverMetadataFields).toEqual(BACKDROP_HOVER());
    });

    it('restores the real built-in set on Reset, not a lone Chapter, and keeps Chapter\'s Hover tick', async () => {
        vi.mocked(confirmPropertyReset).mockResolvedValue(true);
        const view = mount();
        view.backdropCard().find('ert-prop-table__reset')[0].click();
        await vi.waitFor(() => expect(view.settings.backdropHoverMetadataFields).toEqual([
            { key: 'Chapter', label: 'Chapter', icon: 'book-open', enabled: true },
        ]));
        expect(view.settings.backdropYamlTemplates).toEqual(DEFAULT_SETTINGS.backdropYamlTemplates);
        expect(view.backdropRows()).toEqual(['Chapter']);
        expect(view.backdropPills()).toEqual(['Class', 'When', 'End', 'Context']);
    });

    it('refuses Chapter as a new custom property', () => {
        const view = mount();
        view.backdropCard().find('ert-prop-table__add')[0].click();
        const draft = view.backdropCard().find('ert-prop-row--draft')[0];
        draft.find('ert-prop-row__input--name')[0].value = 'chapter';
        draft.find('ert-mod-cta')[0].click();
        expect(view.settings.backdropYamlTemplates.advanced).toBe(BACKDROP_STORED.advanced);
    });
});
