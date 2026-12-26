/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Date Scaffold - Pattern fill
 * Proposes a date for each undated scene, spaced by a pattern, in manuscript
 * order. A scene that has a date keeps it.
 */

import type { TFile } from 'obsidian';
import type { TimelineItem } from '../types';
import { findFlashbacks } from './flashbacks';
import { flagTemporalIssues } from './temporalFlags';
import { clockDate, dateClock } from '../utils/date';
import { utcWallClock, wallClockAsUtc, type WallClock } from '../utils/timeZones';
import { whenTextHasClock } from '../utils/whenFormat';
import {
    type PatternPresetId,
    type RepairSceneEntry,
    type TimeBucket,
    TIME_BUCKET_HOURS,
    SCAFFOLD_PATTERNS,
    formatFlashbackDelta
} from './types';

// ============================================================================
// Pattern Generators
// ============================================================================

const CALENDAR_DAY_MS = 24 * 60 * 60 * 1000;

/** Advance a wall clock by whole calendar days in UTC so host DST gaps cannot shift the hour. */
function stepCalendarDays(wall: WallClock, days: number): WallClock {
    return utcWallClock(wallClockAsUtc(wall) + days * CALENDAR_DAY_MS);
}

/**
 * The wall clock after `currentWall` in a pattern, and the beat it lands on.
 */
function getNextPatternWall(
    currentWall: WallClock,
    beatIndex: number,
    presetId: PatternPresetId
): { wall: WallClock; beatIndex: number } {
    const pattern = SCAFFOLD_PATTERNS[presetId];

    if (pattern.type === 'interval') {
        return { wall: stepCalendarDays(currentWall, presetId === 'weekly' ? 7 : 1), beatIndex: 0 };
    }

    // Cycle pattern
    const nextBeat = (beatIndex + 1) % pattern.sequence.length;
    const bucket = pattern.sequence[nextBeat];
    const base = nextBeat === 0 ? stepCalendarDays(currentWall, 1) : currentWall;
    return {
        wall: { ...base, hour: TIME_BUCKET_HOURS[bucket], minute: 0, second: 0 },
        beatIndex: nextBeat
    };
}

/**
 * Which beat of a cycle pattern a date falls on, from its hour. A date whose
 * time of day is not in the cycle counts as the first beat.
 */
function getInitialBeatIndex(anchorDate: Date, presetId: PatternPresetId): number {
    const pattern = SCAFFOLD_PATTERNS[presetId];
    if (pattern.type === 'interval') return 0;

    const index = pattern.sequence.indexOf(detectTimeBucket(anchorDate));
    return index >= 0 ? index : 0;
}

// ============================================================================
// Main Pattern Sync Function
// ============================================================================

export interface PatternSyncOptions {
    /** Where the pattern starts when no scene in the book has a date. Unused once any scene has one. */
    anchorWhen: Date;

    /** The pattern preset to use */
    patternPreset: PatternPresetId;
}

export interface PatternSyncInput {
    scene: TimelineItem;
    file: TFile;
    manuscriptIndex: number;
}

/**
 * Propose a date for every scene, in manuscript order.
 *
 * A scene that has a readable When keeps it. So does a scene whose When
 * cannot be read as a date: the author wrote it. Undated scenes are filled by
 * walking the pattern forward from the dated scene before them, passing over
 * flashbacks. Scenes before the first dated scene step back one day each from
 * it. A book with no dated scene starts at `anchorWhen`.
 *
 * No text is read and the result is the same for the same input.
 */
