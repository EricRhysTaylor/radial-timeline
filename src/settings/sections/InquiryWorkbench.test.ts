import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, fakeWindow, resetFakeDom } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import type { InquiryClassConfig } from '../../types/settings';
import type { InquiryPromptConfig, InquiryQuestionSetState } from '../../types/settings';
import { buildDefaultInquiryPromptConfig, buildInquiryQuestionSet } from '../../inquiry/prompts';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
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

/** The list a vault on the old 3-question Starter set saved: one template per zone. */
const oneTemplatePerZone = (): InquiryPromptConfig => {
    const starter = buildInquiryQuestionSet('starter');
    return { setup: [starter.setup[0]], pressure: [starter.pressure[0]], payoff: [starter.payoff[0]] };
};

function mount(list: 'starter' | 'full' | 'oneTemplatePerZone' = 'starter', legacy = false) {
    const initial = list === 'oneTemplatePerZone' ? oneTemplatePerZone() : buildInquiryQuestionSet(list);
    const settings: { inquiryPromptConfig: InquiryPromptConfig; inquiryQuestionSets?: InquiryQuestionSetState } = { inquiryPromptConfig: initial };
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
    const setButton = (name: string) =>
        root.find('ert-settings-inquiry-loadoutBtn').find(el => el.content.startsWith(name))!;
    const setDescription = () => root.find('ert-settings-inquiry-setInfo')[0].find('setting-item-description')[0].text;
    return { root, count, settings, saveSettings, zone, edit, del, press, text, label, redraw, setButton, setDescription };
}

