import type RadialTimelinePlugin from '../main';
import { getBookIdForPath } from '../utils/books';
import { getMainPlotName, getBookMainPlotName } from '../utils/mainPlot';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys, readSceneNarration } from '../utils/frontmatter';
import { isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { type BookProfile } from '../types/settings';
import { type ManuscriptMarker } from '../markers/model';
import { readSceneCharacters } from '../renderer/utils/CharacterLanes';
import { buildTableRow } from './timetableModel';
import { orderSketches, type PlacementItem } from './sketchPlacement';
import { type Note } from './DesignerStore';
import { type Continuity, type Idea, type Thread, threadFor } from './designerModel';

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
                narration: readSceneNarration(fm),
                characters: (Array.isArray(fm.Character) ? fm.Character : [fm.Character])
                    .filter((v): v is string => typeof v === 'string' && !!v.trim()),
                plots: row.subplots.map(plot => plot === main ? getMainPlotName() : plot),
                synopsis: typeof fm.Synopsis === 'string' ? fm.Synopsis : '' });
        }
    }
    return notes;
}

export interface DesignerCharacter {
    key: string;
    name: string;
    notes: Set<Note>;
    pov: Set<Note>;
}

/** Resolve aliases to the same file. Only needed for a character selection or the full note picker. */
export function designerCharacters(notes: Note[], resolve: (path: string, source: string) => string | undefined,
    settings: Parameters<typeof readSceneCharacters>[1]) {
    const people = new Map<string, DesignerCharacter>();
    for (const note of notes) {
        if (note.kind === 'Marker' || !note.characters?.length) continue;
        const { present, pov } = readSceneCharacters({
            Character: note.characters, bookId: note.book, pov: note.narration
        }, settings);
        for (const raw of present) {
            const [path, alias] = raw.trim().replace(/^!?\[\[/, '').replace(/\]\]$/, '').split('|');
            const link = path.trim();
            if (!link) continue;
            const key = 'character:' + (resolve(link, note.file.path) ?? link);
            let person = people.get(key);
            if (!person) {
                person = { key, name: alias?.trim() || link, notes: new Set(), pov: new Set() };
                people.set(key, person);
            }
            person.notes.add(note);
            if (pov.has(raw)) person.pov.add(note);
        }
    }
    return people;
}

export interface Entry {
    key: string;
    title: string;
    note?: Note;
    copies?: Note[];
    marker?: ManuscriptMarker;
    plot?: string;
    thread: Thread;
    inherited: Note[];
    targets: Note[];
    missing: string[];
    source?: Note;
    legacy?: boolean;
}

export function designerGroups(threads: Entry[], inbox: Idea[]) {
    const ideas = inbox.slice().reverse();
    const group = (key: string, entries: Entry[], items: Idea[] = []) =>
        ({ key, threads: entries, ideas: items, count: entries.length + items.length });
    return [
        group('all', threads, ideas),
        group('ideas', [], ideas),
        group('untracked', threads.filter(e => e.thread.tracking === 'off')),
        group('open', threads.filter(e => e.thread.tracking === 'open')),
        group('resolved', threads.filter(e => e.thread.tracking === 'resolved')),
    ];
}

export type AppearanceRole = 'setup' | 'planned' | 'echo' | 'payoff' | 'marker' | 'scene';

export interface Appearance {
    note: Note;
    role: AppearanceRole;
}

// Only real, resolved scene appearances contribute cast. A planned sketch can still
// appear on the wheels without implying anyone has witnessed a setup or payoff.
export function relatedCharacters(appearances: Appearance[], people: Iterable<DesignerCharacter>) {
    const scenes = appearances.filter(a => a.note.kind === 'Scene');
    return [...people].filter(person => scenes.some(({ note }) => person.notes.has(note)));
}

/** The passage and its working note have separate identities. Only the latter can
 * become a continuation. Never store inferred roles on manuscript files. */
