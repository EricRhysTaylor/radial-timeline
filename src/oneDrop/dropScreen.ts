/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The drop screen: the starter timeline with "Drop your book here" in its
 * center, and beside it the other ways in. A manuscript already in the vault is
 * one click. The same picker serves optional folder review.
 */

import { ButtonComponent, normalizePath, setIcon, TFile, TFolder, type App, type Component } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { candidateParts, pausedFolder } from './FolderReview';
import { renderScrivenerExportHelp, renderSourceParts } from '../modals/OnboardingScrivenerReview';
import { candidatePath, countSceneNotes, discoverOnboardingCandidates } from '../onboarding/discovery';
import { basename } from '../onboarding/paths';
import { ModalFolderSuggest } from '../settings/FolderSuggest';
import { t } from '../i18n';
import { withAccessibleLabel } from '../utils/domTooltip';
import { internalDraggedFiles } from '../utils/obsidianInternals';
import { droppedManuscript, pickedManuscript } from './droppedFiles';
import { drawImportWheel } from './importWheel';
import { vaultChoice, type ManuscriptChoice } from './readManuscript';

export interface DropScreenHost {
    app: App;
    plugin: RadialTimelinePlugin;
    /** Listeners on this screen, let go when the next one is drawn. */
    scope: Component;
    choose: (choice: ManuscriptChoice) => void;
    /** Why the last manuscript could not be read, shown above the choices. */
    trouble: { message: string; showExportHelp: boolean } | null;
    advanced: boolean;
    showFolders: () => void;
    reviewFolder: (path: string, existing: boolean, advanced: boolean) => void;
}

function chooseFromVault(host: DropScreenHost, item: TFolder | TFile): void {
    if (item instanceof TFolder) {
        const existing = countSceneNotes(host.app, item.path) > 0;
        if (existing || host.advanced) { host.reviewFolder(item.path, existing, host.advanced); return; }
    }
    host.choose(vaultChoice(host.app, item));
}

export function renderDropWheel(host: DropScreenHost, wheelHost: HTMLElement): void {
    const wheel = drawImportWheel(host.plugin, wheelHost, null, { title: '', stage: 'Zero', openScene: null, label: t('ui.oneDrop.starterLabel') });
    if (host.advanced) {
        setIcon(wheel.center.createDiv({ cls: 'ert-one-drop-hub__icon' }), 'folder-search');
        wheel.center.createDiv({ cls: 'ert-one-drop-hub__title', text: t('ui.oneDrop.inThisVault') });
        return;
    }
    setIcon(wheel.center.createDiv({ cls: 'ert-one-drop-hub__icon' }), 'arrow-down');
    wheel.center.createDiv({ cls: 'ert-one-drop-hub__title', text: t('ui.oneDrop.dropHere') });

    // Obsidian can lay its own drop overlay over the view, so the pointer's
    // place decides, not the element under it (see timetable/NoteDropCapture).
    const doc = wheelHost.ownerDocument;
    const isOver = (event: DragEvent): boolean => {
        const area = wheelHost.closest('.ert-one-drop')?.getBoundingClientRect();
        return !!area && event.clientX >= area.left && event.clientX <= area.right && event.clientY >= area.top && event.clientY <= area.bottom;
    };
    const fromVault = (): TFolder | TFile | null =>
        internalDraggedFiles(host.app).find((item): item is TFolder | TFile => item instanceof TFolder || item instanceof TFile) ?? null; // SAFE: null means the drag did not start in the vault
    const accepts = (event: DragEvent): boolean => isOver(event) && (!!fromVault() || !!event.dataTransfer?.types.includes('Files'));
    const mark = (on: boolean): void => wheelHost.toggleClass('is-drop-target', on);
    host.scope.registerDomEvent(doc, 'dragover', (event: DragEvent) => {
        const accepted = accepts(event);
        mark(accepted);
        if (!accepted) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    }, true);
    host.scope.registerDomEvent(doc, 'drop', (event: DragEvent) => {
        mark(false);
        if (!accepts(event) || !event.dataTransfer) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const item = fromVault();
        if (item) { chooseFromVault(host, item); return; }
        const dropped = droppedManuscript(event.dataTransfer);
        if (dropped) host.choose(dropped);
    }, true);
    host.scope.registerDomEvent(doc, 'dragend', () => mark(false), true);
    host.scope.registerDomEvent(doc, 'dragleave', (event: DragEvent) => { if (!event.relatedTarget) mark(false); }, true);
}

function pickFiles(host: DropScreenHost, folder: boolean): void {
    const input = createEl('input', { type: 'file' });
    if (folder) input.webkitdirectory = true;
    else input.accept = '.docx,.md,.txt,.html,.htm';
    host.scope.registerDomEvent(input, 'change', () => {
        if (input.files?.length) host.choose(pickedManuscript(input.files));
    });
    input.click();
}

