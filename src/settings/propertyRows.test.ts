import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { renderPropertyTable, type PropertyRowSpec } from './propertyRows';

vi.mock('../utils/domTooltip', () => ({
    // Records the spoken name on the element, so a test can read what a screen reader says.
    setAccessibleLabel: vi.fn((el: { setAttribute: (name: string, value: string) => void }, text: string) => {
        el.setAttribute('data-spoken', text);
        return el;
    }),
    setTooltip: vi.fn(),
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
        expect(tiles()[0].getAttribute('data-spoken')).toBe('map pin');
    });

    it('searches with the icon search and picks with arrow keys and Enter', () => {
        const { placeRow, onHoverChange, openPicker } = table();
        const { input, tiles } = openPicker();
        input.value = 'map';
        input.dispatch('input');
        expect(tiles().map(tile => tile.getAttribute('data-spoken'))).toEqual(['map pin', 'map']);
        input.dispatch('keydown', { key: 'ArrowRight' });
        expect(input.getAttribute('aria-activedescendant')).toBe(tiles()[1].getAttribute('id'));
        input.dispatch('keydown', { key: 'Enter' });
        expect(onHoverChange).toHaveBeenCalledWith('lucide-map', false);
        expect(placeRow.find('ert-icon-picker')).toHaveLength(0);
    });

    it('picks even though removing the focused search box fires focusout, as Obsidian does', () => {
        const { onHoverChange, openPicker } = table();
        const { picker, input } = openPicker();
        // The DOM fires focusout while the focused box goes, and a second remove of the same node throws.
        const remove = picker.remove.bind(picker);
        let removing = false;
        picker.remove = () => {
            if (!picker.parent) throw new Error('The node to be removed is no longer a child of this node.');
            if (!removing) {
                removing = true;
                picker.dispatch('focusout', { relatedTarget: null });
                if (!picker.parent) throw new Error('The node to be removed is no longer a child of this node.');
            }
            remove();
        };
        input.dispatch('keydown', { key: 'Enter' });
        expect(onHoverChange).toHaveBeenCalledWith('lucide-map-pin', false);
    });

    it('keeps focus in the search box when a gap or the padding is pressed, so the picker stays open', () => {
        const { openPicker } = table();
        const { picker, input, tiles } = openPicker();
        const grid = picker.find('ert-icon-picker__grid')[0];
        for (const target of [picker, grid, tiles()[0]]) {
            const preventDefault = vi.fn();
            picker.dispatch('mousedown', { target, preventDefault });
            expect(preventDefault).toHaveBeenCalled();
        }
        // The search box itself still takes the press, so the author can place the cursor.
        const preventDefault = vi.fn();
        picker.dispatch('mousedown', { target: input, preventDefault });
        expect(preventDefault).not.toHaveBeenCalled();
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
        const backdrop = read('./sections/beats/BackdropPropertiesEditor.ts');
        expect(scene).toContain('renderPropertyTable(advancedPanel');
        expect(beats).toContain('renderPropertyTable(beatYamlContainer');
        expect(backdrop).toContain('renderPropertyTable(backdropYamlContainer');
        for (const source of [scene, beats, backdrop, read('../styles/features/templates.css')]) {
            expect(source).not.toMatch(/ert-yaml-row|ert-icon-input|IconSuggest|ert-hover-icon-wrapper/);
        }
    });

    it('keeps spoken names out of sight: no row-cell rule shows a hidden label span', () => {
        // Seen in Obsidian Test: "Pick an icon" showed in the row while the picker was open.
        const css = read('../styles/features/templates.css');
        expect(css).not.toMatch(/\.ert-prop-row > \* \{/);
        expect(css).toContain('.ert-prop-row > :where(:not([hidden])) {');
    });
});
