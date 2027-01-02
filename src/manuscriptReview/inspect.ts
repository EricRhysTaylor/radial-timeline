import { MarkdownView, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getOverlappingBook, getTimelineScope } from '../utils/books';
import { isPathInExplicitFolderScope } from '../utils/pathScope';
import { canonicalizeFrontmatterKey, getActiveFrontmatterMappings, normalizeFrontmatterKeys, frontmatterValueToText } from '../utils/frontmatter';
import { readFrontmatterText, frontmatterValues } from '../utils/frontmatterText';
import { readSceneId } from '../utils/sceneIds';
import { homeClockForFolder, placeZoneNotes } from '../utils/sceneTiming';
import { placeLinkTargets } from '../utils/sceneClock';
import { sha256Hex } from '../utils/sha256';
import { mapSceneDataToSharedSceneNotes, type SharedSceneNote } from '../timeline/sharedSceneNotes';
import type { SceneData } from '../sceneAnalysis/types';
import { extractSceneNumberLabel } from '../sceneAnalysis/data';
import { timeEvidence } from '../oneDrop/draftTiming';
import { formatWhenDate } from '../utils/date';
import { durationKey, validSpan, type Selection } from './duration';

export interface Scope { id: string; folder: string }
export interface Row extends SharedSceneNote {
    identity: string | null;
    content: string;
    revision: number;
    context: string;
    key: string | null;
    span: string;
    duplicate: boolean;
    castSafe: boolean;
    rawFields: Record<string, unknown>;
    editing: boolean;
    earlier?: string;
    references: string[];
    clue: ReturnType<typeof timeEvidence>;
}

export function currentBook(plugin: RadialTimelinePlugin): Scope | null {
    const book = plugin.getActiveBook();
    if (!book?.sourceFolder || !book.id || getTimelineScope(plugin.settings) !== 'book' ||
        (plugin.settings.activeBookId && plugin.settings.activeBookId !== book.id) ||
        plugin.settings.books?.filter(b => b.id === book.id).length !== 1 ||
        getOverlappingBook(plugin.settings.books, book.sourceFolder, book.id)) return null;
    return { id: book.id, folder: book.sourceFolder };
}

export function sameBook(plugin: RadialTimelinePlugin, expected: Scope): boolean {
    const book = currentBook(plugin);
    return book?.id === expected.id && book.folder === expected.folder;
}

