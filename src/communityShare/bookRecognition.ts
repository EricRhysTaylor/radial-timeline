/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * "Is this <book> on Community?" (Pick your vault design, Command Center/Agent
 * Runs/2026-12-01 Pick your vault - design.md).
 *
 * A book's key lives only in this vault's settings file. When that file comes
 * up fresh (a computer that opened the vault before Obsidian Sync brought it),
 * each book gets a new key, and Community makes a new private card for it
 * while the original card, with its readers, releases and notes, waits under
 * the old key. The scene IDs are in the notes themselves and don't change, so
 * after each book-list sync Radial Timeline asks Community whether a book it
 * doesn't know matches one it does (community-book-recognize, "match"). The
 * author answers once in Settings → Community:
 *   - Yes, same book: Community joins the new card to the original, which
 *     takes this vault's key ("same_book").
 *   - No, a new book: the question is not asked again on this computer.
 *
 * While a question is open, the book's timeline is not sent: a timeline on the
 * new card would give it a history of its own, and Community could no longer
 * join the two.
 */

import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { CommunityShareError, postCommunityFunction, requireActiveConnection, syncCommunityProjects } from './communityShareClient';
import { COMMUNITY_UUID_RE } from './communityShareSettings';
import { vaultBookSceneIds } from './pickVault';

export interface BookMatch {
    /** This vault's book key. */
    key: string;
    /** The Community book it matches. */
    project_id: string;
    title: string;
    /** How many of that book's timeline scenes are in this vault's book. */
    matched: number;
    total: number;
}

const DECLINED_STORAGE = 'rt.community-share.declined-book-matches';
const openMatches = new WeakMap<RadialTimelinePlugin, BookMatch[]>();

function isBookMatch(value: unknown): value is BookMatch {
    const v = value as Partial<BookMatch> | null;
    return Boolean(v) && typeof v!.key === 'string' && typeof v!.project_id === 'string' && COMMUNITY_UUID_RE.test(v!.project_id)
        && typeof v!.title === 'string' && typeof v!.matched === 'number' && typeof v!.total === 'number';
}

function isMatchAnswer(value: unknown): value is { matches: BookMatch[] } {
    const matches = (value as { matches?: unknown } | null)?.matches;
    return Array.isArray(matches) && matches.every(isBookMatch);
}

function isSameBookAnswer(value: unknown): value is { ok: true; project: { id: string; title: string } } {
    const v = value as { ok?: unknown; project?: { id?: unknown; title?: unknown } } | null;
    return v?.ok === true && typeof v.project?.id === 'string' && typeof v.project?.title === 'string';
}

const pairKey = (match: Pick<BookMatch, 'key' | 'project_id'>) => `${match.key}\u0000${match.project_id}`;

function declinedPairs(plugin: RadialTimelinePlugin): Set<string> {
    const stored: unknown = plugin.app.loadLocalStorage?.(DECLINED_STORAGE);
    return new Set(Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []);
}

/** The questions waiting for this vault's books. */
export function openBookMatches(plugin: RadialTimelinePlugin): BookMatch[] {
    return openMatches.get(plugin) ?? [];
}

/** The open question for one book, if any: its timeline waits for the answer. */
export function openBookMatchFor(plugin: RadialTimelinePlugin, bookKey: string): BookMatch | undefined {
    return openBookMatches(plugin).find(match => match.key === bookKey);
}

/**
 * Ask Community which of this vault's books it may already hold under another
 * key. Answers the questions that are new since the last check.
 */
export async function checkBookRecognition(plugin: RadialTimelinePlugin): Promise<BookMatch[]> {
    const { connectionId, currentSecret } = await requireActiveConnection(plugin, true);
    const books = (await vaultBookSceneIds(plugin)).filter(book => book.scene_ids.length > 0);
    if (!books.length) {
        openMatches.set(plugin, []);
        return [];
    }
    const answer = await postCommunityFunction(
        plugin,
        'community-book-recognize',
        { connection_id: connectionId, current_secret: currentSecret, action: 'match', books },
        isMatchAnswer,
        { code: 'book_recognize_failed', message: t('ui.communityShareSection.bookMatchFailed') },
        t('ui.communityShareSection.bookMatchFailed')
    );
    const declined = declinedPairs(plugin);
    const before = new Set(openBookMatches(plugin).map(pairKey));
    const open = answer.matches.filter(match => !declined.has(pairKey(match)));
    openMatches.set(plugin, open);
    return open.filter(match => !before.has(pairKey(match)));
}

/** Book recognition after a book-list sync: never fails the sync, and notes a new question once. */
export async function checkBookRecognitionQuietly(plugin: RadialTimelinePlugin, notify: (text: string) => void): Promise<void> {
    try {
        const fresh = await checkBookRecognition(plugin);
        const [first] = fresh;
        if (first) notify(t('ui.communityShareSection.bookMatchNotice', { title: first.title }));
    } catch (error) {
        console.warn('Community book recognition skipped:', error instanceof Error ? error.message : error);
    }
}

/** "Yes, same book": Community joins this vault's new card to the original. */
export async function answerSameBook(plugin: RadialTimelinePlugin, match: BookMatch): Promise<string> {
    const { connectionId, currentSecret } = await requireActiveConnection(plugin, true);
    const books = await vaultBookSceneIds(plugin);
    if (!books.some(book => book.key === match.key)) {
        throw new CommunityShareError('book_not_in_vault', t('ui.communityShareSection.bookMatchGone'));
    }
    const answer = await postCommunityFunction(
        plugin,
        'community-book-recognize',
        {
            connection_id: connectionId, current_secret: currentSecret, action: 'same_book',
            key: match.key, project_id: match.project_id, books
        },
        isSameBookAnswer,
        { code: 'book_join_failed', message: t('ui.communityShareSection.bookJoinFailed') },
        t('ui.communityShareSection.bookJoinFailed')
    );
    openMatches.set(plugin, openBookMatches(plugin).filter(open => open.key !== match.key));
    // The book list again, so this vault's record of its books follows the join.
    await syncCommunityProjects(plugin);
    return answer.project.title;
}

/** "No, a new book": not asked again on this computer. */
export function declineBookMatch(plugin: RadialTimelinePlugin, match: BookMatch): void {
    const declined = declinedPairs(plugin);
    declined.add(pairKey(match));
    plugin.app.saveLocalStorage(DECLINED_STORAGE, [...declined]);
    openMatches.set(plugin, openBookMatches(plugin).filter(open => open.key !== match.key));
}
