/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * A note's When read on its own clock. SINGLE SOURCE OF TRUTH for every reader
 * of scene time: the timeline (SceneDataService), and the Timeline audit and
 * the scaffold (timeline/sharedSceneNotes). Clock rules: utils/sceneClock.
 */

import type { App, TFile } from 'obsidian';
import type { PlanetaryProfile, RadialTimelineSettings } from '../types';
import { readSceneId } from './sceneIds';
import { parseWhenClock, toRawWhenValue } from './date';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from './frontmatter';
import {
    chooseSceneZone, homeZoneOf, isZoneProblem, placeLinkTargets, readSceneTime, TIME_ZONE_KEY,
    type PlaceZoneNote, type SceneClock, type ZoneProblem, type ZoneReading,
} from './sceneClock';
import { sameZone, type StoryZone } from './timeZones';

/** A book's Home time zone as written, and as a zone: null when it names none. */
export interface BookHomeClock {
    draft?: boolean;
    unresolvedImportDates?: Record<string, string>;
    text: string | undefined;
    zone: StoryZone | null;
    /** The worlds in Planetary time, for scenes on other worlds. */
    worlds?: readonly PlanetaryProfile[];
}

/** How a note is placed in time. */
export interface NoteTiming {
    unresolvedImport?: boolean;
    /** The home clock at the note's real moment, as a local Date for labels. */
    when?: Date;
    clock?: SceneClock;
    /**
     * A Time zone that names no zone, or one on another world: the note has no clock
     * to place or write a When on. Set with or without a When.
     */
    problem?: ZoneProblem;
    /** The clock the note is read on, known with or without a When. */
    readsOn?: ZoneReading;
}

/** The home clock of the book whose folder `sourcePath` is. */
export function homeClockForFolder(settings: Pick<RadialTimelineSettings, 'books' | 'planetaryProfiles'>, sourcePath: string): BookHomeClock {
    const folder = sourcePath.trim().replace(/\/+$/, '');
    const book = (settings.books ?? []).find(profile => profile.sourceFolder.trim().replace(/\/+$/, '') === folder); // SAFE: a vault without book profiles has no home clock
    return { ...(book?.unresolvedImportDates && { unresolvedImportDates: book.unresolvedImportDates }), text: book?.homeTimeZone, zone: homeZoneOf(book?.homeTimeZone, settings.planetaryProfiles), worlds: settings.planetaryProfiles };
}

/** The Place notes a note's Place property names, each with its Time zone as written. */
export function placeZoneNotes(app: App, settings: RadialTimelineSettings, file: Pick<TFile, 'path'>, metadata: Record<string, unknown>): PlaceZoneNote[] {
    const targets = placeLinkTargets(metadata.Place);
    if (targets.length === 0) return [];
    const mappings = getActiveFrontmatterMappings(settings);
    const notes: PlaceZoneNote[] = [];
    for (const target of targets) {
        const place = app.metadataCache.getFirstLinkpathDest(target, file.path);
        if (!place) continue;
        const raw = app.metadataCache.getFileCache(place)?.frontmatter;
        const fm = raw ? normalizeFrontmatterKeys(raw, mappings) : undefined;
        if (!fm || fm.Class !== 'Place') continue;
        const zone = fm[TIME_ZONE_KEY];
        notes.push({ name: place.basename, path: place.path, zoneText: typeof zone === 'string' && zone.trim() ? zone.trim() : null });
    }
    return notes;
}

/**
 * A note's When on its clock: the home clock at its real moment for labels, and
 * which zone it was read in. A Time zone that names no zone leaves the note
 * unplaced, with the problem said, rather than read on a clock the author didn't pick.
 */
export function readNoteTiming(metadata: Record<string, unknown>, places: readonly PlaceZoneNote[], home: BookHomeClock): NoteTiming {
    const whenText = toRawWhenValue(metadata.When);
    const choice = chooseSceneZone({ sceneZone: metadata[TIME_ZONE_KEY], places, homeTimeZone: home.text, worlds: home.worlds });
    if (isZoneProblem(choice)) return { problem: choice };
    if (!home.zone) return { problem: { problem: 'unknown-zone', text: home.text ?? '', source: 'home' } };
    const readsOn: ZoneReading = {
        zone: choice.zone, home: home.zone, away: !sameZone(choice.zone, home.zone),
        ...(choice.world ? { world: choice.world } : {}),
    };
    if (!whenText) return { readsOn };
    const id = home.unresolvedImportDates && readSceneId(metadata);
    const supplied = home.draft || (id && home.unresolvedImportDates?.[id] === whenText);
    if (supplied && !choice.world && !parseWhenClock(whenText, true)) return { readsOn, unresolvedImport: true };
    const read = readSceneTime(whenText, choice, home.zone, home.worlds);
    return read ? { when: read.when, clock: read.clock, readsOn } : { readsOn };
}
