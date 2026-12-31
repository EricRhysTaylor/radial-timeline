/**
 * A small element tree and the Obsidian controls built on it, for dialog and
 * settings-block tests that run in Node. It records what the code under test
 * created, in order, and lets a test read the text and press the buttons.
 *
 * Use it from a `vi.mock` of the Obsidian mock:
 *
 *   vi.mock('../../tests/mocks/obsidian', async (original) => {
 *       const dom = await import('../../tests/mocks/fakeDom');
 *       return { ...await original(), Modal: dom.FakeModal, ButtonComponent: dom.FakeButton,
 *           Setting: dom.FakeSetting, Notice: dom.FakeNotice };
 *   });
 */

interface CreateOptions {
    cls?: string | string[];
    text?: string;
    href?: string;
    type?: string;
    attr?: Record<string, string>;
}

/** The window every fake element belongs to: records listeners so a test can fire one (focus, say). */
export class FakeWindow {
    private listeners = new Map<string, Set<() => void>>();
    addEventListener(type: string, listener: () => void): void {
        const set = this.listeners.get(type) ?? new Set();
        set.add(listener);
        this.listeners.set(type, set);
    }
    removeEventListener(type: string, listener: () => void): void { this.listeners.get(type)?.delete(listener); }
    dispatch(type: string): void { for (const listener of [...(this.listeners.get(type) ?? [])]) listener(); }
    listening(type: string): number { return this.listeners.get(type)?.size ?? 0; }
    reset(): void { this.listeners.clear(); }
}

export const fakeWindow = new FakeWindow();

export class FakeElement {
    /** Obsidian's `el.ownerDocument.win`, and the document's focused element. */
    ownerDocument = { win: fakeWindow, get activeElement(): FakeElement | null { return FakeElement.focused; } };
    parent: FakeElement | null = null;
    children: FakeElement[] = [];
    text = '';
    cls = '';
    href = '';
    button: FakeButton | null = null;
    setting: FakeSetting | null = null;
    style: Record<string, string> = {};
    setCssStyles(styles: Record<string, string>): void { Object.assign(this.style, styles); }
    /** Obsidian's `el.setCssProps`: the CSS custom properties set on the element. */
    cssProps: Record<string, string> = {};
    setCssProps(props: Record<string, string>): void { Object.assign(this.cssProps, props); }
    attributes: Record<string, string> = {};
    id = '';
    /** An `input`'s type, and a checkbox's state. */
    type = '';
    checked = false;
    disabled = false;
    /** The DOM's `hidden`: out of view, still in the tree. */
    hidden = false;
    /** A text input's contents and hint, as the author would type and read them. */
    value = '';
    placeholder = '';
    draggable = false;
    /** A fake element counts as on screen until a test says otherwise. */
    isConnected = true;
    /** A text box's selection, as the last `setSelectionRange` left it. */
    selectionStart: number | null = null;
    selectionEnd: number | null = null;
    setSelectionRange(start: number, end: number): void { this.selectionStart = start; this.selectionEnd = end; }
    dataset: Record<string, string> = {};
    private listeners = new Map<string, Array<(event?: unknown) => void>>();
    classList = {
        add: (...names: string[]): void => { this.cls = [this.cls, ...names].filter(Boolean).join(' '); },
        remove: (...names: string[]): void => { this.cls = this.cls.split(' ').filter(name => name && !names.includes(name)).join(' '); },
        toggle: (name: string, force?: boolean): boolean => {
            const on = force ?? !this.classList.contains(name);
            if (on && !this.classList.contains(name)) this.classList.add(name);
            if (!on) this.classList.remove(name);
            return on;
        },
        contains: (name: string): boolean => this.cls.split(' ').includes(name),
    };

    constructor(public tag = 'div') {}

