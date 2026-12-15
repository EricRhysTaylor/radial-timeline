import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../../main';
import type { App } from 'obsidian';
import { DEFAULT_SETTINGS } from '../../defaults';
import { renderScenePropertiesSection } from './ScenePropertiesSection';

vi.mock('../../../../tests/mocks/obsidian', async original => {
    const { FakeSetting, FakeNotice } = await import('../../../../tests/mocks/fakeDom');
    return { ...await original<typeof import('../../../../tests/mocks/obsidian')>(), Setting: FakeSetting, Notice: FakeNotice };
});
vi.mock('../../../utils/domTooltip', () => ({
    setAccessibleLabel: vi.fn(), setTooltip: vi.fn(),
    withAccessibleLabel: (el: unknown) => el, withTooltip: (el: unknown) => el,
}));
vi.mock('../../wikiLink', () => ({ addHeadingIcon: vi.fn(), addWikiLink: vi.fn(), applyErtHeaderLayout: vi.fn() }));
vi.mock('../../IconSuggest', () => ({ IconSuggest: class {} }));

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
        const row = card.find('ert-yaml-row--needs-migration');
        expect(row).toHaveLength(1);
        expect(row[0].scrolledIntoView).toBe(1);
        expect(card.scrolledIntoView).toBe(0);
    });
});
