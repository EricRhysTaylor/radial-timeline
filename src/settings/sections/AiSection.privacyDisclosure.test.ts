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

        getAttributeNames(): string[] {
            return Object.keys(this.attributes);
        }

        nodeType = 1;
        get tagName(): string {
            return this.tag.toUpperCase();
        }

        instanceOf(_ctor: unknown): boolean {
            return true;
        }

        private domListeners = new Map<string, Array<(evt?: unknown) => void>>();

        override addEventListener(type: string, listener: (evt?: unknown) => void): void {
            this.domListeners.set(type, [...(this.domListeners.get(type) ?? []), listener]);
        }

        override removeEventListener(type: string, listener: (evt?: unknown) => void): void {
            this.domListeners.set(type, (this.domListeners.get(type) ?? []).filter(other => other !== listener));
        }

        override click(): void {
            if (this.disabled) throw new Error(`The "${this.content}" button is disabled.`);
            for (const listener of this.domListeners.get('click') ?? []) listener({});
        }

        blur(): void {
            for (const listener of this.domListeners.get('blur') ?? []) listener({});
        }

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
            Object.assign(this.settingEl, { toggle });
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

const keyValidationControl = vi.hoisted(() => ({
    validate: vi.fn(async () => ({ state: 'ready' as const, detail: '' })),
}));

