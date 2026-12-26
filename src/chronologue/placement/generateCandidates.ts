/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Chronologue Placement — Deterministic Candidates
 *
 * Free, offline, instant. Every candidate goes through the validator before it
 * reaches the modal, so a generator producing nothing (a forty-minute interval
 * has no room for "the next morning") is the normal case, not an error.
 */

import { validatePlacement } from './validatePlacement';
import type { PlacementCandidate, PlacementInterval } from './types';
import { t } from '../../i18n';
import { placementDateFromShown, shownPlacementDate, showsHomeClock, type ZoneReading } from '../../utils/sceneClock';

import { dateClock } from '../../utils/date';
import { FLOATING_ZONE, momentToWallClock, utcWallClock, wallClockAsUtc, wallClockToMoment } from '../../utils/timeZones';
import { worldClockAt, worldClockMoment, type WorldClock } from '../../utils/worldClock';
import type { PlanetaryProfile } from '../../types';

/** The world calendar a dragged scene's When is written on. */
export interface WorldTime {
    world: WorldClock;
    profile: PlanetaryProfile;
}

/**
 * Build the candidate list for a drop interval.
 *
 * @param interval - The open interval the drop must land strictly inside.
 * @param currentWhen - The dragged scene's existing When, or null when it has none.
 * @param draggedDurationMs - The dragged scene's parsed `Duration`, or null.
 * @param sceneClock - The dragged scene's clock. In a book with no home, "same time" is kept on it.
 * @param worldTime - The world calendar the scene's When is written on: "same time" is that world's time of day.
 */
export function generateCandidates(
    interval: PlacementInterval,
    currentWhen: Date | null,
    draggedDurationMs: number | null,
    sceneClock?: ZoneReading,
    currentMoment?: number,
    worldTime?: WorldTime,
): PlacementCandidate[] {
    const proposals = [
        ...(worldTime && currentMoment !== undefined ? keepWorldClock(interval, worldTime, currentMoment)
            : interval.usesMoments ? keepMomentClock(interval, currentWhen, sceneClock, currentMoment)
                : keepTimeAdvanceDay(interval, currentWhen, sceneClock)),
        midpoint(interval)
    ];

    const candidates: PlacementCandidate[] = [];
    const seenStored = new Set<string>();

    for (const proposal of proposals) {
        const verdict = validatePlacement(proposal.when, interval, draggedDurationMs, sceneClock);
        if (verdict.kind !== 'ok') continue;
        if (seenStored.has(verdict.storedWhen)) continue;
        seenStored.add(verdict.storedWhen);
        candidates.push({
            id: proposal.id,
            label: proposal.label,
            when: verdict.when,
            ...(verdict.moment !== undefined ? { moment: verdict.moment } : {}),
            storedWhen: verdict.storedWhen,
            overlapWarning: verdict.overlapWarning
        });
    }

    return candidates;
}

interface CandidateProposal {
    id: string;
    label: string;
    when: Date | number;
}

/**
 * Keep the scene's own time of day and move it to the first day that falls
 * inside the interval — the "it still happens at dawn, just a day later" edit.
 * The time of day and the day are those the author sees (`shownPlacementDate`):
 * in a book with no home, a Rome scene keeps its Rome time.
 */
function keepTimeAdvanceDay(interval: PlacementInterval, currentWhen: Date | null, sceneClock?: ZoneReading): CandidateProposal[] {
    if (!currentWhen) return [];

    const shownWhen = shownPlacementDate(currentWhen, sceneClock);
    const hours = shownWhen.getHours();
    const minutes = shownWhen.getMinutes();
    const lower = shownPlacementDate(new Date(interval.lowerMs), sceneClock);

    // At most two tries: that time on the lower bound's day, else the next day.
    for (let dayOffset = 0; dayOffset <= 1; dayOffset += 1) {
        // Copy the date, then set day and clock: `new Date(year, …)` reads years 0–99 as 19xx.
        const attempt = new Date(lower.getTime());
        attempt.setDate(lower.getDate() + dayOffset);
        attempt.setHours(hours, minutes, 0, 0);
        const when = placementDateFromShown(attempt, sceneClock);
        const attemptMs = when.getTime();
        if (attemptMs > interval.lowerMs && attemptMs < interval.upperMs) {
            return [{
                id: 'keep-time',
                label: describeKeepTime(lower, attempt),
                when
            }];
        }
    }

    return [];
}

function describeKeepTime(lowerBound: Date, attempt: Date): string {
    const sameDay = lowerBound.getFullYear() === attempt.getFullYear()
        && lowerBound.getMonth() === attempt.getMonth()
        && lowerBound.getDate() === attempt.getDate();
    return sameDay ? t('ui.generateCandidates.sameTimeSameDay') : t('ui.generateCandidates.sameTimeNextDay');
}

function keepMomentClock(
    interval: PlacementInterval, currentWhen: Date | null, clock?: ZoneReading, currentMoment?: number,
): CandidateProposal[] {
    if (!currentWhen) return [];
    const zone = (showsHomeClock(clock) ? clock?.home : clock?.zone) ?? FLOATING_ZONE;
    const current = currentMoment === undefined ? dateClock(currentWhen) : momentToWallClock(currentMoment, zone);
    const lower = momentToWallClock(interval.lowerMs, zone);
    const localDay = wallClockAsUtc({ ...lower, hour: current.hour, minute: current.minute, second: 0 });
    for (let day = 0; day <= 1; day++) {
        const when = wallClockToMoment(utcWallClock(localDay + day * 86400000), zone);
        if (when > interval.lowerMs && when < interval.upperMs) {
            return [{ id: 'keep-time', label: t(day === 0 ? 'ui.generateCandidates.sameTimeSameDay' : 'ui.generateCandidates.sameTimeNextDay'), when }];
        }
    }
    return [];
}

/** Keep the scene's time of day on its world's clock, on the first day there that fits. */
function keepWorldClock(interval: PlacementInterval, { world, profile }: WorldTime, currentMoment: number): CandidateProposal[] {
    const current = worldClockAt(currentMoment, world, profile);
    const lower = worldClockAt(interval.lowerMs, world, profile);
    if (!current || !lower) return [];
    const sameDay = worldClockMoment({
        localYear: lower.localYear, localMonthIndex: lower.localMonthIndex, localDayOfMonth: lower.localDayOfMonth,
        localHours: current.localHours, localMinutes: current.localMinutes, localSeconds: current.localSeconds,
    }, world, profile);
    if (sameDay === null) return [];
    const dayMs = profile.hoursPerDay * 3_600_000;
    for (let day = 0; day <= 1; day++) {
        const when = sameDay + day * dayMs;
        if (when > interval.lowerMs && when < interval.upperMs) {
            return [{ id: 'keep-time', label: t(day === 0 ? 'ui.generateCandidates.sameTimeSameDay' : 'ui.generateCandidates.sameTimeNextDay'), when }];
        }
    }
    return [];
}

/** The centre of the interval — always available when there is any room at all. */
function midpoint(interval: PlacementInterval): CandidateProposal {
    const moment = Math.floor((interval.lowerMs + interval.upperMs) / 2);
    return {
        id: 'midpoint',
        label: t('ui.generateCandidates.midway'),
        when: interval.usesMoments ? moment : new Date(moment)
    };
}
