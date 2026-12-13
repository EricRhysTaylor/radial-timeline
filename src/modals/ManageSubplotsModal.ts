import { setAccessibleLabel, withAccessibleLabel, withTooltip } from '../utils/domTooltip';
/*
 * Subplot manager modal
 * 
 * A specialized modal for managing subplots (rename, delete) with a custom UI 
 * that matches the Gossamer/Pulse aesthetic.
 */

import { App, Modal, ButtonComponent, debounce, setIcon, type EventRef } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { SubplotManagementService, SubplotStats, isSubplotNameTaken } from '../services/SubplotManagementService';
import { t, tCount } from '../i18n';
import { scheduleFocusAfterPaint } from '../utils/domFocus';
import { getActiveBookTitle } from '../utils/books';
import { IMPACT_FULL } from '../settings/SettingImpact';
import { ensureActiveBookFolder } from './EnsureFirstBookModal';
import { openCreateSubplotDialog } from './CreateSubplotModal';
import { isReservedSubplotName } from '../services/SubplotCreation';
import { ErtModal } from '../ui/ErtModal';

/** The main plot's marker: home on the map, pinned to ring 1. Decorative — the text beside it names the role. */
function appendMainPlotPin(parent: HTMLElement): void {
    const pin = parent.createSpan({ cls: 'ert-main-plot-pin', attr: { 'aria-hidden': 'true' } });
    setIcon(pin, 'map-pin');
}

export class ManageSubplotsModal extends Modal {
    private plugin: RadialTimelinePlugin;
    private service: SubplotManagementService;
    private subplots: SubplotStats[] = [];
    
    // UI Elements
    private listContainer: HTMLElement | null = null;
    private indexRef: EventRef | null = null;

    constructor(app: App, plugin: RadialTimelinePlugin) {
        super(app);
        this.plugin = plugin;
        // Instantiate service on demand, or could be passed in
        // Ideally checking if plugin has it, but for now new instance is fine as it's stateless-ish (depends on app/sceneDataService)
        this.service = new SubplotManagementService(app, plugin.getSceneDataService());
    }

    onOpen() {
        const { contentEl, modalEl } = this;
        contentEl.empty();
        
        // Apply generic modal shell + modal-specific class
        modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--manage-subplots');
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-manage-subplots-modal');

        // Hero Section (generic header)
        const hero = contentEl.createDiv({ cls: 'ert-modal-header' });
        hero.createSpan({ text: t('ui.manageSubplotsModal.badge'), cls: 'ert-modal-badge' });
        hero.createDiv({ text: t('commands.subplotManager'), cls: 'ert-modal-title' });
        hero.createDiv({ text: t('ui.manageSubplotsModal.subtitle'), cls: 'ert-modal-subtitle' });

        // Single card container (avoid extra nesting)
        const card = contentEl.createDiv({ cls: 'ert-manage-subplots-card ert-glass-card' });
        this.listContainer = card.createDiv({ cls: 'ert-manage-subplots-list' });

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        // Always offered, however many rings the book has: a timeline with no
        // empty ring left has no other place to start a subplot from scratch.
        new ButtonComponent(actions)
            .setButtonText(t('ui.manageSubplotsModal.createButton'))
            .setCta()
            .onClick(() => {
                void this.handleCreate().catch((error: unknown) => {
                    console.error('[ManageSubplots] Could not open Create subplot:', error);
                });
            });
        new ButtonComponent(actions)
            .setButtonText(t('common.cancel'))
            .onClick(() => this.close());
        
        // Initial load
        void this.loadSubplots();

        // A subplot created from here appears once Obsidian has indexed the
        // scene that lists it (a new scene is not in the index when its write
        // returns), and leaves again if its Undo runs: the list follows the index.
        const reload = debounce(() => { void this.loadSubplots(); }, 200);
        this.indexRef = this.app.metadataCache.on('changed', reload);
    }

    async loadSubplots() {
        this.subplots = await this.service.getSubplotStats();
        this.renderList();
    }

