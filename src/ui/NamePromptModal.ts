/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { App, ButtonComponent, Notice } from 'obsidian';
import { ErtModal, type ErtModalShellOptions } from './ErtModal';
import { scheduleFocusAfterPaint } from '../utils/domFocus';
import { t } from '../i18n';

export interface NamePromptModalOptions {
    title: string;
    subtitle?: string;
    /** Badge text above the title; no badge when absent. */
    badge?: string;
    initialValue: string;
    placeholder?: string;
    actionLabel: string;
    cancelLabel?: string;
    /** A null notice leaves an empty prompt open silently, as in Runtime. */
    emptyNotice: string | null;
    /** Return false to keep the modal open; the caller has already told the author why. */
    onSubmit: (value: string) => Promise<boolean | void> | boolean | void;
    /** Shell sizing; defaults to a 420px modal. */
    shell?: ErtModalShellOptions;
}

/** Common field for naming prompts, including first-book setup with its folder preview. */
export function createNameInput(parent: HTMLElement, value: string, placeholder?: string): HTMLInputElement {
    const container = parent.createDiv({ cls: 'ert-search-input-container' });
    const input = container.createEl('input', { type: 'text', value, cls: 'ert-input ert-input--full' });
    if (placeholder) input.setAttr('placeholder', placeholder);
    scheduleFocusAfterPaint(input, { selectText: true });
    return input;
}

/**
 * One text field, one primary action, Enter submits, Cancel closes.
 * The single prompt for naming and renaming things.
 */
export class NamePromptModal extends ErtModal {
    private readonly options: NamePromptModalOptions;

    constructor(app: App, options: NamePromptModalOptions) {
        super(app);
        this.options = options;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        this.applyShell(this.options.shell ?? { size: 'sm' });
        this.mountHeader({
            title: this.options.title,
            subtitle: this.options.subtitle,
            badge: this.options.badge ? { text: this.options.badge } : undefined
        });

        const inputEl = createNameInput(contentEl, this.options.initialValue, this.options.placeholder);

        const submit = async () => {
            const value = inputEl.value.trim();
            if (!value) {
                if (this.options.emptyNotice) new Notice(this.options.emptyNotice);
                return;
            }
            const keepOpen = (await this.options.onSubmit(value)) === false;
            if (!keepOpen) this.close();
        };

        const actions = this.mountActions();
        new ButtonComponent(actions).setButtonText(this.options.cancelLabel ?? t('common.cancel')).onClick(() => this.close());
        new ButtonComponent(actions).setButtonText(this.options.actionLabel).setCta().onClick(() => { void submit(); });

        inputEl.addEventListener('keydown', (evt: KeyboardEvent) => { // SAFE: direct addEventListener; Modal lifecycle manages cleanup
            if (evt.key === 'Enter') {
                evt.preventDefault();
                void submit();
            }
        });
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
