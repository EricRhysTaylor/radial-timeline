/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * When writer
 * The one place that writes a scene's `When` for the date tools and the
 * Chronologue drag. Each write is recorded in the When change log.
 */

import type { App } from 'obsidian';
import type {
    SessionDiffModel,
    FrontmatterUpdate,
    FrontmatterWriteResult
} from './types';
import { getEffectiveWhen, keepsDateOnly } from './types';
import { appendWhenChanges, type WhenChangeRecord } from './whenChangeLog';
import { formatWhenForYaml, formatWhenDate, toRawWhenValue } from '../utils/date';

/** Thrown inside processFrontMatter to leave a note unwritten; never reaches the author. */
class WhenChangedSinceReview extends Error {}

// ============================================================================
// Update Preparation
// ============================================================================

/** The When text an update writes: the single form the writer, the change log and a snapshot all use. */
export function formatUpdateWhen(update: FrontmatterUpdate): string {
    return update.dateOnly ? formatWhenDate(update.when) : formatWhenForYaml(update.when);
}

/** One update for each scene whose date the review changes. */
export function prepareUpdates(session: SessionDiffModel): FrontmatterUpdate[] {
    return session.entries
        .filter(entry => entry.isChanged)
        .map(entry => ({
            file: entry.file,
            when: getEffectiveWhen(entry),
            dateOnly: keepsDateOnly(entry),
            // A scene's own date is never written back. One that changed was
            // moved by Ripple, which the author turned on: their change.
            whenSource: entry.source === 'authored' ? 'manual' : entry.source,
            expectedWhenRaw: entry.originalWhenRaw ?? null // SAFE: a scene with no When is expected to still have none
        }));
}

// ============================================================================
// Batch Write
// ============================================================================

export interface WriteOptions {
    /** Tool attribution recorded in the When change log (default 'scaffold') */
    logTool?: WhenChangeRecord['tool'];
}

/**
 * Write each update's `When` into its scene, one note at a time.
 * Uses Obsidian's processFrontMatter for atomic updates.
 *
 * `When` is the only property written. Where the date came from goes in the
 * When change log, never in the author's YAML.
 */
export async function writeFrontmatterUpdates(
    app: App,
    updates: FrontmatterUpdate[],
    options: WriteOptions = {}
): Promise<FrontmatterWriteResult> {
    const result: FrontmatterWriteResult = {
        success: 0,
        failed: 0,
        errors: [],
        conflicts: []
    };

    const changeRecords: WhenChangeRecord[] = [];

    for (const update of updates) {
        try {
            let previousWhen: string | null = null;
            const nextWhen = formatUpdateWhen(update);
            await app.fileManager.processFrontMatter(update.file, (fm) => {
                const fmObj = fm as Record<string, unknown>;

                // Capture the outgoing value for the change log before overwriting.
                const prior = fmObj['When'];

                // The author approved replacing one particular value. If the
                // note holds another now (edited while the review was open),
                // throwing leaves the file exactly as it is.
                if (update.expectedWhenRaw !== undefined && toRawWhenValue(prior) !== update.expectedWhenRaw) {
                    throw new WhenChangedSinceReview();
                }
                previousWhen = typeof prior === 'string'
                    ? prior
                    : (typeof prior === 'number' || typeof prior === 'boolean' ? String(prior) : null);

                fmObj['When'] = nextWhen;
            });
            
            result.success++;
            changeRecords.push({
                v: 1,
                ts: new Date().toISOString(),
                path: update.file.path,
                title: update.file.basename,
                prev: previousWhen,
                next: nextWhen,
                source: update.whenSource,
                tool: options.logTool ?? 'scaffold' // SAFE: the audit modal and Chronologue drag pass their own tool; every other caller is the scaffold path, so the change log records it accurately
            });
        } catch (error) {
            if (error instanceof WhenChangedSinceReview) {
                result.conflicts.push(update.file);
                continue;
            }
            result.failed++;
            result.errors.push({
                file: update.file,
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    // Best-effort paper trail — a log failure never blocks or reverts the
    // writes it describes; snapshots are the safety net.
    try {
        await appendWhenChanges(app, changeRecords);
    } catch {
        // Swallowed by design (see above).
    }

    return result;
}
