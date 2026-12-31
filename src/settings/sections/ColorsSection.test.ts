/*
 * Colors & patterns in Settings when the author switches books: the ring colors
 * and their subplot names become the other book's, and a pattern being pasted stays.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import type { TimelineItem } from '../../types';
import { changeBookSetup, syncBookSetups } from '../../utils/bookSetup';
import { DEFAULT_SETTINGS } from '../defaults';
import { renderColorsSection } from './ColorsSection';

vi.mock('../../../tests/mocks/obsidian', async original => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class Text { inputEl = new dom.FakeElement('input'); setValue(value: string) { this.inputEl.value = value; return this; } }
    class Extra { setIcon() { return this; } setTooltip() { return this; } onClick() { return this; } }
    class Setting extends dom.FakeSetting {
        addText(build: (text: Text) => unknown): this { const text = new Text(); this.controlEl.children.push(text.inputEl); build(text); return this; }
        addExtraButton(build: (button: Extra) => unknown): this { build(new Extra()); return this; }
    }
    return { ...await original<typeof import('../../../tests/mocks/obsidian')>(), Setting };
});
vi.mock('../../utils/domTooltip', () => ({ setAccessibleLabel: vi.fn(), withAccessibleLabel: (el: unknown) => el, withTooltip: (el: unknown) => el }));
vi.mock('../../ui/ui', () => ({ colorSwatch: () => ({ setValue: vi.fn() }) }));
vi.mock('../../ui/hexTextInput', () => ({ bindHexTextInput: vi.fn() }));
vi.mock('../wikiLink', () => ({ addHeadingIcon: vi.fn(), addWikiLink: vi.fn(), applyErtHeaderLayout: vi.fn() }));
vi.mock('../../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn() }));

const scenes = (folder: string, subplot: string): TimelineItem[] => ['Main Plot', subplot].map((plot, i) =>
    ({ itemType: 'Scene', path: `${folder}/${i + 1}.md`, title: `${i + 1} Scene`, date: '', subplot: plot, act: '1', actNumber: 1 }) as TimelineItem);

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
        vi.spyOn(FakeElement.prototype, 'createSvg').mockImplementation(function (this: FakeElement) {
            const svg = this.createDiv();
            const make = (): object => ({ setAttribute: () => undefined, appendChild: () => undefined });
            return Object.assign(svg, { ownerDocument: { createElementNS: make }, appendChild: () => undefined });
        });
        vi.spyOn(FakeElement.prototype, 'firstChild', 'get').mockReturnValue(null);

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
