/**
 * Settings → Community Instrument Panel workbench contract:
 * - Instrument header + Manage connection drawer
 * - Two underline workspaces (.ert-mini-tabs) kept visible with waiting count badges
 * - Active book heading shortcut to Core → Books with tooltip & accessible label
 * - One book, one wheel focal card keeping timeline publication distinct from reader availability
 * - Single ongoing toggle switch (Keep timeline updated) + collapsible scene-metadata checkboxes
 * - Explicit two-step action verbs (Review scene → Send scene, Review book → Add to vault)
 * - Book-switch race safety across in-flight timeline and scene-text reads
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface CreateOpts {
    cls?: string | string[];
    text?: string;
    href?: string;
    type?: string;
    value?: string;
    attr?: Record<string, string>;
}

const dom = vi.hoisted(() => {
class DomWindow {
    private listeners = new Map<string, Set<() => void>>();
    addEventListener(type: string, listener: () => void): void {
        const set = this.listeners.get(type) ?? new Set();
        set.add(listener);
        this.listeners.set(type, set);
    }
    removeEventListener(type: string, listener: () => void): void {
        this.listeners.get(type)?.delete(listener);
    }
    createSpan(options?: CreateOpts | string): DomElement {
        return new DomElement('span', options);
    }
    createSvg(tag: string, options?: CreateOpts | string): DomElement {
        const el = new DomElement(tag, options);
        el.namespaceURI = 'http://www.w3.org/2000/svg';
        return el;
    }
}

const sharedWin = new DomWindow();

const sharedDoc = {
    win: sharedWin,
    defaultView: null,
    activeElement: null as DomElement | null,
    createElement: (tag: string) => new DomElement(tag),
    createElementNS: (ns: string, tag: string) => {
        const el = new DomElement(tag);
        el.namespaceURI = ns;
        return el;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
};

class DomElement {
    nodeType = 1;
    namespaceURI = 'http://www.w3.org/1999/xhtml';
    parentElement: DomElement | null = null;
    isConnected = true;
    ownerDocument = sharedDoc;
    children: DomElement[] = [];
    text = '';
    cls = '';
    href = '';
    id = '';
    type = '';
    value = '';
    checked = false;
    disabled = false;
    open = false;
    options: Array<{ value: string; text: string }> = [];
    selectedIndex = 0;
    style: Record<string, string> & { setProperty?: (k: string, v: string) => void } = {
        setProperty(k: string, v: string) { this[k] = v; },
    };
    button: DomButton | null = null;
    dropdown: DomDropdown | null = null;
    setting: DomSetting | null = null;
    attributes: Record<string, string> = {};
    private listeners = new Map<string, Array<(evt?: unknown) => void>>();

    classList = {
        add: (...names: string[]): void => {
            for (const name of names) {
                for (const token of name.split(/\s+/).filter(Boolean)) {
                    if (!this.classList.contains(token)) {
                        this.cls = this.cls ? `${this.cls} ${token}` : token;
                    }
                }
            }
        },
        remove: (...names: string[]): void => {
            const drop = new Set(names.flatMap(n => n.split(/\s+/)).filter(Boolean));
            this.cls = this.cls.split(/\s+/).filter(n => n && !drop.has(n)).join(' ');
        },
        toggle: (name: string, force?: boolean): boolean => {
            const on = force ?? !this.classList.contains(name);
            if (on) this.classList.add(name);
            else this.classList.remove(name);
            return on;
        },
        contains: (name: string): boolean => this.cls.split(/\s+/).includes(name),
    };

    constructor(public tag = 'div', options?: CreateOpts | string) {
        if (options) this.applyOptions(options);
    }

    private applyOptions(options: CreateOpts | string): void {
        const o = typeof options === 'string' ? { cls: options } : options;
        if (o.cls) this.classList.add(...(Array.isArray(o.cls) ? o.cls : [o.cls]));
        if (o.text !== undefined) this.text = o.text;
        if (o.href !== undefined) this.href = o.href;
        if (o.type !== undefined) this.type = o.type;
        if (o.value !== undefined) this.value = o.value;
        if (o.attr) this.attributes = { ...o.attr };
    }

    get childNodes(): Array<{ nodeType: number; textContent: string; hasAttribute?: (k: string) => boolean; getAttribute?: (k: string) => string | null; namespaceURI?: string; childNodes: unknown[] }> {
        const textNodes = this.text ? [{ nodeType: 3, textContent: this.text, childNodes: [] }] : [];
        return [...textNodes, ...this.children];
    }

    get textContent(): string {
        if (this.hasAttribute('hidden')) return '';
        return this.text + this.children.map(child => child.textContent).join('');
    }

    set textContent(val: string) {
        this.text = val;
        this.children = [];
    }

    private spawn(tag: string, options?: CreateOpts | string, ns?: string): DomElement {
        const el = new DomElement(tag, options);
        if (ns) el.namespaceURI = ns;
        this.appendChild(el);
        return el;
    }

    get firstChild(): DomElement | null {
        return this.children[0] ?? null;
    }

    get innerHTML(): string {
        return this.textContent;
    }

    appendChild(child: DomElement): DomElement {
        if (child.parentElement) {
            child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        }
        child.parentElement = this;
        child.isConnected = this.isConnected;
        this.children.push(child);
        return child;
    }

    insertBefore(child: DomElement, ref: DomElement | null): DomElement {
        if (!ref) return this.appendChild(child);
        if (child.parentElement) {
            child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        }
        child.parentElement = this;
        child.isConnected = this.isConnected;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.push(child);
        return child;
    }

    remove(): void {
        if (this.parentElement) {
            this.parentElement.children = this.parentElement.children.filter(c => c !== this);
            this.parentElement = null;
        }
        this.disconnect();
    }

    /** As in a real DOM, a removed element's whole subtree leaves the page. */
    disconnect(): void {
        this.isConnected = false;
        for (const child of this.children) child.disconnect();
    }

    createDiv(options?: CreateOpts | string): DomElement { return this.spawn('div', options); }
    createSpan(options?: CreateOpts | string): DomElement { return this.spawn('span', options); }
    createEl(tag: string, options?: CreateOpts | string): DomElement { return this.spawn(tag, options); }
    createSvg(tag: string, options?: CreateOpts | string): DomElement {
        return this.spawn(tag, options, 'http://www.w3.org/2000/svg');
    }
    appendText(text: string): void { this.spawn('#text', { text }); }
    setText(text: string): void {
        for (const child of this.children) child.disconnect();
        this.text = text;
        this.children = [];
    }
    empty(): void {
        for (const child of this.children) child.disconnect();
        this.children = [];
        this.text = '';
    }
    addClass(...names: string[]): void { this.classList.add(...names); }
    removeClass(...names: string[]): void { this.classList.remove(...names); }
    toggleClass(name: string, on?: boolean): void { this.classList.toggle(name, on); }
    hasClass(name: string): boolean { return this.classList.contains(name); }
    setAttr(name: string, value: string): void { this.attributes[name] = value; }
    setAttribute(name: string, value: string): void { this.attributes[name] = value; }
    getAttribute(name: string): string | null { return this.attributes[name] ?? null; }
    hasAttribute(name: string): boolean { return Object.prototype.hasOwnProperty.call(this.attributes, name); }
    removeAttribute(name: string): void { delete this.attributes[name]; }
    isShown(): boolean { return this.isConnected && !this.classList.contains('ert-hidden') && !this.classList.contains('ert-settings-hidden'); }
    scrollIntoView(): void {}
    focus(): void { sharedDoc.activeElement = this; }
    closest(): DomElement | null { return null; }

    addEventListener(type: string, listener: (evt?: unknown) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    removeEventListener(type: string, listener: (evt?: unknown) => void): void {
        this.listeners.set(type, (this.listeners.get(type) ?? []).filter(fn => fn !== listener));
    }

    click(): void {
        if (this.disabled) throw new Error(`Control "${this.content}" is disabled`);
        if (typeof this.onclick === 'function') this.onclick();
        for (const fn of this.listeners.get('click') ?? []) fn({ preventDefault: () => {} });
    }
    onclick: (() => void) | null = null;

    toggleCheckbox(): void {
        if (this.disabled) throw new Error('Checkbox is disabled');
        this.checked = !this.checked;
        for (const fn of this.listeners.get('change') ?? []) fn();
    }

    querySelector(selector: string): DomElement | null {
        const attrMatch = /^([a-z]*)\[([\w-]+)="([^"]*)"\]$/.exec(selector);
        if (attrMatch) {
            const [, tag, name, val] = attrMatch;
            return this.all().find(el => (!tag || el.tag === tag) && el.attributes[name] === val) ?? null;
        }
        const scopeCls = /^:scope\s*>\s*\.([\w-]+)$/.exec(selector);
        if (scopeCls) {
            return this.children.find(el => el.classList.contains(scopeCls[1])) ?? null;
        }
        if (selector.startsWith('.')) {
            const cls = selector.slice(1);
            return this.all().find(el => el.classList.contains(cls)) ?? null;
        }
        return null;
    }

    querySelectorAll(selector: string): DomElement[] {
        if (selector.startsWith('.')) {
            const cls = selector.slice(1);
            return this.all().filter(el => el.classList.contains(cls));
        }
        // A list of tags, each optionally with one required attribute: "button, a[href]".
        const parts = selector.split(',').map(part => /^([a-z]+)(?:\[([\w-]+)\])?$/.exec(part.trim()));
        if (parts.every(Boolean)) {
            return this.all().filter(el => parts.some(m => m![1] === el.tag
                && (!m![2] || (m![2] === 'href' ? Boolean(el.href) : el.hasAttribute(m![2])))));
        }
        return [];
    }

    all(): DomElement[] {
        return this.children.flatMap(child => [child, ...child.all()]);
    }

    get content(): string {
        if (this.hasAttribute('hidden')) return '';
        return [this.text, ...this.children.map(c => c.content)].filter(Boolean).join(' ');
    }

    find(cls: string): DomElement[] {
        return this.all().filter(el => el.classList.contains(cls));
    }

    get buttons(): DomButton[] {
        return this.all().flatMap(el => (el.button ? [el.button] : []));
    }

    get toggles(): DomToggle[] {
        return this.all().flatMap(el => (el.setting?.toggle ? [el.setting.toggle] : []));
    }

    get checkboxes(): DomElement[] {
        return this.all().filter(el => el.tag === 'input' && el.type === 'checkbox');
    }
}

