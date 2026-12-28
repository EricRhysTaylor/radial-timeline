/*
 * Subplot membership: move, add, or remove one subplot on a scene.
 *
 * One mutation path for the timeline's ring drag and the scene menu
 * (docs/engineering/plans/welcome-scrivener-and-subplot-ring-drag-plan.md,
 * Phase 3). A membership change edits only the scene's Subplot field: it never
 * renames a file, reorders the manuscript, or changes Act or When.
 *
 * For memberships A, B, C:
 *   move A to D: B, C, D        add D: A, B, C, D
 *   move A to C: B, C           add C: no change
 *   move A to A: no change      remove A: B, C
 * A scene with no Subplot field is in the main plot, so dragging it moves
 * the main plot and Shift-dragging keeps it. A scene left with no membership
 * returns to the main plot.
 */

import { Notice, type App, type TFile } from 'obsidian';
import { canonicalizeFrontmatterKey, frontmatterValueToText } from '../utils/frontmatter';
import { t, tCount } from '../i18n';
import { getMainPlotName } from '../utils/mainPlot';
import { noticeFragment } from '../utils/noticeFragment';

// Throwing from processFrontMatter aborts its YAML serialization/write.
const SKIP_SUBPLOT_WRITE = new Error('Subplot write not required');

export type SubplotMembershipChange =
    | { kind: 'move'; from: string; to: string }
    | { kind: 'add'; to: string }
    | { kind: 'remove'; from: string };

function normalizeMemberships(memberships: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of memberships) {
        const name = raw.trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        out.push(name);
    }
    return out;
}

/**
 * The memberships after the change, or null when nothing changes. `current`
 * holds the scene's explicit memberships; an empty list (no Subplot field)
 * means the main plot.
 */
export function planSubplotMembership(current: string[], change: SubplotMembershipChange): string[] | null {
    const explicit = normalizeMemberships(current);
    const before = explicit.length > 0 ? explicit : [getMainPlotName()];
    let after: string[];
    if (change.kind === 'add') {
        if (before.includes(change.to)) return null;
        after = [...before, change.to];
    } else if (change.kind === 'move') {
        if (change.from === change.to || !before.includes(change.from)) return null;
        after = before.filter(name => name !== change.from);
        if (!after.includes(change.to)) after.push(change.to);
    } else {
        after = before.filter(name => name !== change.from);
    }
    if (after.length === 0) after = [getMainPlotName()];
    const unchanged = after.length === before.length && after.every((name, index) => name === before[index]);
    return unchanged ? null : after;
}

/**
 * The subplot this change empties: the one the scene leaves, when no other
 * scene of the book is in it. A subplot is the scenes that list it, so it and
 * its ring go with its last scene. Never the main plot, which always exists.
 * `items` is the book's scene data (one item per scene and subplot).
 */
export function subplotLosingLastScene(
    items: ReadonlyArray<{ itemType?: string; path?: string; subplot?: string }>,
    scenePath: string,
    current: string[],
    change: SubplotMembershipChange
): string | null {
    if (change.kind === 'add' || change.from === getMainPlotName()) return null;
    const after = planSubplotMembership(current, change);
    if (!after || after.includes(change.from)) return null;
    const hasOtherScene = items.some(item => item.itemType === 'Scene' && item.path !== scenePath && item.subplot === change.from);
    return hasOtherScene ? null : change.from;
}

/** "Move The Shipwreck → The Keeper's Letters", "Add The Keeper's Letters", "Remove The Shipwreck". */
export function describeSubplotMembershipChange(change: SubplotMembershipChange): string {
    if (change.kind === 'move') return t('ui.subplotMembership.moveChange', { from: change.from, to: change.to });
    if (change.kind === 'add') return t('ui.subplotMembership.addChange', { to: change.to });
    return t('ui.subplotMembership.removeChange', { from: change.from });
}

export function formatMemberships(memberships: string[]): string {
    const names = normalizeMemberships(memberships);
    return names.length > 0 ? names.join(', ') : getMainPlotName();
}

