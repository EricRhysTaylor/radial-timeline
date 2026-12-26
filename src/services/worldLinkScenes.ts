/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * The vault side of a world's link through two scenes (utils/worldLink): the
 * scenes a book offers, a link's two scenes as they are now, and links that follow
 * a renamed scene. It reads scene notes and writes only the plugin's settings.
 */

import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile, WorldLinkScene } from '../types';
import { getBookIdForPath } from '../utils/books';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { isPathInExplicitFolderScope } from '../utils/pathScope';
import { homeClockForFolder, placeZoneNotes } from '../utils/sceneTiming';
import { readOtherEnd, readWorldEnd, renameWorldLinkScenes, worldIdsOf, worldsToLinkThrough, type LinkSceneNote } from '../utils/worldLink';
import { compareNaturalCased } from '../utils/prefixOrder';

/** What reading scenes for a link needs: the vault and the settings. */
type LinkReader = Pick<RadialTimelinePlugin, 'app' | 'settings'>;

/** A scene note as a link reads it, in its own book. Null for a note that isn't a scene. */
export function linkSceneNote(plugin: LinkReader, file: TFile): LinkSceneNote | null {
    const settings = plugin.settings;
    const raw = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!raw || raw.Class !== 'Scene') return null;
    const frontmatter = normalizeFrontmatterKeys(raw, getActiveFrontmatterMappings(settings));
    const book = settings.books.find(profile => profile.id === getBookIdForPath(settings.books, file.path));
    return {
        path: file.path, title: file.basename, frontmatter,
        places: placeZoneNotes(plugin.app, settings, file, frontmatter),
        home: homeClockForFolder(settings, book?.sourceFolder ?? ''), // SAFE: a scene in no book reads on the floating clock, as the timeline reads it
    };
}

/** The scenes of the book in `folder`, in name order (scene numbers first: 4 Launch before 18 Landing). */
export function bookLinkNotes(plugin: LinkReader, folder: string): LinkSceneNote[] {
    return plugin.app.vault.getMarkdownFiles()
        .filter(file => isPathInExplicitFolderScope(file.path, folder))
        .sort((a, b) => compareNaturalCased(a.basename, b.basename))
        .flatMap(file => {
            const note = linkSceneNote(plugin, file);
            return note ? [note] : [];
        });
}

/** The folder of the book `path` is in, else the active book's. */
export function bookFolderOf(plugin: LinkReader, path: string): string {
    const settings = plugin.settings;
    const book = settings.books.find(item => item.id === getBookIdForPath(settings.books, path));
    return book?.sourceFolder ?? settings.sourcePath; // SAFE: a scene in no book offers the active book's scenes
}

/**
 * The worlds the timeline's right-click menu offers to link through `file`: its own
 * world, or for a scene on Earth each world its book uses. None for a book set only
 * on Earth, or a note that isn't a scene.
 */
export function worldsToLinkThroughFile(plugin: LinkReader, file: TFile): PlanetaryProfile[] {
    const profiles = plugin.settings.planetaryProfiles ?? []; // SAFE: a vault with no profiles has no worlds
    if (!profiles.length) return [];
    const note = linkSceneNote(plugin, file);
    if (!note) return [];
    return worldsToLinkThrough(note, () => bookWorldIds(plugin, bookFolderOf(plugin, file.path), profiles), profiles);
}

/**
 * Per book folder: the worlds its scenes are on, so a right-click reads the book
 * once, not every time. Forgotten whenever a note changes, goes or is renamed
 * (registerWorldLinkRenames), and read again when the worlds, books or property
 * names change. Kept only while those events are watched.
 */
const bookWorldsCache = new Map<string, { key: string; worlds: ReadonlySet<string> }>();
let bookWorldsWatched = false;

function bookWorldIds(plugin: LinkReader, folder: string, profiles: readonly PlanetaryProfile[]): ReadonlySet<string> {
    const key = JSON.stringify([profiles, plugin.settings.books, getActiveFrontmatterMappings(plugin.settings)]);
    const kept = bookWorldsWatched ? bookWorldsCache.get(folder) : undefined;
    if (kept?.key === key) return kept.worlds;
    const worlds = worldIdsOf(bookLinkNotes(plugin, folder), profiles);
    if (bookWorldsWatched) bookWorldsCache.set(folder, { key, worlds });
    return worlds;
}

/**
 * The book whose scenes Planetary time offers for a world's link: the book of the
 * scene it was linked through, so a link made from another book can be edited, else
 * the active book.
 */
export function linkBookFolder(plugin: RadialTimelinePlugin, profile: PlanetaryProfile): string {
    const settings = plugin.settings;
    const linked = profile.link ? settings.books.find(book => book.id === getBookIdForPath(settings.books, profile.link?.world.path ?? '')) : undefined; // SAFE: checked just before
    return linked?.sourceFolder ?? settings.sourcePath; // SAFE: a world not linked through a book's scene offers the active book's scenes
}

/** One end of a world's link as it is now: null when the note is gone or no longer a scene, `'unplaced'` when it can no longer be that end. */
export type LinkEndNow = WorldLinkScene | null | 'unplaced';

/** A world's two link scenes as they are now, read the way the link read them. */
export function linkScenesNow(plugin: RadialTimelinePlugin, profile: PlanetaryProfile): { world: LinkEndNow; other: LinkEndNow } | null {
    const link = profile.link;
    if (!link) return null;
    const profiles = plugin.settings.planetaryProfiles ?? []; // SAFE: a vault with no profiles has no worlds
    const read = (path: string, end: 'world' | 'other'): LinkEndNow => {
        const file = plugin.app.vault.getAbstractFileByPath(path);
        const note = file instanceof TFile ? linkSceneNote(plugin, file) : null;
        if (!note) return null;
        const scene = end === 'world' ? readWorldEnd(note, profiles, profile.id) : readOtherEnd(note, profiles, profile.id);
        return scene ?? 'unplaced';
    };
    return { world: read(link.world.path, 'world'), other: read(link.other.path, 'other') };
}

/**
 * A link scene renamed or moved: the link follows it, so it is never "no longer in
 * the book" for a new name. Any note changed, deleted or renamed: the worlds each
 * book uses are read again at the next right-click.
 */
export function registerWorldLinkRenames(plugin: RadialTimelinePlugin): void {
    const forget = () => bookWorldsCache.clear();
    bookWorldsWatched = true;
    forget();
    plugin.register(() => {
        bookWorldsWatched = false;
        forget();
    });
    plugin.registerEvent(plugin.app.metadataCache.on('changed', forget));
    plugin.registerEvent(plugin.app.vault.on('delete', forget));
    plugin.registerEvent(plugin.app.vault.on('rename', (file, oldPath) => {
        forget();
        if (!(file instanceof TFile)) return;
        const profiles = plugin.settings.planetaryProfiles ?? []; // SAFE: a vault with no profiles has no links
        if (renameWorldLinkScenes(profiles, oldPath, file.path, file.basename)) {
            void plugin.saveSettings().catch(error => console.warn('[Radial Timeline] Could not save a renamed link scene:', error));
        }
    }));
}
