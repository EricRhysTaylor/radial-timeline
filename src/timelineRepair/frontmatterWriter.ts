/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Repair Wizard - Frontmatter Writer
 * Updates author-facing dates; provenance is recorded in the change-log sidecar.
 */

import type { App } from 'obsidian';
import type {
    SessionDiffModel,
    FrontmatterUpdate,
    FrontmatterWriteResult
} from './types';
import { getEffectiveWhen } from './types';
import { appendWhenChanges, type WhenChangeRecord } from './whenChangeLog';
import { formatWhenForYaml, formatWhenDate, toRawWhenValue } from '../utils/date';
import { whenTextHasClock } from '../utils/whenFormat';

/** Thrown inside processFrontMatter to leave a note unwritten; never reaches the author. */
class WhenChangedSinceReview extends Error {}

// ============================================================================
// Date Formatting
// ============================================================================

/**
 * Format duration in milliseconds to a human-readable string.
 */
function formatDurationForYaml(durationMs: number): string {
    const minutes = Math.floor(durationMs / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) {
        return `${days}d ${hours % 24}h`;
    }
    if (hours > 0) {
        return `${hours}h ${minutes % 60}m`;
    }
    return `${minutes}m`;
}

// ============================================================================
// Update Preparation
// ============================================================================

/**
 * True when the author wrote a day with no clock time and the change only
 * moves the day. `parseWhenField` reads a day-only When as noon; writing that
 * noon back would put a time in the note the author never chose.
 */
function keepsDateOnly(entry: SessionDiffModel['entries'][number], effectiveWhen: Date): boolean {
    if (!entry.originalWhen || !entry.originalWhenRaw) return false;
    if (whenTextHasClock(entry.originalWhenRaw)) return false;
    return effectiveWhen.getHours() === entry.originalWhen.getHours()
        && effectiveWhen.getMinutes() === entry.originalWhen.getMinutes();
}

/** The When text an update writes: the single form the writer, the change log and a snapshot all use. */
export function formatUpdateWhen(update: FrontmatterUpdate): string {
    return update.dateOnly ? formatWhenDate(update.when) : formatWhenForYaml(update.when);
}

/**
 * Prepare frontmatter updates from session entries.
 * Only includes entries that have actual changes.
 */
export function prepareUpdates(session: SessionDiffModel): FrontmatterUpdate[] {
    const updates: FrontmatterUpdate[] = [];

    for (const entry of session.entries) {
        if (!entry.isChanged) continue;

        const effectiveWhen = getEffectiveWhen(entry);

        const update: FrontmatterUpdate = {
            file: entry.file,
            when: effectiveWhen,
            dateOnly: keepsDateOnly(entry, effectiveWhen),
            // A date a past scaffold wrote is still machine-made after a Ripple
            // shift. Logging it as authored would pin it against the next Ripple.
            whenSource: entry.source === 'authored' && entry.stampedWhenSource
                ? entry.stampedWhenSource
                : entry.source,
            expectedWhenRaw: entry.originalWhenRaw ?? null // SAFE: a scene with no When is expected to still have none
        };

        // Add duration if present
        if (entry.proposedDuration !== undefined) {
            update.duration = entry.proposedDuration;
            update.durationOngoing = entry.durationOngoing;
        }

        updates.push(update);
    }

    return updates;
}

// ============================================================================
// Batch Write
// ============================================================================

export interface WriteOptions {
    /** Tool attribution recorded in the When change log (default 'scaffold') */
    logTool?: WhenChangeRecord['tool'];

    /** Progress callback */
    onProgress?: (current: number, total: number, fileName: string) => void;

    /** Abort signal */
    abortSignal?: AbortSignal;
}

/**
 * Write frontmatter updates to files.
 * Uses Obsidian's processFrontMatter for atomic updates.
 *
 * Only author-facing fields are ever written: `When`, and `Duration` when a
 * duration is proposed. Provenance lives in the When change log sidecar, not
 * in the author's YAML.
 */
export async function writeFrontmatterUpdates(
    app: App,
    updates: FrontmatterUpdate[],
    options: WriteOptions = {}
): Promise<FrontmatterWriteResult> {
    const opts = options;

    const result: FrontmatterWriteResult = {
        success: 0,
        failed: 0,
        errors: [],
        conflicts: []
    };

    const changeRecords: WhenChangeRecord[] = [];
    
    for (let i = 0; i < updates.length; i++) {
        const update = updates[i];
        
        // Check for abort
        if (opts.abortSignal?.aborted) {
            break;
        }
        
        // Progress callback
        opts.onProgress?.(i + 1, updates.length, update.file.basename);
        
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

                // Update When field
                fmObj['When'] = nextWhen;

                // Duration (author-facing field)
                if (update.duration !== undefined) {
                    fmObj['Duration'] = update.durationOngoing
                        ? 'ongoing'
                        : formatDurationForYaml(update.duration);
                }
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
                tool: opts.logTool ?? 'scaffold' // SAFE: the audit modal and Chronologue drag pass their own tool; every other caller is the scaffold path, so the change log records it accurately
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

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Write all changes from a session to files.
 */
export async function writeSessionChanges(
    app: App,
    session: SessionDiffModel,
    options: WriteOptions = {}
): Promise<FrontmatterWriteResult> {
    const updates = prepareUpdates(session);
    return writeFrontmatterUpdates(app, updates, options);
}

/**
 * Get a summary of changes for display.
 */
export function getChangeSummary(session: SessionDiffModel): { totalChanges: number } {
    return { totalChanges: prepareUpdates(session).length };
}
