/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * A world linked to Earth through two scenes. The author says "18 Landing at Jezero
 * happens 30 Earth days after 4 Launch", and the plugin works out the epoch offset
 * the conversion has always read, so every conversion stays as it is. The link is
 * fixed when it is made: when a link scene moves later, a line asks before the link
 * follows it, and no scene on the world moves on its own.
 *
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md,
 * board 6 (Eric, 2026-12-14: "build board 6"). Which scenes can be an end, and a
 * link scene that is gone: Eric's answers the same day.
 */

import type { PlanetaryProfile, WorldLinkRelation, WorldLinkScene, WorldLinkSetting, WorldLinkUnit } from '../types';
import { toRawWhenValue } from './date';
import { homeZoneOf, type PlaceZoneNote } from './sceneClock';
import { readNoteTiming, type BookHomeClock, type NoteTiming } from './sceneTiming';

const MINUTE_MS = 60_000;
const EARTH_DAY_MS = 24 * 60 * MINUTE_MS;
/** Moments closer than this are the same moment: a world's calendar can put a reading between whole milliseconds. */
const SAME_MOMENT_MS = 1000;

export const WORLD_LINK_SCHEMA = 1;
export const WORLD_LINK_UNITS: readonly WorldLinkUnit[] = ['minutes', 'hours', 'days', 'weeks'];
export const WORLD_LINK_RELATIONS: readonly WorldLinkRelation[] = ['after', 'same', 'before'];

/** One unit of the link's distance, in Earth milliseconds. */
export function worldLinkUnitMs(unit: WorldLinkUnit): number {
    switch (unit) {
        case 'minutes': return MINUTE_MS;
        case 'hours': return 60 * MINUTE_MS;
        case 'days': return EARTH_DAY_MS;
        case 'weeks': return 7 * EARTH_DAY_MS;
    }
}

/** How long after the other scene the world's scene happens: negative before, 0 at the same moment. */
export function worldLinkSpanMs(amount: number, unit: WorldLinkUnit, relation: WorldLinkRelation): number {
    if (relation === 'same') return 0;
    const span = amount * worldLinkUnitMs(unit);
    return relation === 'after' ? span : -span;
}

/** A scene note as a link reads it: where it is, its name, its properties, its Place notes and its book's home clock. */
export interface LinkSceneNote {
    path: string;
    title: string;
    frontmatter: Record<string, unknown>;
    places: readonly PlaceZoneNote[];
    home: BookHomeClock;
}

/** The worlds with `worldId` linked at an epoch offset of 0: a When on its calendar read on that calendar alone. */
function atNoOffset(profiles: readonly PlanetaryProfile[], worldId: string): PlanetaryProfile[] {
    return profiles.map(profile => profile.id === worldId ? { ...profile, linkedToEarth: true, epochOffsetDays: 0 } : profile);
}

/** A note read the way the timeline reads it (utils/sceneTiming), with `worlds` as the worlds. */
function timingWith(note: LinkSceneNote, worlds: readonly PlanetaryProfile[]): NoteTiming {
    return readNoteTiming(note.frontmatter, note.places, { text: note.home.text, zone: homeZoneOf(note.home.text, worlds), worlds });
}

function sceneOf(note: LinkSceneNote, moment: number, worldId?: string): WorldLinkScene {
    return {
        path: note.path, title: note.title, when: toRawWhenValue(note.frontmatter.When) ?? '', moment, // SAFE: a note read as placed has a When
        ...(worldId ? { worldId } : {}),
    };
}

/**
 * The world's end of a link: a scene on that world whose When is on the world's own
 * calendar, with its moment at an epoch offset of 0. Null for any other scene: a
 * scene on the world with an Earth date is already placed and can't set the link
 * (Eric, 2026-12-14: "Mars-calendar scenes only").
 */
export function readWorldEnd(note: LinkSceneNote, profiles: readonly PlanetaryProfile[], worldId: string): WorldLinkScene | null {
    const clock = timingWith(note, atNoOffset(profiles, worldId)).clock;
    if (!clock || clock.world?.worldId !== worldId || !clock.worldWhen) return null;
    return sceneOf(note, clock.moment);
}

/** The time zone on the world a world end is read in: `Jezero Base`. */
export function worldEndZone(note: LinkSceneNote, profiles: readonly PlanetaryProfile[], worldId: string): string | undefined {
    return timingWith(note, atNoOffset(profiles, worldId)).clock?.world?.zone;
}

/**
 * True when `fromId`'s link leans on `targetId`'s, directly or through a chain of
 * links: Titan linked through a Mars-calendar scene leans on Mars. Linking Mars
 * through a Titan-calendar scene then would loop (Eric, 2026-12-14).
 */
export function linkLeansOn(profiles: readonly PlanetaryProfile[], fromId: string, targetId: string): boolean {
    const seen = new Set<string>();
    let id: string | undefined = fromId;
    while (id && !seen.has(id)) {
        if (id === targetId) return true;
        seen.add(id);
        const current: string = id;
        id = profiles.find(profile => profile.id === current)?.link?.other.worldId;
    }
    return false;
}