class DomButton {
    text = '';
    disabled = false;
    cta = false;
    buttonEl: DomElement;
    private handler: () => unknown = () => undefined;

    constructor(parent: DomElement) {
        this.buttonEl = parent.createEl('button');
        this.buttonEl.button = this;
    }
    setButtonText(text: string): this { this.text = text; this.buttonEl.text = text; return this; }
    setCta(): this { this.cta = true; return this; }
    setDisabled(disabled: boolean): this { this.disabled = disabled; this.buttonEl.disabled = disabled; return this; }
    onClick(handler: () => unknown): this { this.handler = handler; return this; }
    async click(): Promise<void> {
        if (this.disabled) throw new Error(`Button "${this.text}" is disabled`);
        await this.handler();
    }
}

class DomDropdown {
    options: Array<{ value: string; label: string }> = [];
    value = '';
    disabled = false;
    selectEl = new DomElement('select');
    private handler: (val: string) => unknown = () => undefined;
    addOption(value: string, label: string): this {
        this.options.push({ value, label });
        this.selectEl.options.push({ value, text: label });
        return this;
    }
    setValue(value: string): this {
        this.value = value;
        const idx = this.selectEl.options.findIndex(o => o.value === value);
        if (idx >= 0) this.selectEl.selectedIndex = idx;
        return this;
    }
    getValue(): string { return this.value; }
    setDisabled(disabled: boolean): this { this.disabled = disabled; return this; }
    onChange(fn: (val: string) => unknown): this { this.handler = fn; return this; }
    async choose(value: string): Promise<void> { this.value = value; await this.handler(value); }
}

class DomToggle {
    value = false;
    disabled = false;
    toggleEl = new DomElement('div', 'checkbox-container');
    private handler: (val: boolean) => unknown = () => undefined;
    setValue(val: boolean): this { this.value = val; return this; }
    setDisabled(disabled: boolean): this { this.disabled = disabled; return this; }
    onChange(fn: (val: boolean) => unknown): this { this.handler = fn; return this; }
    async flip(val: boolean): Promise<void> {
        if (this.disabled) throw new Error('Toggle is disabled');
        this.value = val;
        await this.handler(val);
    }
}

class DomText {
    value = '';
    placeholder = '';
    inputEl: DomElement;
    private handler: (val: string) => unknown = () => undefined;
    constructor(parent: DomElement) {
        this.inputEl = parent.createEl('input', { type: 'text' });
    }
    setValue(val: string): this { this.value = val; this.inputEl.value = val; return this; }
    getValue(): string { return this.value; }
    setPlaceholder(text: string): this { this.placeholder = text; return this; }
    onChange(fn: (val: string) => unknown): this { this.handler = fn; return this; }
    input(value: string): void { this.setValue(value); this.handler(value); }
}

class DomSetting {
    name = '';
    heading = false;
    settingEl: DomElement;
    infoEl: DomElement;
    nameEl: DomElement;
    descEl: DomElement;
    controlEl: DomElement;
    textField: DomText | null = null;
    dropdown: DomDropdown | null = null;
    toggle: DomToggle | null = null;

