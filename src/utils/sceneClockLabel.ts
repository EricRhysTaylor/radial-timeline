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
import type { PlanetaryProfile, TimelineItem } from '../types';
import { formatSceneWhen } from './whenFormat';
import { showsHomeClock, type SceneClock, type ZoneProblem } from './sceneClock';
import { momentToWallClock, sameZone, zoneName, zoneOffsetMs, type StoryZone } from './timeZones';
import { formatWorldWhen, worldProfile, worldWhenAt, type WorldClock } from './worldClock';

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
 * The world zone a scene's When is written in, when the When is on that world's
 * own calendar. Null for an Earth date, even in a world Time zone: that date is
 * read on the Earth clock, as `clock.zone`.
 */
export function calendarWorld(clock: SceneClock): WorldClock | null {
    return clock.world && clock.worldWhen ? clock.world : null;
}

/** A When written on a world's calendar, with its zone and world: "… at Tharsis Gate on Mars". */
export function worldWhenWhere(raw: string, world: WorldClock): string {
    return t('ui.sceneClock.worldWhen', { local: raw, zone: world.zone, world: world.world });
}

/**
 * True when two scenes' Whens are written on the same clock: one world zone's
 * calendar, or one Earth zone. An Earth date in a world Time zone is on Earth's.
 */
export function sameSceneClock(a: SceneClock, b: SceneClock): boolean {
    const aWorld = calendarWorld(a);
    const bWorld = calendarWorld(b);
    if (aWorld || bWorld) {
        return !!aWorld && !!bWorld && aWorld.worldId === bWorld.worldId && aWorld.zone.toLowerCase() === bWorld.zone.toLowerCase();
    }
    return sameZone(a.zone, b.zone);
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

/** A time on a zone's clock, and where: "… in Rome", or "… with no time zone" on the floating clock. */
export function onZone(local: string, zone: StoryZone, place?: string): string {
    const name = place ?? zoneCity(zone); // SAFE: a zone that came from no Place note is named by its city
    return name ? t('ui.sceneClock.localWhen', { local, place: name }) : t('ui.sceneClock.noZoneWhen', { local });
}

/**
 * A Timetable row's When beside the same moment on the clock its day heading
 * counts by: "Mon Dec 8, 2025 @ 6PM in Minneapolis · Tue Dec 9, 2025 @ 1AM in
 * Rome, the clock of this day". A scene on another world gives its world's time
 * first. Null for a scene on the heading's own clock: its When needs no conversion.
 */
export function dayClockWhen(clock: SceneClock, hasClock: boolean, day: StoryZone, worlds?: readonly PlanetaryProfile[]): string | null {
    let own: string;
    if (clock.world) {
        // A world zone from the book's Home time zone is the book's own clock.
        if (clock.source === 'home') return null;
        const profile = worldProfile(worlds, clock.world);
        const reading = profile ? worldWhenAt(clock.moment, clock.world, profile, hasClock) : null;
        if (!profile || !reading) return null; // SAFE: a world gone from Planetary time leaves the scene unplaced, never under a day heading
        own = t('ui.sceneClock.worldWhen', { local: formatWorldWhen(reading, profile), zone: clock.world.zone, world: clock.world.world });
    } else {
        // A date with no time has no hour to convert, and a zone that reads the same time needs no conversion.
        if (!hasClock || sameZone(clock.zone, day) || zoneOffsetMs(clock.zone, clock.moment) === zoneOffsetMs(day, clock.moment)) return null;
        own = onZone(formatSceneWhen(clock.localWall ?? clock.local, hasClock), clock.zone, clock.placeName);
    }
    // A world's minute isn't an Earth minute: its time rounds to the nearest Earth minute, as the world side does.
    const moment = clock.world ? Math.round(clock.moment / 60_000) * 60_000 : clock.moment;
    const there = onZone(formatSceneWhen(momentToWallClock(moment, day), hasClock), day);
    const home = day.kind !== 'floating' && sameZone(day, clock.home);
    return t(home ? 'ui.sceneClock.homeDayClock' : 'ui.sceneClock.dayClock', { own, day: there });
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
