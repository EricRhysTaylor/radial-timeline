import { TooltipElement } from '../../../tests/mocks/tooltipDom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Component } from 'obsidian';
import { renderAiConfiguration } from './AiConfiguration';
import type RadialTimelinePlugin from '../../main';

interface TextStub { value: string; inputEl: ElementStub; setValue(value: string): TextStub; getValue(): string; }
interface ToggleStub { value: boolean; disabled: boolean; toggleEl: ElementStub;
    setValue(value: boolean): ToggleStub; setDisabled(value: boolean): ToggleStub;
    onChange(callback: (value: boolean) => void): ToggleStub; change(value: boolean): void; }
interface ChoiceStub { value: string; addOption(key: string, label: string): ChoiceStub; setValue(value: string): ChoiceStub;
    onChange(callback: (value: string) => void): ChoiceStub; change(value: string): void; }
interface RowStub { dropdown?: ChoiceStub; name: string; desc: string; text?: TextStub; toggle?: ToggleStub; }
const ui = vi.hoisted(() => ({ rows: [] as RowStub[], notices: [] as string[] }));
class ElementStub extends TooltipElement {
    children: ElementStub[] = [];
    type = ''; min = ''; max = ''; step = '';
    addClass() {} setAttr() {}
    createDiv() { const child = new ElementStub(); this.children.push(child); return child; }
    createSpan() { return this.createDiv(); }
    createEl() { return this.createDiv(); }
    blur() { this.dispatchEvent(new Event('blur')); }
}
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<typeof import('obsidian')>();
    return {
        ...actual, setIcon: vi.fn(), setTooltip: vi.fn(),
        Notice: class { constructor(message: string) { ui.notices.push(message); } },
        Setting: class {
            dropdown?: ChoiceStub;
            settingEl = { addClass() {} }; name = ''; desc = ''; text?: TextStub; toggle?: ToggleStub;
            constructor() { ui.rows.push(this); }
            setName(value: string) { this.name = value; return this; }
            setDesc(value: string) { this.desc = value; return this; }
            addText(build: (text: TextStub) => void) {
                this.text = { value: '', inputEl: new ElementStub(),
                    setValue(value: string) { this.value = value; return this; },
                    getValue() { return this.value; } };
                build(this.text); return this;
            }
            addDropdown(build: (control: ChoiceStub) => void) {
                this.dropdown = { value: '', addOption() { return this; }, change() {},
                    setValue(value) { this.value = value; return this; },
                    onChange(callback) { this.change = callback; return this; } };
                build(this.dropdown); return this;
            }
            addToggle(build: (toggle: ToggleStub) => void) {
                this.toggle = { value: false, disabled: false, toggleEl: new ElementStub(), change: (_value: boolean) => {},
                    setValue(value: boolean) { this.value = value; return this; },
                    setDisabled(value: boolean) { this.disabled = value; return this; },
                    onChange(callback: (value: boolean) => void) { this.change = callback; return this; } };
                build(this.toggle); return this;
            }
        }
    };
});
function render(settings = {}) {
    const plugin = { settings, saveSettings: vi.fn(async () => {}) };
    const scope = new Component(); scope.load();
    const configuration = renderAiConfiguration(new ElementStub() as unknown as HTMLElement, plugin as unknown as RadialTimelinePlugin, scope);
    return { plugin, scope, configuration };
}
beforeEach(() => { ui.rows = []; ui.notices = []; });
describe('AI configuration behavior', () => {
    it('renders the feature defaults as flat rows, Synopsis max words beside Also update Synopsis, and no locked citations switch', () => {
        const { scope } = render();
        expect(ui.rows.map(row => row.name)).toEqual([
            'settings.ai.config.pulseContextName', 'settings.ai.config.passageDefaultName', 'settings.ai.config.targetSummaryName',
            'settings.ai.config.weakThresholdName', 'settings.ai.config.alsoUpdateSynopsisName',
            'settings.ai.config.synopsisMaxWordsName'
        ]);
        expect(ui.rows[0].desc).toBe('settings.ai.config.pulseContextDesc');
        expect(ui.rows[5].desc).toBe('settings.ai.config.synopsisMaxWordsDesc');
        scope.unload();
    });
    it('saves a numeric edit, restores the last saved value on invalid input, and disposes listeners', async () => {
        const { plugin, scope } = render();
        const input = ui.rows.find(row => row.name.endsWith('targetSummaryName'))!.text!;
        input.setValue('250'); input.inputEl.blur();
        await vi.waitFor(() => expect(plugin.settings).toHaveProperty('synopsisTargetWords', 250));
        await plugin.saveSettings.mock.results[0].value;
        input.setValue('999'); input.inputEl.blur();
        expect(input.getValue()).toBe('250');
        expect(ui.notices).toEqual(['settings.ai.config.targetSummaryInvalid']);
        scope.unload();
        input.setValue('300'); input.inputEl.blur();
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
        expect(plugin.settings).toHaveProperty('synopsisTargetWords', 250);
    });
    it.each(['script', 'haiku'])('updates the Luna recommendation without changing %s', choice => {
        const { plugin, scope, configuration } = render(choice === 'script' ? {} : { pulsePassageDefault: choice });
        const row = ui.rows[1];
        expect(row.desc).toBe('settings.ai.config.passageDefaultDesc');
        configuration.setOpenAiReady(true);
        expect(row.desc).toBe('settings.ai.config.passageLunaDesc');
        expect(row.dropdown?.value).toBe(choice);
        configuration.setOpenAiReady(false);
        expect(row.desc).toBe('settings.ai.config.passageDefaultDesc');
        expect(row.dropdown?.value).toBe(choice);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        scope.unload();
    });
    it.each(['haiku', 'luna', 'hydrogen'])('restores the independent %s lookup without changing Pulse', async model => {
        const aiSettings = { provider: 'ollama', modelPolicy: { type: 'latestStable' } };
        const { plugin, scope } = render({ aiSettings });
        await ui.rows[1].dropdown!.change(model);
        expect(plugin.settings).toEqual({ aiSettings, pulsePassageDefault: model });
        expect(plugin.saveSettings).toHaveBeenCalledOnce();
        scope.unload();
        ui.rows = [];
        render(plugin.settings).scope.unload();
        expect(ui.rows[1].dropdown?.value).toBe(model);
    });
    it('starts locally, persists the passage preference and safely handles unknown values', async () => {
        const { plugin, scope } = render();
        const choice = ui.rows[1].dropdown!;
        expect(choice.value).toBe('script');
        await choice.change('pulse');
        expect(plugin.settings).toHaveProperty('pulsePassageDefault', 'pulse');
        await choice.change('haiku');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
        scope.unload();
        ui.rows = [];
        render(plugin.settings).scope.unload();
        expect(ui.rows[1].dropdown?.value).toBe('haiku');
        ui.rows = [];
        render({ pulsePassageDefault: 'off' }).scope.unload();
        expect(ui.rows[1].dropdown?.value).toBe('script');
    });
    it('persists the display toggle', async () => {
        const { plugin, scope } = render();
        await ui.rows[0].toggle!.change(false);
        expect(plugin.settings).toHaveProperty('showFullTripletAnalysis', false);
        expect(plugin.saveSettings).toHaveBeenCalledOnce();
        scope.unload();
    });
});
