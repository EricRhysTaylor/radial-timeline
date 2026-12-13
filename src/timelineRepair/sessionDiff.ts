/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Date Scaffold - Review session
 * The author's date changes before Apply, with undo, redo and Ripple.
 */

import type {
    RepairSceneEntry,
    SessionDiffModel,
    EditOperation,
    WhenSource
} from './types';
import { getEffectiveWhen, keepsDateOnly, keepsUnreadableWhen } from './types';
import { calendarDayDelta, clockDate, dateClock } from '../utils/date';
import { homeDateToSceneWhen, sceneWhenToHomeDate } from '../utils/sceneClock';
import { utcWallClock, wallClockAsUtc } from '../utils/timeZones';
import { flagTemporalIssues } from './temporalFlags';

const MAX_UNDO_STACK = 50;

/** Start a review of the scaffold's proposal. */
export function createSession(entries: RepairSceneEntry[]): SessionDiffModel {
    return {
        entries,
        undoStack: [],
        redoStack: [],
        rippleEnabled: false
    };
}

/**
 * An entry with a new date in the review, and whether that date is a day with
 * no clock time. `source` changes only when one is given.
 */
function withWhen(entry: RepairSceneEntry, when: Date, dateOnly: boolean, source?: WhenSource): RepairSceneEntry {
    const nextSource = source ?? entry.source;
    return {
        ...entry,
        editedWhen: when,
        editedDateOnly: dateOnly,
        source: nextSource,
        // A When the scaffold cannot read is written only once the author
        // sets a date for that scene; undoing that leaves it as written.
        isChanged: entry.whenUnreadable
            ? nextSource !== 'authored'
            : entry.originalWhen === null || when.getTime() !== entry.originalWhen.getTime()
    };
}

/** Re-read every scene's warnings from the dates now in the session (see temporalFlags.ts). */
function refreshFlags(entries: RepairSceneEntry[]): RepairSceneEntry[] {
    flagTemporalIssues(entries, getEffectiveWhen);
    return entries;
}

// ============================================================================
// Edits
// ============================================================================

/**
 * Set one scene's date. `dateOnly` says the new date is a day with no clock
 * time. With Ripple on, moving the scene to another day moves every later
 * scene by the same number of days.
 */
export function editSceneWhen(
    session: SessionDiffModel,
    sceneIndex: number,
    newWhen: Date,
    dateOnly: boolean
): SessionDiffModel {
    const entry = session.entries[sceneIndex];
    if (!entry) return session;

    const previousWhen = getEffectiveWhen(entry);
    const previousDateOnly = keepsDateOnly(entry);
    if (previousWhen.getTime() === newWhen.getTime() && previousDateOnly === dateOnly) return session;

    const entries = [...session.entries];
    entries[sceneIndex] = withWhen(entry, newWhen, dateOnly, 'manual');

    const operation: EditOperation = {
        sceneIndex,
        previousWhen,
        newWhen,
        previousDateOnly,
        newDateOnly: dateOnly,
        previousSource: entry.source,
        rippled: session.rippleEnabled ? rippleFrom(entries, sceneIndex, previousWhen, newWhen) : []
    };

    return {
        ...session,
        entries: refreshFlags(entries),
        undoStack: [...session.undoStack, operation].slice(-MAX_UNDO_STACK),
        redoStack: []
    };
}

const CALENDAR_DAY_MS = 24 * 60 * 60 * 1000;

function shiftCalendarDays(date: Date, dayDelta: number): Date {
    const shifted = utcWallClock(wallClockAsUtc(dateClock(date)) + dayDelta * CALENDAR_DAY_MS);
    return clockDate(shifted) ?? new Date(date);
}

/** Move a scene by whole days on its own clock so an away scene keeps its hour across Home's DST change. */
export function shiftSceneDays(
    session: SessionDiffModel,
    sceneIndex: number,
    dayDelta: number
): SessionDiffModel {
    const entry = session.entries[sceneIndex];
    if (!entry) return session;

    const readsOn = entry.scene.readsOn;
    const local = shiftCalendarDays(homeDateToSceneWhen(getEffectiveWhen(entry), readsOn), dayDelta);
    const newWhen = sceneWhenToHomeDate(local, readsOn);
    return editSceneWhen(session, sceneIndex, newWhen, keepsDateOnly(entry));
}

