/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Snapshot
 *
 * Lightweight restore-point captured immediately before Timeline Date Scaffold
 * or Timeline Date Audit writes to disk. For each scene about to change it
 * stores the `When` line as it stands in the note and the value Apply is about
 * to write. Restore puts the earlier value back, and only into a note that
 * still holds the value Apply wrote.
 *
 * This is NOT a backup system. It does not preserve other frontmatter, body
 * content, or anything outside of `When`. It exists to give the author a
 * reliable single-step "put my dates back" action after a mass apply.
 */

import { TFile, type App } from 'obsidian';
import type { WhenChangeRecord } from './whenChangeLog';
import { systemFolderPath } from '../utils/systemFolder';
import { applyFrontmatterEdits, readFrontmatterText, removeFieldEdit, replaceValueEdit, yamlScalar } from '../utils/frontmatterText';
import { whenKeyOf } from '../utils/frontmatter';
import { t } from '../i18n';

type FrontmatterText = NonNullable<ReturnType<typeof readFrontmatterText>>;

/** The top-level When field under the name the writer uses: the author's mapped name (Date → When) included. */
function findWhenField(frontmatter: FrontmatterText, mappings?: Record<string, string>): FrontmatterText['fields'][number] | undefined {
    const keys = Object.fromEntries(frontmatter.fields.map(field => [field.key.trim(), true]));
    const whenKey = whenKeyOf(keys, mappings);
    return frontmatter.fields.find(field => field.key.trim() === whenKey);
}

export const TIMELINE_SNAPSHOT_FOLDER = systemFolderPath('Snapshots', 'Timeline');

export interface TimelineSnapshotEntry {
    path: string;
    title: string;
    /** The `When` text the note held before Apply, as written (quotes included); null when it had none. */
    previousWhenRaw: string | null;
    /** The `When` Apply wrote. Present from schema 3. */
    appliedWhen?: string;
}

export interface TimelineSnapshot {
    /**
     * 1: scaffold-only (no tool field). 2: adds tool attribution.
     * 3: entries include the date Apply planned to write.
     * 4: a parsed YAML field determines whether a prior date was present.
     * Earlier versions can report a missing date even when the file had one.
     */
    schema: 1 | 2 | 3 | 4;
    createdAt: string;
    displayLabel: string;
    /** Which tool captured this restore point. Absent on schema-1 files (scaffold). */
    tool?: 'scaffold' | 'audit';
    /**
     * The Scaffold's spacing at capture time. Absent for audit snapshots.
     * Snapshots from before 8.5 also carry the two options that existed then.
     */
    config?: {
        patternPreset: string;
        preserveAuthoredDates?: boolean;
        useTextCues?: boolean;
    };
    entries: TimelineSnapshotEntry[];
}

export interface SnapshotMeta {
    file: TFile;
    snapshot: TimelineSnapshot;
}

/** One scene Apply is about to write, and the `When` it will write there. */
export interface SnapshotTarget {
    file: TFile;
    appliedWhen: string;
}

function pad2(n: number): string {
    return n.toString().padStart(2, '0');
}

function buildSnapshotFilename(now: Date): string {
    const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    return `timeline-snapshot-${stamp}.json`;
}

function buildDisplayLabel(now: Date): string {
    return now.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });
}

/** Create the snapshot folder (and parents) if missing. Shared with the When change log, which lives in it. */
export async function ensureSnapshotFolder(app: App): Promise<void> {
    const folder = app.vault.getAbstractFileByPath(TIMELINE_SNAPSHOT_FOLDER);
    if (folder) return;
    const parts = TIMELINE_SNAPSHOT_FOLDER.split('/');
    let current = '';
    for (const part of parts) {
        current = current ? `${current}/${part}` : part;
        if (!app.vault.getAbstractFileByPath(current)) {
            try {
                await app.vault.createFolder(current);
            } catch {
                // Ignore — race-tolerant.
            }
        }
    }
}

/**
 * Capture a restore point from the notes themselves, immediately before Apply
 * writes them. Both date tools use this one path: the earlier value is what the
 * file holds now, never what a review session remembers.
 */
export async function buildSnapshotFromFiles(
    app: App,
    targets: SnapshotTarget[],
    tool: 'scaffold' | 'audit',
    config?: TimelineSnapshot['config'],
    mappings?: Record<string, string>
): Promise<TimelineSnapshot> {
    const now = new Date();
    const entries: TimelineSnapshotEntry[] = [];
    for (const target of targets) {
        const content = await app.vault.read(target.file);
        const frontmatter = readFrontmatterText(content);
        const field = frontmatter ? findWhenField(frontmatter, mappings) : undefined;
        const raw = frontmatter && field ? frontmatter.raw.slice(field.valueStart, field.valueEnd) : '';
        if (field?.anchored || /[\r\n]/.test(raw)) {
            throw new Error(t('ui.timetable.timelineDropComplexProperty'));
        }
        entries.push({
            path: target.file.path,
            title: target.file.basename,
            previousWhenRaw: raw || null,
            appliedWhen: target.appliedWhen
        });
    }
    return {
        schema: 4,
        createdAt: now.toISOString(),
        displayLabel: buildDisplayLabel(now),
        tool,
        ...(config ? { config: { ...config } } : {}),
        entries
    };
}

