import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notices, resetFakeDom, type FakeElement } from '../../../tests/mocks/fakeDom';
import { buildDefaultAiSettings } from '../../ai/settings/aiSettings';
import { TFile, type App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';

const harnessPromise = vi.hoisted(async () => {
    const { FakeButton, FakeDropdown, FakeElement, FakeNotice, FakeToggle } = await import('../../../tests/mocks/fakeDom');

    class DomElement extends FakeElement {
        override ownerDocument = {
            ...super.ownerDocument,
            createTextNode: (text: string): DomElement => {
                const node = new DomElement('#text');
                node.text = text;
                return node;
            },
            createElement: (tag: string): DomElement => new DomElement(tag),
            createElementNS: (_ns: string, tag: string): DomElement => new DomElement(tag),
        };
        parent: DomElement | null = null;
        dataset: Record<string, string> = {};
        open = false;
        value = '';
        placeholder = '';
        autocomplete = '';
        spellcheck = true;
        options: Array<{ value: string; label: string; text: string }> = [];

        closest(selector: string): DomElement | null {
            const parts = selector.split(',');
            let cur: DomElement | null = this;
            while (cur) {
                if (parts.some(part => this.matchesSimpleSelector(cur!, part))) return cur;
                cur = cur.parent;
            }
            return null;
        }

        get firstChild(): DomElement | null {
            return (this.children[0] as DomElement | undefined) ?? null;
        }

        insertBefore(node: DomElement, ref: DomElement | null): DomElement {
            if (node.parent) {
                node.parent.children = node.parent.children.filter(other => other !== node);
            }
            node.parent = this;
            if (!ref) {
                this.children.push(node);
                return node;
            }
            const idx = this.children.indexOf(ref);
            if (idx === -1) {
                this.children.push(node);
            } else {
                this.children.splice(idx, 0, node);
            }
            return node;
        }

        after(sibling: DomElement): void {
            if (!this.parent) return;
            const idx = this.parent.children.indexOf(this);
            if (sibling.parent) {
                sibling.parent.children = sibling.parent.children.filter(other => other !== sibling);
            }
            sibling.parent = this.parent;
            this.parent.children.splice(idx + 1, 0, sibling);
        }

        private attachChild(child: DomElement): DomElement {
            if (child.parent) {
                child.parent.children = child.parent.children.filter(other => other !== child);
            }
            child.parent = this;
            this.children.push(child);
            return child;
        }

        override createDiv(options?: Parameters<FakeElement['createDiv']>[0]): DomElement {
            return this.spawn('div', options);
        }

        override createSpan(options?: Parameters<FakeElement['createSpan']>[0]): DomElement {
            return this.spawn('span', options);
        }

        override createEl(tag: string, options?: Parameters<FakeElement['createEl']>[1]): DomElement {
            return this.spawn(tag, options);
        }

        override createSvg(tag: string, options?: Parameters<FakeElement['createSvg']>[1]): DomElement {
            return this.spawn(tag, options);
        }

        private spawn(tag: string, options?: Parameters<FakeElement['createDiv']>[0]): DomElement {
            const el = new DomElement(tag);
            const o = typeof options === 'string' ? { cls: options } : (options ?? {});
            if (o.cls) el.cls = Array.isArray(o.cls) ? o.cls.join(' ') : o.cls;
            if (o.text) el.text = o.text;
            if (o.href) el.href = o.href;
            if (o.type) el.type = o.type;
            if (o.attr) el.attributes = { ...o.attr };
            return this.attachChild(el);
        }

        override empty(): void {
            for (const child of this.children) {
                if (child instanceof DomElement) child.parent = null;
            }
            super.empty();
            this.options = [];
        }

        appendChild(child: DomElement): DomElement {
            return this.attachChild(child);
        }

        remove(): void {
            if (!this.parent) return;
            this.parent.children = this.parent.children.filter(other => other !== this);
            this.parent = null;
        }

        setAttr(name: string, value: string | number | boolean | null): void {
            if (value === null) {
                delete this.attributes[name];
                return;
            }
            this.attributes[name] = String(value);
        }

        removeAttribute(name: string): void {
            delete this.attributes[name];
        }

        hasAttribute(name: string): boolean {
            return Object.prototype.hasOwnProperty.call(this.attributes, name);
        }

        instanceOf(_ctor: unknown): boolean {
            return true;
        }

        blur(): void {}

        override get textContent(): string {
            return super.textContent;
        }

        override set textContent(value: string) {
            this.setText(value);
        }

        get innerHTML(): string {
            return this.textContent;
        }

        private matchesSimpleSelector(el: FakeElement, part: string): boolean {
            const trimmed = part.trim();
            if (!trimmed) return false;
            if (trimmed.startsWith('.')) {
                return el.classList.contains(trimmed.slice(1));
            }
            const match = /^([a-z]*)\[([\w-]+)="([^"]*)"\]$/.exec(trimmed);
            if (match) {
                const [, tag, name, value] = match;
                return (!tag || el.tag === tag) && el.attributes[name] === value;
            }
            return el.tag === trimmed;
        }

        override querySelector(selector: string): DomElement | null {
            const parts = selector.split(',');
            return (this.all().find(el => parts.some(part => this.matchesSimpleSelector(el, part))) as DomElement | undefined) ?? null;
        }

        querySelectorAll(selector: string): DomElement[] {
            const parts = selector.split(',');
            return this.all().filter(el => parts.some(part => this.matchesSimpleSelector(el, part))) as DomElement[];
        }
    }

    class DomDropdown extends FakeDropdown {
        override selectEl = new DomElement('select');

        override addOption(value: string, label: string): this {
            super.addOption(value, label);
            this.selectEl.options = this.options.map(opt => ({ ...opt, text: opt.label }));
            return this;
        }

        override setValue(value: string): this {
            super.setValue(value);
            this.selectEl.value = value;
            return this;
        }

        setDisabled(disabled: boolean): this {
            this.selectEl.disabled = disabled;
            return this;
        }
    }

    class DomText {
        inputEl: DomElement;
        constructor(parent: DomElement) {
            this.inputEl = parent.createEl('input');
        }
        setPlaceholder(text: string): this {
            this.inputEl.placeholder = text;
            this.inputEl.setAttribute('placeholder', text);
            return this;
        }
        setValue(value: string): this {
            this.inputEl.value = value;
            this.inputEl.text = value;
            return this;
        }
        getValue(): string {
            return this.inputEl.value;
        }
        setDisabled(disabled: boolean): this {
            this.inputEl.disabled = disabled;
            return this;
        }
        onChange(_fn: (value: string) => unknown): this {
            return this;
        }
    }

    class DomExtraButton {
        extraSettingsEl: DomElement;
        constructor(parent: DomElement) {
            this.extraSettingsEl = parent.createEl('button');
        }
        setIcon(_icon: string): this { return this; }
        setTooltip(tip: string): this { this.extraSettingsEl.setAttribute('aria-label', tip); return this; }
        setDisabled(disabled: boolean): this { this.extraSettingsEl.disabled = disabled; return this; }
        onClick(fn: () => unknown): this {
            this.extraSettingsEl.addEventListener('click', () => { void fn(); });
            return this;
        }
    }

    class DomSetting {
        settingEl: DomElement;
        infoEl: DomElement;
        nameEl: DomElement;
        descEl: DomElement;
        controlEl: DomElement;
        dropdown: DomDropdown | null = null;
        toggle: FakeToggle | null = null;
        text: DomText | null = null;

        constructor(parent: DomElement) {
            this.settingEl = parent.createDiv('setting-item');
            this.infoEl = this.settingEl.createDiv('setting-item-info');
            this.nameEl = this.infoEl.createDiv('setting-item-name');
            this.descEl = this.infoEl.createDiv('setting-item-description');
            this.controlEl = this.settingEl.createDiv('setting-item-control');
        }

        setName(name: string): this { this.nameEl.setText(name); return this; }
        setDesc(desc: string): this { this.descEl.setText(desc); return this; }
        setHeading(): this { return this; }
        setClass(cls: string): this { this.settingEl.addClass(cls); return this; }
        setDisabled(disabled: boolean): this { this.settingEl.disabled = disabled; return this; }

        addDropdown(build: (dropdown: DomDropdown) => unknown): this {
            const dd = new DomDropdown();
            this.controlEl.appendChild(dd.selectEl);
            this.dropdown = dd;
            Object.assign(this.settingEl, { dropdown: dd });
            build(dd);
            return this;
        }

        addToggle(build: (toggle: FakeToggle & { toggleEl: DomElement }) => unknown): this {
            const toggle = Object.assign(new FakeToggle(), { toggleEl: this.controlEl.createDiv('checkbox-container') });
            this.toggle = toggle;
            build(toggle);
            return this;
        }

        addText(build: (text: DomText) => unknown): this {
            const text = new DomText(this.controlEl);
            this.text = text;
            build(text);
            return this;
        }

        addButton(build: (button: FakeButton) => unknown): this {
            build(new FakeButton(this.controlEl));
            return this;
        }

        addExtraButton(build: (button: DomExtraButton) => unknown): this {
            build(new DomExtraButton(this.controlEl));
            return this;
        }
    }

    return { DomElement, DomDropdown, DomText, DomSetting, FakeButton, FakeNotice };
});

