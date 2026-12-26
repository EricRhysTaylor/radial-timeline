/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timetable: the reading pane
 * ---------------------------
 * A note opened from a Timetable row, or from the wheel while a Timetable is
 * showing, appears in the note pane stacked with the table (below it, unless
 * the author moved it above), replacing the note there. The wheel, the table
 * and one note make a three-pane layout, and the pane's back and forward
 * buttons step through the scenes visited.
 * - Reveal an open note unless that would hide the wheel or table in split mode.
 * - Cmd/Ctrl-click opens a new tab in the pane instead of replacing its note.
 * - A pinned note in the pane stays; the new note opens in a tab beside it.
 * - With no pane yet, the first note splits the table downward.
 */

import { Keymap, MarkdownView, type App, type OpenViewState, type TFile, type WorkspaceLeaf } from 'obsidian';
import { openOrRevealFile, revealHighlight, type OpenMatchHighlight } from '../utils/fileUtils';
import { openTimetableElements } from './timetableRegistry';

export interface PaneBox {
    top: number;
    bottom: number;
    left: number;
    right: number;
}

/**
 * The box stacked nearest the table in its column (directly above or below
 * it), or -1. A box in another column, or one overlapping the table (a tab in
 * the table's own group), doesn't count.
 */
export function pickStackedPane(table: PaneBox, boxes: PaneBox[]): number {
    const tableWidth = table.right - table.left;
    let best = -1;
    let bestGap = Number.POSITIVE_INFINITY;
    boxes.forEach((box, index) => {
        const width = box.right - box.left;
        const overlap = Math.min(box.right, table.right) - Math.max(box.left, table.left);
        if (width <= 0 || box.bottom - box.top <= 0) return;
        if (overlap < Math.min(width, tableWidth) / 2) return;
        let gap: number;
        if (box.top >= table.bottom - 1) gap = box.top - table.bottom;
        else if (box.bottom <= table.top + 1) gap = table.top - box.bottom;
        else return;
        if (gap < bestGap) {
            best = index;
            bestGap = gap;
        }
    });
    return best;
}

/** The leaf of a Timetable showing in this window, if one is. */
export function showingTimetableLeaf(app: App, doc: Document): WorkspaceLeaf | null {
    const roots = openTimetableElements().filter(el => el.isConnected && el.ownerDocument === doc);
    if (roots.length === 0) return null;
    const leaf = app.workspace.getLeavesOfType('bases').find(candidate =>
        roots.some(el => candidate.view.containerEl.contains(el))
        && candidate.view.containerEl.getBoundingClientRect().width > 0);
    return leaf ?? null;
}

/** Open a note from a Timetable row (or the wheel while a Timetable is showing) in the reading pane. */
export async function openInReadingPane(
    app: App,
    file: TFile,
    tableLeaf: WorkspaceLeaf,
    options: { evt?: MouseEvent; highlight?: OpenMatchHighlight; separate?: boolean; sceneWheel?: WorkspaceLeaf } = {},
): Promise<void> {
    const state: OpenViewState = options.highlight ? { active: true, eState: { match: options.highlight } } : { active: true };
    const root = tableLeaf.getRoot();
    const notes = [...app.workspace.getLeavesOfType('markdown'), ...app.workspace.getLeavesOfType('empty')]
        .filter(leaf => leaf.getRoot() === root)
        // A tab behind either tool would replace that tool when revealed.
        .filter(leaf => !options.sceneWheel ||
            (leaf.parent !== options.sceneWheel.parent && leaf.parent !== tableLeaf.parent));
    const showing = notes.find(leaf => (leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path)
        || leaf.getViewState().state?.file === file.path);
    if (showing && !options.separate) {
        await app.workspace.revealLeaf(showing);
        app.workspace.setActiveLeaf(showing, { focus: true });
        if (options.highlight) {
            await new Promise<void>(resolve => showing.view.containerEl.ownerDocument.win.requestAnimationFrame(() => resolve()));
            // SAFE: openFile used to carry search-highlight state that openLinkText cannot pass to an already-open leaf
            await showing.openFile(file, state);
        }
        return;
    }
    const others = notes.filter(leaf => leaf.parent !== tableLeaf.parent);
    const index = pickStackedPane(tableLeaf.view.containerEl.getBoundingClientRect(), others.map(leaf => leaf.view.containerEl.getBoundingClientRect()));
    const pane = index >= 0 ? others[index] : undefined;
    if (!pane) {
        await app.workspace.createLeafBySplit(tableLeaf, 'horizontal').openFile(file, state); // SAFE: openFile used to start the reading pane below the Timetable, never over it
        return;
    }
    if (options.separate || (options.evt && Keymap.isModEvent(options.evt)) || pane.getViewState().pinned) {
        // A new tab in the pane's group, not the table's (the active group when a row is clicked).
        app.workspace.setActiveLeaf(pane, { focus: false });
        await app.workspace.getLeaf('tab').openFile(file, state); // SAFE: openFile used for a new tab in the reading pane
        return;
    }
    await pane.openFile(file, state); // SAFE: openFile used to show the note in the reading pane, never over the Timetable
}

