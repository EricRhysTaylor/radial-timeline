import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../../main';
import type { App } from 'obsidian';
import { DEFAULT_SETTINGS } from '../../defaults';
import { confirmPropertyReset } from '../../propertyRows';
import { renderBackdropPropertiesEditor } from './BackdropPropertiesEditor';

vi.mock('../../../../tests/mocks/obsidian', async original => {
    const { FakeSetting, FakeNotice } = await import('../../../../tests/mocks/fakeDom');
    return { ...await original<typeof import('../../../../tests/mocks/obsidian')>(), Setting: FakeSetting, Notice: FakeNotice };
});
vi.mock('../../../utils/domTooltip', () => ({
    setAccessibleLabel: vi.fn(), setTooltip: vi.fn(),
    withAccessibleLabel: (el: unknown) => el, withTooltip: (el: unknown) => el,
}));
vi.mock('../../propertyRows', async original => ({
    ...await original<typeof import('../../propertyRows')>(),
    confirmPropertyReset: vi.fn(),
}));

// The settings Eric had in picture 06: Chapter in the base template and, from
// older builds, in the custom properties too; Season and Sky added by hand.
const STORED = {
    base: 'Class: Backdrop\nWhen: {{When}}\nEnd: {{End}}\nContext:\nChapter:',
    advanced: 'Season:\nChapter:\nSky: Clear',
};
const HOVER = () => [
    { key: 'Sky', label: 'Sky', icon: 'cloud', enabled: true },
    { key: 'Season', label: 'Season', icon: 'leaf', enabled: false },
];

function open() {
    const parent = new FakeElement();
    const settings = {
        ...DEFAULT_SETTINGS,
        backdropYamlTemplates: { ...STORED },
        backdropHoverMetadataFields: HOVER(),
        enableBackdropYamlEditor: true,
    };
    const plugin = { settings, saveSettings: vi.fn() };
    renderBackdropPropertiesEditor({ app: {} as App, plugin: plugin as unknown as RadialTimelinePlugin, parentEl: parent as unknown as HTMLElement });
    const card = parent.find('ert-advanced-template-card')[0];
    const pills = () => card.find('ert-template-base-pill').map(el => el.text);
    const rowNames = () => card.find('ert-prop-row')
        .filter(row => !row.classList.contains('ert-prop-row--header') && !row.classList.contains('ert-prop-row--draft'))
        .map(row => row.find('ert-prop-row__input--name')[0]?.value ?? row.find('ert-prop-row__nameText')[0]?.text);
    return { settings, card, pills, rowNames };
}

describe('Backdrop properties editor', () => {
    beforeEach(() => vi.mocked(confirmPropertyReset).mockReset());

    it('shows Chapter once, as a locked row that keeps its hover checkbox', () => {
        const { card, pills, rowNames } = open();
        const everyName = [...pills(), ...rowNames()];
        expect(everyName.filter(name => name === 'Chapter')).toHaveLength(1);
        expect(pills()).toEqual(['Class', 'When', 'End', 'Context']);
        expect(rowNames()).toEqual(['Chapter', 'Season', 'Sky']);
        const chapter = card.find('ert-prop-row--locked');
        expect(chapter).toHaveLength(1);
        expect(chapter[0].checkboxes).toHaveLength(1);
    });

    it('asks before Reset to built-in, and names what will be lost', async () => {
        vi.mocked(confirmPropertyReset).mockResolvedValue(false);
        const { settings, card } = open();
        card.find('ert-prop-table__reset')[0].click();
        await Promise.resolve();
        expect(confirmPropertyReset).toHaveBeenCalledTimes(1);
        const copy = vi.mocked(confirmPropertyReset).mock.calls[0][1];
        expect(copy.warning).toContain('Season, Sky');
        expect(copy.warning).toContain('hover');
        expect(settings.backdropYamlTemplates).toEqual(STORED);
        expect(settings.backdropHoverMetadataFields).toEqual(HOVER());
    });

    it('restores the real built-in set on Reset, not a lone Chapter', async () => {
        vi.mocked(confirmPropertyReset).mockResolvedValue(true);
        const { settings, card, rowNames, pills } = open();
        card.find('ert-prop-table__reset')[0].click();
        await vi.waitFor(() => expect(settings.backdropHoverMetadataFields).toEqual([]));
        expect(settings.backdropYamlTemplates).toEqual(DEFAULT_SETTINGS.backdropYamlTemplates);
        expect(rowNames()).toEqual(['Chapter']);
        expect(pills()).toEqual(['Class', 'When', 'End', 'Context']);
    });

    it('refuses Chapter as a new custom property', () => {
        const { settings, card } = open();
        card.find('ert-prop-table__add')[0].click();
        const draft = card.find('ert-prop-row--draft')[0];
        draft.find('ert-prop-row__input--name')[0].value = 'chapter';
        draft.find('ert-mod-cta')[0].click();
        expect(settings.backdropYamlTemplates.advanced).toBe(STORED.advanced);
    });
});
