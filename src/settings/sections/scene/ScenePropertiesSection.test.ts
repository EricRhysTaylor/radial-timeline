import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../../main';
import type { App } from 'obsidian';
import { DEFAULT_SETTINGS } from '../../defaults';
import { confirmPropertyReset } from '../../propertyRows';
import { renderScenePropertiesSection } from './ScenePropertiesSection';

vi.mock('../../../../tests/mocks/obsidian', async original => {
    const { FakeSetting, FakeNotice } = await import('../../../../tests/mocks/fakeDom');
    return { ...await original<typeof import('../../../../tests/mocks/obsidian')>(), Setting: FakeSetting, Notice: FakeNotice };
});
vi.mock('../../../utils/domTooltip', () => ({
    setAccessibleLabel: vi.fn(), setTooltip: vi.fn(),
    withAccessibleLabel: (el: unknown) => el, withTooltip: (el: unknown) => el,
}));
vi.mock('../../propertyRows', async original => ({ ...await original<typeof import('../../propertyRows')>(), confirmPropertyReset: vi.fn() }));
vi.mock('../../wikiLink', () => ({ addHeadingIcon: vi.fn(), addWikiLink: vi.fn(), applyErtHeaderLayout: vi.fn() }));

function setup(templates: { base: string; advanced: string }, extra: Record<string, unknown> = {}) {
    const parent = new FakeElement();
    const settings = {
        ...DEFAULT_SETTINGS, sceneYamlTemplates: templates, hoverMetadataFields: [],
        dismissedAlerts: [] as string[], installAlertBaseline: [] as string[], enableAdvancedYamlEditor: false, ...extra,
    };
    const plugin = { settings, saveSettings: vi.fn() };
    const editor = renderScenePropertiesSection({
        app: {} as App, plugin: plugin as unknown as RadialTimelinePlugin,
        parentEl: parent as unknown as HTMLElement, onMigrationComplete: vi.fn(),
    });
    const coreKeys = () => parent.find('ert-scene-properties-inline-list')[0].text;
    const card = parent.find('ert-advanced-template-card')[0];
    return { parent, settings, plugin, editor, coreKeys, card };
}

describe('Scene properties editor, as Core refreshes it', () => {
    it('lists the renamed Core key after a refresh, without reopening Settings', () => {
        const { settings, editor, coreKeys } = setup({ base: 'Class: Scene\nPOV:\nWhen:', advanced: '' });
        expect(coreKeys()).toContain('POV');
        settings.sceneYamlTemplates = { base: 'Class: Scene\nNarration:\nWhen:', advanced: '' };
        editor.refresh();
        expect(coreKeys()).toContain('Narration');
        expect(coreKeys()).not.toContain('POV');
    });

    it('opens the editor and shows its card when the old key is only in the Core template', async () => {
        const { settings, plugin, editor, card } = setup({ base: 'Class: Scene\nRevision:', advanced: 'Mood:' });
        expect(card.classList.contains('ert-settings-hidden')).toBe(true);
        await editor.revealMigration();
        expect(settings.enableAdvancedYamlEditor).toBe(true);
        expect(plugin.saveSettings).toHaveBeenCalled();
        expect(card.classList.contains('ert-settings-hidden')).toBe(false);
        expect(card.scrolledIntoView).toBe(1);
    });

    it('scrolls to the row to update when the old key is in the advanced template', async () => {
        const { editor, card } = setup({ base: 'Class: Scene', advanced: 'Revision: 2' });
        await editor.revealMigration();
        const row = card.find('ert-prop-row--pending');
        expect(row).toHaveLength(1);
        expect(row[0].scrolledIntoView).toBe(1);
        expect(card.scrolledIntoView).toBe(0);
    });
});

