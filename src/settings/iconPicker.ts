/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { getIconIds, setIcon } from 'obsidian';
import { t } from '../i18n';
import { setAccessibleLabel } from '../utils/domTooltip';

/** Icons offered before the author searches: common choices for scene, beat and backdrop properties. */
const COMMON_ICONS = [
    'map-pin', 'globe', 'house', 'flag', 'target', 'crosshair', 'orbit',
    'calendar', 'clock', 'book-open', 'users', 'circle-user', 'flame', 'star',
    'tags', 'layers', 'history', 'activity', 'eye', 'sprout', 'rocket',
    'message-circle-question', 'heart', 'zap', 'key', 'sun', 'moon', 'mountain',
];

/** The grid's columns. Arrow up and down move by one row of this many icons. */
export const ICON_PICKER_COLUMNS = 7;
const RESULT_LIMIT = ICON_PICKER_COLUMNS * 8;

/** Icon search: ids that contain the query, in Obsidian's order. */
export function searchIconIds(iconIds: readonly string[], query: string, limit = RESULT_LIMIT): string[] {
    const q = query.toLowerCase().trim();
    if (!q) return iconIds.slice(0, limit);
    return iconIds.filter(id => id.toLowerCase().includes(q)).slice(0, limit);
}

/** The words a screen reader says for an icon. The author never sees an icon's id. */
export function spokenIconName(iconId: string): string {
    return iconId.replace(/^lucide-/, '').replace(/-/g, ' ');
}

/** Obsidian lists Lucide icons with and without the `lucide-` prefix, depending on version. */
function hasIcon(available: ReadonlySet<string>, iconId: string): boolean {
    return available.has(iconId) || available.has(`lucide-${iconId}`);
}

let closeOpenPicker: (() => void) | null = null;

/**
 * Open a grid of icons with a search box under `anchor`, inside `host`.
 * Arrow keys move through the grid, Enter picks, Escape closes.
 */
export function openIconPicker(params: {
    host: HTMLElement;
    anchor: HTMLElement;
    current: string;
    onPick: (iconId: string) => void;
}): void {
    closeOpenPicker?.();
    const { host, anchor, current, onPick } = params;
    const allIds = getIconIds();
    const available = new Set(allIds);
    const bare = (iconId: string) => iconId.replace(/^lucide-/, '');
    const common = [current, ...COMMON_ICONS.filter(id => id !== bare(current))].filter(id => hasIcon(available, id));

    const picker = host.createDiv({ cls: 'ert-icon-picker', attr: { role: 'dialog' } });
    setAccessibleLabel(picker, t('ui.propertyRows.pickerLabel'));
    const searchRow = picker.createDiv({ cls: 'ert-icon-picker__search' });
    setIcon(searchRow.createSpan({ cls: 'ert-icon-picker__searchIcon', attr: { 'aria-hidden': 'true' } }), 'search');
    const gridId = `ert-icon-picker-${Math.random().toString(36).slice(2)}`;
    const input = searchRow.createEl('input', {
        type: 'text',
        cls: 'ert-icon-picker__input',
        attr: {
            placeholder: t('ui.propertyRows.pickerSearch'),
            role: 'combobox',
            'aria-expanded': 'true',
            'aria-controls': gridId,
            'aria-autocomplete': 'list',
        },
    });
    setAccessibleLabel(input, t('ui.propertyRows.pickerSearch'));
    const grid = picker.createDiv({ cls: 'ert-icon-picker__grid', attr: { role: 'listbox', id: gridId } });
    const emptyEl = picker.createDiv({ cls: 'ert-icon-picker__empty', text: t('ui.propertyRows.pickerEmpty') });

    let ids: string[] = [];
    let tiles: HTMLElement[] = [];
    let active = 0;

    const setActive = (index: number) => {
        if (tiles.length === 0) return;
        active = Math.max(0, Math.min(tiles.length - 1, index));
        tiles.forEach((tile, i) => {
            const on = i === active;
            tile.toggleClass('is-active', on);
            tile.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        input.setAttribute('aria-activedescendant', `${gridId}-${active}`);
        tiles[active].scrollIntoView?.({ block: 'nearest' });
    };

    // Removing the focused search box fires focusout, which closes again: only the first close counts.
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        if (closeOpenPicker === close) closeOpenPicker = null;
        anchor.setAttribute('aria-expanded', 'false');
        host.removeClass('is-picking');
        picker.remove();
    };

    const pick = (iconId: string) => {
        close();
        onPick(iconId);
        anchor.focus();
    };

    const draw = () => {
        const query = input.value.trim();
        ids = query ? searchIconIds(allIds, query) : common;
        grid.empty();
        tiles = ids.map((iconId, i) => {
            // An option, not a button: the search box keeps focus and the arrow keys choose.
            const tile = grid.createDiv({
                cls: 'ert-icon-picker__tile',
                attr: {
                    role: 'option',
                    id: `${gridId}-${i}`,
                    'aria-selected': 'false',
                },
            });
            tile.toggleClass('is-current', iconId === current);
            setIcon(tile, iconId);
            setAccessibleLabel(tile, spokenIconName(iconId));
            tile.addEventListener('click', () => pick(iconId)); // SAFE: direct addEventListener; the element goes when Settings re-renders
            return tile;
        });
        emptyEl.toggleClass('ert-settings-hidden', tiles.length > 0);
        if (tiles.length > 0) setActive(query ? 0 : Math.max(0, ids.indexOf(current)));
        else input.removeAttribute('aria-activedescendant');
    };

    input.addEventListener('input', draw); // SAFE: direct addEventListener; the element goes when Settings re-renders
    input.addEventListener('keydown', (event: KeyboardEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
        const moves: Record<string, number> = {
            ArrowRight: 1,
            ArrowLeft: -1,
            ArrowDown: ICON_PICKER_COLUMNS,
            ArrowUp: -ICON_PICKER_COLUMNS,
        };
        if (event.key in moves) {
            event.preventDefault();
            setActive(active + moves[event.key]);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            if (ids[active]) pick(ids[active]);
        } else if (event.key === 'Escape') {
            // The Settings window would close on Escape too.
            event.preventDefault();
            event.stopPropagation();
            close();
            anchor.focus();
        }
    });
    // A press anywhere in the picker but the search box (a tile, a gap, the padding) keeps focus in the box,
    // so the picker stays open and the keys keep working.
    picker.addEventListener('mousedown', (event: MouseEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
        if (event.target !== input) event.preventDefault();
    });
    picker.addEventListener('focusout', (event: FocusEvent) => { // SAFE: direct addEventListener; the element goes when Settings re-renders
        const next = event.relatedTarget as Node | null;
        if (next && (picker.contains(next) || next === anchor)) return;
        close();
    });

    anchor.setAttribute('aria-expanded', 'true');
    host.addClass('is-picking');
    closeOpenPicker = close;
    draw();
    input.focus();
}

/** Close the picker if one is open (the icon button toggles it). Returns whether one was open. */
export function closeIconPicker(): boolean {
    if (!closeOpenPicker) return false;
    closeOpenPicker();
    return true;
}