vi.mock('../../../tests/mocks/obsidian', async original => {
    const actual = await original<typeof import('../../../tests/mocks/obsidian')>();
    const h = await harnessPromise;
    return {
        ...actual,
        Setting: h.DomSetting,
        ButtonComponent: h.FakeButton,
        DropdownComponent: h.DomDropdown,
        TextComponent: h.DomText,
        Notice: h.FakeNotice,
        setIcon: vi.fn(),
    };
});

vi.mock('../../utils/domTooltip', () => ({
    setAccessibleLabel: (el: FakeElement, label: string) => el.setAttribute('aria-label', label),
    withAccessibleLabel: <T extends FakeElement>(el: T, label: string): T => {
        el.setAttribute('aria-label', label);
        return el;
    },
    setTooltip: vi.fn(),
    withTooltip: <T>(el: T): T => el,
}));

// A test can hold the engine estimate open to finish it later, out of turn.
const aiClientControl = vi.hoisted(() => ({
    prepareRunEstimate: null as null | (() => Promise<unknown>),
}));

vi.mock('../../ai/runtime/aiClient', () => ({
    getAIClient: () => ({
        getRegistryModels: vi.fn(async () => []),
        refreshModelDataForAiOn: vi.fn(async () => {}),
        prepareRunEstimate: () => aiClientControl.prepareRunEstimate
            ? aiClientControl.prepareRunEstimate()
            : Promise.reject(new Error('No estimate in this test')),
    }),
}));

