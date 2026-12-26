/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * When Change Log
 *
 * Append-only JSONL trail of every `When` value the plugin writes, recorded
 * at the single writer chokepoint (writeFrontmatterUpdates) so Timeline
 * Scaffold, Timeline Audit, and any future tool are covered automatically.
 * Powers the per-scene date history menu. Best-effort: a log failure never
 * blocks or reverts the frontmatter write it describes — the snapshot system
 * is the safety net, this is the paper trail.
 */

import { TFile, type App } from 'obsidian';
import { TIMELINE_SNAPSHOT_FOLDER, ensureSnapshotFolder } from './timelineSnapshot';

export const WHEN_CHANGE_LOG_PATH = `${TIMELINE_SNAPSHOT_FOLDER}/when-change-log.jsonl`;

export interface WhenChangeRecord {
    v: 1;
    /** ISO timestamp of the write. */
    ts: string;
    /** Vault path of the scene file. */
    path: string;
    title: string;
    /** `When` value before the write (as stored in frontmatter), null if absent. */
    prev: string | null;
    /** `When` value written. */
    next: string;
    /** Provenance of the new value (WhenSource). */
    source: string;
    /** Which tool performed the write. */
    tool: 'scaffold' | 'audit' | 'chronologue' | 'scene-time';
}

/** Append change records to the JSONL log, creating it if needed. */
export async function appendWhenChanges(app: App, records: WhenChangeRecord[]): Promise<void> {
    if (records.length === 0) return;
    await ensureSnapshotFolder(app);
    const lines = records.map(r => JSON.stringify(r)).join('\n') + '\n';
    const existing = app.vault.getAbstractFileByPath(WHEN_CHANGE_LOG_PATH);
    if (existing instanceof TFile) {
        await app.vault.append(existing, lines);
    } else {
        await app.vault.create(WHEN_CHANGE_LOG_PATH, lines);
    }
}

/**
 * Every record in the log, oldest first. Unparsable lines are skipped; a
 * missing log reads as empty.
 */
export async function readWhenChangeLog(app: App): Promise<WhenChangeRecord[]> {
    const file = app.vault.getAbstractFileByPath(WHEN_CHANGE_LOG_PATH);
    if (!(file instanceof TFile)) return [];
    const text = await app.vault.cachedRead(file);

    const records: WhenChangeRecord[] = [];
    for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
            const parsed = JSON.parse(line) as WhenChangeRecord;
            if (parsed?.v === 1) records.push(parsed);
        } catch {
            // Skip malformed lines.
        }
    }
    return records;
}

/** Read the change history for one scene, newest first. */
export async function readWhenHistory(app: App, scenePath: string, limit = 20): Promise<WhenChangeRecord[]> {
    const matches = (await readWhenChangeLog(app)).filter(record => record.path === scenePath);
    return matches.reverse().slice(0, limit);
}