    private add(tag: string, options: CreateOptions | string = {}): FakeElement {
        const el = new FakeElement(tag);
        const o = typeof options === 'string' ? { cls: options } : options;
        if (o.cls) el.cls = Array.isArray(o.cls) ? o.cls.join(' ') : o.cls;
        if (o.text) el.text = o.text;
        if (o.href) el.href = o.href;
        if (o.type) el.type = o.type;
        if (o.attr) el.attributes = { ...o.attr };
        el.parent = this;
        this.children.push(el);
        return el;
    }

    createDiv(options?: CreateOptions | string): FakeElement { return this.add('div', options); }
    createSpan(options?: CreateOptions | string): FakeElement { return this.add('span', options); }
    createEl(tag: string, options?: CreateOptions | string): FakeElement { return this.add(tag, options); }
    createSvg(tag: string, options?: CreateOptions | string): FakeElement { return this.add(tag, options); }
    appendText(text: string): void { this.add('#text', { text }); }
    setText(text: string): void { this.text = text; this.children = []; }
    /** As in the DOM, a focused element that is removed no longer has focus. */
    empty(): void {
        if (FakeElement.focused && FakeElement.focused !== this && this.contains(FakeElement.focused)) FakeElement.focused = null;
        this.children = [];
        this.text = '';
    }
    addClass(...names: string[]): void { this.classList.add(...names); }
    removeClass(...names: string[]): void { this.classList.remove(...names); }
    toggleClass(name: string, on: boolean): void { this.classList.toggle(name, on); }
    hasClass(name: string): boolean { return this.classList.contains(name); }
    setAttribute(name: string, value: string): void { this.attributes[name] = value; }
    setAttr(name: string, value: string): void { this.setAttribute(name, value); }
    getAttribute(name: string): string | null { return this.attributes[name] ?? null; }
    removeAttribute(name: string): void { delete this.attributes[name]; }
    /** Whether `other` is this element or under it, as the DOM's contains. */
    contains(other: FakeElement | null): boolean { return !!other && (other === this || this.all().includes(other)); }
    /** How many times the element was scrolled into view. */
    scrolledIntoView = 0;
    scrollIntoView(): void { this.scrolledIntoView += 1; }
    /** Move a child to the front, as the DOM's prepend does. */
    prepend(child: FakeElement): void {
        child.parent = this;
        this.children = [child, ...this.children.filter(el => el !== child)];
    }
    get firstChild(): FakeElement | null { return this.children[0] ?? null; }
    insertBefore(child: FakeElement, ref: FakeElement | null): FakeElement {
        child.parent = this;
        this.children = this.children.filter(el => el !== child);
        if (!ref) {
            this.children.push(child);
            return child;
        }
        const idx = this.children.indexOf(ref);
        if (idx < 0) this.children.push(child);
        else this.children.splice(idx, 0, child);
        return child;
    }
    remove(): void {
        if (!this.parent) return;
        this.parent.children = this.parent.children.filter(el => el !== this);
        this.parent = null;
    }
    addEventListener(type: string, listener: (event?: unknown) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    removeEventListener(type: string, listener: (event?: unknown) => void): void {
        this.listeners.set(type, (this.listeners.get(type) ?? []).filter(other => other !== listener));
    }

    /** The element that last took keyboard focus. */
    static focused: FakeElement | null = null;
    focus(): void { FakeElement.focused = this; }
    /** The element a pointer is held down on: the DOM's `:active`. */
    static pressed: FakeElement | null = null;

    /** Click a plain element button, as the author would: a disabled one can't be clicked. */
    click(): void {
        if (this.disabled) throw new Error(`The "${this.content}" button is disabled.`);
        for (const listener of this.listeners.get('click') ?? []) listener();
    }

    /**
     * The first element under this one matching `.class`, `:scope > .class`,
     * a bare tag name, `tag:active`, or `[name="value"]` optionally after a tag name.
     */
    querySelector(selector: string): FakeElement | null {
        const byClass = /^\.([\w-]+)$/.exec(selector);
        if (byClass) return this.find(byClass[1])[0] ?? null;
        const pressed = /^([a-z]+):active$/.exec(selector);
        if (pressed) return this.all().find(el => el.tag === pressed[1] && el === FakeElement.pressed) ?? null;
        if (/^[a-z]+$/.test(selector)) return this.all().find(el => el.tag === selector) ?? null;
        const directClass = /^:scope\s*>\s*\.([\w-]+)$/.exec(selector);
        if (directClass) {
            return this.children.find(el => el.classList.contains(directClass[1])) ?? null;
        }
        const match = /^([a-z]*)\[([\w-]+)="([^"]*)"\]$/.exec(selector);
        if (!match) throw new Error(`The fake DOM can't read the selector ${selector}`);
        const [, tag, name, value] = match;
        return this.all().find(el => (!tag || el.tag === tag) && el.attributes[name] === value) ?? null;
    }

