/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { App, ButtonComponent, Modal, setIcon } from 'obsidian';
import { t } from '../i18n';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { closeIconPicker, openIconPicker } from './iconPicker';
import { createModalBar } from '../ui/modalBar';
import { ERT_DATA } from '../ui/classes';

/** The hover icon a property has until the author picks one. Saved as is in hover settings. */
export const DEFAULT_HOVER_ICON = 'align-vertical-space-around';

/**
 * One property row in Scene, Beat or Backdrop properties:
 * drag handle · icon button · name · default value · hover checkbox · trash.
 * The editor owns what is saved; the row only reports what the author changed.
 */
export interface PropertyRowSpec {
    key: string;
    value: string | string[] | undefined;
    icon: string;
    hover: boolean;
    /** A Core property (Chapter in Scene properties): only its icon and hover change, and a lock replaces the trash. */
    locked?: boolean;
    /** Position among the rows that move. A row without one has no drag handle. */
    moveIndex?: number;
    /** Extra classes for the row, such as a pending rename's highlight. */
    classes?: string[];
    /** A rename waits for this property: an arrow replaces the trash. */
    pending?: { severity: string; tooltip: string; onApply: () => void | Promise<void> };
    /** The icon or the hover checkbox changed. */
    onHoverChange: (icon: string, enabled: boolean) => void;
    /** The author typed a new name. Return false to refuse it; the name goes back. */
    onRename?: (next: string) => boolean;
    /** The author changed the default value. Return a string to show the value as saved. */
    onValueChange?: (text: string) => string | void;
    onDelete?: () => void;
}

export interface PropertyDraft {
    key: string;
    value: string;
    icon: string;
    hover: boolean;
}

export interface PropertyTableOptions {
    rows: PropertyRowSpec[];
    /** A row was dragged from one move position to another. */
    onMove: (from: number, to: number) => void;
    /** Add property. Return false to keep the new row open (the name was refused). */
    onAdd: (draft: PropertyDraft) => boolean | void;
    onReset: () => void | Promise<void>;
}

const ROW = 'ert-prop-row';

function createIconButton(row: HTMLElement, name: string, icon: string, onPick: (iconId: string) => void): HTMLButtonElement {
    const cell = row.createDiv({ cls: 'ert-prop-row__icon' });
    const button = cell.createEl('button', {
        cls: 'ert-prop-row__iconBtn',
        attr: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
    });
    setAccessibleLabel(button, t('ui.propertyRows.iconButtonLabel', { name }));
    const glyph = button.createSpan({ cls: 'ert-prop-row__iconGlyph' });
    setIcon(glyph, icon);
    setIcon(button.createSpan({ cls: 'ert-prop-row__iconCaret', attr: { 'aria-hidden': 'true' } }), 'chevron-down');
    let current = icon;
    button.addEventListener('click', () => { // SAFE: direct addEventListener; the element goes when Settings re-renders
        if (row.classList.contains('is-picking')) {
            closeIconPicker();
            return;
        }
        openIconPicker({
            host: row,
            anchor: button,
            current,
            onPick: (iconId) => {
                current = iconId;
                glyph.empty();
                setIcon(glyph, iconId);
                onPick(iconId);
            },
        });
    });
    return button;
}

function createHoverCheckbox(row: HTMLElement, name: string, checked: boolean): HTMLInputElement {
    const cell = row.createDiv({ cls: 'ert-prop-row__hover' });
    const checkbox = cell.createEl('input', { type: 'checkbox', cls: 'ert-prop-row__check' });
    checkbox.checked = checked;
    setAccessibleLabel(checkbox, t('ui.propertyRows.hoverLabel', { name }));
    return checkbox;
}

function valueText(value: PropertyRowSpec['value']): string {
    if (Array.isArray(value)) return value.join(', ');
    return value ?? '';
}

