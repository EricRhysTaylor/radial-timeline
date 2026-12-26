/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Date Scaffold - Core Types
 */

import type { TFile } from 'obsidian';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { getFormattingLocale, t, tCount } from '../i18n';
import type { WallClock } from '../utils/timeZones';
import { whenTextHasClock } from '../utils/whenFormat';

// ============================================================================
// Pattern Presets
// ============================================================================

export type PatternPresetId = 'daily' | 'beats2' | 'beats3' | 'beats4' | 'weekly';

export interface IntervalPattern {
    type: 'interval';
    id: PatternPresetId;
    label: string;
    description: string;
}

export interface CyclePattern {
    type: 'cycle';
    id: PatternPresetId;
    label: string;
    description: string;
    sequence: TimeBucket[];
}

export type ScaffoldPattern = IntervalPattern | CyclePattern;

/**
 * A cycle preset is labelled by how many scenes it gives a day ("2 a day") and
 * described by its times of day ("Morning → Evening"). Not "beats": that word
 * means story beats everywhere else in Radial Timeline.
 */
function cyclePattern(id: PatternPresetId, sequence: TimeBucket[]): CyclePattern {
    return {
        type: 'cycle',
        id,
        get label() { return t('ui.types.patternPerDayLabel', { count: sequence.length }); },
        get description() { return sequence.map(bucket => TIME_BUCKET_LABELS[bucket]).join(' \u2192 '); },
        sequence
    };
}

export const SCAFFOLD_PATTERNS: Record<PatternPresetId, ScaffoldPattern> = {
    daily: {
        type: 'interval',
        id: 'daily',
        get label() { return t('ui.types.patternDailyLabel'); },
        get description() { return t('ui.types.patternDailyDesc'); }
    },
    beats2: cyclePattern('beats2', ['morning', 'evening']),
    beats3: cyclePattern('beats3', ['morning', 'afternoon', 'evening']),
    beats4: cyclePattern('beats4', ['morning', 'afternoon', 'evening', 'night']),
    weekly: {
        type: 'interval',
        id: 'weekly',
        get label() { return t('ui.types.patternWeeklyLabel'); },
        get description() { return t('ui.types.patternWeeklyDesc'); }
    }
};

// ============================================================================
// Time Buckets
// ============================================================================

/**
 * Canonical time buckets for quick time assignment.
 * These are the "Morning / Afternoon / Evening / Night" shortcuts.
 */
export type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'night';

export const TIME_BUCKET_HOURS: Record<TimeBucket, number> = {
    morning: 8,      // 08:00
    afternoon: 13,   // 13:00
    evening: 19,     // 19:00
    night: 23        // 23:00
};

export const TIME_BUCKET_LABELS: Record<TimeBucket, string> = {
    get morning() { return t('ui.types.bucketMorning'); },
    get afternoon() { return t('ui.types.bucketAfternoon'); },
    get evening() { return t('ui.types.bucketEvening'); },
    get night() { return t('ui.types.bucketNight'); }
};

/**
 * Human-readable elapsed time for a flashback / flash-forward row, expressed
 * relative to the surrounding "current" timeline. Negative deltaMs is a jump
 * backward in time ("earlier"); positive is forward ("later").
 *
 * Picks the largest unit that gives a meaningful integer:
 *   ≥ 1 year   → "N years earlier/later"
 *   ≥ 1 month  → "N months earlier/later"
 *   otherwise  → "N days earlier/later"
 */
export function formatFlashbackDelta(deltaMs: number): string {
    const absDays = Math.abs(deltaMs) / (1000 * 60 * 60 * 24);
    const years = absDays / 365.25;
    const months = absDays / 30.44;
    const span = years >= 1
        ? tCount('year', Math.round(years))
        : months >= 1
            ? tCount('month', Math.round(months))
            : tCount('day', Math.max(1, Math.round(absDays)));
    return deltaMs < 0
        ? t('ui.types.flashbackEarlier', { span })
        : t('ui.types.flashbackLater', { span });
}