describe('Advanced properties rows', () => {
    const advanced = 'Place:\nQuestions:\nInternal: How do the characters change?';
    const hover = () => [
        { key: 'Place', label: 'Place', icon: 'map-pin', enabled: true },
        { key: 'Questions', label: 'Questions', icon: 'message-circle-question', enabled: false },
        { key: 'Internal', label: 'Internal', icon: 'circle-user', enabled: true },
    ];
    const open = () => setup({ base: 'Class: Scene', advanced }, { enableAdvancedYamlEditor: true, hoverMetadataFields: hover() });
    const rowFor = (card: FakeElement, key: string): FakeElement => {
        const row = card.find('ert-prop-row').find(el => {
            const name = el.find('ert-prop-row__input--name')[0];
            return name ? name.value === key : el.find('ert-prop-row__nameText')[0]?.text === key;
        });
        if (!row) throw new Error(`No row for ${key}`);
        return row;
    };
    const keysOf = (template: string) => template.split('\n').map(line => line.split(':')[0]).filter(Boolean);

    it('shows one row per property, with a header, and never the icon names', () => {
        const { card } = open();
        expect(card.find('ert-prop-row--header')[0].content).toBe('Icon Property Default value Hover');
        expect(rowFor(card, 'Chapter').classList.contains('ert-prop-row--locked')).toBe(true);
        for (const key of ['Place', 'Questions', 'Internal']) rowFor(card, key);
        const onScreen = [card.content, ...card.all().map(el => el.value)].join(' ');
        for (const iconId of ['map-pin', 'message-circle-question', 'circle-user', 'align-vertical-space-around']) {
            expect(onScreen).not.toContain(iconId);
        }
    });

    it('names each icon button and hover checkbox for a screen reader', async () => {
        const { setAccessibleLabel } = await import('../../../utils/domTooltip');
        const { card } = open();
        const place = rowFor(card, 'Place');
        const named = vi.mocked(setAccessibleLabel).mock.calls.map(([el, text]) => [el, text]);
        expect(named).toContainEqual([place.find('ert-prop-row__iconBtn')[0], 'Icon for Place']);
        expect(named).toContainEqual([place.checkboxes[0], 'Show Place in hover']);
    });

    it('keeps Chapter locked: no name box, no trash, a lock', () => {
        const { card } = open();
        const chapter = rowFor(card, 'Chapter');
        expect(chapter.find('ert-prop-row__input')).toHaveLength(0);
        expect(chapter.find('ert-prop-row__remove')).toHaveLength(0);
        expect(chapter.find('ert-prop-row__lock')).toHaveLength(1);
        expect(chapter.find('ert-prop-row__handle')[0].draggable).toBe(false);
    });

    it('moves the hover choice with a rename', () => {
        const { card, settings } = open();
        rowFor(card, 'Place').find('ert-prop-row__input--name')[0].typeAndLeave('Location');
        expect(keysOf(settings.sceneYamlTemplates.advanced)).toEqual(['Location', 'Questions', 'Internal']);
        expect(settings.hoverMetadataFields.find(field => field.key === 'Location')).toMatchObject({ icon: 'map-pin', enabled: true });
        expect(settings.hoverMetadataFields.some(field => field.key === 'Place')).toBe(false);
        rowFor(card, 'Location');
    });

    it('reorders the hover with the properties', () => {
        const { card, settings } = open();
        const internal = rowFor(card, 'Internal');
        internal.find('ert-prop-row__handle')[0].dispatch('dragstart', { dataTransfer: { setData: () => undefined } });
        rowFor(card, 'Place').dispatch('drop');
        expect(keysOf(settings.sceneYamlTemplates.advanced)).toEqual(['Internal', 'Place', 'Questions']);
        expect(settings.hoverMetadataFields.map(field => field.key)).toEqual(['Internal', 'Place', 'Questions']);
    });

    it('removes the hover choice with the property', () => {
        const { card, settings } = open();
        rowFor(card, 'Questions').find('ert-prop-row__remove')[0].click();
        expect(keysOf(settings.sceneYamlTemplates.advanced)).toEqual(['Place', 'Internal']);
        expect(settings.hoverMetadataFields.map(field => field.key)).toEqual(['Place', 'Internal']);
    });

    it('saves the hover checkbox with the icon already chosen', () => {
        const { card, settings } = open();
        rowFor(card, 'Questions').checkboxes[0].toggle();
        expect(settings.hoverMetadataFields.find(field => field.key === 'Questions')).toMatchObject({ icon: 'message-circle-question', enabled: true });
    });

    it('adds a property from Add property', () => {
        const { card, settings } = open();
        card.find('ert-prop-table__add')[0].click();
        const draft = card.find('ert-prop-row--draft')[0];
        expect(draft.classList.contains('ert-settings-hidden')).toBe(false);
        draft.find('ert-prop-row__input--name')[0].value = 'Mood';
        draft.checkboxes[0].toggle();
        draft.find('ert-mod-cta')[0].click();
        expect(keysOf(settings.sceneYamlTemplates.advanced)).toEqual(['Place', 'Questions', 'Internal', 'Mood']);
        expect(settings.hoverMetadataFields.find(field => field.key === 'Mood')).toMatchObject({ icon: 'align-vertical-space-around', enabled: true });
    });

    it('puts Reset to built-in at the far end, apart from Add property', () => {
        const { card } = open();
        const footer = card.find('ert-prop-table__footer')[0];
        expect(footer.children.map(el => el.content)).toEqual(['Add property', 'Reset to built-in']);
    });

    it('keeps Chapter\'s Hover tick on Reset, says so, and drops the other hover choices', async () => {
        vi.mocked(confirmPropertyReset).mockResolvedValue(true);
        const { card, settings, plugin } = open();
        const chapter = { key: 'Chapter', label: 'Chapter', icon: 'book-open', enabled: true };
        settings.hoverMetadataFields = [chapter, ...hover()];
        card.find('ert-prop-table__reset')[0].click();
        await vi.waitFor(() => expect(plugin.saveSettings).toHaveBeenCalled());
        expect(settings.hoverMetadataFields).toEqual([chapter]);
        expect(rowFor(card, 'Chapter').checkboxes[0].checked).toBe(true);
        expect(vi.mocked(confirmPropertyReset).mock.calls[0][1].subtitle).toMatch(/ Chapter keeps its hover choice\.$/);
    });
});
