import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import type { InquiryClassConfig } from '../../types/settings';
import { buildDefaultInquiryPromptConfig, buildInquiryPromptConfigFromLoadout, type InquiryPromptLoadoutId } from '../../inquiry/prompts';
import * as InquirySectionModule from './InquirySection';
import { renderQuestionLibrary } from './inquiry/questionLibrary';

let confirmResult = true;

vi.mock('../../../tests/mocks/obsidian', async original => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class Field {
        inputEl: FakeElement;
        constructor(parent: FakeElement) {
            this.inputEl = parent.createEl('input');
        }
        setPlaceholder(value: string) { this.inputEl.setAttribute('placeholder', value); return this; }
        setValue(value: string) { this.inputEl.text = value; return this; }
        getValue() { return this.inputEl.text; }
        setDisabled(value: boolean) { this.inputEl.disabled = value; return this; }
        onChange(fn: (value: string) => void) {
            Object.assign(this.inputEl, {
                typeText: (next: string) => {
                    this.inputEl.text = next;
                    fn(next);
                }
            });
            return this;
        }
    }
    class Dropdown extends dom.FakeDropdown {
        constructor(parent?: FakeElement) {
            super();
            if (parent) {
                parent.children.push(this.selectEl);
                Object.assign(parent, { dropdown: this });
            }
        }
    }
    return {
        ...await original<typeof import('../../../tests/mocks/obsidian')>(),
        Setting: dom.FakeSetting,
        ButtonComponent: dom.FakeButton,
        DropdownComponent: Dropdown,
        Notice: dom.FakeNotice,
        TextComponent: Field,
        TextAreaComponent: Field
    };
});

vi.mock('../../modals/ErtConfirmModal', () => ({
    confirmWithErtModal: vi.fn(async () => confirmResult)
}));

vi.mock('../../utils/domTooltip', () => ({
    setAccessibleLabel: (el: FakeElement, label: string) => el.setAttribute('aria-label', label),
    withAccessibleLabel: (el: FakeElement, label: string) => {
        el.setAttribute('aria-label', label);
        return el;
    },
    setTooltip: vi.fn(),
    withTooltip: (el: FakeElement) => el
}));

const rule = (className: string, enabled = true): InquiryClassConfig => ({
    className, enabled, bookScope: 'full', sagaScope: 'summary', referenceScope: 'excluded'
});

function mount(loadout: InquiryPromptLoadoutId = 'starter', legacy = false) {
    const initial = loadout === 'starter'
        ? buildDefaultInquiryPromptConfig()
        : buildInquiryPromptConfigFromLoadout(loadout);
    const settings = { inquiryPromptConfig: initial };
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
        renderQuestionLibrary(
            plugin as unknown as RadialTimelinePlugin,
            root as unknown as HTMLElement,
            count as unknown as HTMLElement,
            session
        );
    };
    redraw();
    const press = (el: FakeElement) => {
        const withOnclick = el as FakeElement & { onclick?: () => unknown };
        if (withOnclick.onclick) return withOnclick.onclick();
        el.click();
        return undefined;
    };
    const zone = (name: string) => press(root.find('ert-settings-inquiry-' + name)[0]);
    const edit = (index = 0) => press(root.all().filter(el => el.attributes['aria-label'] === 'Edit or replace question')[index]);
    const del = (index = 0) => root.all().filter(el => el.attributes['aria-label'] === 'Delete question')[index];
    const text = () => root.querySelector('[placeholder="Question text"]') as (FakeElement & { typeText(value: string): void }) | null;
    const label = () => root.querySelector('[placeholder="Label (optional)"]') as (FakeElement & { typeText(value: string): void }) | null;
    return { root, count, settings, saveSettings, zone, edit, del, press, text, label, redraw };
}

beforeEach(() => {
    resetFakeDom();
    confirmResult = true;
});

