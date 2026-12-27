/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Chronologue Placement — Undated Followers
 *
 * An undated scene has no time of its own, so Chronologue shows it beside a
 * dated scene chosen by manuscript order (`buildChronologicalPlacements`). Drag
 * that dated scene and every scene placed beside it moves too, although only
 * one When is written. The modal names them, and offers to date them where
 * they stand so the dragged scene moves alone.
 */

import type { TimelineItem } from '../../types';
import { formatWhenClock, parseWhenMoment, toRawWhenValue } from '../../utils/date';
import { FLOATING_ZONE, momentToWallClock, type StoryZone } from '../../utils/timeZones';
import { showsHomeClock } from '../../utils/sceneClock';
import { buildChronologicalPlacements, sceneKey } from '../../utils/sceneHelpers';

/** Anchoring follows manuscript order, never the date itself — any valid date marks the scene dated. */
const ANY_DATE = new Date(0);

export interface UndatedFollower {
    scene: TimelineItem;
    /**
     * The scene has a When that Chronologue can't place in time (`isUnplacedScene`).
     * That When stays as the author wrote it, so the scene is never pinned.
     */
    unplaced: boolean;
    /**
     * For an unplaced scene: it still moves when the undated followers are pinned.
     * Pinning one can make it the scene an unplaced one is shown beside. False for the rest.
     */
    movesWhenKept: boolean;
    /**
     * The When that pins the scene where the author sees it now: the time it is
     * shown at, as it will be stored. Null when that time cannot be stored
     * exactly, or the scene is unplaced, which rules out keeping it in place.
     */
    keepWhen: { storedWhen: string; shownWhen: string } | null;
}

/**
 * Undated scenes that will move with the dragged scene once its When is written.
 *
 * Membership is judged on the arrangement the write produces, not the current
 * one: a scene dragged while undated becomes dated, and that alone can make it
 * the scene its undated manuscript neighbours are shown beside. The keep date
 * is read from the current arrangement — where each scene stands today.
 *
 * @param sequence - Chronologue order, from `buildChronologueSceneSequence`.
 * @param draggedPath - Vault path of the scene being placed.
 */
export function findUndatedFollowers(sequence: TimelineItem[], draggedPath: string): UndatedFollower[] {
    if (!sequence.some(scene => scene.path === draggedPath)) return [];

    const afterWrite = sequence.map(scene => (scene.path === draggedPath ? { ...scene, when: ANY_DATE } : scene));
    const placementsAfter = buildChronologicalPlacements(afterWrite);
    const placementsNow = buildChronologicalPlacements(sequence);

    // A dated scene is its own anchor, so anything else anchored to the
    // dragged scene is necessarily undated.
    const followers = sequence.filter(scene => scene.path !== draggedPath
        && placementsAfter.get(sceneKey(scene))?.anchor?.path === draggedPath);

    // With the undated followers pinned, an unplaced scene after one of them is shown beside it instead.
    const pinned = new Set(followers.filter(scene => !isUnplacedScene(scene)).map(scene => scene.path));
    const placementsKept = buildChronologicalPlacements(afterWrite.map(scene => (pinned.has(scene.path) ? { ...scene, when: ANY_DATE } : scene)));

    return followers.map(scene => {
        // Pinning a scene whose When can't be placed would write an Earth time over the When the author wrote.
        const unplaced = isUnplacedScene(scene);
        return {
            scene,
            unplaced,
            movesWhenKept: unplaced && placementsKept.get(sceneKey(scene))?.anchor?.path === draggedPath,
            keepWhen: unplaced ? null : storableTime(
                placementsNow.get(sceneKey(scene))?.time,
                scene.readsOn?.zone ?? FLOATING_ZONE,
                (showsHomeClock(scene.readsOn) ? scene.readsOn?.home : scene.readsOn?.zone) ?? FLOATING_ZONE,
            )
        };
    });
}

/**
 * Chronologue needs both a readable clock and an empty or readable When before placing a scene.
 */
export function isUnplacedScene(scene: Pick<TimelineItem, 'when' | 'timeZoneProblem' | 'rawFrontmatter'>): boolean {
    return !!scene.timeZoneProblem || (!(scene.when instanceof Date) && hasWrittenWhen(scene.rawFrontmatter?.When));
}

/** Anything the author put in When, a list or a mapping included; an empty When is none. */
function hasWrittenWhen(value: unknown): boolean {
    if (value === undefined || value === null) return false;
    if (typeof value === 'string') return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object' && !(value instanceof Date)) return Object.keys(value).length > 0;
    return toRawWhenValue(value) !== null;
}

/**
 * The stored form of a placement time, if it reads back as the same instant.
 * When is written at minute precision, so a time carrying seconds would be
 * pinned a little earlier than where the scene stands — and could reorder
 * against a scene inside that minute.
 */
function storableTime(time: number | undefined, zone: StoryZone, shownZone: StoryZone): UndatedFollower['keepWhen'] {
    if (time === undefined || !Number.isFinite(time)) return null;
    const storedWhen = formatWhenClock(momentToWallClock(time, zone), 'minute');
    if (parseWhenMoment(storedWhen, zone) !== time) return null;
    return { storedWhen, shownWhen: formatWhenClock(momentToWallClock(time, shownZone), 'minute') };
}