import { renderAiSection } from './AiSection';

async function mountAiSection(provider: 'anthropic' | 'openai' | 'google' | 'ollama' = 'anthropic', options: { enabled?: boolean } = {}) {
    const { DomElement } = await harnessPromise;
    vi.stubGlobal('HTMLElement', DomElement);
    type DomElementInstance = InstanceType<typeof DomElement>;
    type DomDropdownInstance = InstanceType<(Awaited<typeof harnessPromise>)['DomDropdown']>;

    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = provider;
    const container = new DomElement('div');
    const app = {
        vault: { getMarkdownFiles: () => [] },
        metadataCache: { getFileCache: () => null },
        secretStorage: {
            getSecret: vi.fn(async () => undefined),
            setSecret: vi.fn(async () => {}),
        },
    } as unknown as App;
    const plugin = {
        app,
        gossamerCacheWindows: new Map(),
        settings: {
            enableAiSceneAnalysis: options.enabled ?? false,
            aiSettings,
            books: [],
            activeBookId: '',
        },
        getActiveBookTitle: () => 'The Odyssey',
        saveSettings: vi.fn(async () => {}),
        onSettingChanged: vi.fn(),
        register: vi.fn(),
        registerDomEvent: vi.fn(),
        refreshCredentialPresence: vi.fn(async () => {}),
        getInquiryService: () => ({
            notifyAiSettingsChanged: vi.fn(),
            getCurrentCorpusSnapshotForSettings: () => null,
            getCurrentCorpusContext: () => null,
            openView: vi.fn(async () => { throw new Error('The Inquiry view could not be opened.'); }),
        }),
        getOutputProfileStore: () => ({
            listProfiles: () => [],
        }),
    } as unknown as RadialTimelinePlugin;

    const lifecycle = renderAiSection({
        app,
        plugin,
        containerEl: container as unknown as HTMLElement,
        addAiRelatedElement: () => {},
        toggleAiSettingsVisibility: () => {},
        refreshProviderDimming: () => {},
        scheduleKeyValidation: () => {},
        setProviderSections: () => {},
        setKeyInputRef: () => {},
        setOllamaConnectionInputs: () => {},
        isAiTabActive: () => false,
        setAiTabActivationHandler: () => {},
        localCheckMemory: { current: null },
    });

    const settle = async () => {
        for (let i = 0; i < 4; i += 1) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };

    const providerRow = () => {
        const el = container.querySelector('[data-ert-role="ai-setting:provider"]');
        if (!el) throw new Error('Missing [data-ert-role="ai-setting:provider"]');
        return el as DomElementInstance & { dropdown?: DomDropdownInstance };
    };
    // Everything still attached to the AI tab: a sentence written into a
    // detached element does not show up here, just as the author never sees it.
    const disclosure = (): string => container.content;

    return { container, aiSettings, lifecycle, settle, providerRow, disclosure };
}

