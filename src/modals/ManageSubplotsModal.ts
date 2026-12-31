import { setAccessibleLabel } from '../utils/domTooltip';
/*
 * Subplot manager modal
 *
 * Manages book subplots with real timeline ring colors, inline row rename,
 * and inline delete confirmation (no modal-on-modal nesting).
 */

import { App, ButtonComponent, debounce, setIcon, type EventRef } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import type RadialTimelinePlugin from '../main';
import { SubplotManagementService, SubplotStats, isSubplotNameTaken } from '../services/SubplotManagementService';
import { t, tCount } from '../i18n';
import { scheduleFocusAfterPaint } from '../utils/domFocus';
import { getActiveBookTitle } from '../utils/books';
import { timelineSetup } from '../utils/bookSetup';
import { IMPACT_FULL } from '../settings/SettingImpact';
import { ensureActiveBookFolder } from './EnsureFirstBookModal';
import { openCreateSubplotDialog } from './CreateSubplotModal';
import { isReservedSubplotName } from '../services/SubplotCreation';
import { assignSubplotColors, subplotColorCss, timelineOwnSubplotColors } from '../renderer/utils/subplotColors';

/** The main plot's marker: home on the map, pinned to ring 1. Decorative — the text beside it names the role. */
function appendMainPlotPin(parent: HTMLElement): void {
    const pin = parent.createSpan({ cls: 'ert-main-plot-pin', attr: { 'aria-hidden': 'true' } });
    setIcon(pin, 'map-pin');
}

/** Why a subplot cannot be renamed to this name, or null when it can. */
export function renameProblem(name: string, nameTaken: (name: string) => boolean): string | null {
    if (isReservedSubplotName(name)) return t('ui.createSubplot.nameReserved', { name });
    return nameTaken(name) ? t('ui.manageSubplotsModal.mainPlotNameTaken', { name }) : null;
}

export class ManageSubplotsModal extends ErtModal {
    private plugin: RadialTimelinePlugin;
    private service: SubplotManagementService;
    private subplots: SubplotStats[] = [];

    // Inline row state (avoids stacked confirmation/rename modals)
    private editingName: string | null = null;
    private confirmingDeleteName: string | null = null;
    private busy = false;

    // UI Elements
    private contextEl: HTMLElement | null = null;
    private listContainer: HTMLElement | null = null;
    private indexRef: EventRef | null = null;

    constructor(app: App, plugin: RadialTimelinePlugin) {
        super(app);
        this.plugin = plugin;
        this.service = new SubplotManagementService(app, plugin.getSceneDataService());
    }

