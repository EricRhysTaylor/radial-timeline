/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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
 *     keeps its key for every computer ("same_book").
 *   - No, a new book: the question is not asked again on this computer.
 *
 * While a question is open, the book's timeline is not sent: a timeline on the
 * new card would give it a history of its own, and Community could no longer
 * join the two. Nor is it sent before a check has read the book whole and had
 * Community's answer in this session (recognitionHoldFor): a check that ran
 * before Obsidian opened the vault, or failed offline, proves nothing. Open
 * questions are kept in Obsidian's local storage for this vault, so a restart
 * doesn't forget them.
 */

import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { CommunityShareError, assertStillSendable, postCommunityFunction, requireActiveConnection, syncCommunityProjects, timelineScanHold } from './communityShareClient';
import { COMMUNITY_UUID_RE } from './communityShareSettings';
import { communityBookKeys, rememberCommunityBookKey } from './bookKeys';
import { bookIfUnchanged, clearTitleChange, connectionIdNow, pluginBookTitle, requestTitleChange, type LabelChoice } from './bookTitle';
import { readerName } from './publicLabel';
import { bookDisconnectedNote, labelledBookDisconnectedNote } from './sharingWords';
import { bestMatchPerCard, bookCheckRequests, vaultBookSceneIds } from './pickVault';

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
/** Open questions, per vault and per computer (Obsidian's local storage). */
const OPEN_STORAGE = 'rt.community-share.open-book-matches';
/**
 * The books a check has settled in this session: read whole after Obsidian
 * opened the vault, and answered by Community. Memory only, so each session
 * starts with every book held.
 */
const settledBooks = new WeakMap<RadialTimelinePlugin, Set<string>>();
const checkInflight = new WeakMap<RadialTimelinePlugin, Promise<void>>();

function isBookMatch(value: unknown): value is BookMatch {
    const v = value as Partial<BookMatch> | null;
    return Boolean(v) && typeof v!.key === 'string' && typeof v!.project_id === 'string' && COMMUNITY_UUID_RE.test(v!.project_id)
        && typeof v!.title === 'string' && typeof v!.matched === 'number' && typeof v!.total === 'number';
}

function isMatchAnswer(value: unknown): value is { matches: BookMatch[] } {
    const matches = (value as { matches?: unknown } | null)?.matches;
    return Array.isArray(matches) && matches.every(isBookMatch);
}

// The key is checked when it is saved (rememberCommunityBookKey), so a key this
// computer can't use is reported as that, not as a failed join.
function isSameBookAnswer(value: unknown): value is { ok: true; project: { id: string; title: string; plugin_book_key?: string } } {
    const v = value as { ok?: unknown; project?: { id?: unknown; title?: unknown; plugin_book_key?: unknown } } | null;
    return v?.ok === true && typeof v.project?.id === 'string' && typeof v.project?.title === 'string'
        && (v.project.plugin_book_key === undefined || typeof v.project.plugin_book_key === 'string');
}

const pairKey = (match: Pick<BookMatch, 'key' | 'project_id'>) => `${match.key}\u0000${match.project_id}`;

function declinedPairs(plugin: RadialTimelinePlugin): Set<string> {
    const stored: unknown = plugin.app.loadLocalStorage?.(DECLINED_STORAGE);
    return new Set(Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []);
}

function saveOpenMatches(plugin: RadialTimelinePlugin, open: BookMatch[]): void {
    plugin.app.saveLocalStorage(OPEN_STORAGE, open);
}

/** The questions waiting for this vault's books. */
export function openBookMatches(plugin: RadialTimelinePlugin): BookMatch[] {
    const stored: unknown = plugin.app.loadLocalStorage?.(OPEN_STORAGE);
    return Array.isArray(stored) ? stored.filter(isBookMatch) : [];
}

/** The open question for one book, if any: its timeline waits for the answer. */
export function openBookMatchFor(plugin: RadialTimelinePlugin, bookKey: string): BookMatch | undefined {
    return openBookMatches(plugin).find(match => match.key === bookKey);
}

/**
 * Ask Community which of this vault's books it may already hold under another
 * key. Answers the questions that are new since the last check.
 *
 * A book read whole after Obsidian opened the vault takes Community's answer
 * and is settled for this session. A book read in part keeps any question it
 * had: a partial read that finds no match proves nothing.
 */