/** The raw frontmatter key that holds Subplot under the active key mappings, if present. */
export function findSubplotKey(frontmatter: Record<string, unknown>, mappings?: Record<string, string>): string | undefined {
    return Object.keys(frontmatter).find(key => canonicalizeFrontmatterKey(key, mappings) === 'Subplot');
}

function subplotValueToList(value: unknown): string[] {
    if (value === null || value === undefined || value === '') return [];
    const values: unknown[] = Array.isArray(value) ? value : [value];
    return normalizeMemberships(values.map(entry => frontmatterValueToText(entry)));
}

/** The scene's explicit memberships from the metadata cache ([] = implicit main plot). */
export function readSubplotMemberships(app: App, file: TFile, mappings?: Record<string, string>): string[] {
    const frontmatter = (app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
    const key = findSubplotKey(frontmatter, mappings);
    return key ? subplotValueToList(frontmatter[key]) : [];
}

/** The note's subplots changed, by Sync or in another pane, after the author was shown them. */
export class SubplotsChangedError extends Error {
    constructor(readonly actual: string[]) { super('Subplots changed'); }
}

/** The Subplot field as it was, so an undo puts back exactly that. */
export interface SubplotFieldSnapshot {
    key: string;
    existed: boolean;
    value: unknown;
    /** Value this operation wrote; Undo must not overwrite a later edit. */
    appliedValue: string | string[];
}

function cloneValue(value: unknown): unknown {
    return Array.isArray(value) ? [...(value as unknown[])] : value;
}

function writeMembershipsToFrontmatter(
    fm: Record<string, unknown>,
    memberships: string[],
    mappings?: Record<string, string>
): SubplotFieldSnapshot {
    const names = normalizeMemberships(memberships);
    const key = findSubplotKey(fm, mappings) ?? 'Subplot';
    const appliedValue = names.length === 1 ? names[0] : names;
    const snapshot = {
        key,
        existed: key in fm,
        value: cloneValue(fm[key]),
        appliedValue: Array.isArray(appliedValue) ? [...appliedValue] : appliedValue,
    };
    fm[key] = appliedValue;
    return snapshot;
}

/** Write only Subplot and remember both the original and applied values. */
export async function writeSubplotMemberships(
    app: App,
    file: TFile,
    memberships: string[],
    mappings?: Record<string, string>
): Promise<SubplotFieldSnapshot> {
    let snapshot!: SubplotFieldSnapshot;
    await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        snapshot = writeMembershipsToFrontmatter(fm, memberships, mappings);
    });
    return snapshot;
}

function equalsAppliedValue(value: unknown, applied: string | string[]): boolean {
    if (!Array.isArray(applied)) return value === applied;
    return Array.isArray(value) && value.length === applied.length && value.every((name, index) => name === applied[index]);
}

/** Return false if another operation or the author has since changed Subplot. */
export async function restoreSubplotField(app: App, file: TFile, snapshot: SubplotFieldSnapshot): Promise<boolean> {
    try {
        await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            if (!equalsAppliedValue(fm[snapshot.key], snapshot.appliedValue)) throw SKIP_SUBPLOT_WRITE;
            if (snapshot.existed) fm[snapshot.key] = cloneValue(snapshot.value);
            else delete fm[snapshot.key];
        });
        return true;
    } catch (error) {
        if (error !== SKIP_SUBPLOT_WRITE) throw error;
        return false;
    }
}

/**
 * Apply one membership change to several notes (a bulk edit in the
 * Timetable) with a single notice and a single Undo that puts every note back.
 * Resolves to how many notes changed.
 */