    onOpen() {
        this.contentEl.empty();
        this.applyShell({
            zoned: true,
            size: 'lg',
            shellClasses: ['ert-modal--manage-subplots'],
            containerClasses: ['ert-manage-subplots-modal'],
        });
        const header = this.mountHeader({ title: t('commands.subplotManager') });
        this.contextEl = header.createSpan({ cls: 'ert-modal-context' });
        this.listContainer = this.createBody('ert-manage-subplots-list');
        const { actions } = this.createFooter({ note: t('ui.manageSubplotsModal.removeMeta') });
        new ButtonComponent(actions)
            .setButtonText(t('common.done'))
            .onClick(() => this.close());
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

        // Escape closes any active inline editor/delete confirmation without dismissing the modal,
        // and blocks dismissal while an async rename/delete write is in flight.
        this.scope.register([], 'Escape', () => {
            if (this.busy) return false;
            if (this.editingName || this.confirmingDeleteName) {
                this.editingName = null;
                this.confirmingDeleteName = null;
                this.renderList();
                return false;
            }
            return true;
        });

        void this.loadSubplots();

        // A subplot created from here appears once Obsidian has indexed the
        // scene that lists it (a new scene is not in the index when its write
        // returns), and leaves again if its Undo runs: the list follows the index.
        const reload = debounce(() => {
            if (!this.editingName && !this.confirmingDeleteName) {
                void this.loadSubplots();
            }
        }, 200);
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

        const ringColors = assignSubplotColors(
            sorted.map((s) => s.name),
            timelineOwnSubplotColors(this.plugin.settings),
            timelineSetup(this.plugin.settings).subplotColors
        );

        this.listContainer.empty();

        const book = getActiveBookTitle(this.plugin.settings);
        const count = t('ui.manageSubplotsModal.activeSubplots', { count: sorted.length });
        this.contextEl?.setText(`${book} · ${count}`);
        const largest = Math.max(1, ...sorted.map(subplot => subplot.count));

        for (const subplot of sorted) {
            const isMainPlot = subplot.name === mainPlot;
            const isEditing = this.editingName === subplot.name;
            const isConfirmingDelete = this.confirmingDeleteName === subplot.name;

            const row = this.listContainer.createDiv({
                cls: `ert-manage-subplots-row${isEditing ? ' is-editing' : ''}${isConfirmingDelete ? ' is-confirming-delete' : ''}`
            });

            const assignedColor = ringColors.get(subplot.name);
            if (assignedColor) {
                row.style.setProperty('--ert-subplot-dot-color', subplotColorCss(assignedColor)); // SAFE: canonical ring color
            }
            row.createSpan({ cls: 'ert-manage-subplots-dot', attr: { 'aria-hidden': 'true' } });
            if (isEditing) {
                this.renderInlineRename(row, subplot.name, isMainPlot);
                continue;
            }

            const info = row.createDiv({ cls: 'ert-manage-subplots-info' });
            const nameEl = info.createDiv({ cls: 'ert-manage-subplots-name' });
            if (isMainPlot) appendMainPlotPin(nameEl);
            nameEl.createSpan({ text: subplot.name });
            const countEl = info.createDiv({ cls: 'ert-manage-subplots-count' });
            const track = countEl.createSpan({ cls: 'ert-manage-subplots-track', attr: { 'aria-hidden': 'true' } });
            track.createSpan().style.setProperty('--ert-scene-share', `${100 * subplot.count / largest}%`); // SAFE: relative scene count
            const scenes = tCount('scene', subplot.count);
            countEl.createSpan({ text: isMainPlot ? t('ui.manageSubplotsModal.mainPlotMeta', { scenes }) : scenes });

            if (isConfirmingDelete) {
                this.renderInlineDelete(row, subplot.name);
                continue;
            }
            const actions = row.createDiv({ cls: 'ert-manage-subplots-actions' });
            new ButtonComponent(actions)
                .setButtonText(t('ui.manageSubplotsModal.renameButton'))
                .setDisabled(this.busy)
                .onClick(() => {
                    if (this.busy) return;
                    this.editingName = subplot.name;
                    this.confirmingDeleteName = null;
                    this.renderList();
                });
            if (isMainPlot) continue;
            const remove = new ButtonComponent(actions)
                .setButtonText(t('ui.manageSubplotsModal.deleteTooltip'))
                .setDisabled(this.busy)
                .onClick(() => {
                    if (this.busy) return;
                    this.confirmingDeleteName = subplot.name;
                    this.editingName = null;
                    this.renderList();
                });
            remove.buttonEl.addClass('ert-manage-subplots-delete-btn');
        }
    }