const companions = new WeakMap<WorkspaceLeaf, { leaf: WorkspaceLeaf; file: TFile }>();

/** Prefer the nearest editor group on the right. Hidden tabs have no area. */
export function adjacentPaneIndex(wheel: PaneBox, boxes: PaneBox[]): number {
    let best = -1;
    let distance = Infinity;
    boxes.forEach((box, index) => {
        if (box.right <= box.left || box.bottom <= box.top) return;
        const dx = Math.max(0, box.left - wheel.right, wheel.left - box.right);
        const dy = Math.max(0, box.top - wheel.bottom, wheel.top - box.bottom);
        const score = Math.hypot(dx, dy) + (box.left >= wheel.right - 1 ? 0 : 10);
        if (score < distance) { distance = score; best = index; }
    });
    return best;
}

function ownedCompanion(wheel: WorkspaceLeaf): WorkspaceLeaf | undefined {
    const companion = companions.get(wheel);
    if (companion && companion.leaf.view instanceof MarkdownView && companion.leaf.view.file === companion.file &&
        companion.leaf.view.containerEl.isConnected && !companion.leaf.getViewState().pinned) return companion.leaf;
    companions.delete(wheel);
    return undefined;
}

function nearbyNotes(app: App, wheel: WorkspaceLeaf) {
    const ws = app.workspace;
    return [...ws.getLeavesOfType('markdown'), ...ws.getLeavesOfType('empty')].filter(leaf =>
        leaf.getRoot() === wheel.getRoot() && leaf.parent !== wheel.parent &&
        leaf.view.containerEl.ownerDocument === wheel.view.containerEl.ownerDocument);
}

const box = (leaf: WorkspaceLeaf) => leaf.view.containerEl.getBoundingClientRect();

/** The visible tab is the reference for the toolbar and Swap, even when
 * the author has switched away from a tab the timeline opened earlier. */
export function visibleCompanion(app: App, wheel: WorkspaceLeaf) {
    const notes = nearbyNotes(app, wheel);
    if (!notes.length) return;
    const table = showingTimetableLeaf(app, wheel.view.containerEl.ownerDocument);
    const assigned = companions.get(wheel)?.leaf;
    const activeInGroup = assigned && notes.find(leaf => leaf.parent === assigned.parent && box(leaf).width > 0);
    const leaf = table ? notes[pickStackedPane(box(table), notes.map(box))]
        : activeInGroup ?? notes[adjacentPaneIndex(box(wheel), notes.map(box))];
    if (leaf?.view instanceof MarkdownView && leaf.view.file) {
        return { leaf, file: leaf.view.file, pinned: !!leaf.getViewState().pinned };
    }
}

