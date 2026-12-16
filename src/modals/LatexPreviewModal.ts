/*
 * LatexPreviewModal — small read-only modal that displays the full generated
 * LaTeX for a designed style. Opened from the Designed Style Wizard's footer
 * "View LaTeX" button. The wizard remains open behind it; closing returns
 * focus to the wizard.
 */
import { App, ButtonComponent, Modal, Notice } from 'obsidian';
import { t } from '../i18n';
import { createModalBar } from '../ui/modalBar';

export interface LatexPreviewModalOptions {
    latex: string;
    title: string;
}

export class LatexPreviewModal extends Modal {
    private readonly options: LatexPreviewModalOptions;

    constructor(app: App, options: LatexPreviewModalOptions) {
        super(app);
        this.options = options;
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add(
                'ert-ui',
                'ert-scope--modal',
                'ert-modal-shell',
                'ert-latex-preview-modal',
            );
        }
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-latex-preview');

        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createDiv({
            cls: 'ert-modal-title',
            text: t('ui.latexPreviewModal.title'),
        });
        contentEl.createDiv({
            cls: 'ert-modal-subtitle',
            text: this.options.title,
        });

        const pre = contentEl.createEl('pre', { cls: 'ert-latex-preview__pre' });
        pre.setText(this.options.latex);

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions ert-latex-preview__actions' });

        new ButtonComponent(actions)
            .setButtonText(t('ui.latexPreviewModal.copyButton'))
            .onClick(() => {
                const writer = navigator.clipboard;
                if (!writer) {
                    new Notice(t('ui.latexPreviewModal.clipboardUnavailable'));
                    return;
                }
                writer.writeText(this.options.latex).then(
                    () => { new Notice(t('ui.latexPreviewModal.copied')); },
                    (err: unknown) => {
                        const msg = err instanceof Error ? err.message : String(err);
                        new Notice(t('ui.latexPreviewModal.copyFailed', { error: msg }));
                    },
                );
            });

        new ButtonComponent(actions)
            .setButtonText(t('ui.latexPreviewModal.closeButton'))
            .setCta()
            .onClick(() => this.close());
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