    private renderInlineRename(row: HTMLElement, oldName: string, isMainPlot: boolean): void {
        const panel = row.createDiv({ cls: 'ert-manage-subplots-inline' });

        if (isMainPlot) {
            const note = panel.createDiv({ cls: 'ert-manage-subplots-inline-note ert-main-plot-note' });
            appendMainPlotPin(note);
            note.createSpan({ text: t('ui.manageSubplotsModal.mainPlotRenameNote') });
        }

        const inputRow = panel.createDiv({ cls: 'ert-manage-subplots-inline-controls' });
        const input = inputRow.createEl('input', {
            type: 'text',
            cls: 'ert-input ert-manage-subplots-inline-input',
            value: oldName
        });
        setAccessibleLabel(input, t('ui.createSubplot.nameLabel'));

        const cancelBtn = new ButtonComponent(inputRow)
            .setButtonText(t('common.cancel'))
            .onClick(() => {
                this.editingName = null;
                this.renderList();
            });
        cancelBtn.buttonEl.type = 'button';

        const confirmBtn = new ButtonComponent(inputRow)
            .setButtonText(t('common.save'))
            .setCta();
        confirmBtn.buttonEl.type = 'button';

        const problemEl = panel.createDiv({ cls: 'ert-create-subplot__problem', attr: { role: 'alert' } });
        panel.createDiv({
            cls: 'ert-manage-subplots-inline-meta',
            text: t('ui.manageSubplotsModal.renameScenesNote', {
                scenes: tCount('scene', this.service.countScenesListing(oldName)),
                book: getActiveBookTitle(this.plugin.settings),
            })
        });

        // Renaming onto another subplot merges the two for good; the main
        // plot never may, since its scenes could not be told apart again.
        const nameTaken = isMainPlot
            ? (name: string) => isSubplotNameTaken(this.subplots, oldName, name)
            : () => false;

        let failure = '';
        const wanted = (): string => input.value.trim();
        const update = (): void => {
            const name = wanted();
            const problem = name && name !== oldName ? renameProblem(name, nameTaken) : null;
            const message = problem ?? failure;
            problemEl.setText(message);
            problemEl.toggle(message.length > 0);
            input.disabled = this.busy;
            cancelBtn.setDisabled(this.busy);
            confirmBtn.setDisabled(this.busy || !name || name === oldName || problem !== null);
        };

        const submit = async (): Promise<void> => {
            const name = wanted();
            if (this.busy || !name || name === oldName || renameProblem(name, nameTaken) !== null) return;
            this.busy = true;
            failure = '';
            update();
            try {
                await this.service.renameSubplot(oldName, name);
                await this.plugin.saveSettings();
                if (isMainPlot) this.plugin.onSettingChanged(IMPACT_FULL);
                this.editingName = null;
                this.busy = false;
                await this.loadSubplots();
            } catch (error) {
                this.busy = false;
                failure = error instanceof Error ? error.message : String(error);
                update();
            }
        };

        confirmBtn.onClick(() => { void submit(); });
        input.addEventListener('input', () => { failure = ''; update(); });
        input.addEventListener('keydown', (evt: KeyboardEvent) => {
            if (evt.key === 'Enter' && !evt.isComposing) {
                evt.preventDefault();
                evt.stopPropagation();
                void submit();
            } else if (evt.key === 'Escape' && !this.busy) {
                evt.preventDefault();
                evt.stopPropagation();
                this.editingName = null;
                this.renderList();
            }
        });

        update();
        scheduleFocusAfterPaint(input, { selectText: true });
    }

    private renderInlineDelete(row: HTMLElement, subplotName: string): void {
        const panel = row.createDiv({ cls: 'ert-manage-subplots-inline ert-manage-subplots-inline--danger' });
        panel.createDiv({
            cls: 'ert-manage-subplots-inline-warning',
            text: t('ui.manageSubplotsModal.removeConfirm', { subplot: subplotName })
        });
        panel.createDiv({
            cls: 'ert-manage-subplots-inline-meta',
            text: `${t('ui.manageSubplotsModal.removeMeta')}. ${t('ui.manageSubplotsModal.removeSubtitle')}`
        });

        const btnRow = panel.createDiv({ cls: 'ert-manage-subplots-inline-actions' });
        const cancelBtn = new ButtonComponent(btnRow)
            .setButtonText(t('common.cancel'))
            .onClick(() => {
                this.confirmingDeleteName = null;
                this.renderList();
            });
        const removeBtn = new ButtonComponent(btnRow)
            .setButtonText(t('ui.manageSubplotsModal.removeButton'))
            .setDestructive()
            .onClick(async () => {
                if (this.busy) return;
                this.busy = true;
                removeBtn.setDisabled(true);
                cancelBtn.setDisabled(true);
                try {
                    await this.service.deleteSubplot(subplotName);
                    await this.plugin.saveSettings();
                    this.confirmingDeleteName = null;
                    this.busy = false;
                    await this.loadSubplots();
                } catch (error) {
                    this.busy = false;
                    console.error('[ManageSubplots] Failed to remove subplot:', error);
                    this.renderList();
                }
            });

        panel.addEventListener('keydown', (evt: KeyboardEvent) => {
            if (evt.key === 'Escape') {
                evt.preventDefault();
                evt.stopPropagation();
                if (this.busy) return;
                this.confirmingDeleteName = null;
                this.renderList();
            }
        });
        scheduleFocusAfterPaint(cancelBtn.buttonEl);
    }

    /** Open Create subplot. The list picks the new subplot up from the index (see onOpen). */
    async handleCreate() {
        if (!await ensureActiveBookFolder(this.plugin)) return;
        await openCreateSubplotDialog(this.plugin, {
            onChanged: () => this.plugin.refreshTimelineIfNeeded(null, 100),
        });
    }

    close(): void {
        if (this.busy) return;
        super.close();
    }

    onClose() {
        if (this.indexRef) this.app.metadataCache.offref(this.indexRef);
        this.indexRef = null;
        this.contextEl = null;
        this.listContainer = null;
        this.editingName = null;
        this.confirmingDeleteName = null;
        this.contentEl.empty();
    }
}