/** Only replace the specific editor the user saw when invoking Swap. */
export async function exchangeCompanion(
    app: App, wheel: WorkspaceLeaf, expected: { leaf: WorkspaceLeaf; file: TFile },
    reference: TFile, resume?: Record<string, unknown>
) {
    const target = visibleCompanion(app, wheel);
    if (!target || target.pinned || target.leaf !== expected.leaf || target.file !== expected.file ||
        target.file === reference) return;
    const { leaf, file } = target;
    const state = leaf.view.getEphemeralState();
    const owned = ownedCompanion(wheel) === leaf;
    await leaf.openFile(reference, { active: true, eState: resume }); // SAFE: explicit swap with the verified unpinned editor.
    if (leaf.view instanceof MarkdownView && leaf.view.file === reference) {
        if (owned) companions.set(wheel, { leaf, file: reference });
        return { file, state };
    }
}

async function openBeside(app: App, wheel: WorkspaceLeaf, file: TFile, separate: boolean, highlight?: OpenMatchHighlight) {
    const ws = app.workspace;
    const notes = nearbyNotes(app, wheel);
    const state: OpenViewState = highlight ? { active: true, eState: { match: highlight } } : { active: true };
    const existing = !separate && notes.find(leaf => leaf.getViewState().state?.file === file.path);
    if (existing) {
        await ws.revealLeaf(existing);
        ws.setActiveLeaf(existing, { focus: true });
        if (highlight) {
            // Activate a deferred editor before sending Obsidian its search state.
            await new Promise<void>(resolve => existing.view.containerEl.ownerDocument.win.requestAnimationFrame(() => resolve()));
            await existing.openFile(file, state); // SAFE: pass the ephemeral match to the requested note.
        }
        return;
    }
    const assigned = ownedCompanion(wheel);
    const usable = assigned && notes.includes(assigned) ? assigned : undefined;
    const pane = usable ?? notes[adjacentPaneIndex(box(wheel), notes.map(box))];
    let destination: WorkspaceLeaf;
    if (pane) {
        const empty = notes.find(leaf => leaf.parent === pane.parent && leaf.getViewState().type === 'empty' && !leaf.getViewState().pinned);
        if (usable && !separate) destination = usable;
        else if (empty && !separate) destination = empty;
        else {
            ws.setActiveLeaf(pane, { focus: false });
            destination = ws.getLeaf('tab');
        }
    } else if (box(wheel).width >= 800) {
        destination = ws.createLeafBySplit(wheel, 'vertical');
    } else {
        // Too narrow to split. A tab beside the timeline's own keeps the timeline open.
        if (assigned && !separate) destination = assigned;
        else {
            ws.setActiveLeaf(wheel, { focus: false });
            destination = ws.getLeaf('tab');
        }
    }
    await destination.openFile(file, state); // SAFE: only the wheel's own companion or a new tab, never the wheel itself.
    if (!separate && destination !== wheel) companions.set(wheel, { leaf: destination, file });
    ws.setActiveLeaf(destination, { focus: true });
}

/**
 * Open a note clicked on the wheel: in a showing Timetable's reading pane,
 * otherwise as the wheel always has.
 */
export async function openFromWheel(
    app: App,
    file: TFile,
    from: Element,
    highlight?: OpenMatchHighlight,
    evt?: MouseEvent,
    sceneWheel?: WorkspaceLeaf,
): Promise<void> {
    const tableLeaf = showingTimetableLeaf(app, from.ownerDocument);
    const separate = !!evt && !!Keymap.isModEvent(evt);
    if (tableLeaf) await openInReadingPane(app, file, tableLeaf, { evt, highlight, separate, sceneWheel });
    else if (sceneWheel) await openBeside(app, sceneWheel, file, separate, highlight);
    else return openOrRevealFile(app, file, separate, highlight);
    if (highlight) await revealHighlight(app, file, highlight);
}