export async function checkBookRecognition(plugin: RadialTimelinePlugin): Promise<BookMatch[]> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
    // Before the read: a note read into Obsidian stays read.
    const readWhole = new Set(plugin.app.workspace?.layoutReady
        ? (plugin.settings.books ?? []) // SAFE: a vault with no books settles none
            .filter(book => book.id && book.sourceFolder && !timelineScanHold(plugin, book))
            .map(book => book.id)
        : []);
    // Every book's scene IDs, in as many requests as Community's limits need: a book past the first 10,000 IDs
    // in the vault is still checked (code fixes 2026-12-02).
    const books = (await vaultBookSceneIds(plugin, Infinity)).filter(book => book.scene_ids.length > 0);
    const keys = communityBookKeys(plugin);
    const found: BookMatch[] = [];
    for (const batch of bookCheckRequests(books)) {
        // Disconnect can land while the books are read, or between requests.
        assertStillSendable(plugin, connection, true, true);
        found.push(...(await postCommunityFunction(
            plugin,
            'community-book-recognize',
            { connection_id: connectionId, current_secret: currentSecret, action: 'match', books: batch.map(book => ({ ...book, key: keys.send(book.key) })) },
            isMatchAnswer,
            { code: 'book_recognize_failed', message: t('ui.communityShareSection.bookMatchFailed') },
            t('ui.communityShareSection.bookMatchFailed')
        )).matches.map(match => ({ ...match, key: keys.local(match.key) })));
    }
    const matches = bestMatchPerCard(found);
    const declined = declinedPairs(plugin);
    const before = openBookMatches(plugin);
    const answered = new Set(matches.map(pairKey));
    const open = [...matches, ...before.filter(match => !readWhole.has(match.key) && !answered.has(pairKey(match)))]
        .filter(match => !declined.has(pairKey(match)));
    saveOpenMatches(plugin, open);
    const settled = settledBooks.get(plugin) ?? new Set<string>();
    readWhole.forEach(key => settled.add(key));
    settledBooks.set(plugin, settled);
    const known = new Set(before.map(pairKey));
    return open.filter(match => !known.has(pairKey(match)));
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

/**
 * Why this book's timeline waits for book recognition, or null when it can go.
 * Runs the check first when none has settled the book this session; callers
 * at the same time share one check. A check that fails leaves the book held,
 * and the next sync tries again.
 */
export async function recognitionHoldFor(
    plugin: RadialTimelinePlugin,
    bookKey: string,
    notify: (text: string) => void
): Promise<{ kind: 'question'; match: BookMatch } | { kind: 'unchecked' } | null> {
    if (!settledBooks.get(plugin)?.has(bookKey)) {
        let inflight = checkInflight.get(plugin);
        if (!inflight) {
            inflight = checkBookRecognitionQuietly(plugin, notify).finally(() => checkInflight.delete(plugin));
            checkInflight.set(plugin, inflight);
        }
        await inflight;
    }
    const match = openBookMatchFor(plugin, bookKey);
    if (match) return { kind: 'question', match };
    return settledBooks.get(plugin)?.has(bookKey) ? null : { kind: 'unchecked' };
}

/**
 * After "Yes, same book": the title Community kept, and the error that stopped
 * the closing book-list sync (the book was deleted, Community was
 * disconnected, or the sync failed). The join itself succeeded.
 */
export interface SameBookResult {
    title: string;
    syncError?: unknown;
}

