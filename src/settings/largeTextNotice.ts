/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * 9.3.0 replaced the Large text size with Follow Obsidian and said nothing in
 * the plugin. An author who had Large is told once (Eric, 2026-12-24).
 */

import { listSnapshots, readSnapshot, type SnapshotFiles } from './settingsSnapshots';

/**
 * Whether these saved settings belong to an author who had Large and hasn't
 * been told, or null when there is nothing to settle yet.
 *
 * Settings still saved as Large say so themselves. 9.3.0 already saved others
 * as Follow Obsidian, the same as an author who chose it. Those are told apart
 * only by a settings copy: the newest one from before Follow Obsidian must say
 * Large. With no such copy on this computer nothing is settled: Sync may still
 * bring one, or another computer of the author's may have it.
 */
export async function owesLargeTextNotice(
    saved: { readabilityScale?: unknown; largeTextNoticeSettled?: unknown },
    files: SnapshotFiles
): Promise<boolean | null> {
    if (saved.largeTextNoticeSettled === true) return null;
    if (saved.readabilityScale === 'large') return true;
    if (saved.readabilityScale !== 'follow') return null;
    for (const copy of await listSnapshots(files)) {
        const { readabilityScale } = await readSnapshot(files, copy.path);
        if (readabilityScale !== 'follow') return readabilityScale === 'large';
    }
    return null;
}
