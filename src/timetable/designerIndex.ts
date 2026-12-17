import type RadialTimelinePlugin from '../main';
import { getBookIdForPath } from '../utils/books';
import { getMainPlotName, getBookMainPlotName } from '../utils/mainPlot';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { readSceneId } from '../utils/sceneIds';
import { type BookProfile } from '../types/settings';
import { type ManuscriptMarker } from '../markers/model';
import { buildTableRow } from './timetableModel';
import { orderSketches, type PlacementItem } from './sketchPlacement';
import { type Note } from './DesignerStore';
import { type Continuity, type Thread, threadFor } from './designerModel';

export function designerNotes(plugin: RadialTimelinePlugin, books: BookProfile[]): Note[] {
    const { app, settings } = plugin;
    const mappings = getActiveFrontmatterMappings(settings);
    const items = new Map<string, PlacementItem[]>(books.map(book => [book.id, []]));
    for (const file of app.vault.getMarkdownFiles()) {
        const book = getBookIdForPath(settings.books, file.path);
        if (!book || !items.has(book)) continue;
        const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
        const row = buildTableRow(file.path, file.basename, frontmatter, settings);
        if (row.kind !== 'scene' && row.kind !== 'sketch' && row.className?.toLowerCase() !== 'marker') continue;
        items.get(book)?.push({ row, frontmatter, placement: plugin.sketchPlacements.get(file.path) });
    }
    const notes: Note[] = [];
    for (const [book, entries] of items) {
        const main = getBookMainPlotName(books.find(b => b.id === book));
        for (const { row, frontmatter } of orderSketches(entries).items) {
            const file = app.vault.getFileByPath(row.path);
            if (!file || !frontmatter) continue;
            const fm = normalizeFrontmatterKeys(frontmatter, mappings);
            const kind = row.kind === 'scene' ? 'Scene' : row.kind === 'sketch' ? 'Sketch' : 'Marker';
            notes.push({ book, kind, file, id: readSceneId(frontmatter), act: row.act, storedAct: fm.Act,
                plots: row.subplots.map(plot => plot === main ? getMainPlotName() : plot),
                synopsis: typeof fm.Synopsis === 'string' ? fm.Synopsis : '' });
        }
    }
    return notes;
}

export interface Entry {
    key: string;
    title: string;
    note?: Note;
    marker?: ManuscriptMarker;
    plot?: string;
    thread: Thread;
    inherited: Note[];
    targets: Note[];
    missing: string[];
    source?: Note;
    legacy?: boolean;
}

/** Resolve endpoints by ID only. Never choose an arbitrary copy of a scene. */
export function indexDesigner(notes: Note[], markers: ManuscriptMarker[], data: Continuity) {
    const ids = new Map<string, Note | null>();
    for (const n of notes) if (n.id) ids.set(n.id, ids.has(n.id) ? null : n);
    const rows = new Map<string, Entry>();
    const adoptions = new Map(data.adoptions.map(a => [a.marker.id, a]));
    const pending = new Set(data.adoptions.filter(a => !a.complete).map(a => a.id));
    const adopted = new Map<string, ManuscriptMarker>();
    const legacy: ManuscriptMarker[] = [];
    for (const marker of markers) {
        const adoption = adoptions.get(marker.id);
        if (adoption?.complete && ids.get(adoption.id)) adopted.set(adoption.id, marker);
        else legacy.push(marker);
    }
    function build(key: string, title: string, extra: Partial<Entry>, inherited: Note[] = []): Entry {
        const thread = threadFor(data, key);
        const missing: string[] = [];
        function resolve(id: string) {
            const n = ids.get(id);
            if (!n) missing.push(id);
            return n;
        }
        const marker = extra.marker;
        const source = marker ? resolve(marker.sourceSceneId) : undefined;
        const linked = marker?.linkedSceneId ? resolve(marker.linkedSceneId) : undefined;
        if (linked) inherited.push(linked);
        const targets = new Set(inherited.filter(n => !n.id || !thread.excluded.includes(n.id)));
        for (const id of thread.links) {
            const n = resolve(id);
            if (n) targets.add(n);
        }
        const entry = { key, title, thread, inherited, source: source || undefined, missing, targets: [...targets], ...extra };
        rows.set(key, entry);
        return entry;
    }
    const plots = new Map<string, Note[]>();
    for (const n of notes) {
        // A crash after note creation leaves a reservation. Show just the recoverable v1 row.
        if (n.id && pending.has(n.id)) continue;
        const valid = n.id && ids.get(n.id) === n;
        const key = valid && n.id ? n.id : 'path:' + n.file.path;
        const marker = valid && n.id ? adopted.get(n.id) : undefined;
        build(key, n.file.basename, { note: n, marker });
        for (const name of n.plots) {
            if (name === getMainPlotName()) continue;
            if (!plots.has(name)) plots.set(name, []);
            plots.get(name)?.push(n);
        }
    }
    for (const marker of legacy) build(marker.id, marker.note, { marker, legacy: true });
    for (const [name, items] of plots) build('plot:' + name, name, { plot: name }, items);
    for (const thread of data.threads) {
        if (thread.key.startsWith('plot:') && !rows.has(thread.key) && thread.links.some(id => ids.get(id))) {
            build(thread.key, thread.key.slice(5), { plot: thread.key.slice(5) });
        }
    }
    const threads = [...rows.values()].filter(e => e.marker || e.plot || e.note?.kind === 'Marker'
        || e.thread.tracking !== 'off' || e.targets.length);
    const review = (entry: Entry, book: string) => entry.thread.tracking === 'open'
        && entry.thread.review === book && !entry.targets.some(n => n.book === book);
    return { rows, threads, review, adoptions, ids };
}