/** Set a scene's time of day (morning, afternoon, evening or night) by its hour. */
export function setSceneTimeBucket(
    session: SessionDiffModel,
    sceneIndex: number,
    hour: number
): SessionDiffModel {
    const entry = session.entries[sceneIndex];
    if (!entry) return session;

    // The time of day where the scene is: Morning for a scene in Rome is morning in Rome.
    const readsOn = entry.scene.readsOn;
    const local = new Date(homeDateToSceneWhen(getEffectiveWhen(entry), readsOn));
    local.setHours(hour, 0, 0, 0);
    return editSceneWhen(session, sceneIndex, sceneWhenToHomeDate(local, readsOn), false);
}

// ============================================================================
// Ripple
// ============================================================================

export function toggleRippleMode(session: SessionDiffModel): SessionDiffModel {
    return { ...session, rippleEnabled: !session.rippleEnabled };
}

/**
 * Move every scene after `fromIndex` by the edit's whole-day shift, keeping
 * each scene's own time of day. Whole days, so moving a scene from tomorrow
 * noon to this evening backs the rest up one day, not 16 hours; a change of
 * time within one day moves nothing else.
 *
 * A flashback stays where it is: it belongs to another period of the story.
 * So does a scene whose When cannot be read, until the author sets its date:
 * its text is not a date to move. Every other later scene moves, whoever
 * dated it, because "the story shifted from here" means all of it. A cascaded
 * scene keeps its `source`: the author did not pick its date.
 *
 * Mutates `entries` and returns the cascaded changes for undo.
 */
function rippleFrom(
    entries: RepairSceneEntry[],
    fromIndex: number,
    previousWhen: Date,
    newWhen: Date
): EditOperation['rippled'] {
    const dayDelta = calendarDayDelta(previousWhen, newWhen);
    if (dayDelta === 0) return [];

    const rippled: EditOperation['rippled'] = [];
    for (let i = fromIndex + 1; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.isFlashback || keepsUnreadableWhen(entry)) continue;

        const before = getEffectiveWhen(entry);
        const readsOn = entry.scene.readsOn;
        const after = sceneWhenToHomeDate(shiftCalendarDays(homeDateToSceneWhen(before, readsOn), dayDelta), readsOn);

        rippled.push({ sceneIndex: i, previousWhen: before, newWhen: after });
        // Whole days: a day-only date stays a day.
        entries[i] = withWhen(entry, after, keepsDateOnly(entry));
    }
    return rippled;
}

// ============================================================================
// Undo/Redo
// ============================================================================

/**
 * Undo the last edit and anything Ripple moved with it. The edited scene gets
 * its provenance back with its date: a scene's own date that was nudged and
 * undone is its own again.
 */
export function undo(session: SessionDiffModel): SessionDiffModel {
    const operation = session.undoStack[session.undoStack.length - 1];
    if (!operation) return session;

    const entries = [...session.entries];
    for (const change of operation.rippled) {
        const entry = entries[change.sceneIndex];
        entries[change.sceneIndex] = withWhen(entry, change.previousWhen, keepsDateOnly(entry));
    }
    entries[operation.sceneIndex] = withWhen(entries[operation.sceneIndex], operation.previousWhen, operation.previousDateOnly, operation.previousSource);

    return {
        ...session,
        entries: refreshFlags(entries),
        undoStack: session.undoStack.slice(0, -1),
        redoStack: [...session.redoStack, operation]
    };
}

/** Redo the last undone edit and its Ripple. */
export function redo(session: SessionDiffModel): SessionDiffModel {
    const operation = session.redoStack[session.redoStack.length - 1];
    if (!operation) return session;

    const entries = [...session.entries];
    entries[operation.sceneIndex] = withWhen(entries[operation.sceneIndex], operation.newWhen, operation.newDateOnly, 'manual');
    for (const change of operation.rippled) {
        const entry = entries[change.sceneIndex];
        entries[change.sceneIndex] = withWhen(entry, change.newWhen, keepsDateOnly(entry));
    }

    return {
        ...session,
        entries: refreshFlags(entries),
        undoStack: [...session.undoStack, operation],
        redoStack: session.redoStack.slice(0, -1)
    };
}

export function canUndo(session: SessionDiffModel): boolean {
    return session.undoStack.length > 0;
}

export function canRedo(session: SessionDiffModel): boolean {
    return session.redoStack.length > 0;
}

// ============================================================================
// Counts
// ============================================================================

/** How many scenes Apply would write. */
export function getChangedCount(session: SessionDiffModel): number {
    return session.entries.filter(e => e.isChanged).length;
}

export function getNeedsReviewCount(session: SessionDiffModel): number {
    return session.entries.filter(e => e.needsReview).length;
}