vi.mock('../../ai/credentials/keyValidation', () => ({
    validateProviderKeyQuick: (...args: unknown[]) => keyValidationControl.validate(...(args as [])),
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

// A test can stand in for the local server search and finish it when it likes.
const localProbeControl = vi.hoisted(() => ({
    probe: null as null | (() => Promise<unknown[]>),
}));

vi.mock('../../ai/localLlm/detection', async original => {
    const actual = await original<typeof import('../../ai/localLlm/detection')>();
    return {
        ...actual,
        probeLocalServers: (...args: Parameters<typeof actual.probeLocalServers>) => localProbeControl.probe
            ? localProbeControl.probe()
            : actual.probeLocalServers(...args),
    };
});

import { NOTE_CHANGE_RECHECK_DELAY_MS, renderAiSection } from './AiSection';

async function mountAiSection(
    provider: 'anthropic' | 'openai' | 'google' | 'ollama' = 'anthropic',
    options: { enabled?: boolean; isAiTabActive?: () => boolean; key?: string } = {}
) {
    const { DomElement } = await harnessPromise;
    vi.stubGlobal('HTMLElement', DomElement);
    type DomElementInstance = InstanceType<typeof DomElement>;
    type DomDropdownInstance = InstanceType<(Awaited<typeof harnessPromise>)['DomDropdown']>;

    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = provider;
    const container = new DomElement('div');
    // Every note change Obsidian reports, as Summary scene refresh saves scenes.
    const noteChangeListeners: Array<() => void> = [];
    const app = {
        vault: { getMarkdownFiles: () => [] },
        metadataCache: {
            getFileCache: () => null,
            on: (name: string, listener: () => void) => {
                if (name === 'changed') noteChangeListeners.push(listener);
                return { name, listener };
            },
            offref: () => {},
        },
        secretStorage: {
            getSecret: vi.fn(async () => options.key),
            setSecret: vi.fn(async () => {}),
        },
    } as unknown as App;
    const noteChanged = (): void => noteChangeListeners.forEach(listener => listener());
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

    let tabActivationHandler: (() => void) | null = null;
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
        isAiTabActive: options.isAiTabActive ?? (() => false),
        setAiTabActivationHandler: handler => { tabActivationHandler = handler; },
        localCheckMemory: { current: null },
    });
    const openAiTab = (): void => tabActivationHandler?.();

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

    return { container, aiSettings, plugin, lifecycle, settle, providerRow, disclosure, noteChanged, openAiTab };
}

describe('AI settings Provider privacy disclosure', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    it('offers Auto and the current public OpenAI models, including explicit premium and economy choices', async () => {
        const view = await mountAiSection('openai', { enabled: true, key: 'fixture-key' });
        await view.settle();
        const row = view.container.querySelector('[data-ert-role="ai-setting:model-override"]')!;
        const { dropdown } = row as typeof row & { dropdown: { options: Array<{ value: string }>; value: string } };
        expect(dropdown.value).toBe('auto');
        expect([...new Set(dropdown.options.map(option => option.value))]).toEqual([
            'auto', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna'
        ]);
        view.lifecycle.dispose();
    });

    it('names Auto models by feature and never pins a provider default', async () => {
        const view = await mountAiSection('anthropic', { enabled: true, key: 'fixture-key' });
        await view.settle();
        const row = view.container.querySelector('[data-ert-role="ai-setting:model-override"]')!;
        expect(row.content).toContain('Claude Opus 5.6 at High');
        expect(row.content).toContain('Claude Haiku 5.5');
        const control = row as typeof row & { dropdown: { choose(value: string): Promise<void> } };
        await control.dropdown.choose('claude-sonnet-5-6');
        await view.settle();
        expect(view.plugin.settings.aiSettings?.modelPolicy).toEqual({ type: 'pinned', pinnedAlias: 'claude-sonnet-5-6' });
        await view.providerRow().dropdown!.choose('openai');
        await view.settle();
        expect(view.plugin.settings.aiSettings?.modelPolicy.type).toBe('latestStable');
        expect(row.content).toContain('GPT-6.2 Sol at High');
        expect(row.content).toContain('GPT-6 Luna');
        view.lifecycle.dispose();
    });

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
        keyValidationControl.validate.mockReset().mockResolvedValue({ state: 'ready', detail: '' });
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

    it('keeps the offline model comparisons visible with Local LLM', async () => {
        const view = await mountAiSection('ollama', { enabled: true });
        try {
            await view.settle();
            const panel = view.container.querySelector('.ert-ai-defaults-fold--tests');
            expect(panel?.classList.contains('ert-settings-hidden')).toBe(false);
            expect(panel?.querySelectorAll('.ert-ai-model-tests')).toHaveLength(2);
        } finally {
            view.lifecycle.dispose();
        }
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
        // Eric, 2026-12-15: the key setup says where the key is kept, and
        // nothing about where it is not.
        expect(view.disclosure()).toContain('It is stored only in Obsidian secret storage on this device.');
        expect(view.disclosure()).toContain('Saved privately on this device. Paste a key, then click outside this field or press Enter/Return to save or replace it.');
        expect(view.disclosure()).not.toContain('settings file');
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

    it('progressively reveals controls from No-key to Ready, keeps Claude Opus 5.5 across AI off/on toggles, and isolates a missing Inquiry summary with direct fix actions', async () => {
        const { DomElement } = await harnessPromise;
        const { setTooltip } = await import('../../utils/domTooltip');
        const { BUILTIN_MODELS } = await import('../../ai/registry/builtinModels');
        vi.stubGlobal('HTMLElement', DomElement);

        const opusModel = BUILTIN_MODELS.find(m => m.id === 'claude-opus-5-5')!;
        aiClientControl.prepareRunEstimate = async () => ({
            ok: true,
            estimate: {
                model: opusModel,
                effectiveInputCeiling: 630_000,
                maxInputTokens: 700_000,
                maxOutputTokens: 57_600,
            },
        });

        const secrets = new Map<string, string>();
        let missingSummary = true;
        let corpusLoaded = false;
        let tabActivationHandler: (() => void) | null = null;
        const revealInquirySource = vi.fn();

        const sceneFile = new TFile('Book 1 Shail + Trisan/8 Shail at Clinic.md');
        const aiSettings = buildDefaultAiSettings();
        aiSettings.provider = 'anthropic';
        aiSettings.modelPolicy = { type: 'latestStable' };

        const container = new DomElement('div');
        const aiRelated: FakeElement[] = [];
        const app = {
            vault: {
                getMarkdownFiles: () => [sceneFile],
                getAbstractFileByPath: (p: string) => (p === sceneFile.path ? sceneFile : null),
                cachedRead: async () => 'x'.repeat(20_000),
                read: async () => 'x'.repeat(20_000),
            },
            metadataCache: {
                getFileCache: () => ({
                    frontmatter: missingSummary
                        ? { SceneNumber: 8 }
                        : { SceneNumber: 8, Summary: 'Shail arrives at the clinic and confronts the diagnosis.' },
                }),
            },
            secretStorage: {
                getSecret: vi.fn(async (id: string) => secrets.get(id) ?? secrets.get(id.replace(/\./g, '-'))),
                setSecret: vi.fn(async (id: string, value: string) => { secrets.set(id, value); }),
            },
        } as unknown as App;

        const plugin = {
            app,
            settingsTab: { revealInquirySource },
            gossamerCacheWindows: new Map(),
            settings: { enableAiSceneAnalysis: true, aiSettings, sourcePath: 'Book 1 Shail + Trisan', books: [], activeBookId: '' },
            getActiveBookTitle: () => 'Book 1 Shail + Trisan',
            getSceneData: async () => [{ itemType: 'Scene', path: sceneFile.path, title: '8 Shail at Clinic', sceneNumber: 8 }],
            saveSettings: vi.fn(async () => {}),
            onSettingChanged: vi.fn(),
            register: vi.fn(),
            registerDomEvent: vi.fn(),
            refreshCredentialPresence: vi.fn(async () => {}),
            getInquiryService: () => ({
                notifyAiSettingsChanged: vi.fn(),
                getCurrentCorpusContext: () => (corpusLoaded ? {
                    scope: 'book',
                    activeBookId: 'b1',
                    scopeLabel: 'Book 1 Shail + Trisan',
                    manifestEntries: [{ path: sceneFile.path, mtime: 1, class: 'scene', mode: 'summary', isTarget: false }],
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

        let keyInputRef: FakeElement | undefined;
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
            refreshProviderDimming: () => {},
            scheduleKeyValidation: () => {},
            setProviderSections: () => {},
            setKeyInputRef: (prov, input) => { if (prov === 'anthropic') keyInputRef = input as unknown as FakeElement; },
            setOllamaConnectionInputs: () => {},
            isAiTabActive: () => true,
            setAiTabActivationHandler: handler => { tabActivationHandler = handler; },
            localCheckMemory: { settingsKey: null, report: null, error: null, lastValidatedAt: null, discovery: null },
        });
        const settle = async () => {
            for (let i = 0; i < 8; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
        };
        await settle();

        // 1. No-key state: focused setup card; redundant preview box, Model row, What gets sent, and Refresh summaries are hidden; defaults folds are collapsed.
        const previewFrame = container.querySelector('[data-ert-role="ai-setting:resolved-model-preview"]')!;
        const modelRow = container.querySelector('[data-ert-role="ai-setting:model-override"]')!;
        const payloadZone = container.querySelector('[data-ert-role="ai-setting:large-manuscript-handling"]')!;
        const defaultsZone = container.querySelector('[data-ert-role="ai-setting:configuration"]')!;
        const keyContainer = container.querySelector('.ert-ai-engine-key')!;
        expect(previewFrame.classList.contains('ert-settings-hidden')).toBe(true);
        expect(modelRow.classList.contains('ert-settings-hidden')).toBe(true);
        expect(payloadZone.classList.contains('ert-settings-hidden')).toBe(true);
        expect(keyContainer.classList.contains('is-setup-card')).toBe(true);
        const defaultFolds = defaultsZone.querySelectorAll('.ert-ai-defaults-fold');
        expect(defaultFolds.length).toBe(2);
        expect((defaultFolds[0] as unknown as { open: boolean }).open).toBe(false);
        expect((defaultFolds[1] as unknown as { open: boolean }).open).toBe(false);

        // 2. Enter Anthropic key -> reveals Claude Opus 5.5, Model, and What gets sent.
        expect(keyInputRef).toBeDefined();
        (keyInputRef as unknown as { value: string; blur(): void }).value = ['valid', 'anthropic', 'key', '123456'].join('-');
        (keyInputRef as unknown as { blur(): void }).blur();
        await settle();

        expect(previewFrame.classList.contains('ert-settings-hidden')).toBe(false);
        expect(container.querySelector('.ert-ai-resolved-preview-model')!.content).toBe('Claude Opus 5.5');
        expect(modelRow.classList.contains('ert-settings-hidden')).toBe(false);
        expect(keyContainer.classList.contains('is-setup-card')).toBe(false);
        expect(payloadZone.classList.contains('ert-settings-hidden')).toBe(false);

        // 3. Turn AI off, open Inquiry on a book with a missing summary, and immediately turn AI back on (<10s).
        const enableRow = container.querySelector('[data-ert-role="ai-setting:enable-features"]')! as FakeElement & { toggle?: { flip(next: boolean): Promise<void> } };
        await enableRow.toggle!.flip(false); // off
        await settle();
        expect(enableRow.classList.contains('is-ai-off')).toBe(true);

        corpusLoaded = true;
        vi.mocked(setTooltip).mockClear();
        await enableRow.toggle!.flip(true); // back on within <10s
        await settle();

        // Engine MUST stay Claude Opus 5.5 (never "No eligible model")!
        expect(container.querySelector('.ert-ai-resolved-preview-model')!.content).toBe('Claude Opus 5.5');

        // Gossamer card stays healthy (~5k full scene text); Inquiry card isolates the summary error and gives fix actions!
        const [inquiryCell, gossamerCell] = container.querySelectorAll('.ert-ai-capacity-cell');
        expect(gossamerCell.content).toContain('Scenes (1)');
        expect(gossamerCell.content).toContain('~5k');
        expect(gossamerCell.content).not.toContain('Failed');

        expect(inquiryCell.content).toContain('Selected Inquiry Summary is missing');
        expect(inquiryCell.content).not.toContain('Inquiry transparency forecast failed:');

        // Stale tooltip on capacityInquiryToken was explicitly cleared via setTooltip(..., '')
        const inquiryTokenEl = inquiryCell.querySelector('.ert-ai-capacity-meta')!;
        expect(vi.mocked(setTooltip).mock.calls.some(([el, tip]) => el === inquiryTokenEl && tip === '')).toBe(true);

        // Direct action link jumps to Settings -> Inquiry -> Sources & corpus -> Material rules
        const fixSourcesBtn = inquiryCell.all().find(el => el.tag === 'button' && el.text === 'Inquiry sources →');
        expect(fixSourcesBtn).toBeDefined();
        fixSourcesBtn!.click();
        expect(revealInquirySource).toHaveBeenCalledWith('material-rules');
        const refreshSummariesBtn = inquiryCell.all().find(el => el.tag === 'button' && el.text === 'Refresh summaries…');
        expect(refreshSummariesBtn).toBeDefined();

        // 4. Replacing the key while offline (network_blocked) keeps the Engine readout visible ("Anthropic unreachable") without .is-setup-card; replacing with a rejected key hides the readout and restores .is-setup-card.
        const clickReplaceIfShown = () => {
            const replaceBtn = keyContainer.all().find(el => el.tag === 'button' && el.text.startsWith('Replace key'));
            replaceBtn?.click();
        };
        keyValidationControl.validate.mockResolvedValueOnce({ state: 'network_blocked', detail: 'offline' });
        clickReplaceIfShown();
        (keyInputRef as unknown as { value: string; blur(): void }).value = ['offline', 'anthropic', 'key', '123456'].join('-');
        (keyInputRef as unknown as { blur(): void }).blur();
        await settle();
        expect(previewFrame.classList.contains('ert-settings-hidden')).toBe(false);
        expect(container.querySelector('.ert-ai-resolved-preview-model')!.content).toContain('unreachable');
        expect(keyContainer.classList.contains('is-setup-card')).toBe(false);

        keyValidationControl.validate.mockResolvedValueOnce({ state: 'rejected', detail: '401' });
        clickReplaceIfShown();
        (keyInputRef as unknown as { value: string; blur(): void }).value = ['rejected', 'anthropic', 'key', '123456'].join('-');
        (keyInputRef as unknown as { blur(): void }).blur();
        await settle();
        expect(previewFrame.classList.contains('ert-settings-hidden')).toBe(true);
        expect(modelRow.classList.contains('ert-settings-hidden')).toBe(true);
        expect(keyContainer.classList.contains('is-setup-card')).toBe(true);

        // 5. Restoring a valid key and fixing the summary refreshes Inquiry cleanly.
        keyValidationControl.validate.mockResolvedValue({ state: 'ready', detail: '' });
        (keyInputRef as unknown as { value: string; blur(): void }).value = ['valid', 'anthropic', 'key', '654321'].join('-');
        (keyInputRef as unknown as { blur(): void }).blur();
        missingSummary = false;
        tabActivationHandler?.();
        await settle();
        expect(inquiryCell.content).toContain('~0k');
        expect(inquiryCell.content).not.toContain('Selected Inquiry Summary is missing');

        lifecycle.dispose();
    });
});

describe('AI settings checks only while the author looks', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        aiClientControl.prepareRunEstimate = null;
    });

    const FIXTURE_KEY = ['sk', 'ant', 'fixture', '123456'].join('-');
    // Each full check of the panel asks the engine for an estimate once.
    const countChecks = () => {
        const estimate = vi.fn(() => Promise.reject(new Error('No estimate in this test')));
        aiClientControl.prepareRunEstimate = estimate;
        return () => estimate.mock.calls.length;
    };

    it('does not re-check the hidden AI tab when the active book changes, and checks when the tab opens', async () => {
        // Inquiry is open and the author saves a Title on the Core tab.
        let aiTabShown = false;
        const checks = countChecks();
        const view = await mountAiSection('anthropic', { enabled: true, isAiTabActive: () => aiTabShown, key: FIXTURE_KEY });
        await view.settle();
        const before = checks();

        view.lifecycle.refreshActiveBook();
        await view.settle();
        expect(checks()).toBe(before);

        aiTabShown = true;
        view.openAiTab();
        await view.settle();
        expect(checks()).toBeGreaterThan(before);
        view.lifecycle.dispose();
    });

    it('checks once after Summary scene refresh pauses, not once per saved scene', async () => {
        const checks = countChecks();
        const view = await mountAiSection('anthropic', { enabled: true, isAiTabActive: () => true, key: FIXTURE_KEY });
        await view.settle();
        const before = checks();

        // Three scenes saved 0.4 s apart, then a second of quiet.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        view.noteChanged();
        vi.advanceTimersByTime(400);
        view.noteChanged();
        vi.advanceTimersByTime(400);
        view.noteChanged();
        vi.advanceTimersByTime(1000);
        vi.useRealTimers();
        await view.settle();
        expect(checks()).toBe(before);

        // The trailing check runs once the saves have paused long enough.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        view.noteChanged();
        vi.advanceTimersByTime(NOTE_CHANGE_RECHECK_DELAY_MS);
        vi.useRealTimers();
        await view.settle();
        expect(checks()).toBe(before + 1);
        view.lifecycle.dispose();
    });

    it('does not check a hidden AI tab when notes change', async () => {
        const checks = countChecks();
        const view = await mountAiSection('anthropic', { enabled: true, isAiTabActive: () => false, key: FIXTURE_KEY });
        await view.settle();
        const before = checks();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        view.noteChanged();
        vi.advanceTimersByTime(NOTE_CHANGE_RECHECK_DELAY_MS * 2);
        vi.useRealTimers();
        await view.settle();
        expect(checks()).toBe(before);
        view.lifecycle.dispose();
    });

    it('checks once when the author leaves the AI tab after a note change and comes back within 1.5 s', async () => {
        let aiTabShown = true;
        const checks = countChecks();
        const view = await mountAiSection('anthropic', { enabled: true, isAiTabActive: () => aiTabShown, key: FIXTURE_KEY });
        await view.settle();
        const before = checks();

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        view.noteChanged();
        vi.advanceTimersByTime(500);
        aiTabShown = false; // Core tab
        vi.advanceTimersByTime(300);
        aiTabShown = true; // back to AI: opening the tab checks the panel
        view.openAiTab();
        vi.advanceTimersByTime(NOTE_CHANGE_RECHECK_DELAY_MS * 2);
        vi.useRealTimers();
        await view.settle();
        expect(checks()).toBe(before + 1);
        view.lifecycle.dispose();
    });
});

describe('AI settings title bar pill', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    const pill = (container: FakeElement) =>
        (container as unknown as { querySelector(sel: string): FakeElement | null }).querySelector('.ert-modal-tag');
    const enableDescription = (container: FakeElement): string => {
        const row = (container as unknown as { querySelector(sel: string): FakeElement | null })
            .querySelector('[data-ert-role="ai-setting:enable-features"]')!;
        return (row as unknown as { querySelector(sel: string): FakeElement | null })
            .querySelector('.setting-item-description')!.content;
    };
    const enableName = (container: FakeElement): string => {
        const row = (container as unknown as { querySelector(sel: string): FakeElement | null })
            .querySelector('[data-ert-role="ai-setting:enable-features"]')!;
        return (row as unknown as { querySelector(sel: string): FakeElement | null })
            .querySelector('.setting-item-name')!.content;
    };

    it('says OFF (muted) or ON (green) next to AI, follows the switch at once, and does not repeat it below', async () => {
        const view = await mountAiSection('anthropic', { enabled: false, key: ['sk', 'ant', 'fixture', '123456'].join('-') });
        await view.settle();

        expect(pill(view.container)!.content).toBe('Off');
        expect(pill(view.container)!.classList.contains('ert-modal-tag--ok')).toBe(false);
        // Eric, 2026-12-15: the name says what the switch does from where it
        // stands: "Enable AI features" while off, "AI features enabled" while on.
        expect(enableName(view.container)).toBe('Enable AI features');
        expect(enableDescription(view.container)).toBe('Saved Inquiry briefings, Pulse notes and Gossamer scores stay available to read.');

        const row = view.container.querySelector('[data-ert-role="ai-setting:enable-features"]') as unknown as { toggle: { flip(next: boolean): Promise<void> } };
        const turningOn = row.toggle.flip(true);
        // The name changes the moment the switch flips, before the save finishes.
        expect(enableName(view.container)).toBe('AI features enabled');
        await turningOn;
        // Before the key check answers, the pill says On but stays muted.
        expect(pill(view.container)!.content).toBe('On');
        expect(pill(view.container)!.classList.contains('ert-modal-tag--ok')).toBe(false);
        await view.settle();
        expect(pill(view.container)!.content).toBe('On');
        expect(pill(view.container)!.classList.contains('ert-modal-tag--ok')).toBe(true);
        expect(enableName(view.container)).toBe('AI features enabled');
        expect(enableDescription(view.container)).toBe('Inquiry, Pulse, Gossamer and scene summaries can send manuscript text to the provider below.');

        const turningOff = row.toggle.flip(false);
        expect(enableName(view.container)).toBe('Enable AI features');
        await turningOff;
        expect(pill(view.container)!.content).toBe('Off');
        expect(pill(view.container)!.classList.contains('ert-modal-tag--ok')).toBe(false);
        expect(enableName(view.container)).toBe('Enable AI features');
        view.lifecycle.dispose();
    });
});

describe('AI settings title bar pill without a key', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    it('never shows a green ON to an author with no key: muted On, then No key', async () => {
        const { DomElement } = await harnessPromise;
        const seen: string[] = [];
        const pillNow = (container: InstanceType<typeof DomElement>): string => {
            const tag = container.querySelector('.ert-modal-tag');
            return tag ? `${tag.content}|${tag.classList.contains('ert-modal-tag--ok') ? 'green' : 'not-green'}` : 'none';
        };
        const view = await mountAiSection('anthropic', { enabled: false });
        await view.settle();
        const row = view.container.querySelector('[data-ert-role="ai-setting:enable-features"]') as unknown as { toggle: { flip(next: boolean): Promise<void> } };
        const flipped = row.toggle.flip(true);
        seen.push(pillNow(view.container));
        await flipped;
        seen.push(pillNow(view.container));
        for (let i = 0; i < 6; i += 1) {
            await new Promise(resolve => setTimeout(resolve, 0));
            seen.push(pillNow(view.container));
        }
        expect(seen.some(state => state.endsWith('|green'))).toBe(false);
        expect(seen[seen.length - 1]).toBe('No key|not-green');
        view.lifecycle.dispose();
    });
});

describe('AI settings title bar pill with Local LLM', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => {
        localProbeControl.probe = null;
        vi.unstubAllGlobals();
    });

    it('stays muted On until the first server search answers, and says No server only after a search finds none', async () => {
        const { DomElement } = await harnessPromise;
        let finishSearch: (servers: unknown[]) => void = () => {};
        let searches = 0;
        localProbeControl.probe = () => {
            searches += 1;
            return new Promise(resolve => { finishSearch = resolve; });
        };
        const pillNow = (container: InstanceType<typeof DomElement>): string => {
            const tag = container.querySelector('.ert-modal-tag');
            return tag ? `${tag.content}|${tag.classList.contains('ert-modal-tag--ok') ? 'green' : 'not-green'}` : 'none';
        };

        // Settings opens on another tab: no server search has run yet.
        const view = await mountAiSection('ollama', { enabled: true, isAiTabActive: () => false });
        await view.settle();
        expect(pillNow(view.container)).toBe('On|not-green');

        // The author opens AI; while the search runs the pill stays muted On.
        view.openAiTab();
        // The check starts after a short wait.
        for (let i = 0; i < 50 && searches === 0; i += 1) {
            expect(pillNow(view.container)).toBe('On|not-green');
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        expect(searches).toBe(1);
        expect(pillNow(view.container)).toBe('On|not-green');

        // The search answers: no server is running.
        finishSearch([]);
        await view.settle();
        expect(pillNow(view.container)).toBe('No server|not-green');
        view.lifecycle.dispose();
    });
});