    constructor(parent: DomElement) {
        this.settingEl = parent.createDiv('setting-item');
        this.settingEl.setting = this;
        this.infoEl = this.settingEl.createDiv('setting-item-info');
        this.nameEl = this.infoEl.createDiv('setting-item-name');
        this.descEl = this.infoEl.createDiv('setting-item-description');
        this.controlEl = this.settingEl.createDiv('setting-item-control');
    }
    setName(name: string): this { this.name = name; this.nameEl.text = name; return this; }
    setDesc(desc: string): this { this.descEl.text = desc; return this; }
    setHeading(): this { this.heading = true; return this; }
    setClass(cls: string): this { this.settingEl.addClass(cls); return this; }
    addButton(cb: (btn: DomButton) => unknown): this { cb(new DomButton(this.controlEl)); return this; }
    addDropdown(cb: (dd: DomDropdown) => unknown): this {
        this.dropdown = new DomDropdown();
        this.dropdown.selectEl.dropdown = this.dropdown;
        this.controlEl.appendChild(this.dropdown.selectEl);
        cb(this.dropdown);
        return this;
    }
    addToggle(cb: (t: DomToggle) => unknown): this {
        this.toggle = new DomToggle();
        this.controlEl.appendChild(this.toggle.toggleEl);
        cb(this.toggle);
        return this;
    }
    addText(cb: (txt: DomText) => unknown): this {
        this.textField = new DomText(this.controlEl);
        cb(this.textField);
        return this;
    }
}

class DomModal {
    static opened: DomModal[] = [];
    contentEl = new DomElement('div');
    modalEl = new DomElement('div');
    containerEl = new DomElement('div');
    titleEl = new DomElement('div');
    scope = { register: () => undefined };
    isOpen = false;
    constructor(public app: unknown) {}
    open(): void {
        this.isOpen = true;
        DomModal.opened.push(this);
        this.onOpen();
    }
    close(): void {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.onClose();
    }
    onOpen(): void {}
    onClose(): void {}
}

const domNotices: string[] = [];
class DomNotice {
    constructor(msg: unknown) {
        domNotices.push(typeof msg === 'string' ? msg : String(msg));
    }
    hide(): void {}
}

return { DomElement, DomButton, DomDropdown, DomToggle, DomText, DomSetting, DomModal, DomNotice, domNotices, sharedDoc };
});

type DomElement = InstanceType<typeof dom.DomElement>;
const { DomElement, DomModal, domNotices, sharedDoc } = dom;

vi.mock('../../../tests/mocks/obsidian', async (original) => ({
    ...await original<typeof import('../../../tests/mocks/obsidian')>(),
    Modal: dom.DomModal,
    ButtonComponent: dom.DomButton,
    DropdownComponent: dom.DomDropdown,
    TextComponent: dom.DomText,
    Setting: dom.DomSetting,
    Notice: dom.DomNotice,
    setIcon: (el: DomElement, icon: string) => { el.setAttribute('data-icon', icon); },
    requestUrl: vi.fn(),
}));

import * as obsidian from 'obsidian';
import * as pickVault from '../../communityShare/pickVault';
import { TFile, TFolder } from 'obsidian';
import { buildCommunityShareModeUpdate, buildDefaultCommunityShareSettings } from '../../communityShare/communityShareSettings';
import { SCENE_AUTHOR_AGREEMENT_VERSION } from '../../communityShare/sceneAgreement';
import { DEFAULT_SETTINGS } from '../defaults';
import { t } from '../../i18n';
import { SceneTextSendModal } from '../../modals/SceneTextSendModal';
import { BookFromCommunityModal } from '../../modals/BookFromCommunityModal';
import { COMMUNITY_PRIVATE_SCENES_SECTION_KEY } from '../settingsAnchors';
import { RadialTimelineSettingsTab } from '../SettingsTab';
import { forgetBookTransferList } from './CommunityBookFromCommunityBlock';
import { forgetSceneTextState } from './CommunitySceneTextBlock';
import { renderCommunityShareSection, type CommunityShareSectionProps } from './CommunityShareSection';

const pricingCopy = /free to use|if we ever charge|services that cost us/i;

const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '22222222-2222-4222-8222-222222222222';
const REQUEST_A = '55555555-5555-4555-8555-555555555555';
const TRANSFER_1 = '77777777-7777-4777-8777-777777777777';

const PREVIEW_DOC_A = {
    anonymized: true as const,
    book: { actCount: 3 },
    scenes: [
        { id: 'scn_00000001', order: 1, act: 1, subplots: ['Main Plot'], status: 'complete', publishStage: 'author', revealed: true },
        { id: 'scn_00000002', order: 2, act: 2, subplots: ['Main Plot'], status: 'working', publishStage: 'zero', revealed: false },
    ],
};

const PREVIEW_DOC_B = {
    anonymized: true as const,
    book: { actCount: 3 },
    scenes: Array.from({ length: 18 }, (_, idx) => ({
        id: `scn_b00000${String(idx + 1).padStart(2, '0')}`,
        order: idx + 1,
        act: (idx % 3) + 1,
        subplots: ['Main Plot'],
        status: 'todo',
        publishStage: 'zero',
        revealed: false,
    })),
};

/**
 * Every panel a test mounted. A test can end while its panel still has reads in
 * flight. If the panel stays connected, those reads redraw it, and the redraw
 * refetches. The section keeps one cached connection state and one cached book
 * list, and each harness has its own connection and container. So a leftover
 * panel and the next test's panel keep replacing each other's cache entry,
 * refetching and redrawing without end. Under CI load that loop ran a test
 * worker out of heap, and the Quality Gate died with "Worker exited
 * unexpectedly" (2026-12-15). Closing Settings detaches the view in Obsidian,
 * and closing a modal detaches its content; `closeOpenPanels` does the same
 * after each test, so the section's own `isConnected` checks stop the
 * leftover work.
 */
const openPanels: DomElement[] = [];

function closeOpenPanels(): void {
    for (const container of openPanels.splice(0)) {
        container.empty();
        container.disconnect();
    }
    for (const modal of DomModal.opened.splice(0)) {
        modal.close();
        modal.modalEl.disconnect();
        modal.containerEl.disconnect();
        modal.contentEl.disconnect();
        modal.titleEl.disconnect();
    }
}