function sagaTrail(entry: Entry, order: Map<Note, number>) {
    const { note, source, marker, thread } = entry;
    const visible = new Set(entry.targets);
    if (note && (!marker || note.kind !== 'Marker')) visible.add(note);
    if (source) visible.add(source);
    const ordered = [...visible].sort((a,b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    const candidates = ordered.filter(n => n !== source && n.kind === 'Scene' && n.id && isOpaqueSceneId(n.id)
        && (n !== note || marker));
    const latest = candidates[candidates.length - 1];
    // Older resolutions have no stored scene. Reading them never writes to the vault.
    const payoff = thread.tracking === 'resolved'
        ? thread.payoff === undefined ? latest : candidates.find(n => n.id === thread.payoff)
        : undefined;
    const appearances = ordered.map((n): Appearance => {
        let role: AppearanceRole;
        if (n === source) role = 'setup';
        else if (n.kind === 'Marker') role = 'marker';
        else if (n.kind === 'Sketch') role = 'planned';
        else if (n === payoff) role = 'payoff';
        else role = n === note && !marker ? 'scene' : 'echo';
        return { note: n, role };
    });
    return { appearances, candidates, latest, payoff };
}

/** Resolve endpoints by ID only. Never choose an arbitrary copy of a scene. */
export function indexDesigner(notes: Note[], markers: ManuscriptMarker[], data: Continuity) {
    const ids = new Map<string, Note | null>();
    for (const n of notes) if (n.id) ids.set(n.id, ids.has(n.id) ? null : n);
    const rows = new Map<string, Entry>();
    const adoptions = new Map(data.adoptions.map(a => [a.marker.id, a]));
    const pending = new Set(data.adoptions.filter(a => !a.complete).map(a => a.id));
    // Only a completed migration can group copies. Keep the ID ambiguous for all link resolution.
    const conflicts = new Map<string, Note[]>();
    for (const a of data.adoptions) {
        if (a.complete && ids.get(a.id) === null) conflicts.set(a.id, []);
    }
    const adopted = new Map<string, ManuscriptMarker>();
    const legacy: ManuscriptMarker[] = [];
    for (const marker of markers) {
        const adoption = adoptions.get(marker.id);
        if (adoption?.complete && ids.has(adoption.id)) adopted.set(adoption.id, marker);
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
        const copies = n.id && conflicts.get(n.id);
        if (copies) copies.push(n);
        else if (n.id && ids.get(n.id) === n) build(n.id, n.file.basename, { note: n, marker: adopted.get(n.id) });
        else build('path:' + n.file.path, n.file.basename, { note: n });
        for (const name of n.plots) {
            if (name === getMainPlotName()) continue;
            if (!plots.has(name)) plots.set(name, []);
            plots.get(name)?.push(n);
        }
    }
    for (const [id, copies] of conflicts) {
        const marker = adopted.get(id);
        build(id, marker?.note ?? copies[0].file.basename, { marker, copies });
    }
    for (const marker of legacy) build(marker.id, marker.note, { marker, legacy: true });
    for (const [name, items] of plots) build('plot:' + name, name, { plot: name }, items);
    for (const thread of data.threads) {
        if (thread.key.startsWith('plot:') && !rows.has(thread.key) && thread.links.some(id => ids.get(id))) {
            build(thread.key, thread.key.slice(5), { plot: thread.key.slice(5) });
        }
    }
    const threads = [...rows.values()].filter(e => e.copies || e.marker || e.plot || e.note?.kind === 'Marker'
        || e.thread.tracking !== 'off' || e.targets.length);
    // designerNotes already follows the saga's book order and each manuscript's scene order.
    const order = new Map(notes.map((n,i) => [n,i]));
    const trail = (entry: Entry) => sagaTrail(entry, order);
    const track = (entry: Entry, tracking: Thread['tracking']): Thread => ({
        ...entry.thread, tracking,
        payoff: tracking === 'resolved' && !entry.plot ? trail(entry).latest?.id ?? null : undefined,
    });
    const review = (entry: Entry, book: string) => !entry.copies && entry.thread.tracking === 'open'
        && entry.thread.review === book && !entry.targets.some(n => n.book === book)
        && !(entry.note?.book === book && entry.note.kind !== 'Marker');
    return { rows, threads, review, adoptions, ids, trail, track };
}
