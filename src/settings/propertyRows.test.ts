import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { renderPropertyTable, type PropertyRowSpec } from './propertyRows';

vi.mock('../utils/domTooltip', () => ({
    setAccessibleLabel: vi.fn(), setTooltip: vi.fn(),
    withAccessibleLabel: (el: unknown) => el, withTooltip: (el: unknown) => el,
}));

function table(row: Partial<PropertyRowSpec> = {}) {
    const parent = new FakeElement();
    const onHoverChange = vi.fn();
    renderPropertyTable(parent as unknown as HTMLElement, {
        rows: [{ key: 'Place', value: '', icon: 'lucide-map-pin', hover: false, moveIndex: 0, onHoverChange, ...row }],
        onMove: vi.fn(), onAdd: vi.fn(), onReset: vi.fn(),
    });
    const placeRow = parent.find('ert-prop-row').find(el => el.find('ert-prop-row__input--name')[0]?.value === 'Place')!;
    const openPicker = () => {
        placeRow.find('ert-prop-row__iconBtn')[0].click();
        const picker = placeRow.find('ert-icon-picker')[0];
        return { picker, input: picker.find('ert-icon-picker__input')[0], tiles: () => picker.find('ert-icon-picker__tile') };
    };
    return { parent, placeRow, onHoverChange, openPicker };
}

describe('Icon picker', () => {
    it('opens a grid of icons with a search box and never shows an icon name', () => {
        const { openPicker } = table();
        const { picker, input, tiles } = openPicker();
        expect(input.getAttribute('placeholder')).toBe('Search icons');
        expect(tiles().length).toBeGreaterThan(0);
        expect(picker.content).not.toMatch(/map-pin|lucide/);
        expect(tiles()[0].getAttribute('aria-label')).toBe('map pin');
    });

    it('searches with the icon search and picks with arrow keys and Enter', () => {
        const { placeRow, onHoverChange, openPicker } = table();
        const { input, tiles } = openPicker();
        input.value = 'map';
        input.dispatch('input');
        expect(tiles().map(tile => tile.getAttribute('aria-label'))).toEqual(['map pin', 'map']);
        input.dispatch('keydown', { key: 'ArrowRight' });
        expect(input.getAttribute('aria-activedescendant')).toBe(tiles()[1].getAttribute('id'));
        input.dispatch('keydown', { key: 'Enter' });
        expect(onHoverChange).toHaveBeenCalledWith('lucide-map', false);
        expect(placeRow.find('ert-icon-picker')).toHaveLength(0);
    });

    it('closes on Escape without changing the icon', () => {
        const { placeRow, onHoverChange, openPicker } = table();
        const { input } = openPicker();
        input.dispatch('keydown', { key: 'Escape' });
        expect(placeRow.find('ert-icon-picker')).toHaveLength(0);
        expect(onHoverChange).not.toHaveBeenCalled();
    });

    it('says so when no icon matches', () => {
        const { openPicker } = table();
        const { picker, input, tiles } = openPicker();
        input.value = 'zzz';
        input.dispatch('input');
        expect(tiles()).toHaveLength(0);
        expect(picker.find('ert-icon-picker__empty')[0].classList.contains('ert-settings-hidden')).toBe(false);
    });
});

describe('One shared property row', () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

    it('is used by Scene, Beat and Backdrop properties, with no copy of the old row left', () => {
        const scene = read('./sections/scene/ScenePropertiesSection.ts');
        const beats = read('./sections/BeatPropertiesSection.ts');
        expect(scene).toContain('renderPropertyTable(advancedPanel');
        expect(beats).toContain('renderPropertyTable(beatYamlContainer');
        expect(beats).toContain('renderPropertyTable(backdropYamlContainer');
        for (const source of [scene, beats, read('../styles/features/templates.css')]) {
            expect(source).not.toMatch(/ert-yaml-row|ert-icon-input|IconSuggest|ert-hover-icon-wrapper/);
        }
    });
});