function createWorkbenchHarness(options: {
    connected?: boolean;
    readerAccess?: 'available' | 'unavailable' | 'unknown';
    shareStatus?: 'active' | 'private';
    hiddenSceneFields?: string[];
    genericRings?: boolean;
    incomingOffers?: Array<{ transfer_id: string; title: string; scene_count: number; released_text_count: number; include_released_text: boolean; opened_at: string; expires_at: string }>;
    pendingRequests?: boolean;
} = {}) {
    const isConnected = options.connected ?? true;
    const cs = {
        ...buildDefaultCommunityShareSettings(),
        ...buildCommunityShareModeUpdate('scene_text'),
        scheduledPublishEnabled: isConnected,
        sceneTextTermsVersion: SCENE_AUTHOR_AGREEMENT_VERSION,
        preview: {
            status: 'ready' as const,
            generatedAt: '2026-12-13T18:00:00Z',
            previewHash: '9b4e10c7abcd1234',
            payloadHash: '8a3d20f9abcd1234',
        },
        connection: isConnected
            ? {
                status: 'connected' as const,
                connectionId: `conn-${Math.random().toString(36).slice(2, 8)}`,
                profileId: 'profile-1',
                projectId: PROJECT_A,
                connectedAt: '2026-11-22T12:00:00Z',
                lastSyncedAt: '2026-12-13T17:45:00Z',
                secretId: 'rt.community-share.connection-secret',
            }
            : { status: 'disconnected' as const },
        timelineShares: isConnected
            ? {
                'book-a': { profileId: 'profile-1', enabled: true, lastSentAt: '2026-12-13T17:45:00Z' },
                'book-b': { profileId: 'profile-1', enabled: true, lastSentAt: '2026-12-13T16:00:00Z' },
            }
            : undefined,
    };

    // Book A's public name is its Title in Settings → Publish (its Book Details note).
    const bookA = { id: 'book-a', title: 'Draft A', sourceFolder: 'Books/Orchard' };
    const bookB = { id: 'book-b', title: 'Salt & Smoke', sourceFolder: 'Books/Salt' };

    const notes: Record<string, string> = {
        'Books/Orchard/02 A Reply in Bark.md': '---\nClass: Scene\n---\nThe letter was still there in the morning.',
    };

    const app = {
        loadLocalStorage: () => null,
        saveLocalStorage: () => {},
        workspace: { layoutReady: true },
        secretStorage: {
            getSecret: () => (isConnected ? 'rtcs_valid-secret-key' : null),
            setSecret: () => undefined,
        },
        vault: {
            getAbstractFileByPath: (p: string) => {
                if (p in notes) return new TFile(p);
                if (p === 'Books' || p === 'Books/Orchard' || p === 'Books/Salt') return new TFolder(p);
                return null;
            },
            getFolderByPath: (p: string) => (p === 'Books' || p === 'Books/Orchard' || p === 'Books/Salt' ? new TFolder(p) : null),
            getAllLoadedFiles: () => [
                new TFolder('Books'),
                new TFolder('Books/Orchard'),
                new TFolder('Books/Salt'),
                new TFile('Books/Orchard/02 A Reply in Bark.md'),
            ],
            getMarkdownFiles: () => [new TFile('Books/Orchard/000 Book Details.md'), new TFile('Books/Orchard/02 A Reply in Bark.md')],
            read: vi.fn(async (file: TFile) => notes[file.path] ?? ''),
        },
        metadataCache: {
            getFileCache: (file: TFile) => (file.path.endsWith('Book Details.md')
                ? { frontmatter: { Class: 'BookMeta', Book: { title: 'The Paper Orchard' } } }
                : { frontmatter: { Class: 'Scene' } }),
        },
    };

    const plugin = {
        manifest: { version: '8.11.0' },
        app,
        settings: {
            ...DEFAULT_SETTINGS,
            communityShare: cs,
            books: [bookA, bookB],
            activeBookId: 'book-a',
        },
        getActiveBookTitle: () => {
            const active = plugin.settings.books.find(b => b.id === plugin.settings.activeBookId) ?? plugin.settings.books[0];
            return active?.title || 'Untitled';
        },
        getSceneDataService: () => ({
            getSceneDataWithBookMeta: async ({ sourcePath }: { sourcePath?: string } = {}) => ({
                items: sourcePath === 'Books/Orchard'
                    ? [{ itemType: 'Scene', title: '02 A Reply in Bark', date: '', path: 'Books/Orchard/02 A Reply in Bark.md', subplot: 'Main Plot', sceneId: 'scn_00000002' }]
                    : [],
                bookMeta: null,
            }),
        }),
        getSceneData: async () => [],
        getWritingSessionService: () => ({
            getSettings: () => ({ records: [] }),
            getCompletedSessions: () => [],
            getRangeStats: async () => ({
                daysActive: 0,
                minutesLogged: 0,
                wordsDrafted: 0,
                wordsLogged: 0,
                sessionsCompleted: 0,
                currentStreakDays: 0,
                minutesByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 },
                scenesCompletedByStage: { Zero: 0, Author: 0, House: 0, Press: 0 },
            }),
        }),
        saveSettings: vi.fn(async () => undefined),
        registerDomEvent: (el: DomElement, type: string, handler: (e?: unknown) => void) => {
            el.addEventListener(type, handler);
        },
    };

    let currentHiddenFields = [...(options.hiddenSceneFields ?? ['synopsis'])];
    let currentGenericRings = options.genericRings ?? false;

    const reqSpy = vi.spyOn(obsidian, 'requestUrl');
    reqSpy.mockReset();
    reqSpy.mockImplementation((async (req: { url: string; body?: string }) => {
        const parsed = req.body ? JSON.parse(req.body) as Record<string, unknown> : {};
        if (req.url.endsWith('/community-share-context')) {
            if (parsed.include === 'history') {
                return {
                    status: 200,
                    text: JSON.stringify({
                        ok: true,
                        sharing: { vaultSharingPaused: null, accountPaused: null, history: [] },
                    }),
                };
            }
            return {
                status: 200,
                text: JSON.stringify({
                    ok: true,
                    profile: { id: 'profile-1', handle: 'erictaylor', display_name: 'Eric Taylor' },
                    connected_project_id: PROJECT_A,
                    projects: [
                        { id: PROJECT_A, slug: 'paper-orchard', title: 'The Paper Orchard', visibility: 'public', status: 'revising', plugin_book_key: 'book-a' },
                        { id: PROJECT_B, slug: 'salt-smoke', title: 'Salt & Smoke', visibility: 'private', status: 'drafting', plugin_book_key: 'book-b' },
                    ],
                }),
            };
        }
        if (req.url.endsWith('/community-share-revoke')) {
            return { status: 200, text: JSON.stringify({ ok: true, publish_id: parsed.publish_id, status: 'revoked', revoked_at: '2026-12-13T18:05:00Z' }) };
        }
        if (req.url.endsWith('/community-share-publish')) {
            return {
                status: 200,
                text: JSON.stringify({
                    ok: true,
                    publish_id: '33333333-3333-4333-8333-333333333333',
                    version_id: '44444444-4444-4444-8444-444444444444',
                    public_slug: 'paper-orchard',
                    status: 'active',
                    published_at: '2026-12-13T18:00:00Z',
                }),
            };
        }
        if (req.url.endsWith('/timeline-transfer-sync')) {
            if (parsed.action === 'read') {
                return {
                    status: 200,
                    text: JSON.stringify({
                        ok: true,
                        transfer_id: TRANSFER_1,
                        expires_at: '2026-12-20T00:00:00Z',
                        document: {
                            book: { title: 'The Glass Orchard', actCount: 3 },
                            scenes: [
                                { id: 'scn_12345678', order: 1, title: '01 Arrival', act: 1, subplots: ['Main Plot'], status: 'todo', publishStage: 'zero', characters: [] },
                            ],
                        },
                        released_text: [],
                        drafts: [],
                    }),
                };
            }
            return {
                status: 200,
                text: JSON.stringify({
                    ok: true,
                    transfers: options.incomingOffers ?? [
                        {
                            transfer_id: TRANSFER_1,
                            title: 'The Glass Orchard',
                            scene_count: 14,
                            released_text_count: 2,
                            include_released_text: true,
                            opened_at: '2026-12-13T15:00:00Z',
                            expires_at: '2026-12-20T15:00:00Z',
                        },
                    ],
                }),
            };
        }
        if (req.url.endsWith('/timeline-share-sync')) {
            if (parsed.action === 'set_details') {
                if (Array.isArray(parsed.hidden_scene_fields)) currentHiddenFields = parsed.hidden_scene_fields as string[];
                if (typeof parsed.generic_subplot_names === 'boolean') currentGenericRings = parsed.generic_subplot_names;
            }
            const isBookB = parsed.plugin_book_key === 'book-b';
            return {
                status: 200,
                text: JSON.stringify({
                    ok: true,
                    shared: true,
                    project_id: isBookB ? PROJECT_B : PROJECT_A,
                    reader_access: isBookB ? 'unavailable' : (options.readerAccess ?? 'available'),
                    preview_document: isBookB ? PREVIEW_DOC_B : PREVIEW_DOC_A,
                    share: {
                        status: isBookB ? 'private' : (options.shareStatus ?? 'active'),
                        scene_count: isBookB ? 18 : 2,
                        revealed_count: isBookB ? 0 : 1,
                        hidden_scene_fields: currentHiddenFields,
                        generic_subplot_names: currentGenericRings,
                    },
                }),
            };
        }
        if (req.url.endsWith('/scene-release-sync')) {
            const isBookB = parsed.plugin_book_key === 'book-b';
            if (parsed.action === 'requests') {
                const includeReq = !isBookB && (options.pendingRequests ?? true);
                return {
                    status: 200,
                    text: JSON.stringify({
                        ok: true,
                        requests: includeReq
                            ? [{
                                id: REQUEST_A,
                                scene_id: 'scn_00000002',
                                scene_title: '02 A Reply in Bark',
                                kind: 'release',
                                rating: 'general',
                                audience: 'named',
                                asked_at: '2026-12-13T14:45:00Z',
                                expires_at: '2026-12-27T14:45:00Z',
                                release_id: null,
                                release_version: null,
                            }]
                            : [],
                    }),
                };
            }
            return {
                status: 200,
                text: JSON.stringify({
                    project_id: isBookB ? PROJECT_B : PROJECT_A,
                    consent: true,
                    standing: null,
                    has_timeline: true,
                    limit: 3,
                    releases: [],
                }),
            };
        }
        return { status: 200, text: JSON.stringify({ ok: true }) };
    }) as never);

    const openCoreBooks = vi.fn();
    const container = new DomElement('div');
    openPanels.push(container);

    const mount = () => {
        container.empty();
        const props: CommunityShareSectionProps & { openCoreBooks?: () => void } = {
            app: app as never,
            plugin: plugin as never,
            containerEl: container as unknown as HTMLElement,
            openCoreBooks,
        };
        return renderCommunityShareSection(props);
    };

    return { app, plugin, container, openCoreBooks, reqSpy, mount, setHidden: (next: string[]) => { currentHiddenFields = next; } };
}