/** "Yes, same book": Community joins this vault's new card to the original. */
export async function answerSameBook(plugin: RadialTimelinePlugin, match: BookMatch): Promise<SameBookResult> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
    const original = plugin.settings.books?.find(book => book.id === match.key);
    const before = original && pluginBookTitle(plugin, original);
    // A website title can be longer than the 140 characters the plugin sends;
    // the question still confirms it whole.
    if (!before || !match.title.trim()) {
        throw new CommunityShareError('book_not_in_vault', t('ui.communityShareSection.bookMatchGone'));
    }
    // The request the match came from: the batch holding this book, so a book past the vault's first 10,000
    // scene IDs is sent with its own IDs (code review 2026-12-11).
    const books = bookCheckRequests((await vaultBookSceneIds(plugin, Infinity)).filter(book => book.scene_ids.length > 0))
        .find(request => request.some(book => book.key === match.key && book.scene_ids.length > 0));
    if (!books) {
        throw new CommunityShareError('book_not_in_vault', t('ui.communityShareSection.bookMatchGone'));
    }
    const keys = communityBookKeys(plugin);
    // Disconnect can land while the books are read.
    assertStillSendable(plugin, connection, true, true);
    const answer = await postCommunityFunction(
        plugin,
        'community-book-recognize',
        {
            connection_id: connectionId, current_secret: currentSecret, action: 'same_book',
            key: keys.send(match.key), project_id: match.project_id, expected_title: match.title, retain_book_key: true,
            books: books.map(book => ({ ...book, key: keys.send(book.key) }))
        },
        isSameBookAnswer,
        { code: 'book_join_failed', message: t('ui.communityShareSection.bookJoinFailed') },
        t('ui.communityShareSection.bookJoinFailed')
    );
    if (answer.project.id !== match.project_id) {
        throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
    }
    // Community has joined the books and retired this computer's fresh key.
    // The original key it returned is now this book's only link to the
    // original card, so save it before any later check can stop here, under
    // the profile that asked. (Older servers move the fresh key onto the
    // original instead and return none.)
    if (answer.project.plugin_book_key !== undefined) {
        try {
            rememberCommunityBookKey(plugin, connection.profileId ?? '', match.key, answer.project.plugin_book_key); // SAFE: an active connection always carries its profile; '' is refused inside
        } catch (error) {
            // The fresh key is already retired, so answering again can't help:
            // the pair is recorded like "No, a new book", so the next check
            // doesn't ask it again, and the notice says the link wasn't made.
            declineBookMatch(plugin, match);
            throw error;
        }
    }
    saveOpenMatches(plugin, openBookMatches(plugin).filter(open => open.key !== match.key));
    const book = plugin.settings.books?.find(candidate => candidate.id === match.key);
    // Community keeps the original card's name; the vault keeps its own
    // Publish Title. A difference shows in Settings → Publish, where the author
    // can send this vault's name. Nothing here renames the vault's book. A
    // title the author edited while the request was out keeps its rename
    // request.
    if (book && pluginBookTitle(plugin, book) === before) clearTitleChange(plugin, book.id);
    await plugin.saveSettings();
    // The books are joined from here on: whatever stops the closing sync is
    // reported after the join, never instead of it.
    try {
        if (!book) throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
        // Disconnect can land while the answer is out: the link is saved, nothing more is sent.
        assertStillSendable(plugin, connection, true, true);
        await syncCommunityProjects(plugin, { connectionId });
        return { title: match.title };
    } catch (syncError) {
        return { title: match.title, syncError };
    }
}

/**
 * Send this vault's public name for a book to Community, by book key. The
 * author asks for it in Settings → Publish when Community shows another name.
 * `shown` is the name on the Send button: a name changed since is refused.
 * `overLabel` is what the author saw when that name is the Title an old Public
 * label is kept in front of.
 */
export async function sendPublicTitle(plugin: RadialTimelinePlugin, bookId: string, shown: string, overLabel?: LabelChoice): Promise<void> {
    // Taken at the click: this send may wait behind another, and the connection can change meanwhile.
    const connectionId = overLabel?.connectionId === undefined ? connectionIdNow(plugin) : overLabel.connectionId;
    const book = plugin.settings.books?.find(candidate => candidate.id === bookId);
    const title = overLabel ? await bookIfUnchanged(plugin, overLabel) && readerName(overLabel.title) : book && pluginBookTitle(plugin, book);
    if (!book || !title || title !== shown || openBookMatchFor(plugin, bookId)) {
        throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
    }
    if (!overLabel) requestTitleChange(plugin, book, title);
    const answer = await syncCommunityProjects(plugin, { connectionId, ...(overLabel ? { titleOverLabel: overLabel, ...(overLabel.asNewBook ? { shareAsNewBookKey: bookId } : {}) } : {}) });
    // The answer names books by this vault's own ids (syncCommunityProjects).
    const disconnected = answer.disconnected?.find(row => row.book_key === bookId);
    if (disconnected) {
        // After Use as Title the label is the Title: its Send is gone, and Keep timeline updated can send the book.
        const sendIsThere = overLabel && overLabel.title !== overLabel.label;
        throw new CommunityShareError('book_disconnected', (sendIsThere ? labelledBookDisconnectedNote : bookDisconnectedNote)(disconnected.at));
    }
    if (!answer.projects.some(project => project.book_key === bookId && project.title === title)) {
        throw new CommunityShareError('title_not_synced', t('ui.communityShareSection.titleNotSynced'));
    }
}

/** "No, a new book": not asked again on this computer. */
export function declineBookMatch(plugin: RadialTimelinePlugin, match: BookMatch): void {
    const declined = declinedPairs(plugin);
    declined.add(pairKey(match));
    plugin.app.saveLocalStorage(DECLINED_STORAGE, [...declined]);
    saveOpenMatches(plugin, openBookMatches(plugin).filter(open => open.key !== match.key));
}
