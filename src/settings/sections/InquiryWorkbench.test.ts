import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import type { InquiryClassConfig } from '../../types/settings';
import { buildDefaultInquiryPromptConfig, buildInquiryPromptConfigFromLoadout } from '../../inquiry/prompts';
import { inquirySourcesReady, inquiryWorkspace } from './InquirySection';
import { renderQuestionLibrary } from './inquiry/questionLibrary';

vi.mock('../../../tests/mocks/obsidian', async original => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class Field {
        inputEl: FakeElement;
        constructor(parent: FakeElement) {
            this.inputEl = parent.createEl('input');
        }
        setPlaceholder(value: string) { this.inputEl.setAttribute('placeholder', value); return this; }
        setValue(value: string) { this.inputEl.text = value; return this; }
        setDisabled(value: boolean) { this.inputEl.disabled = value; return this; }
        onChange(fn: (value: string) => void) { Object.assign(this.inputEl, { typeText: fn }); return this; }
    }
    return {
        ...await original<typeof import('../../../tests/mocks/obsidian')>(),
        Setting: dom.FakeSetting, ButtonComponent: dom.FakeButton, DropdownComponent: dom.FakeDropdown,
        TextComponent: Field, TextAreaComponent: Field
    };
});
vi.mock('../../utils/domTooltip', () => ({
    setAccessibleLabel: (el: FakeElement, label: string) => el.setAttribute('aria-label', label),
    setTooltip: vi.fn()
}));

const rule = (className: string, enabled = true): InquiryClassConfig => ({
    className, enabled, bookScope: 'full', sagaScope: 'summary', referenceScope: 'excluded'
});

function mount(full = false, legacy = false) {
    const settings = { inquiryPromptConfig: full ? buildInquiryPromptConfigFromLoadout('full-signature') : buildDefaultInquiryPromptConfig() };
    if (legacy) settings.inquiryPromptConfig.setup.push({
        id: 'extra', label: 'Extra', question: 'What happened?', enabled: true, builtIn: false
    });
    const saveSettings = vi.fn();
    const plugin = { settings, saveSettings, getInquiryService: () => ({ notifyPromptSettingsChanged: vi.fn() }) };
    const root = new FakeElement();
    const count = new FakeElement();
    const session = { drafts: new Map() };
    const redraw = () => {
        root.empty();
        renderQuestionLibrary(plugin as unknown as RadialTimelinePlugin, root as unknown as HTMLElement, count as unknown as HTMLElement, session);
    };
    redraw();
    const click = (el: FakeElement) => (el as FakeElement & { onclick(): void }).onclick();
    const zone = (name: string) => click(root.find('ert-settings-inquiry-' + name)[0]);
    const edit = (index = 0) => click(root.all().filter(el => el.attributes['aria-label'] === 'Edit or replace question')[index]);
    const text = () => root.querySelector('[placeholder="Question text"]') as FakeElement & { typeText(value: string): void };
    return { root, count, settings, saveSettings, zone, edit, text, redraw };
}

describe('Inquiry workspaces', () => {
    it('uses enabled book rules and respects explicit workspace choices', () => {
        const counts = { scene: 4, outline: 0 };
        expect(inquirySourcesReady(counts, [rule('scene'), rule('outline', false)])).toBe(true);
        expect(inquirySourcesReady(counts, [rule('scene'), rule('outline')])).toBe(false);
        expect(inquirySourcesReady(counts, [{ ...rule('scene'), bookScope: 'excluded' }])).toBe(false);
        expect(inquirySourcesReady({}, [rule('scene')])).toBe(false);
        expect(inquiryWorkspace(undefined, false)).toBe('sources');
        expect(inquiryWorkspace(undefined, true)).toBe('questions');
        expect(inquiryWorkspace('sources', true)).toBe('sources');
        expect(inquiryWorkspace('questions', false)).toBe('questions');
    });

    it('keeps a draft across zones, then saves a custom copy beside the last template', async () => {
        const { root, count, settings, saveSettings, zone, edit, text } = mount();
        expect(count.text).toBe('3');
        expect(text()).toBeNull();
        edit();
        text().typeText('What did the reader miss?');
        zone('payoff');
        expect(text()).toBeNull();
        zone('setup');
        expect(text().text).toBe('What did the reader miss?');
        expect(saveSettings).not.toHaveBeenCalled();
        await root.buttonNamed('Save as custom question').click();
        expect(settings.inquiryPromptConfig.setup.map(slot => slot.builtIn)).toEqual([true, false]);
        expect(count.text).toBe('4');
        expect(text()).toBeNull();
        expect(root.content).toContain('What did the reader miss?');
    });

    it('keeps a new question local until Add and drops it on Cancel', async () => {
        const { root, saveSettings, text, zone } = mount();
        await root.buttonNamed('+ Add question').click();
        expect(root.buttonNamed('Add question').disabled).toBe(true);
        text().typeText('Who paid the price?');
        zone('pressure');
        zone('setup');
        expect(text().text).toBe('Who paid the price?');
        await root.buttonNamed('Cancel').click();
        expect(text()).toBeNull();
        expect(saveSettings).not.toHaveBeenCalled();
    });

    it('edits the tenth question of an older zone without deleting work', async () => {
        const { edit, root, text, settings } = mount(true, true);
        edit(9);
        text().typeText('What was the cost?');
        await root.buttonNamed('Done').click();
        expect(settings.inquiryPromptConfig.setup).toHaveLength(10);
        expect(settings.inquiryPromptConfig.setup[9].question).toBe('What was the cost?');
    });

    it('keeps a draft and selected zone when settings redraw', () => {
        const { edit, zone, text, redraw } = mount();
        zone('pressure');
        edit();
        text().typeText('When does tension rise?');
        redraw();
        expect(text().text).toBe('When does tension rise?');
    });

    it('shows only one full zone and edits in place when other templates remain', async () => {
        const { root, count, settings, edit, text } = mount(true);
        expect(root.find('ert-settings-inquiry-prompt-row')).toHaveLength(9);
        expect(root.buttonNamed('+ Add question').disabled).toBe(true);
        edit();
        text().typeText('Which promise matters?');
        await root.buttonNamed('Done').click();
        expect(count.text).toBe('27');
        expect(settings.inquiryPromptConfig.setup[0].question).toBe('Which promise matters?');
        expect(text()).toBeNull();
    });
});
