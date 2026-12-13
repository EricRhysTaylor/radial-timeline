/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * Which clock a scene's When is read on, and the real moment that makes.
 *
 * A scene's zone, first match wins:
 *   1. its own Time zone property;
 *   2. its first Place note that has a Time zone;
 *   3. the book's Home time zone (Book details).
 * With none of these the When is read on a floating clock: the time as written.
 *
 * The scene's `when` stays what every label reads: a local Date whose fields show
 * the book's home clock at the scene's moment. For a scene at home that is the
 * When as written, exactly as before time zones. `moment` is the real moment;
 * order and elapsed time come from it alone.
 */

import { clockDate, dateClock, parseWhenClock } from './date';
import {
    FLOATING_ZONE, momentToWallClock, parseTimeZoneName, parseWorldZoneName, sameZone, wallClockToMoment, zoneName,
    type StoryZone, type WallClock,
} from './timeZones';

export { sceneMoment } from './timeZones';

/** The property a scene, a Place note and a template use for a zone. */
export const TIME_ZONE_KEY = 'Time zone';

export type ZoneSource = 'scene' | 'place' | 'home' | 'none';

/** A Place note the scene names, with its Time zone as written (null when it has none). */
export interface PlaceZoneNote {
    name: string;
    path: string;
    zoneText: string | null;
}

export interface ZoneChoice {
    zone: StoryZone;
    source: ZoneSource;
    /** The Place note the zone came from. */
    placeName?: string;
}

/**
 * A Time zone the scene can't be read on. The scene isn't placed in time until the author fixes it.
 * - `unknown-zone`: the text names no zone (`CST`, `Europe/Londn`).
 * - `other-world`: a zone on another world (`Mars / Tharsis Gate`). Phase 1 reads Earth only.
 */
export interface ZoneProblem {
    problem: 'unknown-zone' | 'other-world';
    text: string;
    source: Exclude<ZoneSource, 'none'>;
    placeName?: string;
    /** The world an `other-world` zone is on. */
    world?: string;
}

/** The clock a note is read on, known even before it has a When: what a drag writes in. */
export interface ZoneReading {
    zone: StoryZone;
    home: StoryZone;
    /** True when the note's clock is not the book's home clock. */
    away: boolean;
}

/** How a scene is placed in time. */
export interface SceneClock {
    zone: StoryZone;
    source: ZoneSource;
    placeName?: string;
    /** The real moment, ms since 1970 UTC. */
    moment: number;
    /** The When as written: the scene's own clock, as a local Date for labels. */
    local: Date;
    /** The exact wall-clock fields as authored, including times absent on the computer's clock. */
    localWall?: WallClock;
    /** True when the scene's clock is not the book's home clock. */
    away: boolean;
    /** The book's home clock, which the scene's `when` reads. */
    home: StoryZone;
}

function textOf(value: unknown): string | null {
    if (typeof value === 'string') return value.trim() || null;
    if (Array.isArray(value)) return textOf(value[0]);
    return null;
}

/** The book's home clock: its Home time zone, else floating. Null when the Home time zone names no zone. */
export function homeZoneOf(homeTimeZone: string | undefined | null): StoryZone | null {
    const text = textOf(homeTimeZone);
    return text ? parseTimeZoneName(text) : FLOATING_ZONE;
}

/** Pick a scene's zone: its Time zone, its first Place note with one, the book's home. */
export function chooseSceneZone(input: {
    sceneZone: unknown;
    places: readonly PlaceZoneNote[];
    homeTimeZone: string | undefined | null;
}): ZoneChoice | ZoneProblem {
    const own = textOf(input.sceneZone);
    if (own) return readZoneText(own, 'scene');
    const place = input.places.find(note => note.zoneText);
    if (place?.zoneText) return readZoneText(place.zoneText, 'place', place.name);
    const home = textOf(input.homeTimeZone);
    if (home) return readZoneText(home, 'home');
    return { zone: FLOATING_ZONE, source: 'none' };
}

/** One Time zone as written: an Earth zone, a zone on another world (not read yet), or no zone. */
function readZoneText(text: string, source: Exclude<ZoneSource, 'none'>, placeName?: string): ZoneChoice | ZoneProblem {
    const zone = parseTimeZoneName(text);
    if (zone) return { zone, source, placeName };
    const world = parseWorldZoneName(text);
    if (world) return { problem: 'other-world', text, source, placeName, world: world.world };
    return { problem: 'unknown-zone', text, source, placeName };
}

