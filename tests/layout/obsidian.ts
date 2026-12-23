/**
 * Obsidian, as much of it as a view needs to draw itself in a plain browser
 * page: the element helpers it adds to the DOM, a pane with its header, and
 * icons of the right size. Everything else comes from the unit tests' stand-in.
 * Used only by scripts/check-layout.mjs.
 */
import { Component } from '../mocks/obsidian';

export * from '../mocks/obsidian';

type ElementInfo = string | { cls?: string | string[]; text?: string; attr?: Record<string, string | number | boolean | null>; type?: string; value?: string; placeholder?: string; title?: string; href?: string };

const SVG_NS = 'http://www.w3.org/2000/svg';

function dress<T extends Element>(el: T, info?: ElementInfo, callback?: (el: T) => void): T {
    const options = typeof info === 'string' ? { cls: info } : info ?? {};
    const classes = Array.isArray(options.cls) ? options.cls : (options.cls ?? '').split(/\s+/);
    el.classList.add(...classes.filter(Boolean));
    if (options.text !== undefined) el.textContent = options.text;
    for (const [name, value] of Object.entries(options.attr ?? {})) {
        if (value === null || value === false) continue;
        el.setAttribute(name, value === true ? '' : String(value));
    }
    for (const name of ['type', 'value', 'placeholder', 'title', 'href'] as const) {
        if (options[name] !== undefined) el.setAttribute(name, options[name]);
    }
    callback?.(el);
    return el;
}

/** The helpers Obsidian adds to windows (a new element) and to nodes (a new child). */
function installDomHelpers(): void {
    const create = (tag: string, info?: ElementInfo, callback?: (el: Element) => void) => dress(document.createElement(tag), info, callback);
    const createSvg = (tag: string, info?: ElementInfo, callback?: (el: Element) => void) => dress(document.createElementNS(SVG_NS, tag), info, callback);
    const makers = {
        createEl: create,
        createDiv: (info?: ElementInfo, callback?: (el: Element) => void) => create('div', info, callback),
        createSpan: (info?: ElementInfo, callback?: (el: Element) => void) => create('span', info, callback),
        createSvg,
        createFragment: () => document.createDocumentFragment(),
    };
    Object.assign(window, makers, { activeWindow: window, activeDocument: document });

    const child = (make: (...args: never[]) => Element) => function (this: Node, ...args: never[]) {
        return this.appendChild(make(...args));
    };
    Object.assign(Node.prototype, {
        createEl: child(makers.createEl as never),
        createDiv: child(makers.createDiv as never),
        createSpan: child(makers.createSpan as never),
        createSvg: child(makers.createSvg as never),
        empty(this: Node) { while (this.lastChild) this.removeChild(this.lastChild); },
        instanceOf(this: Node, type: new () => unknown) { return this instanceof type; },
        appendText(this: Node, text: string) { this.appendChild(document.createTextNode(text)); },
        detach(this: ChildNode) { this.remove(); },
    });
    Object.assign(Element.prototype, {
        addClass(this: Element, ...names: string[]) { this.classList.add(...names); },
        addClasses(this: Element, names: string[]) { this.classList.add(...names); },
        removeClass(this: Element, ...names: string[]) { this.classList.remove(...names); },
        toggleClass(this: Element, name: string, on: boolean) { this.classList.toggle(name, on); },
        hasClass(this: Element, name: string) { return this.classList.contains(name); },
        setText(this: Element, text: string) { this.textContent = text; },
        setAttr(this: Element, name: string, value: string) { this.setAttribute(name, value); },
        setCssProps(this: HTMLElement, props: Record<string, string>) { for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value); },
        setCssStyles(this: HTMLElement, styles: Partial<CSSStyleDeclaration>) { Object.assign(this.style, styles); },
    });
    for (const [name, value] of [['win', window], ['doc', document]] as const) {
        Object.defineProperty(Node.prototype, name, { get: () => value });
    }
    Object.defineProperty(Document.prototype, 'win', { get: () => window });
}
installDomHelpers();

/** The language under test. The page sets it before it builds a view. */
export const language = { code: 'en' };
export const getLanguage = (): string => language.code;
export const moment = { locale: () => language.code };

/** An icon's shape does not change the layout; its size comes from the style sheets. */
export function setIcon(parent: HTMLElement, icon: string): void {
    parent.empty();
    const svg = parent.createSvg('svg', { cls: ['svg-icon', `lucide-${icon}`], attr: { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor' } });
    svg.createSvg('rect', { attr: { x: 4, y: 4, width: 16, height: 16, rx: 3 } });
}

/** A pane as Obsidian builds it: back and forward, the title, the "more options" button. */
export class ItemView extends Component {
    app: unknown;
    containerEl: HTMLElement;
    contentEl: HTMLElement;

    constructor(public leaf: { app: unknown }) {
        super();
        this.app = leaf.app;
        this.containerEl = document.createElement('div');
        this.containerEl.className = 'workspace-leaf-content';
        const header = this.containerEl.createDiv('view-header');
        const navButtons = header.createDiv('view-header-left').createDiv('view-header-nav-buttons');
        for (const [icon, label] of [['lucide-arrow-left', 'Navigate back'], ['lucide-arrow-right', 'Navigate forward']]) {
            setIcon(navButtons.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } }), icon);
        }
        const title = header.createDiv('view-header-title-container mod-at-start mod-at-end');
        title.createDiv('view-header-title-parent');
        title.createDiv({ cls: 'view-header-title', text: 'Title' });
        setIcon(header.createDiv('view-actions').createEl('button', { cls: 'clickable-icon view-action', attr: { 'aria-label': 'More options' } }), 'lucide-more-vertical');
        this.contentEl = this.containerEl.createDiv('view-content');
    }

    getViewType(): string { return ''; }
    getDisplayText(): string { return ''; }
    setState(): Promise<void> { return Promise.resolve(); }
    onOpen(): Promise<void> { return Promise.resolve(); }
    onClose(): Promise<void> { return Promise.resolve(); }
}

/** One paragraph per block: enough prose to fill the reading column. */
export const MarkdownRenderer = {
    render(_app: unknown, markdown: string, el: HTMLElement): Promise<void> {
        markdown.split(/\n{2,}/).forEach(block => el.createEl('p', { text: block }));
        return Promise.resolve();
    },
};
