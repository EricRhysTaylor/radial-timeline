/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * Words for a scene's clock: the place it is read in, and both clocks for a
 * scene away from home ("10:15 PM in Rome · 3:15 PM at home").
 */

import { t } from '../i18n';
import type { TimelineItem } from '../types';
import { formatSceneWhen } from './whenFormat';
import { showsHomeClock, type ZoneProblem } from './sceneClock';
import { momentToWallClock, zoneName, type StoryZone } from './timeZones';

/** A zone's main city as people say it: `America/Los_Angeles` → `Los Angeles`, `UTC` → `UTC`. */
export function zoneCity(zone: StoryZone): string {
    const name = zoneName(zone);
    if (!name) return '';
    return (name.split('/').pop() ?? name).replace(/_/g, ' '); // SAFE: split always returns at least one part
}

/**
 * The place a scene's clock belongs to: its Place note's name, else its zone's
 * main city. A scene on another world is read on an Earth clock, so that clock
 * is named by its city, or as Earth when the book has no Home time zone.
 */
export function sceneClockPlace(scene: Pick<TimelineItem, 'clock'>): string {
    const clock = scene.clock;
    if (!clock) return '';
    if (clock.world) return zoneCity(clock.zone) || t('ui.sceneClock.earth');
    return clock.placeName ?? zoneCity(clock.zone); // SAFE: a zone that came from no Place note is named by its city
}

/**
 * The hover's When for a scene away from home: its own clock, where, and the
 * home clock at the same moment. A book with no Home time zone has no home
 * clock, so the hover gives the scene's own clock and place alone. Null for a
 * scene at home (its When reads as before).
 */
export function awaySceneWhen(scene: Pick<TimelineItem, 'clock' | 'when' | 'whenHasClock'>): string | null {
    if (!scene.clock?.away || !scene.when) return null;
    const hasClock = scene.whenHasClock ?? true; // SAFE: a When read without a recorded clock flag was parsed as a full date and time
    const local = formatSceneWhen(scene.clock.localWall ?? scene.clock.local, hasClock);
    const place = sceneClockPlace(scene);
    if (!showsHomeClock(scene.clock)) return t('ui.sceneClock.localWhen', { local, place });
    return t('ui.sceneClock.awayWhen', { local, place, home: formatSceneWhen(momentToWallClock(scene.clock.moment, scene.clock.home), hasClock) });
}

/** Why a scene can't be placed in time because of a Time zone. */
export function zoneProblemMessage(problem: ZoneProblem): string {
    const world = problem.world ?? ''; // SAFE: a world problem always names its world
    const zone = problem.worldZone ?? ''; // SAFE: a world problem always names its zone
    switch (problem.problem) {
        case 'unlinked-world': return t('ui.sceneClock.unlinkedWorld', { world });
        case 'unknown-world': return t('ui.sceneClock.unknownWorld', { world });
        case 'unknown-world-zone': return t('ui.sceneClock.unknownWorldZone', { world, zone });
        case 'unknown-zone': break;
    }
    switch (problem.source) {
        case 'scene': return t('ui.sceneClock.unknownSceneZone', { zone: problem.text });
        case 'place': return t('ui.sceneClock.unknownPlaceZone', { zone: problem.text, place: problem.placeName ?? '' });
        case 'home': return t('ui.sceneClock.unknownHomeZone', { zone: problem.text });
    }
}