/**
 * The other end of a link: a scene placed in real time that isn't on this world, on
 * Earth or on a world already linked (Eric, 2026-12-14: "Earth or a linked world").
 * Null for a scene on this world, one not placed, or one whose world's link leans on
 * this world's.
 */
export function readOtherEnd(note: LinkSceneNote, profiles: readonly PlanetaryProfile[], worldId: string): WorldLinkScene | null {
    const clock = timingWith(note, profiles).clock;
    if (!clock || clock.world?.worldId === worldId) return null;
    // A When on another world's calendar is placed by that world's link.
    const leansOn = clock.world && clock.worldWhen ? clock.world.worldId : undefined;
    if (leansOn && linkLeansOn(profiles, leansOn, worldId)) return null;
    return sceneOf(note, clock.moment, leansOn);
}

/** The scenes a link can be made through, in the order given. */
export interface WorldLinkChoices {
    world: WorldLinkScene[];
    other: WorldLinkScene[];
    /** Scenes on the world with a When on Earth's calendar: not listed, and the sentence says why. */
    earthDated: number;
}

export function worldLinkChoices(notes: readonly LinkSceneNote[], profiles: readonly PlanetaryProfile[], worldId: string): WorldLinkChoices {
    const choices: WorldLinkChoices = { world: [], other: [], earthDated: 0 };
    const linked = atNoOffset(profiles, worldId);
    for (const note of notes) {
        const onWorld = timingWith(note, linked);
        if (onWorld.readsOn?.world?.worldId === worldId) {
            const end = readWorldEnd(note, profiles, worldId);
            if (end) choices.world.push(end);
            else if (onWorld.clock) choices.earthDated += 1;
            continue;
        }
        const other = readOtherEnd(note, profiles, worldId);
        if (other) choices.other.push(other);
    }
    return choices;
}

/** The world a scene is on, read as if every world were linked to Earth. Undefined for a scene on Earth. */
function noteWorldId(note: LinkSceneNote, profiles: readonly PlanetaryProfile[]): string | undefined {
    const linked = profiles.map(profile => ({ ...profile, linkedToEarth: true }));
    return timingWith(note, linked).readsOn?.world?.worldId;
}

/** The ids of the worlds these scenes are on. */
export function worldIdsOf(notes: readonly LinkSceneNote[], profiles: readonly PlanetaryProfile[]): Set<string> {
    return new Set(notes.flatMap(other => noteWorldId(other, profiles) ?? []));
}

/**
 * The worlds **Link <World> through this scene…** offers for a scene: the scene's own
 * world when it is on one, else each world the book's scenes are on. None for a book
 * set only on Earth, so the item shows only when it matters (Eric, 2026-12-15).
 * `bookWorlds` (worldIdsOf the book's scenes) is asked only for a scene on Earth.
 */
export function worldsToLinkThrough(note: LinkSceneNote, bookWorlds: () => ReadonlySet<string>, profiles: readonly PlanetaryProfile[]): PlanetaryProfile[] {
    if (!profiles.length) return [];
    const own = noteWorldId(note, profiles);
    const used = own ? new Set([own]) : bookWorlds();
    return profiles.filter(profile => used.has(profile.id));
}

/**
 * A link through two scenes, and the epoch offset it sets: the world's scene, read on
 * the world's calendar, happens `amount` `unit` after (or before, or at the same moment
 * as) the other scene's real moment.
 */
export function makeWorldLink(
    world: WorldLinkScene, other: WorldLinkScene, amount: number, unit: WorldLinkUnit, relation: WorldLinkRelation,
): { link: WorldLinkSetting; epochOffsetDays: number } {
    // At an offset of E days the world's scene happens at world.moment − E days (utils/planetaryTime convertToEarth).
    const epochOffsetDays = (world.moment - other.moment - worldLinkSpanMs(amount, unit, relation)) / EARTH_DAY_MS;
    return {
        link: { schema: WORLD_LINK_SCHEMA, world, other, amount: relation === 'same' ? 0 : amount, unit, relation },
        epochOffsetDays,
    };
}

/** What has become of a link's scenes since it was made. */
export type WorldLinkCheck =
    | { kind: 'ok' }
    /** A scene is gone from the book, or can no longer be an end. The link stays as it is. */
    | { kind: 'lost'; scenes: { scene: WorldLinkScene; why: 'gone' | 'unplaced' }[] }
    /** A scene has moved: `ms` is how far. `sameWhen`: its When reads as before, so a calendar or time zone change moved it. */
    | { kind: 'moved'; moves: { scene: WorldLinkScene; ms: number; sameWhen: boolean }[] };

/**
 * Compare a link with its scenes as they are now. `null` is a scene gone from the
 * book; `'unplaced'` one that is there but can no longer be an end.
 */
