/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * The small dialogs the Manuscript options window opens: name a new export preset,
 * confirm deleting a preset or saved manuscript, and pick a source folder or file.
 */

import { App, ButtonComponent, FuzzySuggestModal, Modal, Notice, TAbstractFile, TFile, TFolder } from 'obsidian';
import { t } from '../i18n';
import { createModalBar } from '../ui/modalBar';

export class SaveExportTemplateModal extends Modal {
    private readonly onSave: (name: string) => void;
    private readonly defaultName: string;

    constructor(app: App, onSave: (name: string) => void, defaultName: string) {
        super(app);
        this.onSave = onSave;
        this.defaultName = defaultName;
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--md');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-template-dialog');

        const hero = createModalBar(contentEl, 'ert-modal-header');
        hero.createDiv({ cls: 'ert-modal-title', text: t('ui.manuscriptOptionsModal.savePresetTitle') });
        contentEl.createDiv({ cls: 'ert-modal-subtitle', text: t('ui.manuscriptOptionsModal.savePresetSubtitle') });

        const body = contentEl.createDiv({ cls: 'ert-template-dialog-panel' });
        let currentName = this.defaultName;
        const input = body.createEl('input', {
            cls: 'ert-input ert-input--full',
            attr: { type: 'text', placeholder: t('ui.manuscriptOptionsModal.presetNamePlaceholder'), value: this.defaultName }
        });
        input.addEventListener('input', () => {
            currentName = input.value;
        });

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(actions)
            .setButtonText(t('common.cancel'))
            .onClick(() => this.close());
        new ButtonComponent(actions)
            .setButtonText(t('ui.manuscriptOptionsModal.createPreset'))
            .setCta()
            .onClick(() => {
                const trimmed = currentName.trim();
                if (!trimmed) {
                    new Notice(t('ui.manuscriptOptionsModal.presetNameRequired'));
                    return;
                }
                this.onSave(trimmed);
                this.close();
            });
    }
}

export class DeletePublishingItemModal extends Modal {
    private readonly templateName: string;
    private readonly onConfirm: () => void;

    constructor(app: App, templateName: string, onConfirm: () => void, private readonly itemLabel: 'export preset' | 'saved manuscript' = 'export preset') {
        super(app);
        this.templateName = templateName;
        this.onConfirm = onConfirm;
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--sm');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-template-dialog');

        const hero = createModalBar(contentEl, 'ert-modal-header');
        const isSavedManuscript = this.itemLabel === 'saved manuscript';
        hero.createDiv({ cls: 'ert-modal-title', text: isSavedManuscript ? t('ui.manuscriptOptionsModal.deleteSavedManuscriptTitle') : t('ui.manuscriptOptionsModal.deleteExportPresetTitle') });
        contentEl.createDiv({ cls: 'ert-modal-subtitle', text: isSavedManuscript
            ? t('ui.manuscriptOptionsModal.deleteSavedManuscriptSubtitle', { name: this.templateName })
            : t('ui.manuscriptOptionsModal.deleteExportPresetSubtitle', { name: this.templateName }) });

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(actions)
            .setButtonText(t('common.cancel'))
            .onClick(() => this.close());
        new ButtonComponent(actions)
            .setButtonText(t('ui.manuscriptOptionsModal.delete'))
            .setDestructive()
            .onClick(() => {
                this.onConfirm();
                this.close();
            });
    }
}

export class ManuscriptSourcePicker extends FuzzySuggestModal<TAbstractFile> {
    constructor(app: App, private readonly kind: 'folder' | 'file', private readonly onChoose: (path: string) => void) {
        super(app);
        this.setPlaceholder(kind === 'folder' ? t('ui.manuscriptOptionsModal.chooseFolderPlaceholder') : t('ui.manuscriptOptionsModal.chooseFilePlaceholder'));
    }
    getItems(): TAbstractFile[] {
        return this.app.vault.getAllLoadedFiles().filter(entry => this.kind === 'folder'
            ? entry instanceof TFolder && entry.path.length > 0
            : entry instanceof TFile && entry.extension === 'md');
    }
    getItemText(entry: TAbstractFile): string { return entry.path; }
    onChooseItem(entry: TAbstractFile): void { this.onChoose(entry.path); }
}