    renderList() {
        if (!this.listContainer) return;

        // Sort: main plot first, then by count (desc), then name
        const mainPlot = this.service.getMainPlotName();
        const sorted = [...this.subplots].sort((a, b) => {
            if (a.name === mainPlot) return -1;
            if (b.name === mainPlot) return 1;
            if (b.count !== a.count) return b.count - a.count;
            return a.name.localeCompare(b.name);
        });

        // Clear list
        this.listContainer.empty();
        
        // Header
        const header = this.listContainer.createDiv({ cls: 'ert-manage-subplots-header' });
        header.setText(t('ui.manageSubplotsModal.activeSubplots', { count: sorted.length }));

        // List Scroll Area
        const scrollArea = this.listContainer.createDiv({ cls: 'ert-manage-subplots-scroll' });

        sorted.forEach(subplot => {
            const row = scrollArea.createDiv({ cls: 'ert-manage-subplots-row' });
            
            // Left: Name and Count. The main plot is pinned to ring 1 whatever
            // it is called, so it carries the pin and says so.
            const isMainPlot = subplot.name === mainPlot;
            const info = row.createDiv({ cls: 'ert-manage-subplots-info' });
            
            const nameEl = info.createDiv({ cls: 'ert-manage-subplots-name' });
            if (isMainPlot) appendMainPlotPin(nameEl);
            nameEl.createSpan({ text: subplot.name });

            const countEl = info.createDiv({ cls: 'ert-manage-subplots-count' });
            const sceneCount = tCount('scene', subplot.count);
            countEl.setText(isMainPlot ? t('ui.manageSubplotsModal.mainPlotMeta', { scenes: sceneCount }) : sceneCount);

            // Right: Actions
            const actions = row.createDiv({ cls: 'ert-manage-subplots-actions' });

            // Rename Button (the main plot can be renamed, never deleted)
            const renameBtn = withAccessibleLabel(new ButtonComponent(actions)
                .setIcon('pencil-line'), t('ui.manageSubplotsModal.renameTooltip'))
                .onClick(() => this.handleRename(subplot.name));

            renameBtn.buttonEl.classList.add('ert-pulse-icon-button', 'ert-manage-subplots-btn');

            // Delete Button (Disable for the main plot)
            const deleteBtn = withTooltip(new ButtonComponent(actions)
                .setIcon('eraser'), isMainPlot ? t('ui.manageSubplotsModal.mainPlotCannotDelete') : t('ui.manageSubplotsModal.deleteTooltip'))
                .setDisabled(isMainPlot)
                .onClick(() => this.handleDelete(subplot.name));

            deleteBtn.buttonEl.classList.add('ert-pulse-icon-button', 'ert-manage-subplots-btn', 'ert-manage-subplots-delete-btn');
            
            if (isMainPlot) {
                deleteBtn.buttonEl.classList.add('ert-manage-subplots-disabled');
            }
        });
    }

    /** Open Create subplot. The list picks the new subplot up from the index (see onOpen). */
    async handleCreate() {
        if (!await ensureActiveBookFolder(this.plugin)) return;
        await openCreateSubplotDialog(this.plugin, {
            onChanged: () => this.plugin.refreshTimelineIfNeeded(null, 100),
        });
    }

    async handleRename(oldName: string) {
        const renamingMainPlot = oldName === this.service.getMainPlotName();
        new RenameSubplotModal(this.app, {
            oldName,
            isMainPlot: renamingMainPlot,
            scenesNote: t('ui.manageSubplotsModal.renameScenesNote', {
                scenes: tCount('scene', this.service.countScenesListing(oldName)),
                book: getActiveBookTitle(this.plugin.settings),
            }),
            // Renaming onto another subplot merges the two for good; the main
            // plot never may, since its scenes could not be told apart again.
            nameTaken: renamingMainPlot ? (name) => isSubplotNameTaken(this.subplots, oldName, name) : () => false,
        }, async (newName) => {
            await this.service.renameSubplot(oldName, newName);
            // The rename may have changed settings (the book's main plot name,
            // the subplot's own color, Dominant Subplots); persist them.
            await this.plugin.saveSettings();
            // Scenes with no Subplot change rings without any file edit.
            if (renamingMainPlot) this.plugin.onSettingChanged(IMPACT_FULL);
            await this.loadSubplots();
        }).open();
    }

    async handleDelete(subplotName: string) {
        new SubplotDeletionConfirmModal(this.app, subplotName, async () => {
            await this.service.deleteSubplot(subplotName);
            // The subplot's own color, if it had one, left with it; persist that.
            await this.plugin.saveSettings();
            await this.loadSubplots();
        }).open();
    }

    onClose() {
        if (this.indexRef) this.app.metadataCache.offref(this.indexRef);
        this.indexRef = null;
        this.listContainer = null;
        const { contentEl } = this;
        contentEl.empty();
    }
}

/**
 * Confirmation Modal for Deletion
 */
class SubplotDeletionConfirmModal extends Modal {
    private subplotName: string;
    private onConfirm: () => Promise<void>;

    constructor(app: App, subplotName: string, onConfirm: () => Promise<void>) {
        super(app);
        this.subplotName = subplotName;
        this.onConfirm = onConfirm;
    }

    onOpen() {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');
        
        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--subplot-deletion-confirm');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');

        // Header
        const header = contentEl.createDiv({ cls: 'ert-modal-header' });
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.manageSubplotsModal.removeBadge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.manageSubplotsModal.removeTitle') });
        header.createDiv({ cls: 'ert-modal-subtitle', text: t('ui.manageSubplotsModal.removeSubtitle') });
        const meta = header.createDiv({ cls: 'ert-modal-meta' });
        meta.createSpan({ cls: 'ert-modal-meta-item', text: t('ui.manageSubplotsModal.removeMeta') });

