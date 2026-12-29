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
 *
 * A copy that can't be read is passed over when an older one says Follow
 * Obsidian, as it is then from after the change. Otherwise it may be the very
 * copy that counts, so nothing is settled either.
 */
export async function owesLargeTextNotice(
    saved: { readabilityScale?: unknown; largeTextNoticeSettled?: unknown },
    files: SnapshotFiles
): Promise<boolean | null> {
    if (saved.largeTextNoticeSettled === true) return null;
    if (saved.readabilityScale === 'large') return true;
    if (saved.readabilityScale !== 'follow') return null;
    let unreadable = false;
    for (const copy of await listSnapshots(files)) {
        const settings = await readSnapshot(files, copy.path).catch(() => null);
        if (!settings) unreadable = true;
        else if (settings.readabilityScale === 'follow') unreadable = false;
        else return unreadable ? null : settings.readabilityScale === 'large';
    }
    return null;
}
