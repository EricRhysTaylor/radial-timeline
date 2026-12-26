/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Date Scaffold - Temporal flags
 *
 * The one place that decides which scenes run backward in time or sit after
 * an unusually long gap. The scaffold and every review edit (including undo
 * and Ripple) call it, so a row's warnings never depend on which ran last.
 */

import { calendarDayDelta } from '../utils/date';
import { keepsDateOnly, keepsUnreadableWhen, type RepairSceneEntry } from './types';

/** A gap this many times the book's median gap counts as large. */
const LARGE_GAP_FACTOR = 5;

/**
 * Set `hasBackwardTime`, `hasLargeGap` and `needsReview` on every entry, in
 * manuscript order, from the date `whenOf` gives each one.
 *
 * A flashback is expected to jump in time, so neither it nor the scene after
 * it is flagged.
 *
 * Two scenes are compared by clock time only when both dates name one. A date
 * with no time is a day, and a scene on the same day is not before it. The
 * Timeline Date Audit reads book order the same way.
 */
export function flagTemporalIssues(
    allEntries: RepairSceneEntry[],
    whenOf: (entry: RepairSceneEntry) => Date
): void {
    // A When the scaffold cannot read has no date to compare, until the
    // author sets one in the review.
    const entries: RepairSceneEntry[] = [];
    for (const entry of allEntries) {
        if (keepsUnreadableWhen(entry)) {
            entry.hasBackwardTime = false;
            entry.hasLargeGap = false;
            entry.needsReview = false;
        } else {
            entries.push(entry);
        }
    }
    if (entries.length < 2) return;

    const gaps: number[] = [];
    for (let i = 1; i < entries.length; i++) {
        gaps.push(whenOf(entries[i]).getTime() - whenOf(entries[i - 1]).getTime());
    }
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const largeGapThreshold = sortedGaps[Math.floor(sortedGaps.length / 2)] * LARGE_GAP_FACTOR;

    for (let i = 1; i < entries.length; i++) {
        const entry = entries[i];
        const previous = entries[i - 1];
        const expectsJump = entry.isFlashback || previous.isFlashback;
        const gap = gaps[i - 1];
        const runsBackward = keepsDateOnly(entry) || keepsDateOnly(previous)
            ? calendarDayDelta(whenOf(previous), whenOf(entry)) < 0
            : gap < 0;

        entry.hasBackwardTime = !expectsJump && runsBackward;
        entry.hasLargeGap = !expectsJump && largeGapThreshold > 0 && gap > largeGapThreshold;
        entry.needsReview = entry.hasBackwardTime;
    }
}