export function isZoneProblem(choice: ZoneChoice | ZoneProblem): choice is ZoneProblem {
    return 'problem' in choice;
}

/**
 * Read a When on its zone's clock. `when` is the home clock at the real moment,
 * as a local Date for labels; `clock` says which zone the When was read in.
 * Null when the When can't be read.
 */
export function readSceneTime(whenText: string, choice: ZoneChoice, home: StoryZone): { when: Date; clock: SceneClock } | null {
    const wall = parseWhenClock(whenText);
    if (!wall) return null;
    const local = clockDate(wall);
    if (!local) return null;
    const moment = wallClockToMoment(wall, choice.zone);
    const away = !sameZone(choice.zone, home);
    const when = away ? clockDate(momentToWallClock(moment, home)) : local;
    if (!when) return null;
    return {
        when,
        clock: { zone: choice.zone, source: choice.source, placeName: choice.placeName, moment, local, localWall: wall, away, home },
    };
}

/**
 * True when a scene's time has a home clock to compare it with: it is read away
 * from home, in a book that has a Home time zone. A book with no Home time zone
 * has no home clock to show (Eric, 2026-12-11: "local only").
 */
export function showsHomeClock(clock: Pick<ZoneReading, 'away' | 'home'> | undefined): boolean {
    return !!clock?.away && clock.home.kind !== 'floating';
}

/**
 * The time to show for a scene. In a book with no Home time zone a scene with a
 * Time zone shows its own clock; otherwise it is `when`, the home clock. Order and
 * the Chronologue's spacing stay on `when` and the real moment.
 */
export function shownSceneWhen(scene: { when?: Date; clock?: SceneClock }): Date | undefined {
    const clock = scene.clock;
    return clock?.away && !showsHomeClock(clock) ? clock.local : scene.when;
}

/** A time on the Chronologue's clock, as a scene with this clock shows it: its own clock in a book with no home. */
export function shownPlacementDate(date: Date, clock: ZoneReading | undefined): Date {
    return clock?.away && !showsHomeClock(clock) ? homeDateToSceneWhen(date, clock) : date;
}

/** A time the author typed on the clock `shownPlacementDate` shows, back on the Chronologue's clock. */
export function placementDateFromShown(date: Date, clock: ZoneReading | undefined): Date {
    return clock?.away && !showsHomeClock(clock) ? sceneWhenToHomeDate(date, clock) : date;
}

/**
 * A time on the home clock (where the Chronologue places scenes) as the When a
 * scene writes: the same moment on the scene's own clock. A scene at home writes it as it is.
 */
export function homeDateToSceneWhen(homeDate: Date, clock: ZoneReading | undefined): Date {
    if (!clock?.away) return homeDate;
    const moment = wallClockToMoment(dateClock(homeDate), clock.home);
    const local = clockDate(momentToWallClock(moment, clock.zone));
    if (!local) throw new Error(`No ${zoneName(clock.zone) ?? 'local'} clock time for ${homeDate.toISOString()}`);
    return local;
}

/**
 * A time on the scene's own clock (what its When says) as the home clock reads
 * it: the inverse of `homeDateToSceneWhen`. A scene at home reads it as it is.
 */
export function sceneWhenToHomeDate(sceneDate: Date, clock: ZoneReading | undefined): Date {
    if (!clock?.away) return sceneDate;
    const moment = wallClockToMoment(dateClock(sceneDate), clock.zone);
    const home = clockDate(momentToWallClock(moment, clock.home));
    if (!home) throw new Error(`No ${zoneName(clock.home) ?? 'home'} clock time for ${sceneDate.toISOString()}`);
    return home;
}

/** The link targets in a Place property: `[[London]]`, `[[Places/Rome|Rome]]`, or plain `London`. */
export function placeLinkTargets(value: unknown): string[] {
    const items = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
    const targets: string[] = [];
    for (const item of items) {
        if (typeof item !== 'string') continue;
        const links = [...item.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map(match => match[1].trim());
        if (links.length > 0) targets.push(...links);
        else if (item.trim()) targets.push(...item.split(',').map(part => part.trim()).filter(Boolean));
    }
    return targets;
}
