/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Shared scene-note collection for timeline tools.
 * This keeps Audit and Timeline Order aligned on the same scoped scene files.
 */

import type { TFile, Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { SceneData } from '../sceneAnalysis/types';
import { compareScenesByOrder, getAllSceneData } from '../sceneAnalysis/data';
import type { TimelineItem } from '../types';
import { parseWhenField, toRawWhenValue } from '../utils/date';
import { readSceneId } from '../utils/sceneIds';
import type { PlaceZoneNote, SceneClock, ZoneProblem, ZoneReading } from '../utils/sceneClock';
import { homeClockForFolder, placeZoneNotes, readNoteTiming, type BookHomeClock } from '../utils/sceneTiming';

export interface SharedSceneNote {
    file: TFile;
    frontmatter: Record<string, unknown>;
    body: string;
    manuscriptOrderIndex: number;
    title: string;
    path: string;
    sceneId: string;
    rawWhen: string | null;
    /**
     * The When as written, on the scene's own clock: what the scene's text and
     * time of day are read against. Never compare two for order: use `clock.moment`.
     */
    parsedWhen: Date | null;
    whenParseIssue: 'missing_when' | 'invalid_when' | null;
    /** The book's home clock at the scene's real moment: where the Chronologue and the scaffold place it. */
    homeWhen: Date | null;
    /** How the When is placed in time; null when the scene isn't placed (no When, one that can't be read, or a zone problem). */
    clock: SceneClock | null;
    /** The clock the scene is read on, with or without a When: what a new When is written on. */
    readsOn?: ZoneReading;
    /** A Time zone (the scene's, its Place note's or the book's) that names no zone. */
    timeZoneProblem?: ZoneProblem;
    summary: string;
    synopsis: string;
}

function normalizeText(value: unknown): string {
    if (Array.isArray(value)) return value.map((entry) => String(entry)).join('\n').trim();
    if (typeof value === 'string') return value.trim();
    return '';
}

export function parseSharedSceneWhen(rawWhen: string | null): Date | null {
    if (!rawWhen) return null;
    return parseWhenField(rawWhen);
}

/** The clocks scenes are read on: the book's home, and each scene's Place notes. */
export interface SceneClockContext {
    home: BookHomeClock;
    placesOf: (scene: SceneData) => PlaceZoneNote[];
}

export function mapSceneDataToSharedSceneNotes(sceneData: SceneData[], clocks: SceneClockContext): SharedSceneNote[] {
    return sceneData
        .slice()
        .sort(compareScenesByOrder)
        .map((scene, manuscriptOrderIndex) => {
            const rawWhen = toRawWhenValue(scene.frontmatter.When);
            // The same reading the timeline makes (utils/sceneTiming).
            const timing = readNoteTiming(scene.frontmatter, clocks.placesOf(scene), clocks.home);
            // A When on another world's calendar reads on its zone: its local clock is the date as written.
            const parsedWhen = timing.clock?.worldWhen ? timing.clock.local : clocks.home.strictImportDates && !timing.when ? null : parseSharedSceneWhen(rawWhen);
            const whenParseIssue = rawWhen === null
                ? 'missing_when'
                : parsedWhen === null
                    ? 'invalid_when'
                    : null;

            return {
                file: scene.file,
                frontmatter: scene.frontmatter,
                body: scene.body,
                manuscriptOrderIndex,
                title: scene.file.basename,
                path: scene.file.path,
                sceneId: readSceneId(scene.frontmatter) || scene.file.path,
                rawWhen,
                parsedWhen,
                whenParseIssue,
                homeWhen: timing.when ?? null,
                clock: timing.clock ?? null,
                readsOn: timing.readsOn,
                timeZoneProblem: timing.problem,
                summary: normalizeText(scene.frontmatter.Summary),
                synopsis: normalizeText(scene.frontmatter.Synopsis)
            };
        });
}

export async function loadScopedSceneNotes(
    plugin: RadialTimelinePlugin,
    vault: Vault = plugin.app.vault
): Promise<SharedSceneNote[]> {
    const sceneData = await getAllSceneData(plugin, vault);
    return mapSceneDataToSharedSceneNotes(sceneData, {
        home: homeClockForFolder(plugin.settings, plugin.settings.sourcePath),
        placesOf: scene => placeZoneNotes(plugin.app, plugin.settings, scene.file, scene.frontmatter)
    });
}

export function mapSharedSceneNoteToTimelineItem(note: SharedSceneNote): TimelineItem {
    return {
        title: note.title,
        date: note.rawWhen ?? '',
        path: note.path,
        sceneId: note.sceneId,
        synopsis: note.synopsis || undefined,
        Summary: note.summary || undefined,
        // The timeline's reading: the home clock, the real moment, the scene's own clock.
        when: note.homeWhen ?? undefined,
        moment: note.clock?.moment,
        clock: note.clock ?? undefined,
        readsOn: note.readsOn,
        timeZoneProblem: note.timeZoneProblem,
        missingWhen: note.homeWhen === null,
        itemType: 'Scene',
        rawFrontmatter: note.frontmatter
    };
}

export function mapSharedSceneNotesToTimelineItems(notes: SharedSceneNote[]): TimelineItem[] {
    return notes.map(mapSharedSceneNoteToTimelineItem);
}

export function buildSharedSceneNoteFileMap(notes: SharedSceneNote[]): Map<string, TFile> {
    return new Map(notes.map((note) => [note.path, note.file]));
}