export function checkWorldLink(
    link: WorldLinkSetting, worldNow: WorldLinkScene | null | 'unplaced', otherNow: WorldLinkScene | null | 'unplaced',
): WorldLinkCheck {
    const lost: { scene: WorldLinkScene; why: 'gone' | 'unplaced' }[] = [];
    if (worldNow === null || worldNow === 'unplaced') lost.push({ scene: link.world, why: worldNow === null ? 'gone' : 'unplaced' });
    if (otherNow === null || otherNow === 'unplaced') lost.push({ scene: link.other, why: otherNow === null ? 'gone' : 'unplaced' });
    if (lost.length) return { kind: 'lost', scenes: lost };
    const moves: { scene: WorldLinkScene; ms: number; sameWhen: boolean }[] = [];
    for (const [stored, now] of [[link.other, otherNow], [link.world, worldNow]] as const) {
        if (typeof now === 'object' && now && Math.abs(now.moment - stored.moment) >= SAME_MOMENT_MS) {
            moves.push({ scene: stored, ms: now.moment - stored.moment, sameWhen: now.when === stored.when });
        }
    }
    return moves.length ? { kind: 'moved', moves } : { kind: 'ok' };
}

/** Update link: the same sentence through the scenes as they are now, and the offset it sets. */
export function updatedWorldLink(link: WorldLinkSetting, worldNow: WorldLinkScene, otherNow: WorldLinkScene): { link: WorldLinkSetting; epochOffsetDays: number } {
    return makeWorldLink(worldNow, otherNow, link.amount, link.unit, link.relation);
}

/**
 * Keep it: the offset stays, and the sentence now says how far apart the scenes are at
 * that offset, so it stays true and the question isn't asked again.
 */
export function keptWorldLink(link: WorldLinkSetting, epochOffsetDays: number, worldNow: WorldLinkScene, otherNow: WorldLinkScene): WorldLinkSetting {
    const span = worldNow.moment - epochOffsetDays * EARTH_DAY_MS - otherNow.moment;
    const relation: WorldLinkRelation = Math.abs(span) < SAME_MOMENT_MS ? 'same' : span > 0 ? 'after' : 'before';
    if (relation === 'same') return { ...link, world: worldNow, other: otherNow, amount: 0, relation };
    // The sentence's unit, or a smaller one when two decimals of it can't say the span to the minute:
    // 1.02 weeks would be 20 minutes off, so 7.13 days, or 171 hours.
    const inUnit = (unit: WorldLinkUnit) => Math.round(Math.abs(span) / worldLinkUnitMs(unit) * 100) / 100;
    const larger = WORLD_LINK_UNITS.slice(1, WORLD_LINK_UNITS.indexOf(link.unit) + 1).reverse();
    const unit = larger.find(item => Math.abs(inUnit(item) * worldLinkUnitMs(item) - Math.abs(span)) < MINUTE_MS / 2);
    const chosen: WorldLinkUnit = unit ?? 'minutes'; // SAFE: minutes is the smallest unit, and two decimals of it are to the second
    return { ...link, world: worldNow, other: otherNow, amount: inUnit(chosen), unit: chosen, relation };
}

/** A note renamed or moved: the links through it follow it. True when a link changed. */
export function renameWorldLinkScenes(profiles: readonly PlanetaryProfile[], oldPath: string, newPath: string, newTitle: string): boolean {
    let changed = false;
    for (const profile of profiles) {
        for (const end of profile.link ? [profile.link.world, profile.link.other] : []) {
            if (end.path !== oldPath) continue;
            end.path = newPath;
            end.title = newTitle;
            changed = true;
        }
    }
    return changed;
}

function cleanLinkScene(value: unknown): WorldLinkScene | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const scene = value as Partial<WorldLinkScene>;
    if (typeof scene.path !== 'string' || !scene.path.trim() || typeof scene.title !== 'string' || typeof scene.when !== 'string') return undefined;
    if (typeof scene.moment !== 'number' || !Number.isFinite(scene.moment)) return undefined;
    if (scene.worldId !== undefined && typeof scene.worldId !== 'string') return undefined;
    return { path: scene.path, title: scene.title, when: scene.when, moment: scene.moment, ...(scene.worldId ? { worldId: scene.worldId } : {}) };
}

/** A link as saved settings hold it: a well-formed schema 1 link, else none (the epoch offset still holds the world's place). */
export function cleanWorldLink(value: unknown): WorldLinkSetting | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const link = value as Partial<WorldLinkSetting>;
    const world = cleanLinkScene(link.world);
    const other = cleanLinkScene(link.other);
    if (link.schema !== WORLD_LINK_SCHEMA || !world || !other) return undefined;
    if (!WORLD_LINK_UNITS.includes(link.unit as WorldLinkUnit) || !WORLD_LINK_RELATIONS.includes(link.relation as WorldLinkRelation)) return undefined;
    if (typeof link.amount !== 'number' || !Number.isFinite(link.amount) || link.amount < 0) return undefined;
    return { schema: WORLD_LINK_SCHEMA, world, other, amount: link.amount, unit: link.unit as WorldLinkUnit, relation: link.relation as WorldLinkRelation };
}
