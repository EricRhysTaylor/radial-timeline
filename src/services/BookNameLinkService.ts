/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Where a book's public name is set: Settings → Publish → Book details
 * (Decision 2026-12-14, "One home for a book's public name"). Community's
 * My Books links here with
 *
 *   obsidian://radial-timeline-book-name?book=<the book's Community key>
 *
 * and the Community tab's book line opens the same place. Opening it writes
 * nothing; it makes the book the active one, so Publish shows that book.
 */

import { Notice, type ObsidianProtocolData } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { communityBookKeys, validBookKey } from '../communityShare/bookKeys';
import { t } from '../i18n';
import { openSettingsTab } from '../utils/obsidianInternals';

export const BOOK_NAME_PROTOCOL_ACTION = 'radial-timeline-book-name';
/** The Publish workspace that holds Title, Subtitle, Author and Description. */
export const PUBLISH_BOOK_DETAILS_SECTION_KEY = 'book-details';

/** The vault book a link names: by its Community key, which may be another computer's. */
export function bookNameLinkBook(plugin: RadialTimelinePlugin, params: Readonly<Record<string, string | undefined>>): string | null {
    const key = params.book?.trim();
    if (!validBookKey(key)) return null;
    const id = communityBookKeys(plugin).local(key);
    return plugin.settings.books?.some(book => book.id === id) ? id : null;
}

/** Open Settings → Publish → Book details for a book. */
export async function openBookNameSettings(plugin: RadialTimelinePlugin, bookId: string): Promise<void> {
    if (plugin.settings.activeBookId !== bookId) await plugin.setActiveBookId(bookId);
    const settingsTab = plugin.settingsTab;
    settingsTab?.setActiveTab('publishing');
    if (!openSettingsTab(plugin.app)) return;
    // The pane restores its last tab as it opens, so the section is revealed once it has.
    window.setTimeout(() => settingsTab?.revealSettingsSection('publishing', PUBLISH_BOOK_DETAILS_SECTION_KEY, { force: true }), 80);
}

/** Register the link once, on plugin load. */
export function registerBookNameLink(plugin: RadialTimelinePlugin): void {
    plugin.registerObsidianProtocolHandler(BOOK_NAME_PROTOCOL_ACTION, (params: ObsidianProtocolData) => {
        const bookId = bookNameLinkBook(plugin, params);
        if (!bookId) {
            new Notice(t('ui.bookNameLink.notInVault'));
            return;
        }
        void openBookNameSettings(plugin, bookId);
    });
}