describe('AI settings estimate errors', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => {
        vi.unstubAllGlobals();
        aiClientControl.prepareRunEstimate = null;
    });

    it('shows an estimate error that is not an Inquiry setup problem instead of hiding it', async () => {
        const { DomElement } = await harnessPromise;
        const { BUILTIN_MODELS } = await import('../../ai/registry/builtinModels');
        vi.stubGlobal('HTMLElement', DomElement);
        const opusModel = BUILTIN_MODELS.find(m => m.id === 'claude-opus-5-5')!;
        aiClientControl.prepareRunEstimate = async () => ({
            ok: true,
            estimate: { model: opusModel, effectiveInputCeiling: 630_000, maxInputTokens: 700_000, maxOutputTokens: 57_600 },
        });
        const sceneFile = new TFile('Book 1/01 Scene.md');
        const aiSettings = buildDefaultAiSettings();
        aiSettings.provider = 'anthropic';
        const container = new DomElement('div');
        const app = {
            vault: {
                getMarkdownFiles: () => [sceneFile],
                getAbstractFileByPath: (p: string) => (p === sceneFile.path ? sceneFile : null),
                cachedRead: async () => 'x'.repeat(8_000),
                // The scene's text cannot be read: a fault, not a setup problem.
                read: async () => { throw new Error('The disk could not be read.'); },
            },
            metadataCache: { getFileCache: () => ({ frontmatter: { SceneNumber: 1 } }) },
            secretStorage: {
                getSecret: vi.fn(async () => ['sk', 'ant', 'fixture', '123456'].join('-')),
                setSecret: vi.fn(async () => {}),
            },
        } as unknown as App;
        const plugin = {
            app,
            gossamerCacheWindows: new Map(),
            settings: { enableAiSceneAnalysis: true, aiSettings, sourcePath: 'Book 1', books: [], activeBookId: '' },
            getActiveBookTitle: () => 'Book 1',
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
                    scopeLabel: 'Book 1',
                    manifestEntries: [{ path: sceneFile.path, mtime: 1, class: 'scene', mode: 'full', isTarget: false }],
                    requestTokens: 2_000,
                    corpus: {
                        sceneCount: 1, outlineCount: 0, referenceCount: 0, evidenceChars: 8_000, estimatedTokens: 2_000,
                        method: 'rt_cleaned_corpus_exact',
                        breakdown: { scenesTokens: 2_000, outlineTokens: 0, referenceTokens: 0 },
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
            isAiTabActive: () => true,
            setAiTabActivationHandler: () => {},
            localCheckMemory: { settingsKey: null, report: null, error: null, lastValidatedAt: null, discovery: null },
        });
        for (let i = 0; i < 8; i += 1) await new Promise(resolve => setTimeout(resolve, 0));

        const [inquiryCell] = container.querySelectorAll('.ert-ai-capacity-cell');
        expect(inquiryCell.content).toContain('The disk could not be read.');
        expect(inquiryCell.content).not.toContain('Needs Inquiry setup');
        lifecycle.dispose();
    });
});