export async function saveTimelineSnapshot(
    app: App,
    snapshot: TimelineSnapshot
): Promise<TFile> {
    await ensureSnapshotFolder(app);
    const filename = buildSnapshotFilename(new Date(snapshot.createdAt));
    const path = `${TIMELINE_SNAPSHOT_FOLDER}/${filename}`;
    const json = JSON.stringify(snapshot, null, 2);
    const file = await app.vault.create(path, json);
    return file;
}

export async function listTimelineSnapshots(app: App): Promise<SnapshotMeta[]> {
    const folder = app.vault.getAbstractFileByPath(TIMELINE_SNAPSHOT_FOLDER);
    if (!folder) return [];
    const files: TFile[] = [];
    for (const child of app.vault.getFiles()) {
        if (child.path.startsWith(`${TIMELINE_SNAPSHOT_FOLDER}/`) && child.extension === 'json') {
            files.push(child);
        }
    }
    // Filenames embed a sortable timestamp, so lexicographic descending order
    // is also chronological newest-first. This avoids depending on file.stat,
    // which differs between environments.
    files.sort((a, b) => b.path.localeCompare(a.path));

    const result: SnapshotMeta[] = [];
    for (const file of files) {
        try {
            const text = await app.vault.read(file);
            const parsed = JSON.parse(text) as TimelineSnapshot;
            if (parsed && (parsed.schema === 1 || parsed.schema === 2 || parsed.schema === 3 || parsed.schema === 4) && Array.isArray(parsed.entries)) {
                result.push({ file, snapshot: parsed });
            }
        } catch {
            // Skip unparsable snapshots silently.
        }
    }
    return result;
}

export async function getLatestTimelineSnapshot(app: App): Promise<SnapshotMeta | null> {
    const all = await listTimelineSnapshots(app);
    return all[0] ?? null;
}

export interface RestoreResult {
    restored: number;
    skipped: number;
    failed: number;
    /** Total entries in the snapshot — the denominator for "X of Y restored". */
    total: number;
    /** Scenes with no frontmatter block; the restore could not be applied. */
    noFrontmatterPaths: string[];
    /** Scenes whose `When` was changed after Apply; left as they are. */
    changedSincePaths: string[];
    /** Scenes an older snapshot cannot vouch for (no change-log record of the Apply); left as they are. */
    unverifiedPaths: string[];
    snapshotLabel: string;
}

/** What Restore needs to know about one scene: the value to put back, and the value Apply wrote. */
interface RestorePlan {
    previous: string | null;
    applied: string;
}

// Older records have no batch ID. Only consider writes close to this Apply.
const LEGACY_RESTORE_WINDOW_MS = 5000;

/** The meaning of the saved YAML value, independent of quotes and inline comments. */
function parseSnapshotWhen(raw: string | null): unknown {
    if (raw === null) return null;
    if (/[\r\n]/.test(raw)) throw new Error(t('ui.timetable.timelineDropComplexProperty'));
    return readFrontmatterText(`---\nWhen: ${raw}\n---\n`)?.fields[0]?.value ?? null;
}

function resolveRestorePlan(
    entry: TimelineSnapshotEntry,
    snapshot: TimelineSnapshot,
    recordsByPath: ReadonlyMap<string, WhenChangeRecord[]>
): RestorePlan | null {
    const { appliedWhen, previousWhenRaw } = entry;
    if (previousWhenRaw !== null && typeof previousWhenRaw !== 'string') return null;
    if (typeof appliedWhen === 'string' && (snapshot.schema === 4 || previousWhenRaw !== null)) {
        return { previous: previousWhenRaw, applied: appliedWhen };
    }

    const records = recordsByPath.get(entry.path);
    if (records?.length !== 1) return null;
    const [record] = records;
    if (typeof appliedWhen === 'string' && appliedWhen !== record.next) return null;
    if (previousWhenRaw !== null && parseSnapshotWhen(previousWhenRaw) !== record.prev) return null;
    return {
        previous: previousWhenRaw ?? (record.prev === null ? null : yamlScalar(record.prev)),
        applied: record.next
    };
}

