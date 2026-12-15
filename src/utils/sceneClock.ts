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

import type { PlanetaryProfile } from '../types';
import { calendarDayDelta, clockDate, dateClock, parseWhenClock } from './date';
import {
    FLOATING_ZONE, momentToWallClock, parseTimeZoneName, parseWorldZoneName, sameZone, utcWallClock, wallClockAsUtc, wallClockToMoment, zoneName,
    type StoryZone, type WallClock,
} from './timeZones';
import {
    parseWorldWhen, resolveWorldZone, worldClockMoment, worldDayMs, worldDayNumber, worldProfile, type WorldClock, type WorldProblem,
} from './worldClock';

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
    /** The clock the When is read on. A scene on another world reads its Earth-date When on the book's home clock. */
    zone: StoryZone;
    source: ZoneSource;
    /** The Place note the zone came from. */
    placeName?: string;
    /** The world zone the scene happens in: its labels show that world's clock too. */
    world?: WorldClock;
}

/**
 * A Time zone the scene can't be read on. The scene isn't placed in time until the author fixes it.
 * - `unknown-zone`: the text names no zone (`CST`, `Europe/Londn`).
 * - a world problem (`WorldProblem`): a zone on another world that isn't set up
 *   in Planetary time, or a world with no link to Earth.
 */
export interface ZoneProblem {
    problem: 'unknown-zone' | WorldProblem;
    text: string;
    source: Exclude<ZoneSource, 'none'>;
    placeName?: string;
    /** The world and zone a world problem names. */
    world?: string;
    worldZone?: string;
}

/** True for a Time zone on another world that can't be read: not set up, or with no link to Earth. */
export function isWorldProblem(problem: Pick<ZoneProblem, 'problem'> | null | undefined): boolean {
    return !!problem && problem.problem !== 'unknown-zone';
}

/** The clock a note is read on, known even before it has a When: what a drag writes in. */
export interface ZoneReading {
    zone: StoryZone;
    home: StoryZone;
    /** True when the note's clock is not the book's home clock. */
    away: boolean;
    /** The world zone the note happens in, when it is on another world. */
    world?: WorldClock;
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
    /** The world zone the scene happens in, when it is on another world. */
    world?: WorldClock;
    /** Set when the When is written on the world's own calendar: writes keep that form. `solMs` is that world's day, in Earth ms: a date with no time lasts one. */
    worldWhen?: { hasTime: boolean; solMs: number };
}

function textOf(value: unknown): string | null {
    if (typeof value === 'string') return value.trim() || null;
    if (Array.isArray(value)) return textOf(value[0]);
    return null;
}

/**
 * The book's home clock: its Home time zone, else floating. A home on a world
 * that is set up and linked to Earth reads Earth dates as written, on the
 * floating clock. Null when the Home time zone names no zone, or a world zone
 * that isn't set up or linked.
 */
export function homeZoneOf(homeTimeZone: string | undefined | null, worlds?: readonly PlanetaryProfile[]): StoryZone | null {
    const text = textOf(homeTimeZone);
    if (!text) return FLOATING_ZONE;
    const zone = parseTimeZoneName(text);
    if (zone) return zone;
    const name = parseWorldZoneName(text);
    return name && !('problem' in resolveWorldZone(name, worlds)) ? FLOATING_ZONE : null;
}

/** Pick a scene's zone: its Time zone, its first Place note with one, the book's home. */
export function chooseSceneZone(input: {
    sceneZone: unknown;
    places: readonly PlaceZoneNote[];
    homeTimeZone: string | undefined | null;
    /** The worlds in Planetary time. */
    worlds: readonly PlanetaryProfile[] | undefined;
}): ZoneChoice | ZoneProblem {
    const own = textOf(input.sceneZone);
    if (own) return readZoneText(own, 'scene', input);
    const place = input.places.find(note => note.zoneText);
    if (place?.zoneText) return readZoneText(place.zoneText, 'place', input, place.name);
    const home = textOf(input.homeTimeZone);
    if (home) return readZoneText(home, 'home', input);
    return { zone: FLOATING_ZONE, source: 'none' };
}

/**
 * One Time zone as written: an Earth zone, a zone on another world, or no zone.
 * A scene on another world reads its Earth-date When on the book's home clock,
 * as every When was read before worlds had zones (TimeZones and Eric, 2026-12-14).
 * Its world zone says which of that world's clocks its labels show.
 */
function readZoneText(
    text: string, source: Exclude<ZoneSource, 'none'>,
    input: { homeTimeZone: string | undefined | null; worlds: readonly PlanetaryProfile[] | undefined }, placeName?: string,
): ZoneChoice | ZoneProblem {
    const zone = parseTimeZoneName(text);
    if (zone) return { zone, source, placeName };
    const name = parseWorldZoneName(text);
    if (!name) return { problem: 'unknown-zone', text, source, placeName };
    const world = resolveWorldZone(name, input.worlds);
    if ('problem' in world) return { problem: world.problem, text, source, placeName, world: name.world, worldZone: name.zone };
    const home = homeZoneOf(input.homeTimeZone, input.worlds);
    if (!home) return { problem: 'unknown-zone', text: textOf(input.homeTimeZone) ?? '', source: 'home' }; // SAFE: a home that names no zone has text
    return { zone: home, source, placeName, world };
}