export function runPatternSync(
    scenes: PatternSyncInput[],
    options: PatternSyncOptions
): RepairSceneEntry[] {
    const { anchorWhen, patternPreset } = options;

    if (scenes.length === 0) {
        return [];
    }

    // Pass 1: read each scene's own When.
    type ParsedScene = PatternSyncInput & {
        originalWhen: Date | null;
        originalWhenRaw?: string;
        /** The author wrote this scene's date as a day with no clock time. */
        dateOnly: boolean;
        /** The scene has a When that is not a date the scaffold can read. */
        unreadable: boolean;
    };
    const parsed: ParsedScene[] = scenes.map(s => {
        const result: ParsedScene = { ...s, originalWhen: null, dateOnly: false, unreadable: false };
        const when = s.scene.when;
        // `date` carries the When exactly as the author wrote it.
        const raw = typeof s.scene.date === 'string' ? s.scene.date.trim() : '';
        if (raw) result.originalWhenRaw = raw;
        if (when instanceof Date && !isNaN(when.getTime())) {
            result.originalWhen = when;
            result.dateOnly = raw !== '' && !whenTextHasClock(raw);
        } else if (raw || s.scene.timeZoneProblem) {
            // A scene on a clock that can't be read (a Time zone that names no
            // zone, or another world) is never given a date: there is no clock to write it on.
            result.unreadable = true;
        }
        return result;
    });
    /** A scene the pattern gives no date: it has its own, or a When the author wrote that cannot be read. */
    const keepsOwnWhen = (p: ParsedScene): boolean => p.originalWhen !== null || p.unreadable;

    type Proposal = { when: Date; dateOnly: boolean; source: 'pattern' | 'authored' };
    const proposed: Proposal[] = new Array<Proposal>(scenes.length);
    // A pattern that counts whole days from a day gives days. One that names
    // times of day gives each scene a time.
    const countsWholeDays = SCAFFOLD_PATTERNS[patternPreset].type === 'interval';

    // A flashback belongs to another period of the story. New dates continue
    // the main story, so they are counted from the dated scenes that are not
    // flashbacks. When every dated scene reads as a flashback there is no main
    // story to tell apart, and each dated scene is a start.
    const flashbackDeltas = findFlashbacks(parsed.map(p => p.originalWhen));
    const datedIndices = parsed.flatMap((p, i) => (p.originalWhen ? [i] : []));
    const mainStory = datedIndices.filter(i => flashbackDeltas[i] === null);
    const starts = mainStory.length > 0 ? mainStory : datedIndices;

    /**
     * Fill the undated scenes from `from` to `to - 1` by walking the pattern
     * forward from `start`. A dated scene in between keeps its date and does
     * not take a step of the pattern.
     */
    const walkForward = (start: Date, startDateOnly: boolean, from: number, to: number): void => {
        let beatIndex = getInitialBeatIndex(start, patternPreset);
        let currentWall = dateClock(start);
        for (let i = from; i < to; i++) {
            if (keepsOwnWhen(parsed[i])) continue;
            const next = getNextPatternWall(currentWall, beatIndex, patternPreset);
            const nextDate = clockDate(next.wall) ?? new Date(start);
            proposed[i] = { when: nextDate, dateOnly: startDateOnly && countsWholeDays, source: 'pattern' };
            beatIndex = next.beatIndex;
            currentWall = next.wall;
        }
    };

    for (const idx of datedIndices) {
        proposed[idx] = { when: new Date(parsed[idx].originalWhen as Date), dateOnly: parsed[idx].dateOnly, source: 'authored' };
    }

    if (starts.length === 0) {
        // No scene has a date: the first undated scene takes the anchor.
        const firstUndated = parsed.findIndex(p => !keepsOwnWhen(p));
        if (firstUndated >= 0) {
            proposed[firstUndated] = { when: new Date(anchorWhen), dateOnly: false, source: 'pattern' };
            walkForward(anchorWhen, false, firstUndated + 1, scenes.length);
        }
    } else {
        // Undated scenes before the first start: one day earlier each.
        const first = parsed[starts[0]];
        const firstWall = dateClock(first.originalWhen as Date);
        let daysBack = 0;
        for (let i = starts[0] - 1; i >= 0; i--) {
            if (keepsOwnWhen(parsed[i])) continue;
            daysBack += 1;
            const d = clockDate(stepCalendarDays(firstWall, -daysBack)) ?? new Date(first.originalWhen as Date);
            proposed[i] = { when: d, dateOnly: first.dateOnly, source: 'pattern' };
        }

        // Undated scenes after each start, up to the next start.
        for (let a = 0; a < starts.length; a++) {
            const start = parsed[starts[a]];
            const end = a + 1 < starts.length ? starts[a + 1] : scenes.length;
            walkForward(start.originalWhen as Date, start.dateOnly, starts[a] + 1, end);
        }
    }

    // A scene whose When cannot be read keeps it. Its row starts from the
    // date of the scene before it (or after it, at the start of the book),
    // in case the author sets one. Nothing is written for it on its own.
    const nearestProposal = (i: number): Proposal | undefined => {
        for (let j = i - 1; j >= 0; j--) if (proposed[j]) return proposed[j];
        for (let j = i + 1; j < proposed.length; j++) if (proposed[j]) return proposed[j];
        return undefined;
    };
    parsed.forEach((p, i) => {
        if (!p.unreadable) return;
        const near = nearestProposal(i);
        proposed[i] = {
            when: new Date(near ? near.when : anchorWhen),
            dateOnly: near ? near.dateOnly : false,
            source: 'authored'
        };
    });

    // Pass 2: build entries.
    const entries: RepairSceneEntry[] = parsed.map((p, i) => {
        const slot = proposed[i];
        const flashbackDelta = flashbackDeltas[i];
        return {
            scene: p.scene,
            file: p.file,
            manuscriptIndex: p.manuscriptIndex,

            originalWhen: p.originalWhen,
            originalWhenRaw: p.originalWhenRaw,
            whenUnreadable: p.unreadable,
            proposedWhen: slot.when,
            proposedDateOnly: slot.dateOnly,
            editedWhen: null,

            source: slot.source,

            needsReview: false,
            hasBackwardTime: false,
            hasLargeGap: false,
            // A flashback is expected to jump in time: it is not flagged as
            // running backward, and Ripple leaves it where it is.
            isFlashback: flashbackDelta !== null,
            ...(flashbackDelta !== null ? { flashbackLabel: formatFlashbackDelta(flashbackDelta) } : {}),
            // A dated scene keeps its date; an undated one gets the pattern's.
            isChanged: slot.source === 'pattern'
        };
    });

    flagTemporalIssues(entries, entry => entry.proposedWhen);

    return entries;
}

/**
 * Detect which time bucket a date falls into.
 */
export function detectTimeBucket(date: Date): TimeBucket {
    const hour = date.getHours();
    if (hour < 11) return 'morning';
    if (hour < 17) return 'afternoon';
    if (hour < 21) return 'evening';
    return 'night';
}