describe('Inquiry workspaces and Instrument Panel header', () => {
    it('uses enabled book rules and keeps Questions first when sources are ready', () => {
        const { inquirySourcesReady, inquiryWorkspace } = InquirySectionModule;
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

    it('keeps the header quiet when healthy and warns only on missing setup or disabled AI', () => {
        const { inquiryHeaderTag } = InquirySectionModule as typeof InquirySectionModule & {
            inquiryHeaderTag?: (ready: boolean, statusLabel: string, aiEnabled: boolean) => { text: string; tone: string; icon?: string } | undefined;
        };
        expect(inquiryHeaderTag).toBeTypeOf('function');
        expect(inquiryHeaderTag!(true, 'Ready', true)).toBeUndefined();
        expect(inquiryHeaderTag!(false, 'Missing scenes', true)).toEqual({
            text: 'Missing scenes',
            tone: 'warn',
            icon: 'alert-triangle'
        });
        expect(inquiryHeaderTag!(true, 'Ready', false)).toEqual({
            text: 'AI off',
            tone: 'neutral'
        });
    });

    it('summarizes material rules live and validates three contiguous corpus cutoffs without a dead Sketchy input', () => {
        const mod = InquirySectionModule as typeof InquirySectionModule & {
            describeMaterialRulesSummary?: (classes: InquiryClassConfig[]) => string;
            normalizeCorpusThresholds?: (raw?: { emptyMax: number; sketchyMin: number; mediumMin: number; substantiveMin: number }) => {
                emptyMax: number; sketchyMin: number; mediumMin: number; substantiveMin: number;
            };
            validateCorpusThresholds?: (next: { emptyMax: number; sketchyMin: number; mediumMin: number; substantiveMin: number }) => string | null;
        };
        expect(mod.describeMaterialRulesSummary).toBeTypeOf('function');
        expect(mod.describeMaterialRulesSummary!([
            { className: 'scene', enabled: true, bookScope: 'full', sagaScope: 'full', referenceScope: 'excluded' },
            { className: 'outline', enabled: false, bookScope: 'full', sagaScope: 'full', referenceScope: 'excluded' }
        ])).toBe('Scene (Full / Full) · Outline excluded · Books only');

        // Lowering Medium below 100 (e.g. 50) succeeds because sketchyMin derives automatically from emptyMax + 1.
        const normalized = mod.normalizeCorpusThresholds!({
            emptyMax: 10,
            sketchyMin: 100,
            mediumMin: 50,
            substantiveMin: 250
        });
        expect(normalized.sketchyMin).toBe(11);
        expect(mod.validateCorpusThresholds!(normalized)).toBeNull();

        // Rejects non-integers, NaN, and collapsed Sketchy spans.
        expect(mod.validateCorpusThresholds!({ emptyMax: Number.NaN, sketchyMin: 11, mediumMin: 300, substantiveMin: 1000 })).not.toBeNull();
        expect(mod.validateCorpusThresholds!({ emptyMax: 10.5, sketchyMin: 11.5, mediumMin: 300, substantiveMin: 1000 })).not.toBeNull();
        const collapsed = mod.normalizeCorpusThresholds!({
            emptyMax: 10,
            sketchyMin: 11,
            mediumMin: 11,
            substantiveMin: 250
        });
        expect(mod.validateCorpusThresholds!(collapsed)).not.toBeNull();
    });
});

describe('Inquiry Questions workspace', () => {
    it('switches two ways across Starter (3), Core (12), and Extended (27) loadouts', async () => {
        const { root, count, press } = mount('full-signature');
        expect(count.text).toBe('27');
        expect(root.find('ert-settings-inquiry-banner')).toHaveLength(0);
        expect(root.find('ert-settings-inquiry-ringDivider')).toHaveLength(1);

        const loadoutBtn = (name: string) =>
            root.find('ert-settings-inquiry-loadoutBtn').find(el => el.content.startsWith(name))!;

        expect(loadoutBtn('Extended').attributes['aria-pressed']).toBe('true');
        await press(loadoutBtn('Core'));
        expect(count.text).toBe('12');
        expect(loadoutBtn('Core').attributes['aria-pressed']).toBe('true');
        expect(root.find('ert-settings-inquiry-ringDivider')).toHaveLength(0);

        await press(loadoutBtn('Starter'));
        expect(count.text).toBe('3');
        expect(loadoutBtn('Starter').attributes['aria-pressed']).toBe('true');
    });

    it('aligns delete buttons on every row and allows deleting slot 1 when other templates remain', async () => {
        const { settings, del, press } = mount('core');
        expect(settings.inquiryPromptConfig.setup).toHaveLength(4);
        // Every row renders a Delete button so right-hand actions align; slot 1 is deletable when 4 templates exist.
        const isDisabled = (el: FakeElement) => el.disabled || el.attributes['aria-disabled'] === 'true';
        expect([0, 1, 2, 3].map(i => isDisabled(del(i)))).toEqual([false, false, false, false]);
        await press(del(0));
        expect(settings.inquiryPromptConfig.setup.map(s => s.id)).toEqual([
            'setup-missing-foundations',
            'setup-foreshadowing-gaps',
            'setup-character-readiness'
        ]);

        // In Starter (only 1 canonical template in the zone), slot 1 keeps its Delete button aria-disabled so hover help works.
        const starter = mount('starter');
        expect(isDisabled(starter.del(0))).toBe(true);
    });

    it('prefills editable label and question text when picking a template in the inline editor', async () => {
        const { root, settings, edit, text, label } = mount('starter');
        edit(0);
        expect(text()?.disabled).toBe(false);

        const picker = root.find('ert-settings-inquiry-templateSelect')[0] as FakeElement & {
            dropdown?: { choose(value: string): Promise<void> };
        };
        expect(picker?.dropdown).toBeDefined();
        await picker.dropdown!.choose('setup-missing-foundations');

        // Inputs remain enabled and update immediately to the chosen template's wording.
        expect(label()?.disabled).toBe(false);
        expect(text()?.disabled).toBe(false);
        expect(label()?.text).toBe('Missing Foundations');
        expect(text()?.text).toContain('assume but never establishes');

        // Tweaking the prefilled wording saves a custom variation rather than locking the field.
        text()!.typeText('Which early assumptions are never established on the page?');
        await root.buttonNamed('Save as custom question').click();
        expect(settings.inquiryPromptConfig.setup).toHaveLength(2);
        expect(settings.inquiryPromptConfig.setup[1].builtIn).toBe(false);
        expect(settings.inquiryPromptConfig.setup[1].question).toBe('Which early assumptions are never established on the page?');
    });

    it('keeps a draft across zones, then saves a custom copy beside the last template', async () => {
        const { root, count, settings, saveSettings, zone, edit, text } = mount();
        expect(count.text).toBe('3');
        expect(text()).toBeNull();
        edit();
        text()!.typeText('What did the reader miss?');
        zone('payoff');
        expect(text()).toBeNull();
        zone('setup');
        expect(text()!.text).toBe('What did the reader miss?');
        expect(saveSettings).not.toHaveBeenCalled();
        await root.buttonNamed('Save as custom question').click();
        expect(settings.inquiryPromptConfig.setup.map(slot => slot.builtIn)).toEqual([true, false]);
        expect(settings.inquiryPromptConfig.setup[1].id).not.toContain('-converted');
        expect(count.text).toBe('4');
        expect(text()).toBeNull();
        expect(root.content).toContain('What did the reader miss?');
        expect(root.find('ert-settings-inquiry-setRow')[0].content).toContain('1 customized');
        expect(root.find('ert-settings-inquiry-promptList')[0].find('ert-settings-inquiry-badge--custom')).toHaveLength(1);
    });

    it('mounts + Add question at the bottom of the list, keeps draft across zones, and drops on Cancel', async () => {
        const { root, saveSettings, text, zone } = mount();
        await root.buttonNamed('+ Add question').click();
        expect(root.buttonNamed('Add question').disabled).toBe(true);

        // Add composer sits after existing prompt rows and scrolls into view when opened.
        const allNodes = root.all();
        const firstRowIdx = allNodes.findIndex(el => el.classList.contains('ert-settings-inquiry-prompt-row'));
        const addEditorIdx = allNodes.findIndex(el => el.classList.contains('ert-settings-inquiry-editor--add'));
        expect(firstRowIdx).toBeGreaterThanOrEqual(0);
        expect(addEditorIdx).toBeGreaterThan(firstRowIdx);
        expect(allNodes[addEditorIdx].scrolledIntoView).toBe(1);

        text()!.typeText('Who paid the price?');
        zone('pressure');
        zone('setup');
        expect(text()!.text).toBe('Who paid the price?');
        await root.buttonNamed('Cancel').click();
        expect(text()).toBeNull();
        expect(saveSettings).not.toHaveBeenCalled();
    });

    it('edits the tenth question of an older zone without deleting work', async () => {
        const { edit, root, text, settings } = mount('full-signature', true);
        edit(9);
        text()!.typeText('What was the cost?');
        await root.buttonNamed('Done').click();
        expect(settings.inquiryPromptConfig.setup).toHaveLength(10);
        expect(settings.inquiryPromptConfig.setup[9].question).toBe('What was the cost?');
    });

    it('keeps a draft and selected zone when settings redraw', () => {
        const { edit, zone, text, redraw } = mount();
        zone('pressure');
        edit();
        text()!.typeText('When does tension rise?');
        redraw();
        expect(text()!.text).toBe('When does tension rise?');
    });

    it('shows only one full zone and edits in place when other templates remain', async () => {
        const { root, count, settings, edit, text } = mount('full-signature');
        expect(root.find('ert-settings-inquiry-prompt-row')).toHaveLength(9);
        expect(root.buttonNamed('+ Add question').disabled).toBe(true);
        edit();
        text()!.typeText('Which promise matters?');
        await root.buttonNamed('Done').click();
        expect(count.text).toBe('27');
        expect(settings.inquiryPromptConfig.setup[0].question).toBe('Which promise matters?');
        expect(text()).toBeNull();
    });
});