export function renderDropPanel(host: DropScreenHost, panel: HTMLElement): void {
    const intro = panel.createDiv({ cls: 'ert-one-drop__intro' });
    if (host.advanced) {
        intro.createDiv({ cls: 'ert-one-drop__heading', text: t('ui.oneDrop.advancedFolders') });
        intro.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.advancedHint') });
        intro.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.advancedScope') });
    } else {
        intro.createDiv({ cls: 'ert-one-drop__heading', text: t('ui.oneDrop.bringIn') });
        const formats = intro.createEl('ul', { cls: 'ert-one-drop__formats' });
        for (const [icon, label] of [
            ['notebook-tabs', t('ui.oneDrop.scrivenerExport')],
            ['file-text', t('ui.oneDrop.wordFile')],
            ['folder-open', t('ui.oneDrop.sceneFolder')],
        ]) {
            const item = formats.createEl('li');
            setIcon(item.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
            item.createSpan({ text: label });
        }
        intro.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.onboardingModal.sceneNoteHelp') });
        if (host.trouble) {
            intro.createDiv({ cls: 'ert-onb-warn', text: host.trouble.message, attr: { role: 'alert' } });
        }
        const buttons = intro.createDiv({ cls: 'ert-one-drop__buttons' });
        new ButtonComponent(buttons).setButtonText(t('ui.oneDrop.chooseFile')).setCta().onClick(() => pickFiles(host, false));
        if ('webkitdirectory' in HTMLInputElement.prototype) {
            new ButtonComponent(buttons).setButtonText(t('ui.oneDrop.chooseFolder')).onClick(() => pickFiles(host, true));
        }
        intro.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.quickHint') });
        const paused = pausedFolder();
        if (paused) new ButtonComponent(intro).setButtonText(t('ui.oneDrop.resumeFolder', { folder: basename(paused) }))
            .onClick(() => host.reviewFolder(paused, false, true));
    }

    const found = panel.createDiv({ cls: 'ert-one-drop__section' });
    const typed = panel.createDiv({ cls: 'ert-one-drop__section' });
    const row = typed.createDiv({ cls: 'ert-one-drop__folder' });
    const input = withAccessibleLabel(row.createEl('input', { type: 'text', cls: 'ert-input', attr: { placeholder: t('ui.onboardingModal.folderInputPlaceholder') } }), t('ui.onboardingModal.folderInputAria'));
    const error = typed.createDiv({ cls: 'ert-onb-warn' });
    new ModalFolderSuggest(host.app, input, () => error.setText(''));
    new ButtonComponent(row).setButtonText(t('ui.onboardingModal.openFolder')).onClick(() => {
        const path = normalizePath(input.value.trim());
        const folder = host.app.vault.getAbstractFileByPath(path);
        if (folder instanceof TFolder && !folder.isRoot()) chooseFromVault(host, folder);
        else error.setText(t('ui.onboardingModal.chooseFolderInVault'));
    });
    renderScrivenerExportHelp(typed);
    const help = typed.querySelector('details');
    if (help && host.trouble?.showExportHelp) help.open = true;

    if (!host.advanced && !pausedFolder()) {
        new ButtonComponent(typed).setButtonText(t('ui.oneDrop.advancedFolders')).onClick(host.showFolders);
    }

    void discoverOnboardingCandidates(host.app, (host.plugin.settings.books ?? []).map(book => book.sourceFolder)).then((candidates) => { // SAFE: a new vault has no books
        if (!found.isConnected || candidates.length === 0) return;
        found.createDiv({ cls: 'ert-one-drop__label', text: t('ui.oneDrop.inThisVault') });
        for (const candidate of candidates) {
            const choice = found.createEl('button', { cls: 'ert-one-drop__found', attr: { type: 'button' } });
            setIcon(choice.createSpan({ cls: 'ert-one-drop__found-icon' }), candidate.kind === 'word' ? 'file-text' : 'folder');
            const text = choice.createDiv({ cls: 'ert-one-drop__found-text' });
            text.createDiv({ cls: 'ert-onb-source__name', text: basename(candidate.folder) });
            if (candidate.folder !== basename(candidate.folder)) text.createDiv({ cls: 'ert-one-drop__muted', text: candidate.folder });
            renderSourceParts(text, candidateParts(candidate));
            setIcon(choice.createSpan({ cls: 'ert-one-drop__found-icon' }), 'chevron-right');
            host.scope.registerDomEvent(choice, 'click', () => {
                const item = host.app.vault.getAbstractFileByPath(host.advanced ? candidate.folder : candidatePath(candidate));
                if (item instanceof TFolder || item instanceof TFile) chooseFromVault(host, item);
            });
        }
    }, (failure: unknown) => {
        if (found.isConnected) found.createDiv({ cls: 'ert-onb-warn', text: t('ui.onboardingModal.cannotScanVault', { message: failure instanceof Error ? failure.message : String(failure) }) });
    });
}
