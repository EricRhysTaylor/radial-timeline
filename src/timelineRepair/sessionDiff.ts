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
import { getEffectiveWhen } from './types';
import { calendarDayDelta } from '../utils/date';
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

/** An entry with a new date in the review. `source` changes only when one is given. */
function withWhen(entry: RepairSceneEntry, when: Date, source?: WhenSource): RepairSceneEntry {
    return {
        ...entry,
        editedWhen: when,
        ...(source ? { source } : {}),
        isChanged: entry.originalWhen === null || when.getTime() !== entry.originalWhen.getTime()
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
 * Set one scene's date. With Ripple on, moving the scene to another day moves
 * every later scene by the same number of days.
 */
export function editSceneWhen(
    session: SessionDiffModel,
    sceneIndex: number,
    newWhen: Date
): SessionDiffModel {
    const entry = session.entries[sceneIndex];
    if (!entry) return session;

    const previousWhen = getEffectiveWhen(entry);
    if (previousWhen.getTime() === newWhen.getTime()) return session;

    const entries = [...session.entries];
    entries[sceneIndex] = withWhen(entry, newWhen, 'manual');

    const operation: EditOperation = {
        sceneIndex,
        previousWhen,
        newWhen,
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

/** Move a scene by whole days. */
export function shiftSceneDays(
    session: SessionDiffModel,
    sceneIndex: number,
    dayDelta: number
): SessionDiffModel {
    const entry = session.entries[sceneIndex];
    if (!entry) return session;

    const newWhen = new Date(getEffectiveWhen(entry));
    newWhen.setDate(newWhen.getDate() + dayDelta);
    return editSceneWhen(session, sceneIndex, newWhen);
}

/** Set a scene's time of day (morning, afternoon, evening or night) by its hour. */
export function setSceneTimeBucket(
    session: SessionDiffModel,
    sceneIndex: number,
    hour: number
): SessionDiffModel {
    const entry = session.entries[sceneIndex];
    if (!entry) return session;

    const newWhen = new Date(getEffectiveWhen(entry));
    newWhen.setHours(hour, 0, 0, 0);
    return editSceneWhen(session, sceneIndex, newWhen);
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
 * Every other later scene moves, whoever dated it, because "the story shifted
 * from here" means all of it. A cascaded scene keeps its `source`: the author
 * did not pick its date.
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
        if (entry.isFlashback) continue;

        const before = getEffectiveWhen(entry);
        const after = new Date(before);
        after.setDate(after.getDate() + dayDelta);

        rippled.push({ sceneIndex: i, previousWhen: before, newWhen: after });
        entries[i] = withWhen(entry, after);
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
        entries[change.sceneIndex] = withWhen(entries[change.sceneIndex], change.previousWhen);
    }
    entries[operation.sceneIndex] = withWhen(entries[operation.sceneIndex], operation.previousWhen, operation.previousSource);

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
    entries[operation.sceneIndex] = withWhen(entries[operation.sceneIndex], operation.newWhen, 'manual');
    for (const change of operation.rippled) {
        entries[change.sceneIndex] = withWhen(entries[change.sceneIndex], change.newWhen);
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