describe('AI settings Provider privacy disclosure', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    it('shows the active cloud provider privacy disclosure on the AI tab when it opens', async () => {
        const view = await mountAiSection('anthropic');
        await view.settle();

        const text = view.disclosure();
        expect(text).toContain('Your manuscript text goes to Anthropic, under Anthropic’s terms.');
        expect(text).toContain('All estimates stay local.');
        view.lifecycle.dispose();
    });

    it('changes the visible disclosure on the AI tab for OpenAI, Google, and Local LLM', async () => {
        const view = await mountAiSection('anthropic');
        await view.settle();

        const dropdown = view.providerRow().dropdown!;

        await dropdown.choose('openai');
        await view.settle();
        expect(view.disclosure()).toContain('Your manuscript text goes to OpenAI, under OpenAI’s terms.');
        expect(view.disclosure()).toContain('All estimates stay local.');

        await dropdown.choose('google');
        await view.settle();
        expect(view.disclosure()).toContain('Your manuscript text goes to Google, under Google’s terms.');
        expect(view.disclosure()).toContain('Gemini unpaid services may use content for product improvement and human review');

        await dropdown.choose('ollama');
        await view.settle();
        expect(view.disclosure()).toContain('Selected material goes to the Local LLM server at your configured Base URL.');
        expect(view.disclosure()).not.toContain('Your manuscript text goes to');

        view.lifecycle.dispose();
    });
});

