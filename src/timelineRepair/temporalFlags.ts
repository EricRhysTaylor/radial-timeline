/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Repair Wizard - Temporal flags
 *
 * The one place that decides which scenes run backward in time or sit after
 * an unusually long gap. The scaffold, the text-cue pass and every review edit
 * (including undo and Ripple) all call it, so a row's warnings never depend on
 * which of them ran last.
 */

import type { RepairSceneEntry } from './types';

/** A gap this many times the book's median gap counts as large. */
const LARGE_GAP_FACTOR = 5;

/**
 * Set `hasBackwardTime`, `hasLargeGap` and `needsReview` on every entry, in
 * manuscript order, from the date `whenOf` gives each one.
 *
 * A flashback is expected to jump in time, so neither it nor the scene after
 * it is flagged.
 */
export function flagTemporalIssues(
    entries: RepairSceneEntry[],
    whenOf: (entry: RepairSceneEntry) => Date
): void {
    if (entries.length < 2) return;

    const gaps: number[] = [];
    for (let i = 1; i < entries.length; i++) {
        gaps.push(whenOf(entries[i]).getTime() - whenOf(entries[i - 1]).getTime());
    }
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const largeGapThreshold = sortedGaps[Math.floor(sortedGaps.length / 2)] * LARGE_GAP_FACTOR;

    for (let i = 1; i < entries.length; i++) {
        const entry = entries[i];
        const expectsJump = entry.isFlashback || entries[i - 1].isFlashback;
        const gap = gaps[i - 1];

        entry.hasBackwardTime = !expectsJump && gap < 0;
        entry.hasLargeGap = !expectsJump && largeGapThreshold > 0 && gap > largeGapThreshold;
        entry.needsReview = entry.hasBackwardTime;
    }
}