export function editing(plugin: RadialTimelinePlugin, file: TFile, content: string): boolean {
    let dirty = false;
    plugin.app.workspace.iterateAllLeaves(({ view }) => {
        if (view instanceof MarkdownView && view.file?.path === file.path &&
            view.getViewData().replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n')) dirty = true;
    });
    return dirty;
}

export function contextOf(plugin: RadialTimelinePlugin, file: TFile, metadata: Record<string, unknown>): string {
    const settings = plugin.settings;
    const places = placeLinkTargets(metadata.Place).map(target => {
        const link = plugin.app.metadataCache.getFirstLinkpathDest(target, file.path);
        return [link?.path, link?.stat.mtime, link?.stat.size];
    });
    return sha256Hex(JSON.stringify([getActiveFrontmatterMappings(settings), plugin.getActiveBook()?.homeTimeZone,
        settings.planetaryProfiles, places, placeZoneNotes(plugin.app, settings, file, metadata)]));
}

function timingIssue(row: Row): boolean {
    return !!((row.clue.date && (!row.clock || (!row.clock.worldWhen && formatWhenDate(row.clock.local) !== row.clue.date))) ||
        row.earlier || row.timeZoneProblem || row.whenParseIssue === 'invalid_when' || (row.span ? !validSpan(row.span) : row.clue.duration));
}

function noteIssue(row: Row): boolean {
    return row.duplicate || row.editing || !row.key;
}

export function needsReview(row: Row): boolean {
    return noteIssue(row) || row.references.length > 0 || timingIssue(row);
}

/** Count scenes, not individual links. A scene can need more than one kind of check. */
export function reviewFindings(rows: Row[]) {
    const flagged = rows.filter(needsReview);
    const timing = flagged.filter(timingIssue).length;
    const links = flagged.filter(row => row.references.length).length;
    const notes = flagged.filter(noteIssue).length;
    return { flagged, timing, links, notes, overlap: timing + links + notes > flagged.length };
}

export function selection(row: Row, value: string): Selection {
    return { path: row.path, id: row.identity, revision: row.revision, context: row.context,
        before: sha256Hex(row.content), value };
}

export function matches(row: Row | undefined, choice: Selection & { afterContext?: string }, undo = false, cast = false): row is Row {
    return !!row && !row.editing && !row.duplicate && ((cast || choice.when) ? row.castSafe : !!row.key) && row.identity === choice.id && row.path === choice.path &&
        row.context === (undo ? choice.afterContext ?? choice.context : choice.context) && (undo || (choice.before === sha256Hex(row.content) && choice.revision === row.revision));
}

export function scopedFiles(plugin: RadialTimelinePlugin, scope: Scope): TFile[] {
    return plugin.app.vault.getMarkdownFiles().filter(file => isPathInExplicitFolderScope(file.path, scope.folder));
}

/** Inspect the saved files independently of the timeline cache and of any original manuscript. */
export async function inspect(plugin: RadialTimelinePlugin, scope: Scope) {
    const { vault, metadataCache } = plugin.app;
    const mapping = getActiveFrontmatterMappings(plugin.settings);
    const files = scopedFiles(plugin, scope);
    const failures: string[] = [];
    const copies = new Map<string, number>();
    const fields = new Map<TFile, Pick<Row, 'content' | 'revision' | 'key' | 'rawFields' | 'castSafe'>>();
    const records: SceneData[] = [];
    const versions = new Map(files.map(file => [file.path, file.stat.mtime + '/' + file.stat.size]));
    await Promise.all(files.map(async file => {
        const path = file.path;
        const revision = file.stat.mtime;
        try {
            const content = await vault.read(file);
            if (file.path !== path || revision !== file.stat.mtime) { failures.push(path); return; }
            const text = readFrontmatterText(content);
            if (!text) return;
            const fm = normalizeFrontmatterKeys(frontmatterValues(text), mapping);
            if (String(fm.Class).toLowerCase() !== 'scene') return;
            const id = readSceneId(fm);
            if (id) copies.set(id, (copies.get(id) ?? 0) + 1);
            const castSafe = text.fields.filter(f => canonicalizeFrontmatterKey(f.key, mapping) === 'Class').length === 1 &&
                text.fields.filter(f => /^(?:id|scene[ _-]?id)$/i.test(f.key) || canonicalizeFrontmatterKey(f.key, mapping) === 'ID').length <= 1;
            fields.set(file, { content, revision, key: durationKey(text, mapping), rawFields: frontmatterValues(text), castSafe });
            const label = extractSceneNumberLabel(file.name);
            records.push({ file, frontmatter: fm, sceneNumber: label ? Number(label) : null, sceneNumberLabel: label,
                body: text.tail.replace(/^---[ \t]*\r?\n?/, '').trim() });
        } catch { failures.push(path); }
    }));
    records.sort((a, b) => a.file.path.localeCompare(b.file.path));
    const notes = mapSceneDataToSharedSceneNotes(records, {
        home: homeClockForFolder(plugin.settings, scope.folder),
        placesOf: scene => placeZoneNotes(plugin.app, plugin.settings, scene.file, scene.frontmatter)
    });
    let previous: SharedSceneNote | undefined;
    const rows = notes.map((note): Row => {
        const field = fields.get(note.file)!;
        const id = readSceneId(note.frontmatter);
        const earlier = note.clock && previous?.clock && note.clock.moment < previous.clock.moment ? previous.title : undefined;
        if (note.clock) previous = note;
        const references = Object.keys(metadataCache.unresolvedLinks[note.path] ?? {});
        const value = note.frontmatter.Duration;
        return { ...note, ...field, identity: id ?? null, duplicate: !!id && copies.get(id)! > 1,
            span: frontmatterValueToText(value).trim(), earlier, references,
            context: contextOf(plugin, note.file, note.frontmatter), editing: editing(plugin, note.file, field.content),
            clue: timeEvidence(note.body) };
    });
    return { rows, failures, versions, mapping, plugin, scope };
}

export type Inspection = Awaited<ReturnType<typeof inspect>>;