/**
 * Pretty label for a date — combines the weekday name with the time-of-day
 * bucket so rows read naturally ("Saturday Evening", "Sunday Morning").
 * Overrides the bucket label when the time hits exactly noon (12:00) or
 * midnight (00:00).
 */
export function describeWhenLabel(date: Date, bucket: TimeBucket): string {
    const h = date.getHours();
    const m = date.getMinutes();
    const weekday = new Intl.DateTimeFormat(getFormattingLocale(), { weekday: 'long' }).format(date);

    let timeOfDay: string;
    if (m === 0 && h === 12) {
        timeOfDay = t('ui.types.noon');
    } else if (m === 0 && h === 0) {
        timeOfDay = t('ui.types.midnight');
    } else {
        timeOfDay = TIME_BUCKET_LABELS[bucket];
    }

    return t('ui.types.whenLabel', { weekday, timeOfDay });
}

/** The weekday alone, for a date with no clock time ("Saturday"). */
export function describeWeekday(date: Date): string {
    return new Intl.DateTimeFormat(getFormattingLocale(), { weekday: 'long' }).format(date);
}

// ============================================================================
// Provenance Metadata
// ============================================================================

/**
 * Where a When came from, recorded in the When change log. In the Scaffold:
 * `authored` is a date the scene already had, `pattern` one the scaffold
 * proposes for an undated scene, `manual` one the author set in the review.
 * The Audit records `keyword` (a date found in the text) and `ai`.
 */
export type WhenSource = 'pattern' | 'keyword' | 'ai' | 'manual' | 'authored';

/**
 * Confidence level in the inferred When value.
 */
export type WhenConfidence = 'high' | 'med' | 'low';

// ============================================================================
// Repair Scene Entry
// ============================================================================

/**
 * One scene in the Scaffold: the date it has, the date proposed for it, and
 * any date the author set in the review.
 */
export interface RepairSceneEntry {
    // Identity
    scene: TimelineItem;
    file: TFile;
    manuscriptIndex: number;

    // Original state (before repair)
    originalWhen: Date | null;
    /**
     * The scene's When as the author wrote it, read when the review opened.
     * Absent when the scene had none. Says whether the author named a clock
     * time, and lets Apply check the note still holds this value.
     */
    originalWhenRaw?: string;
    /**
     * True when the scene has a When the scaffold cannot read as a date
     * ("Spring 1811", "Day 3"). That text is the author's: Apply leaves it
     * alone unless the author sets a date for the scene in the review.
     */
    whenUnreadable: boolean;

    // Proposed state: the scene's own date, or the pattern's date for an undated scene.
    // For a scene whose When cannot be read, the date of the scene before it,
    // so the row's controls start somewhere near; it is never written on its own.
    proposedWhen: Date;
    /**
     * True when the proposed date is a day with no clock time: the author
     * wrote the scene's date that way, or the pattern counted whole days from
     * a scene dated that way. `proposedWhen` then holds noon only because a
     * Date needs a time; it is never shown or written.
     */
    proposedDateOnly: boolean;

    // Edited state (the author's changes in the review, and Ripple shifts)
    editedWhen: Date | null;
    /**
     * Set by an edit that says whether its date is a day with no clock time
     * (a day-only date picked from the scene's history, or a time of day
     * picked on the row). Absent: `keepsDateOnly` reads it from the proposal.
     */
    editedDateOnly?: boolean;

    source: WhenSource;

    // Flags
    needsReview: boolean;
    hasBackwardTime: boolean;    // When < previous scene's When
    hasLargeGap: boolean;        // Unusually large time gap from previous
    isFlashback: boolean;        // originalWhen is far from surrounding authored dates
    /** Human-readable delta for a flashback row, e.g. "5 years earlier". */
    flashbackLabel?: string;
    isChanged: boolean;          // the date Apply would write differs from originalWhen
}

/**
 * Get the effective When date for a scene entry.
 * Priority: editedWhen > proposedWhen
 */