        // Warning card
        const card = contentEl.createDiv({ cls: 'ert-panel ert-panel--glass' });
        const warningEl = card.createDiv({ cls: 'ert-pulse-warning' });
        warningEl.setText(t('ui.manageSubplotsModal.removeConfirm', { subplot: this.subplotName }));

        // Actions
        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });

        new ButtonComponent(buttonRow)
            .setButtonText(t('ui.manageSubplotsModal.removeButton'))
            .setDestructive()
            .onClick(async () => {
                await this.onConfirm();
                this.close();
            });

        new ButtonComponent(buttonRow)
            .setButtonText(t('common.cancel'))
            .onClick(() => this.close());
    }

    onClose() {
        this.contentEl.empty();
    }
}

/** Why a subplot cannot be renamed to this name, or null when it can. */
export function renameProblem(name: string, nameTaken: (name: string) => boolean): string | null {
    if (isReservedSubplotName(name)) return t('ui.createSubplot.nameReserved', { name });
    return nameTaken(name) ? t('ui.manageSubplotsModal.mainPlotNameTaken', { name }) : null;
}

/**
 * Rename subplot: the same layout as Create subplot (Eric, 2026-12-12: the old
 * layout was "bad design"). The header says what is renamed, the name sits in
 * a labelled row, and the line under it says which scenes change. Rename
 * stays off until the name is new and allowed; a refusal shows as it is typed.
 */
class RenameSubplotModal extends ErtModal {
    private busy = false;

    constructor(
        app: App,
        private readonly options: {
            oldName: string;
            isMainPlot: boolean;
            /** Which scenes the rename edits, shown before anything is written. */
            scenesNote: string;
            nameTaken: (name: string) => boolean;
        },
        private readonly onRename: (newName: string) => Promise<void>,
    ) {
        super(app);
    }

    onOpen() {
        const { contentEl } = this;
        const { oldName, isMainPlot, scenesNote, nameTaken } = this.options;
        contentEl.empty();
        this.applyShell({ size: 'md', shellClasses: ['ert-rename-subplot-modal'] });
        const header = this.mountHeader({
            badge: { text: t('ui.createSubplot.badge') },
            title: t('ui.manageSubplotsModal.renameTitle'),
            subtitle: t('ui.manageSubplotsModal.renameSubtitle', { subplot: oldName }),
        });
        if (isMainPlot) {
            const note = header.createDiv({ cls: 'ert-modal-subtitle ert-main-plot-note' });
            appendMainPlotPin(note);
            note.createSpan({ text: t('ui.manageSubplotsModal.mainPlotRenameNote') });
        }

        const nameRow = contentEl.createDiv({ cls: 'setting-item' });
        nameRow.createDiv({ cls: 'setting-item-name', text: t('ui.createSubplot.nameLabel') });
        const input = nameRow.createDiv({ cls: 'setting-item-control' }).createEl('input', { type: 'text', value: oldName });
        setAccessibleLabel(input, t('ui.createSubplot.nameLabel'));
        const problemEl = contentEl.createDiv({ cls: 'ert-create-subplot__problem', attr: { role: 'alert' } });
        contentEl.createDiv({ cls: 'ert-create-subplot__result', text: scenesNote });

        const actions = this.mountActions();
        const cancel = actions.createEl('button', { text: t('common.cancel') });
        cancel.addEventListener('click', () => this.close());
        // mod-cta: Obsidian's main-button colour, as ButtonComponent.setCta() gives the other dialogs.
        const confirm = actions.createEl('button', { cls: ['ert-mod-cta', 'mod-cta'], text: t('ui.manageSubplotsModal.renameButton') });

        let failure = '';
        const wanted = (): string => input.value.trim();
        const update = (): void => {
            const name = wanted();
            const problem = name && name !== oldName ? renameProblem(name, nameTaken) : null;
            const issue = problem ?? failure;
            problemEl.setText(issue);
            problemEl.toggle(!!issue);
            input.disabled = this.busy;
            cancel.disabled = this.busy;
            confirm.disabled = this.busy || !name || name === oldName || !!problem;
        };
        const save = async (): Promise<void> => {
            if (confirm.disabled) return;
            this.busy = true;
            failure = '';
            update();
            try {
                await this.onRename(wanted());
                this.busy = false;
                this.close();
            } catch (error) {
                console.error('[RenameSubplot] Could not rename the subplot:', error);
                failure = error instanceof Error ? error.message : String(error);
                this.busy = false;
                update();
            }
        };
        input.addEventListener('input', () => {
            failure = '';
            update();
        });
        input.addEventListener('keydown', (event: KeyboardEvent) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            void save();
        });
        confirm.addEventListener('click', () => { void save(); });
        update();
        scheduleFocusAfterPaint(input, { selectText: true });
    }

    close(): void {
        if (this.busy) return;
        super.close();
    }

    onClose() {
        this.contentEl.empty();
    }
}
