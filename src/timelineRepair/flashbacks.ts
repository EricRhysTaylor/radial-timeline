/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Flashbacks
 * Finds scenes dated far from the scenes around them in the book: flashbacks
 * and flash-forwards. Timeline Date Scaffold and Timeline Date Audit both use
 * it, so a scene one tool treats as a flashback is one for the other too.
 */

/** A scene this many years from its neighbors, or more, is a flashback. */
const FLASHBACK_YEAR_THRESHOLD = 3;
/** How many dated scenes on each side are compared. */
const FLASHBACK_WINDOW = 5;

/**
 * For each scene in book order: how far its date sits from the dated scenes
 * around it, in milliseconds (negative is earlier), when that makes it a
 * flashback; otherwise null. An undated scene is never one.
 *
 * Each dated scene is compared with the median of up to five dated scenes on
 * each side. A book needs at least two other dated scenes to compare against.
 */
export function findFlashbacks(whens: ReadonlyArray<Date | null>): Array<number | null> {
    return whens.map((when, i) => {
        if (!when) return null;

        const before: number[] = [];
        for (let j = i - 1; j >= 0 && before.length < FLASHBACK_WINDOW; j--) {
            const other = whens[j];
            if (other) before.push(other.getTime());
        }
        const after: number[] = [];
        for (let j = i + 1; j < whens.length && after.length < FLASHBACK_WINDOW; j++) {
            const other = whens[j];
            if (other) after.push(other.getTime());
        }
        const neighbors = [...before, ...after];
        if (neighbors.length < 2) return null;

        const sorted = [...neighbors].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        const yearDiff = when.getFullYear() - new Date(median).getFullYear();
        return Math.abs(yearDiff) >= FLASHBACK_YEAR_THRESHOLD ? when.getTime() - median : null;
    });
}