/** Index only possible writes from this Apply, stopping before the next saved snapshot. */
async function indexLegacyWrites(
    app: App,
    snapshot: TimelineSnapshot,
    changeLog: readonly WhenChangeRecord[]
): Promise<Map<string, WhenChangeRecord[]>> {
    const recordsByPath = new Map<string, WhenChangeRecord[]>();
    if (snapshot.schema === 4 || changeLog.length === 0) return recordsByPath;
    const takenAt = Date.parse(snapshot.createdAt);
    if (!Number.isFinite(takenAt)) return recordsByPath;

    const tool = snapshot.tool ?? 'scaffold';
    let before = takenAt + LEGACY_RESTORE_WINDOW_MS;
    for (const { snapshot: other } of await listTimelineSnapshots(app)) {
        const time = Date.parse(other.createdAt);
        if (time > takenAt && time < before) before = time;
    }
    for (const record of changeLog) {
        const time = Date.parse(record.ts);
        if (record.tool !== tool || !(time >= takenAt && time < before)) continue;
        if (typeof record.next !== 'string' || (record.prev !== null && typeof record.prev !== 'string')) continue;
        const records = recordsByPath.get(record.path) ?? [];
        records.push(record);
        recordsByPath.set(record.path, records);
    }
    return recordsByPath;
}

/**
 * Put each scene's earlier `When` back, for scenes that still hold the value
 * Apply wrote. A scene that had no `When` loses the property again. Missing
 * scene files are skipped (counted, not errored).
 *
 * A scene whose `When` no longer matches what Apply wrote has been changed
 * since, by the author or by a later Apply, and is left alone and reported.
 * So is a scene an older snapshot cannot vouch for. `restored` counts only
 * scenes now in their earlier state: vault.process() resolving is not evidence
 * of a restore, and this is the one feature whose job is to undo a bulk write.
 *
 * @param changeLog Every record of the When change log (`readWhenChangeLog`).
 * @param mappings The author's property mappings, so a When mapped to another name is found.
 */
export async function restoreTimelineSnapshot(
    app: App,
    meta: SnapshotMeta,
    changeLog: readonly WhenChangeRecord[],
    mappings?: Record<string, string>
): Promise<RestoreResult> {
    let restored = 0;
    let skipped = 0;
    let failed = 0;
    const noFrontmatterPaths: string[] = [];
    const changedSincePaths: string[] = [];
    const unverifiedPaths: string[] = [];
    const recordsByPath = await indexLegacyWrites(app, meta.snapshot, changeLog);

    for (const entry of meta.snapshot.entries) {
        const file = app.vault.getAbstractFileByPath(entry.path);
        if (!(file instanceof TFile)) {
            skipped++;
            continue;
        }
        try {
            const plan = resolveRestorePlan(entry, meta.snapshot, recordsByPath);
            if (!plan) {
                unverifiedPaths.push(entry.path);
                continue;
            }
            // Collected rather than assigned to a captured `let` so the
            // outcome survives TypeScript's closure narrowing intact.
            const outcomes: RestoreOutcome[] = [];
            // Atomic read-modify-write: process() guarantees the file is not
            // changed by another process between reading the current `When`
            // line and writing the restored value.
            await app.vault.process(file, (content) => {
                const outcome = restoreWhenLine(content, plan, mappings);
                outcomes.push(outcome);
                return outcome.kind === 'restored' ? outcome.content : content;
            });
            const kind = outcomes[outcomes.length - 1]?.kind;
            if (kind === 'restored') restored++;
            else if (kind === 'changed-since') changedSincePaths.push(entry.path);
            else noFrontmatterPaths.push(entry.path);
        } catch {
            failed++;
        }
    }

    return {
        restored,
        skipped,
        failed,
        total: meta.snapshot.entries.length,
        noFrontmatterPaths,
        changedSincePaths,
        unverifiedPaths,
        snapshotLabel: meta.snapshot.displayLabel
    };
}

/**
 * `no-frontmatter` and `changed-since` are distinct outcomes so callers
 * cannot count an untouched scene as restored.
 */
type RestoreOutcome =
    | { kind: 'restored'; content: string }
    | { kind: 'changed-since' }
    | { kind: 'no-frontmatter' };

/** Restore only the top-level When field, preserving the rest of the note. */
function restoreWhenLine(content: string, plan: RestorePlan, mappings?: Record<string, string>): RestoreOutcome {
    const frontmatter = readFrontmatterText(content);
    if (!frontmatter) return { kind: 'no-frontmatter' };

    const field = findWhenField(frontmatter, mappings);
    const current = field?.value ?? null;
    const previous = parseSnapshotWhen(plan.previous);
    if (current === previous) return { kind: 'restored', content };
    if (!field || current !== plan.applied) return { kind: 'changed-since' };

    const edit = plan.previous === null
        ? removeFieldEdit(field, frontmatter.raw)
        : replaceValueEdit(frontmatter, field, plan.previous);
    return { kind: 'restored', content: applyFrontmatterEdits(frontmatter, [edit]) };
}
