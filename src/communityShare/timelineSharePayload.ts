/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * What leaves the vault when a timeline is shared from Settings → Community.
 *
 * An allow-list, built field by field. Sharing sends only what the website
 * reads: the structure and the details held for reveal. Nothing else on a
 * TimelineItem can follow, including the note's path, the rest of its
 * frontmatter, and the plugin's folders and settings.
 *
 * Scene text is not on a TimelineItem, and this builder could not send it if it
 * were: the rule is enforced by what is listed here, not by what is left out.
 *
 * Every text field that is sent (title, synopsis, act, chapter, subplots, cast,
 * status, publish stage and the book's title, subtitle and author) goes through
 * `linkText` first, so no link target leaves: a vault link leaves as the name
 * the reader sees, a web link as its shown text, and an attachment embed not
 * at all. See `linkText` for each form.
 */

import type { BookMeta, BookProfile, TimelineItem } from '../types';
import { TIMELINE_DATA_EXPORT_SCHEMA_VERSION, wallClockWhen } from '../services/export/timelineExportFormat';
import { publicBookTitle } from '../utils/publicBookTitle';
import { compareManuscriptTitles } from '../utils/sceneHelpers';
import { isOpaqueSceneId } from '../utils/sceneIds';
import { isNarrationValue } from '../utils/pov';
import { bookChapterContext, buildTimelineChapterResolverItems, resolveChapters } from '../utils/timelineChapters';

export interface TimelineShareItem {
    itemType: 'Scene';
    title?: string;
    /** Only an opaque generated id. An id an author typed can carry a title. */
    sceneId?: string;
    when?: string;
    date?: string;
    subplot: string[];
    act?: string;
    actNumber?: number;
    /**
     * The scene's chapter title, from the book's Chapter source (the `Chapter`
     * property or a folder's own name, never its path), resolved as every
     * other chapter surface resolves it. Absent when the scene is in no
     * chapter. The website starts a chapter where the title changes from one
     * scene to the next, so a split folder reads as it does in Timetable.
     */
    chapter?: string;
    number?: number;
    /**
     * The scene's narration override (`Narration:`, or a legacy `POV:` not yet
     * migrated), sent only when it names a mode or count, never a character.
     * The wire name stays `pov`: the server reads it as the scene's povMode.
     */
    pov?: string;
    Character?: string[];
    synopsis?: string;
    status?: string | string[];
    'Publish Stage'?: string;
}

export interface TimelineSharePayload {
    schemaVersion: string;
    exportedAt: string;
    exportId: string;
    generator: 'Radial Timeline';
    pluginVersion: string;
    context: { bookTitle: string; itemCount: number };
    bookMeta: { title: string; subtitle?: string; author?: string };
    renderConfig: { actCount?: number };
    items: TimelineShareItem[];
}

export interface BuildTimelineSharePayloadParams {
    items: TimelineItem[];
    bookMeta: BookMeta | null;
    /** `sourceFolder` and `chapterSource` give the book's Chapter source; without them, the `Chapter` property. */
    book: Pick<BookProfile, 'title' | 'publicLabel'> & Partial<Pick<BookProfile, 'sourceFolder' | 'chapterSource'>>;
    /** Names a book with an old Public label (nameToSend). Every other book is named by publicBookTitle. */
    labelledTitle?: string;
    actCount?: number;
    pluginVersion: string;
    exportId: string;
    now: Date;
    /** From `sceneIdHolders`. Without it, nothing is known of earlier sends. */
    sceneIdHolders?: Readonly<Record<string, string>>;
}

const WIKILINK = /(!?)\[\[([^\][|]*)(?:\|([^\][]*))?\]\]/g;
/** Any markdown link or image: `[shown](target)`, `[shown](<target with spaces>)`, `![alt](target)`.
 * A bare target may hold balanced parentheses, as in `wiki/Foo_(bar)`, so the
 * link ends at its own closing parenthesis rather than the first one. */
const MARKDOWN_LINK = /(!?)\[([^\]]*)\]\((?:<[^>]*>|(?:[^()]|\([^()]*\))*)\)/g;
/** File types Obsidian embeds as media rather than as a note. Their embeds carry nothing a reader reads. */
const ATTACHMENT = /\.(?:png|jpe?g|gif|bmp|svg|webp|avif|heic|tiff?|mp3|wav|m4a|ogg|3gp|flac|webm|mp4|ogv|mov|mkv|pdf)$/i;

/**
 * Stands in for a removed embed until the spaces around it close up: U+FFFC,
 * Unicode's own placeholder for a removed embedded object. A control character
 * here would put one in the regular expression below, which Obsidian's
 * community review flags.
 */
const REMOVED = '\uFFFC';