export async function applySubplotMembershipChangeToMany(
    app: App,
    files: TFile[],
    change: SubplotMembershipChange,
    options: { mappings?: Record<string, string>; onChanged?: () => void }
): Promise<number> {
    const changed: Array<{ file: TFile; snapshot: SubplotFieldSnapshot }> = [];
    for (const file of files) {
        let snapshot: SubplotFieldSnapshot | null = null;
        try {
            await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
                const key = findSubplotKey(fm, options.mappings);
                const planned = planSubplotMembership(key ? subplotValueToList(fm[key]) : [], change);
                if (!planned) throw SKIP_SUBPLOT_WRITE;
                snapshot = writeMembershipsToFrontmatter(fm, planned, options.mappings);
            });
        } catch (error) {
            if (error !== SKIP_SUBPLOT_WRITE) throw error;
        }
        if (snapshot) changed.push({ file, snapshot });
    }
    if (changed.length === 0) return 0;
    options.onChanged?.();

    const fragment = noticeFragment();
    fragment.createSpan({ text: t('ui.subplotMembership.bulkChangedNotice', { change: describeSubplotMembershipChange(change), scenes: tCount('scene', changed.length) }) });
    const undo = fragment.createEl('a', { text: t('ui.subplotMembership.undo'), href: '#' });
    const notice = new Notice(fragment, 8000);
    undo.onClickEvent((event) => {
        event.preventDefault();
        notice.hide();
        void (async () => {
            let restored = 0;
            for (const { file, snapshot } of changed) {
                if (await restoreSubplotField(app, file, snapshot)) restored += 1;
            }
            options.onChanged?.();
            new Notice(t('ui.subplotMembership.bulkUndoRestored', { scenes: tCount('scene', restored) }), 4000);
        })().catch((error: unknown) => {
            console.error('Subplot bulk Undo failed:', error);
            new Notice(t('ui.subplotMembership.bulkUndoFailed'), 5000);
        });
    });
    return changed.length;
}

/**
 * Apply a membership change and offer Undo. Resolves to the new memberships,
 * or null when the change was a no-op.
 */
export async function applySubplotMembershipChange(
    app: App,
    file: TFile,
    change: SubplotMembershipChange,
    options: {
        mappings?: Record<string, string>;
        itemLabel: string;
        /** The subplots the author was shown. If the note has others by now, nothing is written: SubplotsChangedError. */
        expected?: string[];
        /** A sentence the notice adds after the change: a subplot it created, or one it emptied. */
        note?: string;
        onChanged?: () => void;
    }
): Promise<string[] | null> {
    // Plan and write against the same live frontmatter. The metadata cache
    // may still describe the previous edit while a drag confirmation is open.
    let before: string[] = [];
    let after!: string[];
    let undoSnapshot!: SubplotFieldSnapshot;
    try {
        await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            const key = findSubplotKey(fm, options.mappings);
            before = key ? subplotValueToList(fm[key]) : [];
            if (options.expected && JSON.stringify(before) !== JSON.stringify(options.expected)) throw new SubplotsChangedError([...before]);
            const planned = planSubplotMembership(before, change);
            if (!planned) throw SKIP_SUBPLOT_WRITE;
            after = planned;
            undoSnapshot = writeMembershipsToFrontmatter(fm, after, options.mappings);
        });
    } catch (error) {
        if (error !== SKIP_SUBPLOT_WRITE) throw error;
        return null;
    }
    options.onChanged?.();

    const fragment = noticeFragment();
    fragment.createSpan({ text: t('ui.subplotMembership.changedNotice', { item: options.itemLabel, before: formatMemberships(before), after: formatMemberships(after) }) });
    if (options.note) fragment.createSpan({ text: `${options.note} ` });
    const undo = fragment.createEl('a', { text: t('ui.subplotMembership.undo'), href: '#' });
    const notice = new Notice(fragment, 8000);
    undo.onClickEvent((event) => {
        event.preventDefault();
        notice.hide();
        void restoreSubplotField(app, file, undoSnapshot).then((restored) => {
            if (!restored) {
                new Notice(t('ui.subplotMembership.undoSkipped', { item: options.itemLabel }), 5000);
                return;
            }
            options.onChanged?.();
            new Notice(t('ui.subplotMembership.undoRestored', { item: options.itemLabel, memberships: formatMemberships(before) }), 3000);
        }).catch((error: unknown) => {
            console.error('Subplot Undo failed:', error);
            new Notice(t('ui.subplotMembership.undoFailed', { item: options.itemLabel }), 5000);
        });
    });
    return after;
}