    /** Every element under this one holding `[attribute]`, or of `.class`. */
    querySelectorAll(selector: string): FakeElement[] {
        const match = /^(?:\[([\w-]+)\]|\.([\w-]+))$/.exec(selector);
        if (!match) throw new Error(`The fake DOM can't list the selector ${selector}`);
        return match[1] ? this.all().filter(el => match[1] in el.attributes) : this.find(match[2]);
    }

    get tagName(): string { return this.tag.toUpperCase(); }

    /** For `.class` alone. */
    matches(selector: string): boolean { return this.classList.contains(selector.slice(1)); }
    closest(selector: string): FakeElement | null { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null; }

    /** Fire an event at this element (a drag, a key, a changed text box), with the event the handlers read. */
    dispatch(type: string, event: Record<string, unknown> = {}): void {
        const full = { preventDefault: () => undefined, stopPropagation: () => undefined, ...event };
        for (const listener of this.listeners.get(type) ?? []) listener(full);
    }

    /** Type into a text box and leave it, as the author would: the box fires its change. */
    typeAndLeave(text: string): void {
        if (this.disabled) throw new Error('The text box is disabled.');
        this.value = text;
        this.dispatch('change');
    }

    /** Click a checkbox, as the author would: a disabled one can't be clicked. */
    toggle(): void {
        if (this.disabled) throw new Error('The checkbox is disabled.');
        this.checked = !this.checked;
        for (const listener of this.listeners.get('change') ?? []) listener();
    }

    /** Every checkbox under this element, in document order. */
    get checkboxes(): FakeElement[] {
        return this.all().filter(el => el.tag === 'input' && el.type === 'checkbox');
    }

    /** Every element under this one, in document order. */
    all(): FakeElement[] {
        return this.children.flatMap(child => [child, ...child.all()]);
    }

    /** The words on screen under this element, in document order, one space between elements. For "is this said". */
    get content(): string {
        return [this.text, ...this.children.map(child => child.content)].filter(Boolean).join(' ');
    }

    /** This element's text exactly as the DOM would join it. For "is this the text". */
    get textContent(): string {
        return this.text + this.children.map(child => child.textContent).join('');
    }
    set textContent(value: string) {
        this.setText(value);
    }

    find(cls: string): FakeElement[] {
        return this.all().filter(el => el.classList.contains(cls));
    }

    get buttons(): FakeButton[] {
        return this.all().flatMap(el => (el.button ? [el.button] : []));
    }

    get settings(): FakeSetting[] {
        return this.all().flatMap(el => (el.setting ? [el.setting] : []));
    }

    /** The button with this label; throws when it is not on screen. */
    buttonNamed(label: string): FakeButton {
        const hit = this.buttons.find(button => button.text === label);
        if (!hit) throw new Error(`No "${label}" button. On screen: ${this.buttons.map(button => button.text).join(', ') || 'none'}`);
        return hit;
    }
}

export class FakeButton {
    text = '';
    disabled = false;
    cta = false;
    buttonEl: FakeElement;
    private handler: () => unknown = () => undefined;

    constructor(parent: FakeElement) {
        this.buttonEl = parent.createEl('button');
        this.buttonEl.button = this;
    }

    setButtonText(text: string): this { this.text = text; this.buttonEl.text = text; return this; }
    setCta(): this { this.cta = true; return this; }
    setClass(cls: string): this { this.buttonEl.addClass(cls); return this; }
    setDisabled(disabled: boolean): this { this.disabled = disabled; return this; }
    onClick(handler: () => unknown): this { this.handler = handler; return this; }