function renderRow(listEl: HTMLElement, spec: PropertyRowSpec, drag: { from: number | null }, onMove: PropertyTableOptions['onMove']): HTMLElement {
    const row = listEl.createDiv({ cls: [ROW, ...(spec.locked ? [`${ROW}--locked`] : []), ...(spec.classes ?? [])] });
    let icon = spec.icon;

    const handleCell = row.createDiv({ cls: 'ert-prop-row__handle' });
    if (spec.moveIndex !== undefined) {
        handleCell.draggable = true;
        setIcon(handleCell, 'grip-vertical');
        setTooltip(handleCell, t('ui.propertyRows.dragTooltip'));
    }

    // The picker reports after the row is built, so the checkbox below exists by then.
    createIconButton(row, spec.key, icon, (iconId) => {
        icon = iconId;
        spec.onHoverChange(icon, hoverBox.checked);
    });

    const nameCell = row.createDiv({ cls: 'ert-prop-row__name' });
    if (spec.locked) {
        nameCell.createSpan({ cls: 'ert-prop-row__nameText', text: spec.key });
        nameCell.createSpan({ cls: 'ert-prop-row__tag', text: t('ui.propertyRows.coreTag') });
    } else {
        const nameInput = nameCell.createEl('input', { type: 'text', cls: 'ert-prop-row__input ert-prop-row__input--name' });
        nameInput.value = spec.key;
        setAccessibleLabel(nameInput, t('ui.propertyRows.nameLabel', { name: spec.key }));
        nameInput.addEventListener('change', () => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            const accepted = spec.onRename?.(nameInput.value) ?? false;
            if (!accepted) nameInput.value = spec.key;
        });
    }

    const valueCell = row.createDiv({ cls: 'ert-prop-row__value' });
    if (spec.locked) {
        valueCell.createSpan({ cls: 'ert-prop-row__dash', text: '—' });
    } else {
        const valueInput = valueCell.createEl('input', { type: 'text', cls: 'ert-prop-row__input' });
        valueInput.value = valueText(spec.value);
        valueInput.placeholder = Array.isArray(spec.value) ? t('ui.propertyRows.listPlaceholder') : t('ui.propertyRows.noDefault');
        setAccessibleLabel(valueInput, t('ui.propertyRows.valueLabel', { name: spec.key }));
        valueInput.addEventListener('change', () => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            const shown = spec.onValueChange?.(valueInput.value);
            if (typeof shown === 'string') valueInput.value = shown;
        });
    }

    const hoverBox = createHoverCheckbox(row, spec.key, spec.hover);
    hoverBox.addEventListener('change', () => spec.onHoverChange(icon, hoverBox.checked)); // SAFE: direct addEventListener; the element goes when Settings re-renders

    const actionCell = row.createDiv({ cls: 'ert-prop-row__action' });
    if (spec.locked) {
        const lock = actionCell.createSpan({ cls: 'ert-prop-row__lock' });
        setIcon(lock, 'lock');
        setTooltip(lock, t('ui.propertyRows.lockedLabel'));
    } else if (spec.pending) {
        const pending = spec.pending;
        const migrate = actionCell.createEl('button', {
            cls: ['ert-iconBtn', 'ert-migrate-btn', `ert-migrate-btn--${pending.severity}`],
            attr: { type: 'button' },
        });
        setIcon(migrate, 'arrow-right-circle');
        setTooltip(migrate, pending.tooltip);
        migrate.addEventListener('click', () => { void pending.onApply(); }); // SAFE: direct addEventListener; the element goes when Settings re-renders
    } else if (spec.onDelete) {
        const remove = actionCell.createEl('button', { cls: ['ert-iconBtn', 'ert-prop-row__remove'], attr: { type: 'button' } });
        setIcon(remove, 'trash');
        setAccessibleLabel(remove, t('ui.propertyRows.removeLabel', { name: spec.key }));
        const onDelete = spec.onDelete;
        remove.addEventListener('click', () => onDelete()); // SAFE: direct addEventListener; the element goes when Settings re-renders
    }

    const moveIndex = spec.moveIndex;
    if (moveIndex !== undefined) {
        handleCell.addEventListener('dragstart', (event: DragEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            drag.from = moveIndex;
            row.addClass('is-dragging');
            event.dataTransfer?.setData('text/plain', String(moveIndex));
            if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        });
        handleCell.addEventListener('dragend', () => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            drag.from = null;
            row.removeClass('is-dragging', 'is-dragover');
        });
        row.addEventListener('dragover', (event: DragEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            event.preventDefault();
            row.addClass('is-dragover');
        });
        row.addEventListener('dragleave', () => row.removeClass('is-dragover')); // SAFE: direct addEventListener; the element goes when Settings re-renders
        row.addEventListener('drop', (event: DragEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            event.preventDefault();
            row.removeClass('is-dragover');
            const from = drag.from;
            drag.from = null;
            if (from === null || from === moveIndex) return;
            onMove(from, moveIndex);
        });
    }
    return row;
}