export function getEffectiveWhen(entry: RepairSceneEntry): Date {
    return entry.editedWhen ?? entry.proposedWhen;
}

/** True for a scene whose unreadable When the author has not replaced in the review. */
export function keepsUnreadableWhen(entry: RepairSceneEntry): boolean {
    return entry.whenUnreadable && entry.source === 'authored';
}

/** True when the author wrote this scene's When as a day with no clock time. */
export function wasWrittenDateOnly(entry: RepairSceneEntry): boolean {
    return entry.originalWhen !== null
        && typeof entry.originalWhenRaw === 'string'
        && !whenTextHasClock(entry.originalWhenRaw);
}

/**
 * True when the scene's date is still a day with no clock time: it was
 * proposed that way, and nothing in the review has given it a time.
 * `parseWhenField` reads a day-only When as noon. Showing or writing that
 * noon would put a time on the scene that the author never chose.
 */
export function keepsDateOnly(entry: RepairSceneEntry): boolean {
    if (entry.editedWhen && entry.editedDateOnly !== undefined) return entry.editedDateOnly;
    if (!entry.proposedDateOnly) return false;
    const effectiveWhen = getEffectiveWhen(entry);
    return effectiveWhen.getHours() === entry.proposedWhen.getHours()
        && effectiveWhen.getMinutes() === entry.proposedWhen.getMinutes();
}

// ============================================================================
// Session Diff Model
// ============================================================================

/**
 * One edit in the undo stack: the scene the author moved, and the later
 * scenes Ripple moved with it.
 */
export interface EditOperation {
    sceneIndex: number;
    previousWhen: Date;
    newWhen: Date;
    /** Whether the edited scene's date was a day with no clock time, before and after. */
    previousDateOnly: boolean;
    newDateOnly: boolean;
    /** Provenance the edited scene had before the edit; undo puts it back. */
    previousSource: WhenSource;
    /** Later scenes moved by Ripple. Empty when Ripple was off or the day did not change. */
    rippled: Array<{
        sceneIndex: number;
        previousWhen: Date;
        newWhen: Date;
    }>;
}

/**
 * Session-local diff model for tracking changes before commit.
 */
export interface SessionDiffModel {
    entries: RepairSceneEntry[];
    undoStack: EditOperation[];
    redoStack: EditOperation[];
    
    /** When on, moving a scene to another day moves every later scene by the same number of days. */
    rippleEnabled: boolean;
    /** Planetary time's worlds: a scene on Mars moves by sols. */
    worlds?: readonly PlanetaryProfile[];
}

// ============================================================================
// Frontmatter Update Types
// ============================================================================

/**
 * A pending frontmatter update to be written.
 */
export interface FrontmatterUpdate {
    file: TFile;
    when: Date | WallClock;
    /** Preserve an authored partial When (`2026-03`, `1184 BCE`) when Save did not add day or time precision. */
    whenRaw?: string;
    /** Retain an explicitly supplied second field. */
    includeSeconds?: boolean;
    /** Preserve day-only evidence instead of writing the parser's default clock time. */
    dateOnly?: boolean;
    /** Provenance for the When change log — never written to frontmatter. */
    whenSource: WhenSource;
    /**
     * The When the author was shown when they approved this change (null: the
     * scene had none). The writer leaves the note alone if it now holds
     * anything else. Omitted by a caller that writes the moment the author acts.
     */
    expectedWhenRaw?: string | null;
    /** The Time zone and Place values used to calculate the proposed When. */
    expectedClock?: { timeZone: unknown; place: unknown };
    /**
     * The scene's Time zone to write with its When (the Scene time popover's
     * Save): a standard zone name, or '' to leave the property empty. Omitted, the
     * Time zone is not touched. Written right after When when the scene has none.
     */
    timeZone?: string;
}

/**
 * Result of batch frontmatter updates.
 */
export interface FrontmatterWriteResult {
    success: number;
    failed: number;
    errors: Array<{ file: TFile; error: string }>;
    /** Notes left alone because their When changed after the author reviewed it. */
    conflicts: TFile[];
}