describe('AI settings Instrument Panel', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => {
        vi.unstubAllGlobals();
        aiClientControl.prepareRunEstimate = null;
    });

    it('keeps the engine readout on No API key when an older estimate finishes late', async () => {
        // The estimate started while the key was being checked finishes only
        // after the check found no key. Its model must not draw over the
        // readout that says the key is missing.
        const held: Array<(value: unknown) => void> = [];
        aiClientControl.prepareRunEstimate = () => new Promise(resolve => { held.push(resolve); });
        const view = await mountAiSection('anthropic', { enabled: true });
        await view.settle();

        const model = () => view.container.querySelector('.ert-ai-resolved-preview-model')!.content;
        expect(model()).toBe('No API key');
        expect(held.length).toBeGreaterThan(0);

        held.forEach(resolve => resolve({
            ok: true,
            estimate: {
                model: { id: 'claude-opus-5-5', alias: 'claude-opus-5-5', label: 'Claude Opus 5.5', contextWindow: 200000, status: 'stable' },
                effectiveInputCeiling: 150000,
                maxInputTokens: 150000,
                maxOutputTokens: 8000
            }
        }));
        await view.settle();

        expect(model()).toBe('No API key');
        view.lifecycle.dispose();
    });

    const tagText = (container: FakeElement): string | null => {
        const tag = (container as unknown as { querySelector(sel: string): FakeElement | null }).querySelector('.ert-modal-tag');
        return tag ? tag.content : null;
    };

    it('keeps the enable-features deep link on the row that holds the AI switch', async () => {
        const view = await mountAiSection('anthropic');
        await view.settle();

        const row = view.container.querySelector('[data-ert-role="ai-setting:enable-features"]');
        expect(row).not.toBeNull();
        expect(row!.querySelector('.checkbox-container')).not.toBeNull();
        view.lifecycle.dispose();
    });

    it('marks the title bar Off while AI features are off', async () => {
        const view = await mountAiSection('anthropic', { enabled: false });
        await view.settle();

        expect(tagText(view.container)).toBe('Off');
        view.lifecycle.dispose();
    });

    it('asks the author to open Inquiry, naming the book, before the book is measured', async () => {
        const view = await mountAiSection('ollama', { enabled: true });
        await view.settle();

        const zone = view.container.querySelector('[data-ert-role="ai-setting:large-manuscript-handling"]');
        const notice = zone!.querySelector('.ert-ai-corpus-notice');
        expect(zone!.classList.contains('ert-settings-hidden')).toBe(false);
        expect(notice!.classList.contains('ert-settings-hidden')).toBe(false);
        expect(notice!.content).toContain('Open Inquiry to measure The Odyssey. While Inquiry is open');
        view.lifecycle.dispose();
    });

    it('says Inquiry could not open, and lets the author try again, when Open Inquiry fails', async () => {
        const view = await mountAiSection('ollama', { enabled: true });
        await view.settle();

        const button = view.container.buttonNamed('Open Inquiry');
        await button.click();
        await view.settle();

        expect(notices).toContain('The Inquiry view could not open.');
        expect(button.disabled).toBe(false);
        view.lifecycle.dispose();
    });

    it('hides What gets sent to the AI while the cloud provider has no key', async () => {
        const view = await mountAiSection('anthropic', { enabled: true });
        await view.settle();

        const zone = view.container.querySelector('[data-ert-role="ai-setting:large-manuscript-handling"]');
        expect(zone!.classList.contains('ert-settings-hidden')).toBe(true);
        expect(tagText(view.container)).toBe('No key');
        view.lifecycle.dispose();
    });

    it('opens Inquiry and refreshes What gets sent in place when Open Inquiry is clicked', async () => {
        let viewReady = false;
        let corpusOpen = false;
        const whenOpened = vi.fn(async () => {
            viewReady = true;
            return true;
        });
        const openView = vi.fn(async () => {
            corpusOpen = true;
            await whenOpened();
        });
        const sceneFile = new TFile('Book 1/01 Scene.md');
        const { DomElement } = await harnessPromise;
        vi.stubGlobal('HTMLElement', DomElement);
        const aiSettings = buildDefaultAiSettings();
        aiSettings.provider = 'ollama';
        const container = new DomElement('div');
        const app = {
            vault: {
                getMarkdownFiles: () => [sceneFile],
                getAbstractFileByPath: (p: string) => (p === sceneFile.path ? sceneFile : null),
                cachedRead: async () => 'x'.repeat(20000),
            },
            metadataCache: { getFileCache: () => null },
            secretStorage: { getSecret: vi.fn(async () => undefined), setSecret: vi.fn(async () => {}) },
        } as unknown as App;
        const plugin = {
            app,
            gossamerCacheWindows: new Map(),
            settings: { enableAiSceneAnalysis: true, aiSettings, books: [], activeBookId: '' },
            getActiveBookTitle: () => 'The Odyssey',
            getSceneData: async () => [],
            saveSettings: vi.fn(async () => {}),
            onSettingChanged: vi.fn(),
            register: vi.fn(),
            registerDomEvent: vi.fn(),
            refreshCredentialPresence: vi.fn(async () => {}),
            getInquiryService: () => ({
                openView,
                notifyAiSettingsChanged: vi.fn(),
                getCurrentCorpusContext: () => (corpusOpen && viewReady ? {
                    scope: 'book',
                    activeBookId: 'b1',
                    scopeLabel: 'B1',
                    manifestEntries: [{ path: sceneFile.path, mtime: 1, class: 'scene', mode: 'full', isTarget: false }],
                    requestTokens: 0,
                    corpus: {
                        sceneCount: 1,
                        outlineCount: 0,
                        referenceCount: 0,
                        evidenceChars: 0,
                        estimatedTokens: 0,
                        method: 'rt_pending',
                        breakdown: { scenesTokens: 0, outlineTokens: 0, referenceTokens: 0 },
                    },
                } : null),
            }),
            getOutputProfileStore: () => ({ listProfiles: () => [], predictExpectedOutput: () => null }),
        } as unknown as RadialTimelinePlugin;

        const lifecycle = renderAiSection({
            app,
            plugin,
            containerEl: container as unknown as HTMLElement,
            addAiRelatedElement: () => {},
            toggleAiSettingsVisibility: () => {},
            refreshProviderDimming: () => {},
            scheduleKeyValidation: () => {},
            setProviderSections: () => {},
            setKeyInputRef: () => {},
            setOllamaConnectionInputs: () => {},
            isAiTabActive: () => false,
            setAiTabActivationHandler: () => {},
            localCheckMemory: { settingsKey: null, report: null, error: null, lastValidatedAt: null, discovery: null },
        });
        for (let i = 0; i < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 0));

        const zone = container.querySelector('[data-ert-role="ai-setting:large-manuscript-handling"]')!;
        const notice = zone.querySelector('.ert-ai-corpus-notice')!;
        expect(notice.classList.contains('ert-settings-hidden')).toBe(false);

        await container.buttonNamed('Open Inquiry').click();
        for (let i = 0; i < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 0));

        expect(openView).toHaveBeenCalledOnce();
        expect(whenOpened).toHaveBeenCalledOnce();
        expect(notice.classList.contains('ert-settings-hidden')).toBe(true);
        expect(zone.querySelector('.ert-ai-capacity-grid')!.classList.contains('ert-settings-hidden')).toBe(false);
        expect(zone.querySelector('.ert-ai-cost-fold')!.classList.contains('ert-settings-hidden')).toBe(true);
        const inquiryScenesLine = zone.querySelector('.ert-ai-capacity-cell')!.querySelectorAll('.ert-ai-capacity-line')
            .find(line => line.content.includes('Scenes (1)'))?.content;
        expect(inquiryScenesLine).toContain('~5k');
        lifecycle.dispose();
    });

    it('keeps inactive cloud provider credential blocks out of bulk AI visibility toggles and clears the 1s timer on dispose', async () => {
        const clearSpy = vi.spyOn(globalThis, 'clearInterval');
        const { DomElement } = await harnessPromise;
        vi.stubGlobal('HTMLElement', DomElement);
        const aiRelated: FakeElement[] = [];
        let providerSections: Record<string, HTMLElement | undefined> = {};
        const aiSettings = buildDefaultAiSettings();
        aiSettings.provider = 'anthropic';
        const container = new DomElement('div');
        const app = {
            vault: { getMarkdownFiles: () => [] },
            metadataCache: { getFileCache: () => null },
            secretStorage: { getSecret: vi.fn(async () => 'sk-ant-valid-123456'), setSecret: vi.fn(async () => {}) },
        } as unknown as App;
        const plugin = {
            app,
            gossamerCacheWindows: new Map(),
            settings: { enableAiSceneAnalysis: true, aiSettings, books: [], activeBookId: '' },
            getActiveBookTitle: () => 'The Odyssey',
            saveSettings: vi.fn(async () => {}),
            onSettingChanged: vi.fn(),
            register: vi.fn(),
            registerDomEvent: vi.fn(),
            refreshCredentialPresence: vi.fn(async () => {}),
            getInquiryService: () => ({ notifyAiSettingsChanged: vi.fn(), getCurrentCorpusContext: () => null }),
            getOutputProfileStore: () => ({ listProfiles: () => [] }),
        } as unknown as RadialTimelinePlugin;

        const lifecycle = renderAiSection({
            app,
            plugin,
            containerEl: container as unknown as HTMLElement,
            addAiRelatedElement: el => aiRelated.push(el as unknown as FakeElement),
            toggleAiSettingsVisibility: show => {
                aiRelated.forEach(el => {
                    el.classList.toggle('ert-settings-hidden', !show);
                    el.classList.toggle('ert-settings-visible', show);
                });
            },
            refreshProviderDimming: () => {
                (['anthropic', 'google', 'openai'] as const).forEach(key => {
                    const el = providerSections[key] as unknown as FakeElement | undefined;
                    if (!el) return;
                    el.classList.toggle('ert-settings-hidden', key !== aiSettings.provider);
                    el.classList.toggle('ert-settings-visible', key === aiSettings.provider);
                });
            },
            scheduleKeyValidation: () => {},
            setProviderSections: sections => { providerSections = sections; },
            setKeyInputRef: () => {},
            setOllamaConnectionInputs: () => {},
            isAiTabActive: () => false,
            setAiTabActivationHandler: () => {},
            localCheckMemory: { settingsKey: null, report: null, error: null, lastValidatedAt: null, discovery: null },
        });

        const googleEl = providerSections.google as unknown as FakeElement;
        const openaiEl = providerSections.openai as unknown as FakeElement;
        expect(googleEl.classList.contains('ert-settings-hidden')).toBe(true);
        expect(openaiEl.classList.contains('ert-settings-hidden')).toBe(true);

        const clearsBefore = clearSpy.mock.calls.length;
        lifecycle.dispose();
        expect(clearSpy.mock.calls.length).toBeGreaterThan(clearsBefore);
        clearSpy.mockRestore();
    });

    it('refreshes forecasts when the author switches Editorial role template', async () => {
        const { DomElement } = await harnessPromise;
        vi.stubGlobal('HTMLElement', DomElement);
        const aiSettings = buildDefaultAiSettings();
        aiSettings.provider = 'ollama';
        aiSettings.roleTemplates = [
            { id: 'short-role', name: 'Short Role', prompt: 'x'.repeat(800) },
            { id: 'long-scholar', name: 'Long Scholar', prompt: 'x'.repeat(12000) },
        ];
        aiSettings.roleTemplateId = 'short-role';
        const container = new DomElement('div');
        const app = {
            vault: { getMarkdownFiles: () => [] },
            metadataCache: { getFileCache: () => null },
            secretStorage: { getSecret: vi.fn(async () => undefined), setSecret: vi.fn(async () => {}) },
        } as unknown as App;
        const plugin = {
            app,
            gossamerCacheWindows: new Map(),
            settings: { enableAiSceneAnalysis: true, aiSettings, books: [], activeBookId: '' },
            getActiveBookTitle: () => 'The Odyssey',
            getSceneData: async () => [],
            saveSettings: vi.fn(async () => {}),
            onSettingChanged: vi.fn(),
            register: vi.fn(),
            registerDomEvent: vi.fn(),
            refreshCredentialPresence: vi.fn(async () => {}),
            getInquiryService: () => ({
                notifyAiSettingsChanged: vi.fn(),
                getCurrentCorpusContext: () => ({
                    scope: 'book',
                    activeBookId: 'b1',
                    scopeLabel: 'The Odyssey',
                    manifestEntries: [],
                    requestTokens: 12000,
                    corpus: {
                        sceneCount: 24,
                        outlineCount: 1,
                        referenceCount: 0,
                        estimatedTokens: 10000,
                        breakdown: { scenesTokens: 9500, outlineTokens: 500, referenceTokens: 0 },
                    },
                }),
            }),
            getOutputProfileStore: () => ({ listProfiles: () => [], predictExpectedOutput: () => null }),
        } as unknown as RadialTimelinePlugin;

        const lifecycle = renderAiSection({
            app,
            plugin,
            containerEl: container as unknown as HTMLElement,
            addAiRelatedElement: () => {},
            toggleAiSettingsVisibility: () => {},
            refreshProviderDimming: () => {},
            scheduleKeyValidation: () => {},
            setProviderSections: () => {},
            setKeyInputRef: () => {},
            setOllamaConnectionInputs: () => {},
            isAiTabActive: () => false,
            setAiTabActivationHandler: () => {},
            localCheckMemory: { settingsKey: null, report: null, error: null, lastValidatedAt: null, discovery: null },
        });
        for (let i = 0; i < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 0));

        const cells = container.querySelectorAll('.ert-ai-capacity-cell');
        expect(cells).toHaveLength(2);
        const inquiryRoleLine = () => cells[0].querySelectorAll('.ert-ai-capacity-line')
            .find(line => line.content.includes('AI role template (author-defined)'))?.content;
        const gossamerRoleLine = () => cells[1].querySelectorAll('.ert-ai-capacity-line')
            .find(line => line.content.includes('Neutral scoring role'))?.content;
        expect(inquiryRoleLine()).toContain('~0.2k');
        expect(gossamerRoleLine()).toContain('~0.1k');
        expect(gossamerRoleLine()).not.toContain('~0.2k');

        const defaultsZone = container.querySelector('[data-ert-role="ai-setting:configuration"]')!;
        const roleRow = defaultsZone.querySelector('.setting-item') as FakeElement & { dropdown?: InstanceType<(Awaited<typeof harnessPromise>)['DomDropdown']> };
        await roleRow.dropdown!.choose('long-scholar');
        for (let i = 0; i < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 0));

        expect(inquiryRoleLine()).toContain('~3k');
        expect(gossamerRoleLine()).toContain('~0.1k');
        expect(gossamerRoleLine()).not.toContain('~3k');
        lifecycle.dispose();
    });
});