describe('Settings → Community Instrument Panel workbench', () => {
    beforeEach(() => {
        vi.stubGlobal('window', {
            open: vi.fn(),
            setTimeout: vi.fn(() => 0),
            clearTimeout: vi.fn(),
            requestAnimationFrame: (cb: FrameRequestCallback) => { cb(0); return 0; },
        });
        domNotices.length = 0;
        sharedDoc.activeElement = null;
        DomModal.opened = [];
        forgetSceneTextState();
        forgetBookTransferList();
    });

    afterEach(() => {
        closeOpenPanels();
        forgetSceneTextState();
        forgetBookTransferList();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('choosing Private takes the live report down and says so', async () => {
        const { plugin, container, reqSpy, mount } = createWorkbenchHarness();
        plugin.settings.communityShare.publishHistory = [{
            id: 'publish-1', action: 'publish', status: 'success', at: '2026-12-13T18:00:00Z', publishId: '33333333-3333-4333-8333-333333333333', message: '',
        }];
        mount();
        const level = container.all().map(el => el.dropdown).find(each => each?.options.some(option => option.value === 'private'));
        const chosen = level!.choose('private');
        await vi.waitFor(() => expect(DomModal.opened.at(-1)?.isOpen).toBe(true));
        const confirm = DomModal.opened.at(-1)!.contentEl.buttons.find(each => each.text === t('ui.communityShareSection.makePrivateConfirm'));
        await confirm!.click();
        await chosen;
        expect(reqSpy.mock.calls.some(([request]) => (request as { url: string }).url.endsWith('/community-share-revoke'))).toBe(true);
        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(false);
        expect(domNotices).toContain(t('ui.communityShareSection.privateOfflineNotice'));
    });

    it('shows the connection controls without pricing promises or the retired hero card', async () => {
        const disconnected = createWorkbenchHarness({ connected: false });
        disconnected.mount();

        expect(disconnected.container.find('ert-card--hero')).toEqual([]);
        expect(disconnected.container.content).not.toContain('Your books, both ways');
        expect(disconnected.container.content).not.toContain('Community highlights');
        expect(disconnected.container.find('ert-modal-title')[0]?.text).toBe('Community');
        expect(disconnected.container.find('ert-modal-tag')).toEqual([]);

        expect(disconnected.container.content).not.toMatch(pricingCopy);

        expect(disconnected.container.find('ert-community-my-books')).toEqual([]);
        expect(disconnected.container.find('ert-community-header-manage')).toEqual([]);

        // The status itself opens connection settings. My Books is separate from the tablist.
        const connected = createWorkbenchHarness({ connected: true });
        connected.mount();
        await vi.waitFor(() => {
            expect(connected.container.find('ert-modal-tag--ok')[0]?.content).toBe('Connected');
        });
        expect(connected.container.find('ert-btn--connected')).toEqual([]);

        const manageBtn = connected.container.all().find(
            el => el.tag === 'button' && el.getAttribute('data-rt-tip') === 'Manage connection'
        );
        const header = connected.container.find('ert-community-header-host')[0];
        // Like every Settings tab, the header names the active book by its Books name (main.ts getActiveBookTitle).
        expect(header.find('ert-modal-context')[0].content).toBe('Draft A');
        expect(header.find('ert-modal-badge__wikiLink')[0].getAttribute('data-icon')).toBe('circle-help');
        expect(header.find('ert-community-my-books')).toHaveLength(0);
        const navigation = connected.container.find('ert-community-navigation')[0];
        const books = navigation.find('ert-community-my-books')[0];
        expect(books.parentElement).toBe(navigation);
        expect(books.href).toBe('https://community.radialtimeline.com/me');
        expect(books.content).toBe('My Books');
        expect(books.getAttribute('target')).toBe('_blank');
        const drawer = connected.container.find('ert-community-connection')[0];
        expect(manageBtn!.content).toBe('Connected');
        expect(manageBtn!.getAttribute('aria-controls')).toBe(drawer.id);
        const chevron = manageBtn!.find('ert-modal-tag__icon')[0];
        expect(chevron.getAttribute('data-icon')).toBe('chevron-down');
        expect(manageBtn!.getAttribute('aria-expanded')).toBe('false');
        expect(drawer.hasAttribute('hidden')).toBe(true);
        manageBtn!.click();
        expect(manageBtn!.getAttribute('aria-expanded')).toBe('true');
        expect(chevron.getAttribute('data-icon')).toBe('chevron-up');
        expect(connected.container.content).not.toMatch(pricingCopy);
        manageBtn!.click();
        expect(drawer.hasAttribute('hidden')).toBe(true);
    });

    it.each([
        'The private connection secret is missing. Reconnect Community Share.',
        'The private connection secret is missing. Reconnect to Radial Timeline Community.',
    ])('keeps a recovered connection closed after a saved warning: %s', async lastError => {
        const h = createWorkbenchHarness({ connected: true });
        Object.assign(h.plugin.settings.communityShare, { lastError });
        h.mount();
        await vi.waitFor(() => expect(h.container.find('ert-modal-tag--ok')[0]?.content).toBe('Connected'));
        expect(h.container.find('ert-community-connection')[0].hasAttribute('hidden')).toBe(true);
        expect(h.container.content).not.toContain(lastError);
    });

    it('names the status button in one translatable sentence and keeps keyboard focus on it when the check finishes', async () => {
        const h = createWorkbenchHarness({ connected: true });
        h.mount();
        const statusButton = () => h.container.all().find(
            el => el.tag === 'button' && el.hasClass('ert-community-header-manage')
        );
        const checking = statusButton();
        expect(checking?.content).toBe('Checking connection');
        checking!.focus();

        await vi.waitFor(() => {
            expect(h.container.find('ert-modal-tag--ok')[0]?.content).toBe('Connected');
        });
        const connected = statusButton()!;
        expect(connected).not.toBe(checking);
        expect(sharedDoc.activeElement).toBe(connected);
        const label = h.container.all().find(el => el.id === connected.getAttribute('aria-labelledby'));
        expect(label?.text).toBe('Connected, manage connection');
    });

    it('moves keyboard focus into the forced-open drawer when the check ends with Reconnect', async () => {
        const h = createWorkbenchHarness({ connected: true });
        h.app.secretStorage.getSecret = () => null;
        h.mount();
        const checking = h.container.all().find(el => el.tag === 'button' && el.hasClass('ert-community-header-manage'));
        checking!.focus();

        await vi.waitFor(() => {
            expect(h.container.find('ert-modal-tag--warn')[0]?.content).toBe('Reconnect this computer');
        });
        expect(h.container.find('ert-community-header-manage')).toEqual([]);
        const drawer = h.container.find('ert-community-connection')[0];
        expect(drawer.hasAttribute('hidden')).toBe(false);
        // The drawer's first control: Reconnect, enabled once the check has finished.
        const focused = sharedDoc.activeElement!;
        expect(focused.tag).toBe('button');
        expect(focused.content).toBe('Reconnect');
        expect(focused.disabled).toBe(false);
    });

    it('opens Plugin connection from the empty field, including after a saved Sync warning', async () => {
        const h = createWorkbenchHarness({ connected: false });
        const connect = vi.spyOn(pickVault, 'connectWithCode').mockResolvedValue(null);
        for (const lastError of [undefined, 'Let Obsidian Sync finish, then paste the code again.']) {
            Object.assign(h.plugin.settings.communityShare, { lastError });
            h.mount();
            const row = h.container.find('setting-item').find(el => el.setting?.name === 'Connection code')!;
            expect(row.all().filter(el => el.tag === 'a')).toHaveLength(0);
            expect(row.buttons).toHaveLength(1);
            expect(row.buttons[0].text).toBe('Get Code');
            await row.buttons[0].click();
            expect(window.open).toHaveBeenCalledWith('https://community.radialtimeline.com/me#plugin-connection', '_blank', 'noopener');
            if (lastError) expect(row.content).toContain(lastError);
        }
        expect(window.open).toHaveBeenCalledTimes(2);
        expect(connect).not.toHaveBeenCalled();
    });

    it('uses one button to submit a complete code and restores Get Code on clearing the field', async () => {
        const h = createWorkbenchHarness({ connected: false });
        const connect = vi.spyOn(pickVault, 'connectWithCode').mockResolvedValue(null);
        h.mount();
        const row = h.container.find('setting-item').find(el => el.setting?.name === 'Connection code')!;
        const field = row.setting!.textField!;
        const button = row.buttons[0];
        field.input('abc');
        expect(button.text).toBe('Connect');
        expect(button.disabled).toBe(true);
        field.input('  1234567890abcdef  ');
        expect(button.text).toBe('Connect');
        expect(button.disabled).toBe(false);
        const pending = button.click();
        expect(button.disabled).toBe(true);
        expect(button.text).toBe('Connecting...');
        await pending;
        expect(connect).toHaveBeenCalledWith(h.plugin, '1234567890abcdef', expect.any(Function));
        expect(button.text).toBe('Connect');
        expect(button.disabled).toBe(false);
        field.input('   ');
        expect(button.text).toBe('Get Code');
        expect(button.disabled).toBe(false);
        expect(window.open).not.toHaveBeenCalled();
    });

    it('Yes, same book says the books were joined even when the closing book-list sync fails (review 2026-12-15)', async () => {
        const h = createWorkbenchHarness();
        const match = { key: 'book-a', project_id: PROJECT_A, title: 'The Paper Orchard', matched: 1, total: 1 };
        let open: unknown = [match];
        h.app.loadLocalStorage = ((key: string) => (key === 'rt.community-share.open-book-matches' ? open : null)) as never;
        h.app.saveLocalStorage = ((key: string, value: unknown) => { if (key === 'rt.community-share.open-book-matches') open = value; }) as never;
        const website = h.reqSpy.getMockImplementation()!;
        h.reqSpy.mockImplementation((async (req: { url: string; body?: string }) => {
            if (req.url.endsWith('/community-book-recognize')) {
                return { status: 200, text: JSON.stringify({ ok: true, project: { id: PROJECT_A, title: match.title, plugin_book_key: 'original-key' } }) };
            }
            if (req.url.endsWith('/community-project-sync')) {
                return { status: 500, text: JSON.stringify({ error: { code: 'server_error', message: 'Could not sync projects. Try again.' } }) };
            }
            return website(req as never);
        }) as never);
        h.mount();
        const yes = h.container.buttons.find(button => button.text === t('ui.communityShareSection.bookMatchYes'))!;
        await yes.click();
        expect(domNotices).toContain(t('ui.communityShareSection.bookMatchJoined', { title: match.title }));
        expect(domNotices).not.toContain(t('ui.communityShareSection.bookJoinFailed'));
        expect(domNotices).toContain('Could not sync projects. Try again.');
        expect(open).toEqual([]);
    });

    it('shows Get Code when replacing a connection', async () => {
        const h = createWorkbenchHarness();
        h.mount();
        await vi.waitFor(() => expect(h.container.find('ert-modal-tag--ok')[0]?.content).toBe('Connected'));
        h.container.all().find(el => el.getAttribute('data-rt-tip') === 'Manage connection')!.click();
        expect(h.container.content).not.toContain('Get Code');
        await h.container.buttons.find(button => button.buttonEl.content === 'Replace connection')!.click();
        expect(h.container.content).toContain('Get Code');
    });

    it('shows one way to get a code when reconnecting a computer without a key', async () => {
        const h = createWorkbenchHarness();
        h.app.secretStorage.getSecret = () => null;
        h.mount();
        await vi.waitFor(() => expect(h.container.content).toContain('Open Plugin connection'));
        expect(h.container.find('ert-community-header-manage')).toEqual([]);
        expect(h.container.find('ert-community-connection')[0].hasAttribute('hidden')).toBe(false);
        const helpLink = h.container.all().find(el => el.text === 'Open Plugin connection')!;
        const reconnect = h.container.buttons.find(button => button.buttonEl.content === 'Reconnect')!;
        await reconnect.click();
        expect(helpLink.classList.contains('ert-hidden')).toBe(true);
        expect(h.container.content).toContain('Get Code');
        await reconnect.click();
        expect(helpLink.classList.contains('ert-hidden')).toBe(false);
        expect(h.container.content).not.toContain('Get Code');
    });

    it('keeps both underline workspaces (.ert-mini-tabs) visible with waiting badges and forces send on scene-release deep link', async () => {
        const h = createWorkbenchHarness({ connected: true, pendingRequests: true });
        const redraw = h.mount();

        await vi.waitFor(() => {
            const tabStrip = h.container.find('ert-mini-tabs')[0];
            expect(tabStrip).toBeDefined();
            const tabs = tabStrip.find('ert-mini-tab');
            expect(tabs).toHaveLength(2);
            expect(tabs[0].content).toContain('Vault → Community');
            expect(tabs[0].content).toContain('1 scene request');
            expect(tabs[1].content).toContain('Community → Vault');
            expect(tabs[1].content).toContain('1 book');
        });

        // Switch to Community → Vault: preserved across rerenders and independent of active book changes.
        const importTab = () => h.container.find('ert-mini-tab')[1];
        importTab().click();
        expect(importTab().classList.contains('is-active')).toBe(true);
        expect(h.container.content).toContain('Books from Community');
        expect(h.container.content).toContain('The Glass Orchard');

        h.plugin.settings.activeBookId = 'book-b';
        expect(typeof redraw).toBe('function');
        (redraw as unknown as () => void)();
        expect(importTab().classList.contains('is-active')).toBe(true);
        expect(h.container.content).toContain('The Glass Orchard');

        // Deep-link revealSettingsSection('community', COMMUNITY_PRIVATE_SCENES_SECTION_KEY) forces Vault → Community.
        h.plugin.settings.activeBookId = 'book-a';
        const settingsTab = new RadialTimelineSettingsTab(h.app as never, h.plugin as never);
        Object.assign(settingsTab as unknown as Record<string, unknown>, {
            dashboardEl: h.container,
            _redrawCommunitySection: redraw,
        });
        settingsTab.revealSettingsSection('community', COMMUNITY_PRIVATE_SCENES_SECTION_KEY, { force: true });
        expect(h.container.find('ert-mini-tab')[0].classList.contains('is-active')).toBe(true);
        expect(h.container.querySelector(`[data-ert-section="${COMMUNITY_PRIVATE_SCENES_SECTION_KEY}"]`)).not.toBeNull();
    });

    it('makes the active book heading a Core → Books shortcut button with tooltip and accessible label', async () => {
        const h = createWorkbenchHarness({ connected: true });
        h.mount();

        await vi.waitFor(() => {
            expect(h.container.find('ert-community-wheel-card')).toHaveLength(1);
        });

        const shortcut = h.container.all().find(
            el => el.tag === 'button' && el.content.includes('Draft A')
        );
        expect(h.container.content).toContain('Public name: The Paper Orchard · Set in Publish');
        expect(shortcut).toBeDefined();
        expect(shortcut!.getAttribute('data-rt-tip')).toBe('Switch active book in Core → Books');
        expect(shortcut!.getAttribute('aria-labelledby')).toBeTruthy();
        expect(h.container.content).toContain('ACTIVE BOOK');

        shortcut!.click();
        expect(h.openCoreBooks).toHaveBeenCalledTimes(1);
    });

    it('renders the wheel focal card with distinct publication vs. reader availability and reserves switches to Keep timeline updated', async () => {
        const liveAvailable = createWorkbenchHarness({ shareStatus: 'active', readerAccess: 'available' });
        liveAvailable.mount();

        await vi.waitFor(() => {
            expect(liveAvailable.container.find('ert-community-wheel')).toHaveLength(1);
        });
        const cardText = liveAvailable.container.find('ert-community-wheel-card')[0].content;
        expect(cardText).toContain('At last check: available to readers');
        expect(cardText).toContain('1 of 2 scenes revealed');
        expect(cardText).toContain('Timeline published');
        expect(cardText).toContain('Website checked');
        expect(cardText).toContain('View timeline on Community');
        expect(liveAvailable.container.find('is-available')).toHaveLength(1);

        // Only 1 toggle switch exists in the entire workspace (Keep timeline updated).
        expect(liveAvailable.container.toggles).toHaveLength(1);

        // Saved privately vs published stays explicitly distinct from reader availability.
        const savedPrivate = createWorkbenchHarness({ shareStatus: 'private', readerAccess: 'unavailable' });
        savedPrivate.mount();
        await vi.waitFor(() => {
            expect(savedPrivate.container.find('ert-community-wheel-card')[0]?.content).toContain('Timeline saved privately');
        });
        const privateCard = savedPrivate.container.find('ert-community-wheel-card')[0].content;
        expect(privateCard).toContain('At last check: not available to readers');
        expect(privateCard).toContain('Timeline saved privately');
        expect(savedPrivate.container.find('is-available')).toEqual([]);
    });

    it('collapses revealed-scene metadata to a readable summary over 5 checkboxes + separate generic ring checkbox, and rechecks on failed save', async () => {
        const h = createWorkbenchHarness({ hiddenSceneFields: ['synopsis'], genericRings: false });
        h.mount();

        await vi.waitFor(() => {
            expect(h.container.checkboxes).toHaveLength(6);
        });

        expect(h.container.content).toContain('What readers see on revealed scenes');
        expect(h.container.content).toContain('Title, Cast, Narration, Story date · Original ring names');
        expect(h.container.content).toContain('Use generic ring names');
        expect(h.container.content).toContain('These choices apply to all revealed scenes. Scene text is sent separately.');

        // Simulate a failed save on Title checkbox: locks all checkboxes in flight, then rechecks website state.
        const baseImpl = h.reqSpy.getMockImplementation()!;
        let rejectSave: ((err: Error) => void) | null = null;
        let timelineFetchesAfterReject = 0;
        let saveRejected = false;
        h.reqSpy.mockImplementation((async (req: { url: string; body?: string }) => {
            const parsed = req.body ? JSON.parse(req.body) as Record<string, unknown> : {};
            if (req.url.endsWith('/timeline-share-sync') && parsed.action === 'set_details') {
                return new Promise((_resolve, reject) => {
                    rejectSave = (err: Error) => {
                        saveRejected = true;
                        h.setHidden(['synopsis', 'title']);
                        reject(err);
                    };
                });
            }
            if (req.url.endsWith('/timeline-share-sync') && saveRejected) {
                timelineFetchesAfterReject += 1;
            }
            return baseImpl(req as never);
        }) as never);

        const [titleBox, , castBox] = h.container.checkboxes;
        expect(titleBox.checked).toBe(true);
        titleBox.toggleCheckbox();
        expect(castBox.disabled).toBe(true);

        await vi.waitFor(() => {
            expect(rejectSave).not.toBeNull();
        });
        rejectSave!(new Error('network lost'));
        await vi.waitFor(() => {
            expect(timelineFetchesAfterReject).toBeGreaterThanOrEqual(1);
            expect(h.container.content).toContain('Cast, Narration, Story date · Original ring names');
        });
    });

    it('uses explicit two-step action verbs: Review scene → Send scene, and Review book → Add to vault', async () => {
        const h = createWorkbenchHarness({ connected: true, pendingRequests: true });
        h.mount();

        await vi.waitFor(() => {
            expect(h.container.buttons.some(b => b.text === 'Review scene')).toBe(true);
        });

        const reviewSceneBtn = h.container.buttons.find(b => b.text === 'Review scene')!;
        await reviewSceneBtn.click();
        const sendModal = DomModal.opened.at(-1) as unknown as SceneTextSendModal;
        expect(sendModal).toBeInstanceOf(SceneTextSendModal);
        await vi.waitFor(() => {
            const sendScreen = sendModal.contentEl as unknown as DomElement;
            expect(sendScreen.buttons.map(b => b.text)).toEqual(['Decline', 'Send scene']);
        });
        sendModal.close();

        // Switch to Community → Vault and verify Review book → Add to vault.
        h.container.find('ert-mini-tab')[1].click();
        const reviewBookBtn = h.container.buttons.find(b => b.text === 'Review book');
        expect(reviewBookBtn).toBeDefined();
        await reviewBookBtn!.click();
        const transferModal = DomModal.opened.at(-1) as unknown as BookFromCommunityModal;
        expect(transferModal).toBeInstanceOf(BookFromCommunityModal);
        await vi.waitFor(() => {
            const transferScreen = transferModal.contentEl as unknown as DomElement;
            expect(transferScreen.buttons.map(b => b.text)).toContain('Add to vault');
            expect(transferScreen.buttons.map(b => b.text)).not.toContain('Create book');
        });
        transferModal.close();
    });

    it('guards book-scoped async reads so a slow response from Book A never blocks or overwrites newly selected Book B', async () => {
        const h = createWorkbenchHarness({ connected: true, pendingRequests: true });
        const baseImpl = h.reqSpy.getMockImplementation()!;

        let resolveBookATimeline: () => void = () => {};
        let resolveBookARequests: () => void = () => {};
        const bookATimelineGate = new Promise<void>(r => { resolveBookATimeline = r; });
        const bookARequestsGate = new Promise<void>(r => { resolveBookARequests = r; });

        h.reqSpy.mockImplementation((async (req: { url: string; body?: string }) => {
            const parsed = req.body ? JSON.parse(req.body) as Record<string, unknown> : {};
            if (req.url.endsWith('/timeline-share-sync') && parsed.plugin_book_key === 'book-a') {
                await bookATimelineGate;
            }
            if (req.url.endsWith('/scene-release-sync') && parsed.plugin_book_key === 'book-a') {
                await bookARequestsGate;
            }
            return baseImpl(req as never);
        }) as never);

        // 1. Mount with Book A active; its timeline & scene-text requests remain in flight.
        const redraw = h.mount();

        // 2. Switch to Book B before Book A answers; Book B must fetch immediately and render its own 18-scene state.
        h.plugin.settings.activeBookId = 'book-b';
        if (typeof redraw === 'function') {
            (redraw as unknown as () => void)();
        } else {
            h.mount();
        }

        await vi.waitFor(() => {
            expect(h.container.content).toContain('0 of 18 scenes revealed');
        });
        expect(h.container.content).toContain('Salt & Smoke');
        expect(h.container.content).not.toContain('02 A Reply in Bark');

        // 3. Now Book A's slow responses arrive; Book B must remain untouched on screen.
        resolveBookATimeline();
        resolveBookARequests();
        await new Promise(r => setTimeout(r, 20));

        expect(h.container.content).toContain('Salt & Smoke');
        expect(h.container.content).toContain('0 of 18 scenes revealed');
        expect(h.container.content).not.toContain('1 of 2 scenes revealed');
        expect(h.container.content).not.toContain('02 A Reply in Bark');
    });

    it('Review sharing details shows the website, vault and preview facts as label and value rows, not chips', async () => {
        const h = createWorkbenchHarness({ connected: true });
        h.mount();

        const readout = (label: string) => h.container.find('ert-sharing-details__row')
            .find(row => row.children[0]?.text === label)?.children[1];

        await vi.waitFor(() => {
            expect(readout('Author')?.content).toBe('Eric Taylor @erictaylor');
        });
        const fold = h.container.find('ert-communityPreviewDetails')[0];
        expect(fold.find('ert-chip')).toEqual([]);
        expect(fold.find('ert-previewFrame')).toEqual([]);
        expect(fold.find('ert-kicker')).toEqual([]);

        expect(readout('Book')?.content).toBe('The Paper Orchard');
        expect(readout('Sharing')?.content).toBe('Level 4 — Everything above, plus scene text you send');
        expect(readout('Title')?.content).toBe('The Paper Orchard');
        expect(readout('Book status')?.content).toBe('Revising');
        expect(readout('Genre')?.classList.contains('is-empty')).toBe(true);
        expect(readout('Writing')?.content).toContain('Writing days');
        expect(readout('Scenes')?.content).toContain('Current stage mix');
        expect(readout('Words per day')?.content).toContain('Rounded to 50');
        expect(readout('Writing-time pattern')?.content).toContain('Never exact times or dates');
        expect(readout('Scene text')?.content).toBe('Until you send a scene Radial Timeline Community asked for');
        expect(readout('Hash')?.classList.contains('is-mono')).toBe(true);

        const titles = fold.find('ert-sharing-details__title').map(el => el.text);
        expect(titles).toEqual(['From your website profile', 'From this vault', 'Stays in this vault', 'Preview']);
        const edit = fold.find('ert-sharing-details__link')[0];
        expect(edit.text).toBe('Edit on My Books');
        expect(edit.href).toMatch(/\/me$/);
    });

    it('Review sharing details follows the active book, not the book the connection code was made for (blind spots 2026-12-15)', async () => {
        // The connection code was made for The Paper Orchard (book-a); Book B's own record is Salt & Smoke.
        const h = createWorkbenchHarness({ connected: true });
        h.plugin.settings.activeBookId = 'book-b';
        h.mount();

        const readout = (label: string) => h.container.find('ert-sharing-details__row')
            .find(row => row.children[0]?.text === label)?.children[1];

        await vi.waitFor(() => {
            expect(readout('Author')?.content).toBe('Eric Taylor @erictaylor');
        });
        expect(readout('Book')?.content).toBe('Salt & Smoke');
        expect(readout('Title')?.content).toBe('Salt & Smoke');
        expect(readout('Book status')?.content).toBe('Drafting');
        // Progress posts, and their scene counts, are the connected book's, and the rows say so.
        const naming = h.container.find('ert-communityPreviewDetails')[0].find('ert-sharing-details__row')
            .filter(row => row.content.includes('The Paper Orchard'));
        expect(naming.map(row => row.children[0]?.text)).toEqual(['Progress posts go to', 'Scene counts from']);
    });
});