    /** Press it, as the author would: a disabled button can't be pressed. */
    async click(): Promise<void> {
        if (this.disabled) throw new Error(`The "${this.text}" button is disabled.`);
        await this.handler();
    }
}

export class FakeDropdown {
    options: Array<{ value: string; label: string }> = [];
    value = '';
    disabled = false;
    selectEl = new FakeElement('select');
    setDisabled(disabled: boolean): this { this.disabled = disabled; return this; }
    private handler: (value: string) => unknown = () => undefined;

    addOption(value: string, label: string): this { this.options.push({ value, label }); return this; }
    setValue(value: string): this { this.value = value; return this; }
    getValue(): string { return this.value; }
    onChange(handler: (value: string) => unknown): this { this.handler = handler; return this; }

    async choose(value: string): Promise<void> {
        if (!this.options.some(option => option.value === value)) throw new Error(`No "${value}" option.`);
        this.value = value;
        await this.handler(value);
    }
}

export class FakeToggle {
    value = false;
    disabled = false;
    private handler: (value: boolean) => unknown = () => undefined;

    setValue(value: boolean): this { this.value = value; return this; }
    setDisabled(disabled: boolean): this { this.disabled = disabled; return this; }
    onChange(handler: (value: boolean) => unknown): this { this.handler = handler; return this; }

    async flip(next: boolean): Promise<void> {
        if (this.disabled) throw new Error('The toggle is disabled.');
        this.value = next;
        await this.handler(next);
    }
}

export class FakeSetting {
    name = '';
    heading = false;
    settingEl: FakeElement;
    nameEl: FakeElement;
    descEl: FakeElement;
    controlEl: FakeElement;
    dropdown: FakeDropdown | null = null;
    toggle: FakeToggle | null = null;

    constructor(parent: FakeElement) {
        this.settingEl = parent.createDiv('setting-item');
        this.settingEl.setting = this;
        this.nameEl = this.settingEl.createDiv();
        this.descEl = this.settingEl.createDiv();
        this.controlEl = this.settingEl.createDiv();
    }

    setName(name: string): this { this.name = name; this.nameEl.text = name; return this; }
    setDesc(desc: string): this { this.descEl.text = desc; return this; }
    setHeading(): this { this.heading = true; return this; }
    addButton(build: (button: FakeButton) => unknown): this { build(new FakeButton(this.controlEl)); return this; }
    addDropdown(build: (dropdown: FakeDropdown) => unknown): this {
        this.dropdown = new FakeDropdown();
        // Obsidian puts the dropdown's select in the control area.
        this.dropdown.selectEl.parent = this.controlEl;
        this.controlEl.children.push(this.dropdown.selectEl);
        build(this.dropdown);
        return this;
    }
    addToggle(build: (toggle: FakeToggle) => unknown): this { this.toggle = new FakeToggle(); build(this.toggle); return this; }

    /** The description and every note under it. */
    get desc(): string { return this.descEl.content; }
    get buttons(): FakeButton[] { return this.controlEl.buttons; }
}

export class FakeModal {
    /** Every dialog opened since the last `resetFakeDom()`, oldest first. */
    static opened: FakeModal[] = [];
    contentEl = new FakeElement();
    modalEl = new FakeElement();
    titleEl = new FakeElement();
    scope = { register: (): void => undefined };
    isOpen = false;

    constructor(public app: unknown) {}

    open(): void {
        this.isOpen = true;
        FakeModal.opened.push(this);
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

/** Every Notice shown since the last `resetFakeDom()`. */
export const notices: string[] = [];

export class FakeNotice {
    constructor(message: string) {
        notices.push(message);
    }
}

export function resetFakeDom(): void {
    notices.length = 0;
    FakeModal.opened = [];
    FakeElement.focused = null;
    FakeElement.pressed = null;
    fakeWindow.reset();
}
