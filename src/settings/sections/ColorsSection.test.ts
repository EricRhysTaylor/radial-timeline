/*
 * Colors & patterns in Settings when the author switches books: the ring colors
 * and their subplot names become the other book's, and a pattern being pasted stays.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, resetFakeDom, type FakeSetting } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import type { TimelineItem } from '../../types';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import type { RadialTimelineSettings } from '../../types/settings';
import { bookSetup, changeBookSetup, syncBookSetups } from '../../utils/bookSetup';
import { setOwnSubplotColor } from '../../utils/ownSubplotColors';
import { COLOR_THEMES, savedColorSets, stageColorList, stageColorsFrom } from '../../utils/colorThemes';
import { DEFAULT_SETTINGS } from '../defaults';
import { renderColorsSection } from './ColorsSection';

vi.mock('../../../tests/mocks/obsidian', async original => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class Text { inputEl = new dom.FakeElement('input'); setValue(value: string) { this.inputEl.value = value; return this; } }
    class Extra {
        icon = '';
        extraSettingsEl = new dom.FakeElement('div');
        click: () => unknown = () => undefined;
        setIcon(icon: string) { this.icon = icon; return this; }
        setTooltip() { return this; }
        onClick(click: () => unknown) { this.click = click; return this; }
    }
    class Setting extends dom.FakeSetting {
        addText(build: (text: Text) => unknown): this { const text = new Text(); this.controlEl.children.push(text.inputEl); build(text); return this; }
        extras: Extra[] = [];
        addExtraButton(build: (button: Extra) => unknown): this { const extra = new Extra(); this.extras.push(extra); build(extra); return this; }
        addDropdown(build: (dropdown: InstanceType<typeof dom.FakeDropdown>) => unknown): this {
            return super.addDropdown(dropdown => {
                dropdown.selectEl.empty = () => { dropdown.options = []; };
                build(dropdown);
            });
        }
    }
    return { ...await original<typeof import('../../../tests/mocks/obsidian')>(), Setting };
});
vi.mock('../../utils/domTooltip', () => ({ setAccessibleLabel: vi.fn(), withAccessibleLabel: (el: unknown) => el, withTooltip: (el: unknown) => el }));
vi.mock('../../ui/ui', () => ({ colorSwatch: () => ({ setValue: vi.fn() }) }));
const typed = vi.hoisted(() => new Map<unknown, (hex: string) => Promise<void>>());
vi.mock('../../ui/hexTextInput', () => ({ bindHexTextInput: (text: { inputEl: unknown }, _swatch: unknown, save: (hex: string) => Promise<void>) => { typed.set(text.inputEl, save); } }));
vi.mock('../../ui/NamePromptModal', () => ({ NamePromptModal: class { constructor(_app: unknown, options: unknown) { prompts.push(options as Prompt); } open(): void { /* the test answers it */ } } }));
vi.mock('../wikiLink', () => ({ addHeadingIcon: vi.fn(), addWikiLink: vi.fn(), applyErtHeaderLayout: vi.fn() }));
vi.mock('../../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn() }));

interface Prompt { initialValue: string; onSubmit: (name: string) => Promise<boolean | void> }
const prompts: Prompt[] = [];

const scenes = (folder: string, subplot: string): TimelineItem[] => ['Main Plot', subplot].map((plot, i) =>
    ({ itemType: 'Scene', path: `${folder}/${i + 1}.md`, title: `${i + 1} Scene`, date: '', subplot: plot, act: '1', actNumber: 1 }) as TimelineItem);

const drawSvg = (): void => {
    vi.spyOn(FakeElement.prototype, 'createSvg').mockImplementation(function (this: FakeElement) {
        const svg = this.createDiv();
        const make = (): object => ({ setAttribute: () => undefined, appendChild: () => undefined });
        return Object.assign(svg, { ownerDocument: { createElementNS: make }, appendChild: () => undefined });
    });
    vi.spyOn(FakeElement.prototype, 'firstChild', 'get').mockReturnValue(null);
};

describe('switching books with Settings open', () => {
    beforeEach(() => {
        resetFakeDom();
    });

    it('shows the other book’s ring colors under its own subplot names, and keeps a pattern being pasted', async () => {
        const settings = {
            ...DEFAULT_SETTINGS, activeBookId: 'a',
            books: [{ id: 'a', title: 'Odyssey', sourceFolder: 'Odyssey' }, { id: 'b', title: 'Emma', sourceFolder: 'Emma' }],
        };
        syncBookSetups(settings, 'a');
        changeBookSetup(settings, 'b', { subplotColors: DEFAULT_SETTINGS.subplotColors.map((color, i) => i === 1 ? '#123456' : color) });
        const plugin = {
            settings, registerDomEvent: vi.fn(),
            // The timeline has not been drawn again since the switch.
            lastSceneData: scenes('Odyssey', 'Voyage'),
            getTimelineSceneData: async () => settings.activeBookId === 'a' ? scenes('Odyssey', 'Voyage') : scenes('Emma', 'Matchmaking'),
        } as unknown as RadialTimelinePlugin; // SAFE: the members the section reads
        const container = new FakeElement();
        drawSvg();

        const redraw = renderColorsSection(container as unknown as HTMLElement, plugin);
        const labels = () => container.find('ert-color-grid-label').map(label => label.content);
        await vi.waitFor(() => expect(labels()).toContain('Voyage'));
        const pasted = container.find('ert-custom-patterns-textarea')[0];
        pasted.value = '<svg>half a pattern</svg>';

        settings.activeBookId = 'b';
        redraw();
        await vi.waitFor(() => expect(labels()).toContain('Matchmaking'));
        expect(labels()).not.toContain('Voyage');
        expect(container.find('ert-hex-input').some(input => input.value === '#123456')).toBe(true);
        expect(container.find('ert-custom-patterns-textarea')[0]).toBe(pasted);
        expect(pasted.value).toBe('<svg>half a pattern</svg>');
    });
});

describe('the Theme menus', () => {
    beforeEach(() => {
        resetFakeDom();
        typed.clear();
        prompts.length = 0;
        vi.mocked(confirmWithErtModal).mockReset();
    });

    type Row = FakeSetting & { extras: Array<{ icon: string; extraSettingsEl: FakeElement; click: () => unknown }> };
    const open = (subplots: string[] = []) => {
        const settings: RadialTimelineSettings = {
            ...DEFAULT_SETTINGS, activeBookId: 'a',
            books: [{ id: 'a', title: 'Odyssey', sourceFolder: 'Odyssey' }, { id: 'b', title: 'Emma', sourceFolder: 'Emma' }],
        };
        syncBookSetups(settings, 'a');
        const plugin = {
            settings, registerDomEvent: vi.fn(), saveSettings: vi.fn(async () => undefined), setCSSColorVariables: vi.fn(), onSettingChanged: vi.fn(),
            getTimelineSceneData: async () => subplots.flatMap((subplot, i) => Array.from({ length: subplots.length - i }, () => scenes('Odyssey', subplot)).flat()),
        } as unknown as RadialTimelinePlugin; // SAFE: the members the section reads
        const container = new FakeElement();
        drawSvg();
        renderColorsSection(container as unknown as HTMLElement, plugin);
        const [stages, rings] = container.find('setting-item').map(el => el.setting as Row).filter(row => row.name === 'Theme');
        const fields = container.find('ert-hex-input');
        const part = (row: Row, from: number, count: number) => ({
            menu: row.dropdown!, // SAFE: a Theme row has a menu
            labels: () => row.dropdown!.options.map(option => option.label),
            shown: () => row.dropdown!.options.find(option => option.value === row.dropdown!.value)?.label,
            pick: async (label: string) => { await row.dropdown!.choose(row.dropdown!.options.find(option => option.label === label)!.value); await settle(); },
            press: async (icon: string) => { await row.extras.find(extra => extra.icon === icon)!.click(); await settle(); },
            buttons: () => row.extras.filter(extra => !extra.extraSettingsEl.hasClass('ert-settings-hidden')).map(extra => extra.icon),
            fields: () => fields.slice(from, from + count).map(field => field.value),
            type: async (i: number, hex: string) => { await typed.get(fields[from + i])!(hex); },
        });
        return { settings, plugin, stages: part(stages, 0, 4), rings: part(rings, 4, 16), labels: () => container.find('ert-color-grid-label').map(label => label.content), ringsOf: (id: string) => bookSetup(settings, id).subplotColors };
    };
    const settle = () => new Promise(resolve => setTimeout(resolve));

    it('puts a theme on all four stages, and on this book’s rings only', async () => {
        const { settings, plugin, stages, rings, ringsOf } = open();
        expect([stages.shown(), rings.shown()]).toEqual(['Standard', 'Standard']);
        expect(stages.labels()).toEqual(['Standard', 'Illuminated', 'Jazz Age', 'Print Shop', 'Wildflower']);

        await stages.pick('Jazz Age');
        expect(stageColorList(settings.publishStageColors)).toEqual(COLOR_THEMES.jazzAge.stages);
        expect(stages.fields()).toEqual(COLOR_THEMES.jazzAge.stages);
        expect([stages.shown(), rings.shown()]).toEqual(['Jazz Age', 'Standard']);

        await rings.pick('Wildflower');
        expect(ringsOf('a')).toEqual(COLOR_THEMES.wildflower.rings);
        expect(ringsOf('b')).toEqual(DEFAULT_SETTINGS.subplotColors);
        expect(rings.fields()).toEqual(COLOR_THEMES.wildflower.rings);
        expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
        expect(settings.savedColorSets).toBeUndefined();
    });

    it('calls a theme with a changed color Custom, and keeps those colors when another theme is picked', async () => {
        const { settings, rings, ringsOf } = open();
        await rings.pick('Print Shop');
        await rings.type(2, '#010203');
        expect(rings.shown()).toBe('Custom');
        expect(rings.buttons()).toEqual(['save']);
        const own = ringsOf('a');

        await rings.pick('Illuminated');
        expect(ringsOf('a')).toEqual(COLOR_THEMES.illuminated.rings);
        expect(savedColorSets(settings, 'rings').map(set => [set.name, set.colors])).toEqual([['My colors', own]]);
        expect(rings.labels()).toEqual(['Standard', 'Illuminated', 'Jazz Age', 'Print Shop', 'Wildflower', '★ My colors']);

        await rings.pick('★ My colors');
        expect(ringsOf('a')).toEqual(own);
        expect(rings.buttons()).toEqual(['pencil', 'trash-2']);
        await rings.pick('Standard');
        expect(savedColorSets(settings, 'rings')).toHaveLength(1);
    });

    it('saves colors under a name, and asks before it replaces a set', async () => {
        const { settings, stages } = open();
        await stages.type(0, '#010203');
        await stages.press('save');
        await prompts[0].onSubmit('Noir');
        expect(stages.shown()).toBe('★ Noir');
        await stages.type(0, '#040506');
        await stages.press('save');
        vi.mocked(confirmWithErtModal).mockResolvedValueOnce(false);
        expect(await prompts[1].onSubmit('noir')).toBe(false);
        expect(savedColorSets(settings, 'stages')[0].colors[0]).toBe('#010203');
        vi.mocked(confirmWithErtModal).mockResolvedValueOnce(true);
        await prompts[1].onSubmit('noir');
        expect(savedColorSets(settings, 'stages').map(set => [set.name, set.colors[0]])).toEqual([['noir', '#040506']]);
    });

    it('renames a set, and removes one only after a yes', async () => {
        const { settings, stages } = open();
        await stages.type(0, '#010203');
        await stages.press('save');
        await prompts[0].onSubmit('Noir');
        await stages.press('pencil');
        await prompts[1].onSubmit('Dusk');
        expect(stages.shown()).toBe('★ Dusk');
        vi.mocked(confirmWithErtModal).mockResolvedValueOnce(false);
        await stages.press('trash-2');
        expect(stages.shown()).toBe('★ Dusk');
        vi.mocked(confirmWithErtModal).mockResolvedValueOnce(true);
        await stages.press('trash-2');
        expect(stages.shown()).toBe('Standard');
        expect(stages.fields()).toEqual(COLOR_THEMES.standard.stages);
        expect(savedColorSets(settings, 'stages')).toEqual([]);
    });

    it('renames the set that was picked when another has the same colors', async () => {
        const { settings, stages } = open();
        const colors = ['#010203', ...COLOR_THEMES.standard.stages.slice(1)];
        settings.savedColorSets = { schemaVersion: 1, rings: [], stages: [{ id: 'a', name: 'Noir', colors }, { id: 'b', name: 'Dusk', colors }] };
        await stages.type(0, '#010203');
        expect(stages.shown()).toBe('★ Noir');
        await stages.pick('★ Dusk');
        expect(stages.shown()).toBe('★ Dusk');
        await stages.press('pencil');
        await prompts[0].onSubmit('Dawn');
        expect(savedColorSets(settings, 'stages').map(set => set.name)).toEqual(['Noir', 'Dawn']);
    });

    it('leaves a set alone that another computer changed while the question was open', async () => {
        const { settings, stages } = open();
        const arrives = (colors: string[]) => async () => {
            settings.savedColorSets = { schemaVersion: 1, rings: [], stages: savedColorSets(settings, 'stages').map(set => ({ ...set, colors })) };
            settings.publishStageColors = stageColorsFrom(colors);
            return true;
        };
        const [first, second] = [COLOR_THEMES.wildflower.stages, COLOR_THEMES.printShop.stages].map(colors => ['#0a0b0c', ...colors.slice(1)]);
        await stages.type(0, '#010203');
        await stages.press('save');
        await prompts[0].onSubmit('Noir');
        vi.mocked(confirmWithErtModal).mockImplementationOnce(arrives(first));
        await stages.press('trash-2');
        expect(savedColorSets(settings, 'stages')[0].colors).toEqual(first);
        expect(stageColorList(settings.publishStageColors)).toEqual(first);

        await stages.type(1, '#040506');
        await stages.press('save');
        vi.mocked(confirmWithErtModal).mockImplementationOnce(arrives(second));
        expect(await prompts[1].onSubmit('Noir')).toBe(false);
        expect(savedColorSets(settings, 'stages')[0].colors).toEqual(second);
    });

    it('names the rings again when a theme has a color that a subplot already owns', async () => {
        const { settings, rings, labels } = open(['Romance', 'Family', 'Letters']);
        setOwnSubplotColor(settings.books[0], 'Romance', COLOR_THEMES.jazzAge.rings[1]);
        await rings.pick('Print Shop');
        await vi.waitFor(() => expect(labels().slice(5, 8)).toEqual(['Family', 'Letters', 'Ring 4']));
        await rings.pick('Jazz Age');
        await vi.waitFor(() => expect(labels().slice(5, 8)).toEqual(['Ring 2', 'Family', 'Letters']));
    });

    it('keeps the author’s colors on the timeline when a newer version saved their sets', async () => {
        const { settings, stages } = open();
        await stages.type(0, '#010203');
        settings.savedColorSets = { schemaVersion: 2 };
        await stages.pick('Jazz Age');
        expect(settings.publishStageColors.Zero).toBe('#010203');
        expect(stages.shown()).toBe('Custom');
        expect(settings.savedColorSets).toEqual({ schemaVersion: 2 });
    });
});