beforeEach(() => {
    resetFakeDom();
    confirmResult = true;
    vi.mocked(confirmWithErtModal).mockClear();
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
    it('switches two ways between Starter (12) and Full (27)', async () => {
        const { root, count, press, setButton } = mount('full');
        expect(count.text).toBe('27');
        expect(root.find('ert-settings-inquiry-banner')).toHaveLength(0);
        // One plain list of nine per zone: no slot 1-4 / 5-9 split, legend or divider (Eric, 2026-12-15).
        expect(root.find('ert-settings-inquiry-promptList')[0].find('ert-settings-inquiry-prompt-row')).toHaveLength(9);
        expect(root.find('ert-settings-inquiry-promptList')[0].children).toHaveLength(9);
        expect(root.textContent).not.toMatch(/inner ring|outer ring|signature|slots 5|Core|Extended/i);

        expect(setButton('Full').attributes['aria-pressed']).toBe('true');
        await press(setButton('Starter'));
        expect(count.text).toBe('12');
        expect(setButton('Starter').attributes['aria-pressed']).toBe('true');
        expect(root.find('ert-settings-inquiry-promptList')[0].children).toHaveLength(4);

        await press(setButton('Full'));
        expect(count.text).toBe('27');
        expect(setButton('Full').attributes['aria-pressed']).toBe('true');
        expect(confirmWithErtModal).not.toHaveBeenCalled();
    });

    it('opens a new vault on Starter 12, with Custom waiting for the first edit', async () => {
        const { root, settings, count, press, setButton, setDescription } = mount();
        expect(count.text).toBe('12');
        expect(root.find('ert-settings-inquiry-loadoutBtn').map(el => el.content)).toEqual(['Starter 12', 'Full 27', 'Custom']);
        expect(setButton('Starter').attributes['aria-pressed']).toBe('true');
        expect(setButton('Custom').attributes['aria-disabled']).toBe('true');
        expect(setDescription()).toBe('12 questions across Setup, Pressure and Payoff. Each zone holds up to 9.');
        await press(setButton('Custom'));
        expect(settings.inquiryQuestionSets).toBeUndefined();
        expect(count.text).toBe('12');
    });

    it('saves an edit as the Custom set; Starter keeps it saved and Custom brings it back', async () => {
        const { root, settings, count, press, edit, text, setButton, setDescription } = mount();
        edit(1);
        text()!.typeText('Which early assumptions never reach the page?');
        await root.buttonNamed('Done').click();

        expect(settings.inquiryQuestionSets).toEqual({ schemaVersion: 1, active: 'custom' });
        expect(setButton('Custom').attributes['aria-pressed']).toBe('true');
        expect(setButton('Custom').content).toBe('Custom 12');
        expect(settings.inquiryPromptConfig.setup[1].question).toBe('Which early assumptions never reach the page?');

        await press(setButton('Starter'));
        expect(confirmWithErtModal).not.toHaveBeenCalled();
        expect(setButton('Starter').attributes['aria-pressed']).toBe('true');
        expect(settings.inquiryPromptConfig.setup[1].id).toBe('setup-missing-foundations');
        expect(settings.inquiryQuestionSets?.savedCustom?.setup[1].question).toBe('Which early assumptions never reach the page?');
        expect(setButton('Custom').attributes['aria-disabled']).toBeUndefined();
        expect(setDescription()).toContain('Your Custom set stays saved.');

        await press(setButton('Full'));
        expect(count.text).toBe('27');
        await press(setButton('Custom'));
        expect(count.text).toBe('12');
        expect(settings.inquiryQuestionSets).toEqual({ schemaVersion: 1, active: 'custom' });
        expect(settings.inquiryPromptConfig.setup[1].question).toBe('Which early assumptions never reach the page?');
        expect(root.content).toContain('Which early assumptions never reach the page?');
    });

    it('counts delete and reorder as edits, and Done with no change as none', async () => {
        const { root, settings, press, del, edit, setButton } = mount();
        edit(0);
        await root.buttonNamed('Done').click();
        expect(settings.inquiryQuestionSets).toBeUndefined();
        expect(setButton('Starter').attributes['aria-pressed']).toBe('true');

        await press(del(3));
        expect(settings.inquiryQuestionSets?.active).toBe('custom');
        expect(setButton('Custom').content).toBe('Custom 11');

        const reordered = mount('full');
        const handle = reordered.root.find('ert-drag-handle')[1] as FakeElement & { onkeydown?: (event: unknown) => void };
        handle.onkeydown?.({ key: 'ArrowUp', preventDefault: () => undefined });
        await vi.waitFor(() => expect(reordered.settings.inquiryQuestionSets?.active).toBe('custom'));
        expect(reordered.settings.inquiryPromptConfig.setup.slice(0, 2).map(slot => slot.id))
            .toEqual(['setup-missing-foundations', 'setup-core']);
    });

    it('asks before an edit on Starter replaces a saved Custom set, and keeps it on Cancel', async () => {
        const { settings, press, del, setButton } = mount();
        await press(del(3));
        await press(setButton('Starter'));
        expect(settings.inquiryQuestionSets?.savedCustom?.setup).toHaveLength(3);

        confirmResult = false;
        await press(del(2));
        expect(confirmWithErtModal).toHaveBeenCalledTimes(1);
        expect(vi.mocked(confirmWithErtModal).mock.calls[0][1]).toMatchObject({ title: 'Replace your Custom set?' });
        expect(settings.inquiryPromptConfig.setup).toHaveLength(4);
        expect(settings.inquiryQuestionSets?.active).toBe('starter');
        expect(settings.inquiryQuestionSets?.savedCustom?.setup).toHaveLength(3);

        confirmResult = true;
        await press(del(0));
        expect(settings.inquiryQuestionSets).toEqual({ schemaVersion: 1, active: 'custom' });
        expect(settings.inquiryPromptConfig.setup.map(slot => slot.id))
            .toEqual(['setup-missing-foundations', 'setup-foreshadowing-gaps', 'setup-character-readiness']);
    });

    it('never drops a set-aside Custom set when another computer changed the list: edits and Full ask first', async () => {
        // This computer set its Custom set aside on Starter; an older plugin elsewhere then added a question.
        const { settings, press, del, setButton, redraw } = mount();
        const savedCustom = oneTemplatePerZone();
        settings.inquiryQuestionSets = { schemaVersion: 1, active: 'starter', savedCustom };
        settings.inquiryPromptConfig.setup.push({
            id: 'custom-setup-elsewhere', label: 'Elsewhere', question: 'Who wrote this on the laptop?', enabled: true, builtIn: false
        });
        redraw();
        expect(setButton('Custom').attributes['aria-pressed']).toBe('true');

        confirmResult = false;
        await press(del(0));
        await press(setButton('Full'));
        expect(confirmWithErtModal).toHaveBeenCalledTimes(2);
        expect(vi.mocked(confirmWithErtModal).mock.calls[0][1]).toMatchObject({ title: 'Replace your Custom set?' });
        expect(settings.inquiryQuestionSets).toEqual({ schemaVersion: 1, active: 'starter', savedCustom });
        expect(settings.inquiryPromptConfig.setup.map(slot => slot.id)).toContain('custom-setup-elsewhere');
        expect(settings.inquiryPromptConfig.setup).toHaveLength(5);

        confirmResult = true;
        await press(del(0));
        expect(settings.inquiryQuestionSets).toEqual({ schemaVersion: 1, active: 'custom' });
        expect(settings.inquiryPromptConfig.setup.map(slot => slot.id)).toContain('custom-setup-elsewhere');
    });

    it('opens a vault on the old 3-question Starter as its Custom set, every question kept', () => {
        const { count, settings, setButton } = mount('oneTemplatePerZone');
        expect(count.text).toBe('3');
        expect(setButton('Custom').attributes['aria-pressed']).toBe('true');
        expect(setButton('Custom').content).toBe('Custom 3');
        expect(settings.inquiryPromptConfig.setup.map(slot => slot.id)).toEqual(['setup-core']);
    });

    it('aligns delete buttons on every row and allows deleting slot 1 when other templates remain', async () => {
        const { settings, del, press } = mount('starter');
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

        // With only 1 template in the zone, slot 1 keeps its Delete button aria-disabled so hover help works.
        const starter = mount('oneTemplatePerZone');
        expect(isDisabled(starter.del(0))).toBe(true);
    });

    it('prefills editable label and question text when picking a template in the inline editor', async () => {
        const { root, settings, edit, text, label } = mount('oneTemplatePerZone');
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
        const { root, count, settings, saveSettings, zone, edit, text } = mount('oneTemplatePerZone');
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
        const { edit, root, text, settings } = mount('full', true);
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
        const { root, count, settings, edit, text } = mount('full');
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

describe('Books for Inquiry and Class rules Instrument Panel behavior', () => {
    it('routes scene/outline rule warnings to Class rules and missing-scene warnings to Book Manager', () => {
        const { inquiryBookStatus } = InquirySectionModule;

        // Healthy book: ready with no warning action.
        expect(inquiryBookStatus({ scene: 67, outline: 0 }, [rule('scene'), rule('outline', false)])).toEqual({
            label: 'Ready',
            ready: true,
            action: 'none'
        });

        // Scene disabled OR bookScope excluded: routes to Class rules.
        expect(inquiryBookStatus({ scene: 67, outline: 0 }, [{ ...rule('scene'), enabled: false }, rule('outline', false)])).toEqual({
            label: 'Check scene rules',
            ready: false,
            action: 'class-rules'
        });
        expect(inquiryBookStatus({ scene: 67, outline: 0 }, [{ ...rule('scene'), bookScope: 'excluded' }, rule('outline', false)])).toEqual({
            label: 'Check scene rules',
            ready: false,
            action: 'class-rules'
        });

        // Outline enabled in Class rules with 0 outlines detected: routes to Class rules.
        expect(inquiryBookStatus({ scene: 67, outline: 0 }, [rule('scene'), rule('outline', true)])).toEqual({
            label: 'Missing outline',
            ready: false,
            action: 'class-rules'
        });

        // Zero scenes detected: only mentions outline when outlines are enabled in Class rules.
        expect(inquiryBookStatus({ scene: 0, outline: 0 }, [rule('scene'), rule('outline', false)])).toEqual({
            label: 'Missing scenes',
            ready: false,
            action: 'manage-books'
        });
        expect(inquiryBookStatus({ scene: 0, outline: 2 }, [rule('scene'), rule('outline', false)])).toEqual({
            label: 'Missing scenes',
            ready: false,
            action: 'manage-books'
        });
        expect(inquiryBookStatus({ scene: 0, outline: 0 }, [rule('scene'), rule('outline', true)])).toEqual({
            label: 'Missing scenes + outline',
            ready: false,
            action: 'manage-books'
        });
    });

    type SourcesMountOptions = {
        books: { id: string; title: string; sourceFolder: string }[];
        files: { path: string }[];
        sceneEnabled: boolean;
    };

    /** Renders the whole Inquiry section on the fake DOM, runs `body`, then restores the fakes. */
    async function withSourcesMount(
        options: SourcesMountOptions,
        body: (mounted: { root: FakeElement; revealSettingsSection: ReturnType<typeof vi.fn>; registerDomEvent: ReturnType<typeof vi.fn> }) => Promise<void>
    ) {
        const win = fakeWindow as unknown as Record<string, unknown>;
        const originalWindow = { ...win };
        win.createDiv = () => new FakeElement('div');
        win.createEl = (tag: string) => new FakeElement(tag);
        win.getComputedStyle = () => ({ lineHeight: '20', paddingTop: '0', paddingBottom: '0', borderTopWidth: '0', borderBottomWidth: '0' });
        win.requestAnimationFrame = (fn: () => void) => { fn(); return 0; };

        const revealSettingsSection = vi.fn();
        const registerDomEvent = vi.fn((el: FakeElement, event: string, cb: (evt: unknown) => void) => {
            // SAFE: this is the fake plugin's registerDomEvent, wiring a fake test element.
            el.addEventListener(event, () => cb({ preventDefault: () => undefined }));
        });
        const plugin = {
            app: {
                vault: { getMarkdownFiles: () => options.files },
                metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }) }
            },
            settings: {
                activeBookId: 'b1',
                books: options.books,
                inquiryPromptConfig: buildDefaultInquiryPromptConfig(),
                inquirySources: {
                    scanRoots: [],
                    classes: [
                        { className: 'scene', enabled: options.sceneEnabled, bookScope: 'full', sagaScope: 'summary', referenceScope: 'excluded' },
                        { className: 'outline', enabled: false, bookScope: 'excluded', sagaScope: 'excluded', referenceScope: 'excluded' }
                    ]
                },
                inquiryCorpusThresholds: { emptyMax: 50, sketchyMin: 51, mediumMin: 300, substantiveMin: 1000 },
                enableAiSceneAnalysis: true
            },
            getActiveBookTitle: () => options.books[0]?.title ?? '',
            registerDomEvent,
            saveSettings: vi.fn(),
            getInquiryService: () => ({ notifySourcesSettingsChanged: vi.fn(), notifyPromptSettingsChanged: vi.fn() }),
            settingsTab: { setActiveTab: vi.fn(), revealSettingsSection }
        };
        const root = new FakeElement();
        // Provide the missing DOM methods only for this mount.
        const proto = FakeElement.prototype as unknown as Record<string, unknown>;
        const origReplace = proto.replaceChildren;
        const origAppend = proto.appendChild;
        const origClosest = proto.closest;
        const origQuerySelector = FakeElement.prototype.querySelector;
        proto.replaceChildren = function (this: FakeElement, ...nodes: FakeElement[]) { this.children = nodes; };
        proto.appendChild = function (this: FakeElement, node: FakeElement) { this.children.push(node); return node; };
        proto.closest = function (this: FakeElement, sel: string) {
            return sel === 'details' ? root.all().find(el => el.tag === 'details' && el.all().includes(this)) ?? null : null;
        };
        proto.querySelector = function (this: FakeElement, sel: string) {
            if (sel.startsWith('.')) return this.find(sel.slice(1))[0] ?? null;
            return origQuerySelector.call(this, sel);
        };

        try {
            const section = InquirySectionModule.renderInquirySection({
                app: plugin.app as unknown as RadialTimelinePlugin['app'],
                plugin: plugin as unknown as RadialTimelinePlugin,
                containerEl: root as unknown as HTMLElement,
                session: { drafts: new Map() }
            });
            try {
                await body({ root, revealSettingsSection, registerDomEvent });
            } finally {
                section.dispose();
            }
        } finally {
            if (origReplace === undefined) delete proto.replaceChildren; else proto.replaceChildren = origReplace;
            if (origAppend === undefined) delete proto.appendChild; else proto.appendChild = origAppend;
            if (origClosest === undefined) delete proto.closest; else proto.closest = origClosest;
            for (const key of ['createDiv', 'createEl', 'getComputedStyle', 'requestAnimationFrame']) {
                if (key in originalWindow) win[key] = originalWindow[key];
                else delete win[key];
            }
            proto.querySelector = origQuerySelector;
        }
    }

    it('renders flush Books for Inquiry rows and slim Class rules rows and routes warning clicks', async () => {
        await withSourcesMount({
            books: [
                { id: 'b1', title: 'The Paper Orchard', sourceFolder: 'The Paper Orchard/' },
                { id: 'b2', title: 'Salt and Smoke', sourceFolder: 'Salt and Smoke' }
            ],
            files: [
                { path: 'The Paper Orchard/Scene 1.md' },
                { path: 'Salt and Smoke/Scene 1.md' }
            ],
            sceneEnabled: false
        }, async ({ root, revealSettingsSection, registerDomEvent }) => {
            await vi.waitFor(() => expect(root.find('ert-settings-inquiry-bookRow')).toHaveLength(2));

            // Flush Instrument Panel Books list (no legacy previewFrame / controlGroup classes)
            expect(root.find('ert-previewFrame--flush')).toHaveLength(0);
            expect(root.find('ert-controlGroup--inquiry-books')).toHaveLength(0);
            expect(root.find('ert-controlGroup--class-scope')).toHaveLength(0);

            const bookRows = root.find('ert-settings-inquiry-bookRow');
            expect(bookRows[0].find('ert-settings-inquiry-bookSeq')[0].classList.contains('is-active')).toBe(true);
            expect(bookRows[0].content).toContain('Active');
            expect(bookRows[1].find('ert-settings-inquiry-bookSeq')[0].classList.contains('is-active')).toBe(false);
            expect(bookRows[1].content).not.toContain('Active');

            // Warning status button includes visible label + action in aria-label and opens Class rules on click.
            const warnBtns = root.find('ert-settings-inquiry-bookStatus').filter(el => el.classList.contains('is-warn'));
            expect(warnBtns).toHaveLength(2);
            expect(warnBtns[0].attributes['aria-label']).toContain('Check scene rules');
            expect(warnBtns[0].attributes['aria-label']).toContain('Open Class rules');

            const rulesDisclosure = root.querySelector('[data-ert-role="inquiry-setting:material-rules"]') as (FakeElement & { open?: boolean }) | null;
            expect(rulesDisclosure?.open).toBeFalsy();
            (warnBtns[0] as FakeElement & { onclick?: () => void }).onclick?.();
            expect(rulesDisclosure?.open).toBe(true);

            // Slim Class rules rows: the number sits under the Matches header, and the
            // full "N matches" label is there for 420 px and below, where the header is hidden.
            const classRows = root.find('ert-settings-inquiry-classRow');
            expect(classRows.length).toBeGreaterThanOrEqual(3); // header + scene + outline
            const sceneMatches = classRows[1].find('ert-settings-inquiry-classCell--matches')[0];
            expect(sceneMatches.find('ert-settings-inquiry-matchNumber')[0]?.text).toBe('2');
            expect(sceneMatches.find('ert-settings-inquiry-matchLabel')[0]?.text).toBe('2 matches');
            expect(classRows[1].content).toContain('Excluded');

            // A rescan rebuilds the class rows without adding listeners to the plugin.
            const registeredBefore = registerDomEvent.mock.calls.length;
            classRows[1].find('ert-settings-inquiry-classCell--toggle')[0].children[0].toggle();
            await vi.waitFor(() => {
                expect(root.find('ert-settings-inquiry-bookStatus').map(el => el.content)).toEqual(['Ready', 'Ready']);
            });
            expect(root.find('ert-settings-inquiry-classSelect').map(el => el.attributes['aria-label']))
                .toEqual(['scene · Book', 'scene · Saga']);
            // The rebuilt checkbox and selects still answer: turning scene off again warns.
            root.find('ert-settings-inquiry-classRow')[1].find('ert-settings-inquiry-classCell--toggle')[0].children[0].toggle();
            await vi.waitFor(() => {
                expect(root.find('ert-settings-inquiry-bookStatus').filter(el => el.classList.contains('is-warn'))).toHaveLength(2);
            });
            expect(registerDomEvent.mock.calls.length).toBe(registeredBefore);

            root.find('ert-settings-inquiry-booksHeader')[0].find('ert-settings-inquiry-link')[0].click();
            expect(revealSettingsSection).toHaveBeenCalledWith('core', 'general', { force: true });
        });
    });

    it('keeps one book neutral and sends Missing scenes to Book Manager', async () => {
        await withSourcesMount({
            books: [{ id: 'b1', title: 'The Paper Orchard', sourceFolder: 'The Paper Orchard' }],
            files: [],
            sceneEnabled: true
        }, async ({ root, revealSettingsSection }) => {
            await vi.waitFor(() => expect(root.find('ert-settings-inquiry-bookRow')).toHaveLength(1));
            const row = root.find('ert-settings-inquiry-bookRow')[0];
            // With one book there is nothing to tell apart: no accent badge, no Active tag.
            expect(row.find('ert-settings-inquiry-bookSeq')[0].classList.contains('is-active')).toBe(false);
            expect(row.content).not.toContain('Active');

            const warn = row.find('ert-settings-inquiry-bookStatus')[0] as FakeElement & { onclick?: () => void };
            expect(warn.classList.contains('is-warn')).toBe(true);
            expect(warn.content).toContain('Missing scenes');
            expect(warn.attributes['aria-label']).toContain('Open Book Manager');
            expect(revealSettingsSection).not.toHaveBeenCalled();
            warn.onclick?.();
            expect(revealSettingsSection).toHaveBeenCalledWith('core', 'general', { force: true });
        });
    });
});