export function isZoneProblem(choice: ZoneChoice | ZoneProblem): choice is ZoneProblem {
    return 'problem' in choice;
}

/**
 * Read a When on its zone's clock. `when` is the home clock at the real moment,
 * as a local Date for labels; `clock` says which zone the When was read in.
 * A scene on another world may write its When on that world's calendar
 * (`Sol Year 30, Mesha 1, 14:55`), read on its zone's clock. Null when the When can't be read.
 */
export function readSceneTime(
    whenText: string, choice: ZoneChoice, home: StoryZone, worlds?: readonly PlanetaryProfile[],
): { when: Date; clock: SceneClock } | null {
    const wall = parseWhenClock(whenText);
    if (!wall) return choice.world ? readWorldWhen(whenText, choice, choice.world, home, worlds) : null;
    const local = clockDate(wall);
    if (!local) return null;
    const moment = wallClockToMoment(wall, choice.zone);
    const away = !sameZone(choice.zone, home);
    const when = away ? clockDate(momentToWallClock(moment, home)) : local;
    if (!when) return null;
    return {
        when,
        clock: { zone: choice.zone, source: choice.source, placeName: choice.placeName, moment, local, localWall: wall, away, home, ...(choice.world ? { world: choice.world } : {}) },
    };
}

/** A When on the world's own calendar, read on the scene's world zone: the same reading as an Earth date on the home clock. */
function readWorldWhen(
    whenText: string, choice: ZoneChoice, world: WorldClock, home: StoryZone, worlds: readonly PlanetaryProfile[] | undefined,
): { when: Date; clock: SceneClock } | null {
    const profile = worldProfile(worlds, world);
    const reading = profile ? parseWorldWhen(whenText, profile) : null;
    const moment = reading && profile ? worldClockMoment(reading, world, profile) : null;
    if (moment === null || !reading || !profile) return null;
    // The world zone reads on the home clock (readZoneText), so `local` is the home clock too.
    const localWall = momentToWallClock(moment, choice.zone);
    const local = clockDate(localWall);
    if (!local) return null;
    const away = !sameZone(choice.zone, home);
    const when = away ? clockDate(momentToWallClock(moment, home)) : local;
    if (!when) return null;
    return {
        when,
        clock: {
            zone: choice.zone, source: choice.source, placeName: choice.placeName, moment, local, localWall, away, home,
            world, worldWhen: { hasTime: reading.hasTime, solMs: worldDayMs(profile) },
        },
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

/** The clock `shownSceneWhen` reads a scene on: its own zone in a book with no Home time zone, else the home clock. */
export function shownSceneZone(clock: SceneClock): StoryZone {
    return clock.away && !showsHomeClock(clock) ? clock.zone : clock.home;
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

const EARTH_DAY_MS = 24 * 60 * 60 * 1000;

/** The world profile a scene on another world is read with. Throws when the world is gone from Planetary time. */
function sceneWorld(clock: ZoneReading, worlds: readonly PlanetaryProfile[] | undefined): { world: WorldClock; profile: PlanetaryProfile } | null {
    if (!clock.world) return null;
    const profile = worldProfile(worlds, clock.world);
    if (!profile) throw new Error(`No world ${clock.world.world} in Planetary time`);
    return { world: clock.world, profile };
}

/**
 * A time on the home clock moved by whole days on the scene's own clock. A scene
 * on another world moves by that world's days (sols on Mars), so its time of day
 * there stays the same. An Earth scene moves by calendar days where it is, so it
 * keeps its hour there across a daylight-saving change.
 */
export function shiftOnSceneClock(homeDate: Date, clock: ZoneReading | undefined, days: number, worlds?: readonly PlanetaryProfile[]): Date {
    const onWorld = clock ? sceneWorld(clock, worlds) : null;
    if (clock && onWorld) {
        const moment = wallClockToMoment(dateClock(homeDate), clock.home) + days * worldDayMs(onWorld.profile);
        const shifted = clockDate(momentToWallClock(moment, clock.home));
        if (!shifted) throw new Error(`No ${zoneName(clock.home) ?? 'home'} clock time for ${new Date(moment).toISOString()}`); // SAFE: the floating home clock has no name to give
        return shifted;
    }
    const local = homeDateToSceneWhen(homeDate, clock);
    const moved = clockDate(utcWallClock(wallClockAsUtc(dateClock(local)) + days * EARTH_DAY_MS));
    if (!moved) throw new Error(`No clock time ${days} days from ${local.toISOString()}`);
    return sceneWhenToHomeDate(moved, clock);
}

/**
 * The whole days between two times on the home clock, counted on the scene's own
 * clock: sols for a scene on another world, calendar days for an Earth scene.
 * Tomorrow noon to this evening is one day back.
 */
export function sceneDaysBetween(fromHome: Date, toHome: Date, clock: ZoneReading | undefined, worlds?: readonly PlanetaryProfile[]): number {
    const onWorld = clock ? sceneWorld(clock, worlds) : null;
    if (!clock || !onWorld) return calendarDayDelta(homeDateToSceneWhen(fromHome, clock), homeDateToSceneWhen(toHome, clock));
    const day = (date: Date): number => worldDayNumber(wallClockToMoment(dateClock(date), clock.home), onWorld.world, onWorld.profile);
    return day(toHome) - day(fromHome);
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