function markdownTarget(link: string): string {
    const open = link.lastIndexOf('](');
    const target = link.slice(open + 2, -1).trim();
    const bare = target.startsWith('<') ? target.slice(1, target.indexOf('>')) : target.split(/\s+/)[0];
    return bare.split(/[?#]/)[0];
}

/**
 * Text as the reader sees it in Obsidian, with no link target left in it. The
 * authored form of a link carries its target, which can be a folder path in
 * the vault (`[[People/Mira]]`, `[Mira](People/Mira.md)`) or a web address,
 * so every link leaves as its shown text and never as the link itself:
 *
 * - `[[People/Mira]]` and `[[Mira#Bio]]` leave as `Mira`; `[[People/Mira|M.]]` as `M.`.
 * - A note embed `![[Letters/Note]]` leaves as its alias or the note's name.
 * - An attachment embed (`![[map.png]]`, `![alt](scan.pdf)`) is removed: it
 *   shows a picture or a file, not words, and its name is often a path or a
 *   camera file name.
 * - A markdown link, to a note or to the web, leaves as its shown text. No URL
 *   in link form leaves the vault.
 */
export function linkText(text: string): string {
    return text
        .replace(WIKILINK, (_match: string, embed: string, target: string, alias?: string) => {
            const [path, heading = ''] = target.split('#');
            if (embed && ATTACHMENT.test(path.trim())) return REMOVED;
            const shown = alias?.trim();
            if (shown) return shown;
            const note = path.split('/').pop() ?? ''; // SAFE: split always yields at least one segment
            return (note.replace(/\.md$/i, '').trim() || heading.trim());
        })
        .replace(MARKDOWN_LINK, (match: string, embed: string, shown: string) => (
            embed && ATTACHMENT.test(markdownTarget(match)) ? REMOVED : shown.trim()
        ))
        .replace(/[ \t]*\uFFFC[ \t]*/g, ' ')
        .trim();
}

function sharedText(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const text = linkText(value);
    return text.length > 0 ? text : undefined;
}

function textList(value: unknown): string[] {
    const values = Array.isArray(value) ? value : [value];
    return values
        .filter((entry): entry is string => typeof entry === 'string')
        .map(linkText)
        .filter(entry => entry.length > 0);
}

/** One row per scene: the renderer's input repeats a scene for each of its subplots. */
function scenesOf(items: TimelineItem[]): TimelineItem[][] {
    const groups = new Map<string, TimelineItem[]>();
    const scenes: TimelineItem[][] = [];
    for (const item of items) {
        if (item.itemType !== undefined && item.itemType !== 'Scene') continue;
        const rows = item.path ? groups.get(item.path) : undefined;
        if (rows) {
            rows.push(item);
            continue;
        }
        const next = [item];
        scenes.push(next);
        if (item.path) groups.set(item.path, next);
    }
    return scenes;
}

/**
 * Which note sends each scene id, as id → note path.
 *
 * A duplicated note keeps its `scn_` id, and the website groups scenes by id:
 * two scenes on one id either merge into one or make every sync fail. So each
 * id goes out on one scene only. The note that carried it in the last send
 * keeps it, so the website still matches the original and its reveal; the
 * copy goes without an id, placed by position, until the YAML audit's Fix
 * duplicate IDs gives it its own. If the owner is unknown and duplicates
 * exist, the caller must stop the share rather than guess.
 *
 * `previous` is this result from the last send. The paths stay in plugin data
 * and never leave the vault: the payload carries only the ids.
 */
function sceneIdCarriers(items: TimelineItem[]): Map<string, string[]> {
    const carriers = new Map<string, string[]>();
    for (const [item] of scenesOf(items)) {
        const id = item.sceneId;
        if (!id || !item.path || !isOpaqueSceneId(id)) continue;
        const paths = carriers.get(id);
        if (paths) paths.push(item.path);
        else carriers.set(id, [item.path]);
    }
    return carriers;
}

/** Do not guess which duplicate owns an ID when its last carrier is unknown. */
export function hasAmbiguousSceneIdHolders(items: TimelineItem[], previous: Readonly<Record<string, string>> = {}): boolean {
    for (const [id, paths] of sceneIdCarriers(items)) {
        if (paths.length > 1 && !paths.includes(previous[id])) return true;
    }
    return false;
}

export function sceneIdHolders(
    items: TimelineItem[],
    previous: Readonly<Record<string, string>> = {}
): Record<string, string> {
    const holders: Record<string, string> = {};
    for (const [id, paths] of sceneIdCarriers(items)) {
        const kept = previous[id];
        holders[id] = kept && paths.includes(kept) ? kept : paths[0];
    }
    return holders;
}

/** One scene note of a book, in manuscript order. */
export interface TimelineSceneNote {
    path: string;
    /** The note's name, as the timeline shows it. Stays in the vault. */
    title: string;
    /** The scene's id, only when this note is the one that sends it (see `sceneIdHolders`). */
    sceneId?: string;
    /** Why this note sends no id: it has no generated id, or another note carries the same one. */
    idProblem?: 'missing' | 'duplicate';
}

/**
 * The book's scene notes with the id each one sends, by the timeline's own
 * rule: an id goes out on one note only, and never when its owner is a guess.
 * A scene release names its scene by this id, so it reads the same list.
 */
export function timelineSceneNotes(items: TimelineItem[], previous: Readonly<Record<string, string>> = {}): TimelineSceneNote[] {
    const carriers = sceneIdCarriers(items);
    const holders = sceneIdHolders(items, previous);
    const notes: TimelineSceneNote[] = [];
    for (const [item] of scenesOf(items)) {
        if (!item.path) continue;
        const note = { path: item.path, title: item.title || item.path };
        const id = item.sceneId;
        if (!id || !isOpaqueSceneId(id)) {
            notes.push({ ...note, idProblem: 'missing' });
            continue;
        }
        const paths = carriers.get(id) ?? [item.path]; // SAFE: every opaque id read here was counted by sceneIdCarriers from the same items
        const ownerKnown = paths.length === 1 || paths.includes(previous[id]);
        notes.push(ownerKnown && holders[id] === item.path ? { ...note, sceneId: id } : { ...note, idProblem: 'duplicate' });
    }
    // The vault hands notes over in file order, not book order. Ids are settled above in that
    // order, exactly as the timeline sends them; only the list is put in manuscript order, the
    // order the website shows.
    return notes.sort((a, b) => compareManuscriptTitles(a.title, b.title));
}

/** Scene path → its chapter title, by the one chapter resolver, in manuscript order. */
export function timelineChapterTitles(items: TimelineItem[], book: BuildTimelineSharePayloadParams['book']): Map<string, string> {
    const scenes = buildTimelineChapterResolverItems(items).filter((item): item is TimelineItem & { path: string } => !!item.path);
    const { chapters, chapterOf } = resolveChapters(scenes, bookChapterContext(book));
    return new Map([...chapterOf].map(([path, index]) => [path, sharedText(chapters[index].title) ?? '']));
}

function shareItem(rows: TimelineItem[], holders: Readonly<Record<string, string>>, chapters: ReadonlyMap<string, string>): TimelineShareItem {
    const item = rows[0];
    const frontmatter = item.rawFrontmatter;
    const authoredSubplots = textList(frontmatter?.Subplot);
    const subplots = authoredSubplots.length > 0 ? authoredSubplots : rows.flatMap(row => textList(row.subplot));
    const cast = textList(frontmatter?.Character ?? item.Character);
    const when = wallClockWhen(item);
    const synopsis = sharedText(item.synopsis ?? item.Summary);
    const title = sharedText(item.title);
    const act = sharedText(item.act);
    const chapter = item.path ? chapters.get(item.path) : undefined;
    const status = Array.isArray(item.status) ? textList(item.status) : sharedText(item.status);
    const stage = sharedText(item['Publish Stage']);

    return {
        itemType: 'Scene',
        subplot: [...new Set(subplots)],
        ...(title ? { title } : {}),
        ...(item.sceneId && item.path && holders[item.sceneId] === item.path ? { sceneId: item.sceneId } : {}),
        ...(when ? { when } : item.date ? { date: item.date } : {}),
        ...(act ? { act } : {}),
        ...(item.actNumber !== undefined ? { actNumber: item.actNumber } : {}),
        ...(chapter ? { chapter } : {}),
        ...(item.number !== undefined ? { number: item.number } : {}),
        ...(item.pov && isNarrationValue(item.pov) ? { pov: item.pov } : {}),
        ...(cast.length > 0 ? { Character: cast } : {}),
        ...(synopsis ? { synopsis } : {}),
        ...(status && status.length > 0 ? { status } : {}),
        ...(stage ? { 'Publish Stage': stage } : {}),
    };
}

/**
 * Build the envelope for one book. Its name is the book's public name
 * (publicBookTitle), the same one the book's Community card shows.
 */
export function buildTimelineSharePayload(params: BuildTimelineSharePayloadParams): TimelineSharePayload {
    const holders = params.sceneIdHolders ?? sceneIdHolders(params.items);
    const chapters = timelineChapterTitles(params.items, params.book);
    const items = scenesOf(params.items).map(rows => shareItem(rows, holders, chapters));
    const title = params.labelledTitle ?? linkText(publicBookTitle(params.book, params.bookMeta?.title));
    const subtitle = sharedText(params.bookMeta?.subtitle);
    const author = sharedText(params.bookMeta?.author);
    return {
        schemaVersion: TIMELINE_DATA_EXPORT_SCHEMA_VERSION,
        exportedAt: params.now.toISOString(),
        exportId: params.exportId,
        generator: 'Radial Timeline',
        pluginVersion: params.pluginVersion,
        context: { bookTitle: title, itemCount: items.length },
        bookMeta: {
            title,
            ...(subtitle ? { subtitle } : {}),
            ...(author ? { author } : {}),
        },
        renderConfig: params.actCount === undefined ? {} : { actCount: params.actCount },
        items,
    };
}

/** The part of a payload that says whether anything changed. */
export function timelinePayloadFingerprint(payload: TimelineSharePayload): string {
    return JSON.stringify({ bookMeta: payload.bookMeta, renderConfig: payload.renderConfig, items: payload.items });
}
