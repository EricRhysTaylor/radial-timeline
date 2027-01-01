/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { DEFAULT_MARKER_FOLDER } from '../markers/markerFolder';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import type { BookProfile } from '../types/settings';
import { createBookId, getActiveBook, getOverlappingBook, normalizeBookProfile } from '../utils/books';
import { changeBookSetup, syncBookSetups } from '../utils/bookSetup';
import { thisComputerZoneName } from '../utils/timeZones';

/**
 * Add a book for a folder and make it the timeline's book: how an import's new
 * folder, a folder that is already a Radial Timeline book, or a book made from
 * Community joins Book Manager. A caller that has already told Community the
 * book's id passes that `id`; every other book gets a new one. `actCount` is the
 * new book's own, and `subplotColors` its ring colors; without them the book
 * starts with the active book's, as its act labels do.
 */
export async function addBookToManager(
    plugin: RadialTimelinePlugin,
    fields: Pick<BookProfile, 'title' | 'sourceFolder'> & Partial<Pick<BookProfile, 'id' | 'homeTimeZone' | 'unresolvedImportDates'>>,
    actCount?: number,
    subplotColors?: readonly string[]
): Promise<BookProfile> {
    const inside = getOverlappingBook(plugin.settings.books, fields.sourceFolder);
    if (inside) throw new Error(t('ui.onboardingModal.containsRegisteredBook', { title: inside.title }));
    // A new book starts on this computer's time zone; the author changes it on the book's card.
    // A book made from Community (it brings its id) starts with none, so its scene
    // times sync on the clock they went up on.
    const homeTimeZone = fields.homeTimeZone ?? (fields.id ? undefined : thisComputerZoneName()); // SAFE: only an import names both the id and the zone
    const newBook = normalizeBookProfile({ ...fields, markerFolder: DEFAULT_MARKER_FOLDER, id: fields.id ?? createBookId(), homeTimeZone }); // SAFE: only a book Community already knows by id brings its own
    const activeBefore = getActiveBook(plugin.settings)?.id;
    plugin.settings.books = [...(plugin.settings.books ?? []), newBook]; // SAFE: the first book seeds an empty list
    if (actCount !== undefined || subplotColors) {
        syncBookSetups(plugin.settings, activeBefore);
        changeBookSetup(plugin.settings, newBook.id, { ...(actCount !== undefined && { actCount }), ...(subplotColors && { subplotColors: [...subplotColors] }) });
    }
    await plugin.persistBookSettings();
    await plugin.showNewBook(newBook.id);
    return newBook;
}
