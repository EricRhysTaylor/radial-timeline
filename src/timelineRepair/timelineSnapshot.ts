/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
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
     * 3: every entry is read from the note at Apply and carries `appliedWhen`.
     * Scaffold snapshots before 3 recorded `previousWhenRaw: null` for scenes
     * that had a date, so Restore checks them against the When change log.
     */
    schema: 1 | 2 | 3;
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
    config?: TimelineSnapshot['config']
): Promise<TimelineSnapshot> {
    const now = new Date();
    const entries: TimelineSnapshotEntry[] = [];
    for (const target of targets) {
        const content = await app.vault.read(target.file);
        entries.push({
            path: target.file.path,
            title: target.file.basename,
            previousWhenRaw: readWhenLine(content).raw,
            appliedWhen: target.appliedWhen
        });
    }
    return {
        schema: 3,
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
            if (parsed && (parsed.schema === 1 || parsed.schema === 2 || parsed.schema === 3) && Array.isArray(parsed.entries)) {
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

/**
 * The earlier value and the applied value for one snapshot entry, or null
 * when neither the snapshot nor the change log can prove them.
 *
 * A schema-3 entry carries both. An older entry gets them from the first
 * change-log record written to that scene at or after the snapshot: its
 * `prev` is the value the note held when the snapshot was taken, and its
 * `next` is what the plugin wrote. That record also corrects the older
 * Scaffold snapshots, which stored null for scenes that had a date.
 */
function resolveRestorePlan(
    entry: TimelineSnapshotEntry,
    snapshot: TimelineSnapshot,
    changeLog: readonly WhenChangeRecord[]
): RestorePlan | null {
    if (snapshot.schema === 3 && typeof entry.appliedWhen === 'string') {
        return { previous: entry.previousWhenRaw, applied: entry.appliedWhen };
    }
    const takenAt = Date.parse(snapshot.createdAt);
    const record = changeLog.find(r => r.path === entry.path && Date.parse(r.ts) >= takenAt);
    if (!record) return null;
    return {
        previous: entry.previousWhenRaw ?? record.prev, // SAFE: older Scaffold snapshots stored null for dated scenes; the log holds the value Apply replaced
        applied: record.next
    };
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
 */
export async function restoreTimelineSnapshot(
    app: App,
    meta: SnapshotMeta,
    changeLog: readonly WhenChangeRecord[]
): Promise<RestoreResult> {
    let restored = 0;
    let skipped = 0;
    let failed = 0;
    const noFrontmatterPaths: string[] = [];
    const changedSincePaths: string[] = [];
    const unverifiedPaths: string[] = [];

    for (const entry of meta.snapshot.entries) {
        const file = app.vault.getAbstractFileByPath(entry.path);
        if (!(file instanceof TFile)) {
            skipped++;
            continue;
        }
        const plan = resolveRestorePlan(entry, meta.snapshot, changeLog);
        if (!plan) {
            unverifiedPaths.push(entry.path);
            continue;
        }
        try {
            // Collected rather than assigned to a captured `let` so the
            // outcome survives TypeScript's closure narrowing intact.
            const outcomes: RestoreOutcome[] = [];
            // Atomic read-modify-write: process() guarantees the file is not
            // changed by another process between reading the current `When`
            // line and writing the restored value.
            await app.vault.process(file, (content) => {
                const outcome = restoreWhenLine(content, plan);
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

// A frontmatter block with LF or CRLF line ends.
const FRONTMATTER_RE = /^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n?)/;

interface WhenLine {
    hasFrontmatter: boolean;
    /** The value after `When:`, as written; null when the property is absent or blank. */
    raw: string | null;
}

/** Indentation of the block's top-level keys: a whole frontmatter mapping may be indented. */
function topLevelIndent(lines: string[]): string {
    const first = lines.find(line => line.trim().length > 0 && !line.trimStart().startsWith('#'));
    return first ? first.slice(0, first.length - first.trimStart().length) : '';
}

/** The note's top-level `When` line. A `When` nested under another key is not it. */
function readWhenLine(content: string): WhenLine {
    const match = content.match(FRONTMATTER_RE);
    if (!match) return { hasFrontmatter: false, raw: null };
    const lines = match[2].split(/\r?\n/);
    const prefix = `${topLevelIndent(lines)}When:`;
    const line = lines.find(l => l.startsWith(prefix));
    if (!line) return { hasFrontmatter: true, raw: null };
    const value = line.slice(prefix.length).trim();
    return { hasFrontmatter: true, raw: value.length > 0 ? value : null };
}

/** A YAML scalar without its surrounding quotes, so `"1812-03-30"` and `1812-03-30` compare equal. */
function unquote(raw: string | null): string | null {
    if (raw === null) return null;
    const text = raw.trim();
    const quote = text[0];
    if (text.length >= 2 && (quote === '"' || quote === '\'') && text[text.length - 1] === quote) {
        return text.slice(1, -1);
    }
    return text;
}

/**
 * `no-frontmatter` and `changed-since` are distinct outcomes rather than "the
 * input, unchanged" so callers cannot count a no-op as a successful restore.
 */
type RestoreOutcome =
    | { kind: 'restored'; content: string }
    | { kind: 'changed-since' }
    | { kind: 'no-frontmatter' };

/**
 * Set, replace, or (previous === null) remove the top-level `When` line,
 * leaving everything else in the file byte-identical.
 */
function restoreWhenLine(content: string, plan: RestorePlan): RestoreOutcome {
    const match = content.match(FRONTMATTER_RE);
    if (!match) return { kind: 'no-frontmatter' };

    const current = unquote(readWhenLine(content).raw);
    // Already in its earlier state: a completed restore that needs no byte change.
    if (current === unquote(plan.previous)) return { kind: 'restored', content };
    if (current !== unquote(plan.applied)) return { kind: 'changed-since' };

    const [, openFence, body, closeFence] = match;
    const eol = openFence.endsWith('\r\n') ? '\r\n' : '\n';
    const lines = body.length > 0 ? body.split(/\r?\n/) : [];
    const prefix = `${topLevelIndent(lines)}When:`;
    const idx = lines.findIndex(l => l.startsWith(prefix));

    if (plan.previous === null) {
        lines.splice(idx, 1);
    } else {
        lines[idx] = `${prefix} ${plan.previous}`;
    }

    return {
        kind: 'restored',
        content: `${openFence}${lines.join(eol)}${closeFence}${content.slice(match[0].length)}`
    };
}