function renderDraftRow(listEl: HTMLElement, footer: HTMLElement, onAdd: PropertyTableOptions['onAdd']): { open: () => void } {
    const row = listEl.createDiv({ cls: [ROW, `${ROW}--draft`, 'ert-settings-hidden'] });
    listEl.insertBefore(row, footer);
    row.createDiv({ cls: 'ert-prop-row__handle' });
    let icon = DEFAULT_HOVER_ICON;
    const newName = t('ui.propertyRows.newProperty');
    createIconButton(row, newName, icon, (iconId) => { icon = iconId; });
    const nameInput = row.createDiv({ cls: 'ert-prop-row__name' }).createEl('input', {
        type: 'text',
        cls: 'ert-prop-row__input ert-prop-row__input--name',
        attr: { placeholder: newName, [ERT_DATA.DRAFT]: 'true' },
    });
    setAccessibleLabel(nameInput, newName);
    const valueInput = row.createDiv({ cls: 'ert-prop-row__value' }).createEl('input', {
        type: 'text',
        cls: 'ert-prop-row__input',
        attr: { placeholder: t('ui.propertyRows.noDefault'), [ERT_DATA.DRAFT]: 'true' },
    });
    setAccessibleLabel(valueInput, t('ui.propertyRows.valueLabel', { name: newName }));
    const hoverBox = createHoverCheckbox(row, newName, false);
    const addBtn = row.createDiv({ cls: 'ert-prop-row__action' }).createEl('button', {
        cls: ['ert-iconBtn', 'ert-mod-cta'],
        attr: { type: 'button' },
    });
    setIcon(addBtn, 'plus');
    setAccessibleLabel(addBtn, t('ui.propertyRows.addProperty'));

    const commit = () => {
        onAdd({ key: nameInput.value, value: valueInput.value, icon, hover: hoverBox.checked });
    };
    const close = () => {
        row.addClass('ert-settings-hidden');
        nameInput.value = '';
        valueInput.value = '';
    };
    addBtn.addEventListener('click', commit); // SAFE: direct addEventListener; the element goes when Settings re-renders
    for (const input of [nameInput, valueInput]) {
        input.addEventListener('keydown', (event: KeyboardEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
            if (event.key === 'Enter') {
                event.preventDefault();
                commit();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
        });
    }
    return {
        open: () => {
            row.removeClass('ert-settings-hidden');
            nameInput.focus();
        },
    };
}

/** Header, rows, the new-property row, and the footer with Add property and Reset to built-in. */
export function renderPropertyTable(parent: HTMLElement, options: PropertyTableOptions): HTMLElement {
    const table = parent.createDiv({ cls: 'ert-prop-table' });
    const header = table.createDiv({ cls: [ROW, `${ROW}--header`], attr: { 'aria-hidden': 'true' } });
    header.createDiv({ cls: 'ert-prop-row__handle' });
    header.createDiv({ cls: 'ert-prop-row__icon', text: t('ui.propertyRows.headerIcon') });
    header.createDiv({ cls: 'ert-prop-row__name', text: t('ui.propertyRows.headerProperty') });
    header.createDiv({ cls: 'ert-prop-row__value', text: t('ui.propertyRows.headerDefault') });
    header.createDiv({ cls: 'ert-prop-row__hover', text: t('ui.propertyRows.headerHover') });
    header.createDiv({ cls: 'ert-prop-row__action' });

    const drag = { from: null as number | null };
    options.rows.forEach((spec) => renderRow(table, spec, drag, options.onMove));

    const footer = table.createDiv({ cls: 'ert-prop-table__footer' });
    const draft = renderDraftRow(table, footer, options.onAdd);
    const addBtn = footer.createEl('button', { cls: 'ert-prop-table__add', attr: { type: 'button' } });
    setIcon(addBtn.createSpan({ cls: 'ert-prop-table__addIcon', attr: { 'aria-hidden': 'true' } }), 'plus');
    addBtn.createSpan({ text: t('ui.propertyRows.addProperty') });
    addBtn.addEventListener('click', () => draft.open()); // SAFE: direct addEventListener; the element goes when Settings re-renders
    const resetBtn = footer.createEl('button', {
        cls: 'ert-prop-table__reset',
        attr: { type: 'button' },
        text: t('ui.propertyRows.resetToBuiltIn'),
    });
    resetBtn.addEventListener('click', () => { void options.onReset(); }); // SAFE: direct addEventListener; the element goes when Settings re-renders
    return table;
}

/** Ask before Reset to built-in. Resolves true when the author confirms. */
export function confirmPropertyReset(app: App, copy: { badge: string; title: string; subtitle: string; warning?: string; confirm: string }): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        const modal = new Modal(app);
        modal.titleEl.setText('');
        modal.contentEl.empty();
        modal.modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--md');
        modal.contentEl.addClass('ert-modal-container', 'ert-stack');

        const header = createModalBar(modal.contentEl, 'ert-modal-header');
        header.createSpan({ text: copy.badge, cls: 'ert-modal-badge' });
        header.createDiv({ text: copy.title, cls: 'ert-modal-title' });
        modal.contentEl.createDiv({ text: copy.subtitle, cls: 'ert-modal-subtitle' });

        if (copy.warning) {
            const body = modal.contentEl.createDiv({ cls: ['ert-panel', 'ert-panel--glass'] });
            body.createDiv({ text: copy.warning, cls: 'ert-purge-warning' });
        }

        let settled = false;
        const finish = (value: boolean) => {
            if (settled) return;
            settled = true;
            modal.close();
            resolve(value);
        };
        const footer = modal.contentEl.createDiv({ cls: ['ert-modal-actions', 'ert-inline-actions'] });
        new ButtonComponent(footer).setButtonText(t('common.cancel')).onClick(() => finish(false));
        new ButtonComponent(footer).setButtonText(copy.confirm).setDestructive().onClick(() => finish(true));
        modal.onClose = () => finish(false);
        modal.open();
    });
}
