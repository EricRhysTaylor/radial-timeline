/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Chronologue Placement — Validator
 *
 * The one guarantee this feature makes: the scene lands in the slot the modal
 * promised. That is only true if the check runs on the STORED form, not the
 * in-memory Date — `formatWhenForYaml` truncates to minutes, so a candidate
 * 45 seconds inside a bound is written exactly ON it, and
 * `sortScenesChronologically` then resolves the tie by manuscript index rather
 * than by the drop position.
 */

import { clockDate, formatWhenClock, formatWhenForYaml, parseWhenField, parseWhenMoment } from '../../utils/date';
import { FLOATING_ZONE, minuteStart, momentToWallClock, type StoryZone } from '../../utils/timeZones';
import { showsHomeClock, type ZoneReading } from '../../utils/sceneClock';
import { t } from '../../i18n';
import type { OverlapWarning, PlacementInterval, PlacementVerdict } from './types';

const MINUTE_MS = 60 * 1000;

/**
 * Minimum interval width. Two minutes guarantees at least one whole minute
 * strictly between the bounds once seconds are truncated.
 */
export const MIN_INTERVAL_MS = 2 * MINUTE_MS;

/**
 * Validate a candidate timestamp against the drop interval.
 *
 * @param candidate - Proposed date, from a generator, the custom field, or (Phase 2) an engine.
 * @param interval - The open interval the drop must land strictly inside.
 * @param draggedDurationMs - Parsed `Duration` of the dragged scene, or null.
 */
export function validatePlacement(
    candidate: Date | number | null,
    interval: PlacementInterval,
    draggedDurationMs: number | null,
    clock?: ZoneReading,
): PlacementVerdict {
    if (candidate === null || !Number.isFinite(typeof candidate === 'number' ? candidate : candidate.getTime())) {
        return {
            kind: 'rejected',
            reason: 'unparsable',
            message: t('ui.validatePlacement.unparsableDate')
        };
    }

    if (interval.upperMs - interval.lowerMs < MIN_INTERVAL_MS) {
        return {
            kind: 'rejected',
            reason: 'no_room',
            message: t('ui.validatePlacement.noRoom')
        };
    }

    // Round-trip through the stored form. This is the whole point of the check.
    const zone = clock?.zone ?? FLOATING_ZONE;
    const shownZone = showsHomeClock(clock) ? clock!.home : zone;
    const wall = typeof candidate === 'number' ? momentToWallClock(storedMinute(candidate, zone, shownZone), zone) : null;
    const storedWhen = candidate instanceof Date ? formatWhenForYaml(candidate) : formatWhenClock(wall!, 'minute');
    const moment = wall ? parseWhenMoment(storedWhen, zone) : null;
    const readBack = moment === null ? parseWhenField(storedWhen) : clockDate(momentToWallClock(moment, shownZone));
    if (!readBack || (typeof candidate === 'number' && (moment === null || !keepsMinute(candidate, moment, shownZone)))) {
        return {
            kind: 'rejected',
            reason: 'unparsable',
            message: t('ui.validatePlacement.cannotStore')
        };
    }

    const storedMs = moment ?? readBack.getTime();
    if (storedMs <= interval.lowerMs || storedMs >= interval.upperMs) {
        return {
            kind: 'rejected',
            reason: 'outside_bounds',
            message: describeOutOfBounds(storedMs, interval)
        };
    }

    return {
        kind: 'ok',
        storedWhen,
        when: readBack,
        ...(moment !== null ? { moment } : {}),
        overlapWarning: detectOverlap(storedMs, interval, draggedDurationMs)
    };
}

/**
 * The moment a When stores for a moment picked in the window.
 *
 * The window shows whole minutes on one clock (`shownZone`: the book's home
 * clock, or the scene's own in a book with no home). A When holds whole minutes
 * on the scene's own clock (`zone`). The stored minute is the scene's whole
 * minute inside the minute the window shows, so the window reads the minute the
 * author picked. Clocks whole minutes apart turn together, and this is the
 * picked minute with its seconds dropped. Clocks odd seconds apart (New York
 * and London before 1883) do not: dropping the seconds on the scene's clock
 * lands in the shown clock's minute before.
 */
function storedMinute(candidate: number, zone: StoryZone, shownZone: StoryZone): number {
    const shown = minuteStart(candidate, shownZone);
    const own = minuteStart(shown, zone);
    return own === shown ? shown : own + MINUTE_MS;
}

/**
 * True when the stored moment reads as the minute the author picked. A repeated
 * wall time parses to its first occurrence, so the second one is another moment.
 * And a clock can be set back inside the odd seconds between two clocks: at 12:03:58
 * on 1883-11-18 New York's went back to 12:00, so a London When can't hold 12:03 there.
 */
function keepsMinute(candidate: number, moment: number, shownZone: StoryZone): boolean {
    const minute = (at: number): string => formatWhenClock(momentToWallClock(at, shownZone), 'minute');
    return Math.abs(moment - candidate) < MINUTE_MS && minute(moment) === minute(candidate);
}

function describeOutOfBounds(storedMs: number, interval: PlacementInterval): string {
    const atLower = storedMs === interval.lowerMs;
    const atUpper = storedMs === interval.upperMs;
    if (atLower || atUpper) {
        const twin = atLower ? interval.lowerNeighbor : interval.upperNeighbor;
        if (!twin) return t('ui.validatePlacement.matchesNeighbourExactly'); // SAFE: an open bound has no scene to name
        return t('ui.validatePlacement.matchesSceneExactly', { title: twin.title });
    }
    return t('ui.validatePlacement.outsideBounds');
}

/**
 * Duration collisions. Reported, never blocking — an author intercutting two
 * scenes is doing this on purpose.
 */
function detectOverlap(
    storedMs: number,
    interval: PlacementInterval,
    draggedDurationMs: number | null
): OverlapWarning | null {
    const previous = interval.lowerNeighbor;
    if (previous && previous.durationMs !== null && previous.durationMs > 0) {
        const previousEnd = interval.lowerMs + previous.durationMs;
        if (previousEnd > storedMs) {
            return {
                kind: 'previous_runs_past',
                neighborTitle: previous.title,
                overlapMs: previousEnd - storedMs
            };
        }
    }

    const next = interval.upperNeighbor;
    if (next && draggedDurationMs !== null && draggedDurationMs > 0) {
        const draggedEnd = storedMs + draggedDurationMs;
        const nextStart = interval.upperMs;
        if (draggedEnd > nextStart) {
            return {
                kind: 'dragged_runs_past',
                neighborTitle: next.title,
                overlapMs: draggedEnd - nextStart
            };
        }
    }

    return null;
}
