import { Modal, setIcon } from 'obsidian';
import { setAccessibleLabel } from '../utils/domTooltip';
import { createModalBar } from './modalBar';

export type ErtModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ErtModalShellOptions {
    /** Standard size variant — adds `ert-modal-shell--{size}`. */
    size?: ErtModalSize;
    /** Custom width override — applied to `modalEl.style.width`. */
    width?: string;
    /** Use the 3-zone Instrument Panel layout (pinned header, scrolling body, pinned footer). */
    zoned?: boolean;
    /** Additional classes for `modalEl` (feature-specific shells like `ert-modal--note-creator`). */
    shellClasses?: string[];
    /** Additional classes for `contentEl` (feature-specific containers). */
    containerClasses?: string[];
}

export interface ErtModalHeaderOptions {
    title: string;
    subtitle?: string;
    /** Quiet uppercase monospace context readout shown right-aligned in the title bar. */
    context?: string;
    /** Optional subtle inline status/tier tag placed beside the title. */
    tag?: {
        text: string;
        tone?: 'neutral' | 'pro' | 'warn' | 'ok';
        icon?: string;
    };
    /** Optional wiki/docs link icon placed beside the context readout. */
    wikiUrl?: string;
    wikiLabel?: string;
    wikiIcon?: string;
    /** Compact context shown opposite the title. */
    badge?: {
        text: string;
        /** Override default badge class. Defaults to `ert-modal-badge`. */
        cls?: string;
    };
}

/**
 * The Instrument Panel title bar: title and tag on the left, the quiet context
 * readout and docs link on the right, and an optional subtitle under it.
 * Dialogs mount it through `ErtModal.mountHeader`; settings tabs call it
 * directly, so both draw the same header from one place.
 */
export function renderInstrumentHeader(parent: HTMLElement, options: ErtModalHeaderOptions): HTMLElement {
    const header = createModalBar(parent, 'ert-modal-header');
    const hasBarExtras = Boolean(options.context || options.tag || options.wikiUrl);

    if (options.badge) {
        header.createSpan({
            cls: options.badge.cls ?? 'ert-modal-badge',
            text: options.badge.text,
        });
    }
    if (hasBarExtras) {
        const topRow = header.createDiv({ cls: 'ert-modal-header__bar' });
        const left = topRow.createDiv({ cls: 'ert-modal-header__left' });
        left.createDiv({ cls: 'ert-modal-title', text: options.title });
        if (options.tag) {
            const toneCls = options.tag.tone ? ` ert-modal-tag--${options.tag.tone}` : '';
            const tagEl = left.createSpan({ cls: `ert-modal-tag${toneCls}` });
            if (options.tag.icon) {
                const iconEl = tagEl.createSpan({ cls: 'ert-modal-tag__icon' });
                setIcon(iconEl, options.tag.icon);
            }
            tagEl.createSpan({ text: options.tag.text });
        }
        if (options.context || options.wikiUrl) {
            const right = topRow.createDiv({ cls: 'ert-modal-header__right' });
            if (options.context) {
                right.createSpan({ cls: 'ert-modal-context', text: options.context });
            }
            if (options.wikiUrl) {
                const link = right.createEl('a', {
                    cls: 'ert-modal-badge__wikiLink',
                    href: options.wikiUrl,
                    attr: {
                        target: '_blank',
                        rel: 'noopener',
                    },
                });
                setAccessibleLabel(link, options.wikiLabel ?? 'Open documentation');
                setIcon(link, options.wikiIcon ?? 'external-link');
            }
        }
    } else {
        header.createDiv({ cls: 'ert-modal-title', text: options.title });
    }

    if (options.subtitle) {
        parent.createDiv({ cls: 'ert-modal-subtitle', text: options.subtitle });
    }
    return header;
}

export interface ErtModalFooterSlots {
    footer: HTMLElement;
    lead: HTMLElement;
    actions: HTMLElement;
}

/**
 * Shared base for modals using the ERT Instrument Panel shell contract.
 *
 * Subclasses call `applyShell()` in `onOpen()` (after `contentEl.empty()`) and
 * compose the canonical layout with `mountHeader()`, `createBody()`, and
 * `createFooter()` (or `mountActions()`).
 */
export abstract class ErtModal extends Modal {
    protected applyShell(options: ErtModalShellOptions = {}): void {
        const { modalEl, contentEl } = this;
        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell');
            if (options.size) {
                modalEl.classList.add(`ert-modal-shell--${options.size}`);
            }
            if (options.width) {
                modalEl.style.width = options.width; // SAFE: Modal sizing via inline styles (Obsidian pattern)
            }
            if (options.shellClasses && options.shellClasses.length > 0) {
                modalEl.classList.add(...options.shellClasses);
            }
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');
        if (options.zoned) {
            contentEl.addClass('ert-modal-container--zoned');
        }
        if (options.containerClasses && options.containerClasses.length > 0) {
            contentEl.addClass(...options.containerClasses);
        }
    }

    protected mountHeader(options: ErtModalHeaderOptions): HTMLElement {
        return renderInstrumentHeader(this.contentEl, options);
    }

    protected createBody(cls?: string): HTMLElement {
        const classes = cls ? `ert-modal-body ert-stack ${cls}` : 'ert-modal-body ert-stack';
        return this.contentEl.createDiv({ cls: classes });
    }

    protected createFooter(options: { note?: string } = {}): ErtModalFooterSlots {
        const footer = this.contentEl.createDiv({ cls: 'ert-modal-footer' });
        const lead = footer.createDiv({ cls: 'ert-modal-footer__lead' });
        if (options.note) {
            lead.createSpan({ cls: 'ert-modal-footer__note', text: options.note });
        }
        const actions = footer.createDiv({ cls: 'ert-modal-footer__actions' });
        return { footer, lead, actions };
    }

    protected mountActions(): HTMLElement {
        return this.contentEl.createDiv({ cls: 'ert-modal-actions' });
    }
}
