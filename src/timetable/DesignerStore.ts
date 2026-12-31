import { normalizePath, stringifyYaml, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { type ManuscriptMarker, readMarker } from '../markers/model';
import { markerDestination, prepareMarkerFolder } from '../markers/markerFolder';
import { booksForFile } from '../markers/sceneContext';
import { getSagaBooks } from '../utils/books';
import { newSceneFrontmatter, planBookEnd } from '../services/SceneInsertService';
import { resolveBeatModelForBook } from '../utils/beatSystemState';
import { getBookMainPlotName } from '../utils/mainPlot';
import { generateSceneId, isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { safeTitle, shortTitle } from '../utils/noteTitle';
import { systemFolderPath } from '../utils/systemFolder';
import { authorKeyFor } from './timetableFiles';
import {
    addIdea, emptyContinuity, inbox, noteFields, readContinuity, removeIdea, reviseNote, threadFor,
    type Continuity, type Idea, type NoteClass, type Thread,
} from './designerModel';

export const continuityFile = systemFolderPath('Book Designer', 'Continuity.json');
export const ideasFile = systemFolderPath('Book Designer', 'Ideas.md');
export interface Note {
    file: TFile;
    book: string;
    kind: NoteClass;
    id?: string;
    synopsis: string;
    act: number | null;
    storedAct?: unknown;
    plots: string[];
    characters?: string[];
    narration?: string;
}
interface Copy {
    note: Note;
    path: string;
    raw: string;
}
interface CopyReview {
    id: string;
    copies: Copy[];
    original: string;
}

function requireCurrent(ok: unknown): asserts ok {
    if (!ok) throw new Error(t('designer.changed'));
}

/** Only explicit edits enter this queue. Reading the designer never initializes files. */
export class DesignerStore {
    private queue = Promise.resolve();
    private listeners = new Set<() => void>();
    constructor(private plugin: RadialTimelinePlugin) {}
    private get vault() { return this.plugin.app.vault; }
    subscribe(callback: () => void): () => void {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }
    private run<T>(task: () => Promise<T>): Promise<T> {
        const result = this.queue.then(task);
        this.queue = result.then(() => undefined, () => undefined);
        return result.finally(() => this.listeners.forEach(f => f()));
    }
    private async read(path: string) {
        const file = this.vault.getFileByPath(path);
        return file ? this.vault.read(file) : null;
    }
    async load() {
        const [json, md] = await Promise.all([this.read(continuityFile), this.read(ideasFile)]);
        return { data: json === null ? emptyContinuity() : readContinuity(json), ideas: inbox(md ?? '') };
    }
    private async write(path: string, update: (raw: string | null) => string) {
        const file = this.vault.getFileByPath(path);
        if (file) {
            await this.vault.process(file, update);
        } else {
            const folder = systemFolderPath('Book Designer');
            if (!this.vault.getFolderByPath(folder)) await this.vault.createFolder(folder);
            await this.vault.create(path, update(null));
        }
    }
    private async mutate(edit: (data: Continuity) => void) {
        await this.write(continuityFile, raw => {
            const data = raw === null ? emptyContinuity() : readContinuity(raw);
            edit(data);
            const next = JSON.stringify(data, null, 2) + '\n';
            readContinuity(next);
            return next;
        });
    }
    change(previous: Thread, next: Thread) {
        return this.run(() => this.mutate(data => {
            requireCurrent(next.key === previous.key && JSON.stringify(threadFor(data, previous.key)) === JSON.stringify(previous));
            data.threads = [...data.threads.filter(r => r.key !== next.key), next];
        }));
    }
    capture(text: string) {
        return this.run(async () => {
            const id = crypto.randomUUID();
            await this.write(ideasFile, raw => addIdea(raw ?? '# ' + t('designer.ideas') + '\n\n', text, id));
            return id;
        });
    }
    private folder(bookId: string) {
        const book = this.plugin.settings.books.find(b => b.id === bookId);
        requireCurrent(book?.sourceFolder && this.vault.getFolderByPath(book.sourceFolder));
        return normalizePath(book.sourceFolder);
    }
    private checkPath(bookId: string, path: string) {
        const owners = booksForFile(path, this.plugin.settings.books);
        requireCurrent(owners.length === 1 && owners[0].id === bookId);
    }
    private noteBase(folder: string, title: string) {
        const name = shortTitle(safeTitle(title)).replace(/^[. ]+|[. ]+$/g, '') || t('designer.marker');
        return folder + '/' + name;
    }
    private unusedPath(base: string) {
        const existing = new Set(this.vault.getAllLoadedFiles().map(f => f.path.toLowerCase()));
        let path = base + '.md';
        for (let i = 2; existing.has(path.toLowerCase()); i++) path = base + ' ' + i + '.md';
        return path;
    }
    private markdown(kind: NoteClass, id: string, synopsis: string) {
        const key = (name: string) => authorKeyFor(name, this.plugin.settings);
        return '---\n' + stringifyYaml({ [key('Class')]: kind, ID: id, [key('Synopsis')]: synopsis }).trimEnd() + '\n---\n\n';
    }
    /** A scene after the book's last one, with every property the timeline's own Add scene writes. */
    private async nextScene(bookId: string, folder: string, synopsis: string) {
        const { settings } = this.plugin;
        // The chosen book's own beats and main plot. It need not be the one on the timeline.
        const beatBook = settings.books.find(book => book.id === bookId);
        const end = planBookEnd(await this.plugin.getSceneData({ sourcePath: folder, beatBook }), resolveBeatModelForBook(beatBook));
        return { ...end, ...newSceneFrontmatter(settings, { ...end, when: '', subplots: [getBookMainPlotName(beatBook)], synopsis }) };
    }
    create(book: string, kind: NoteClass, title: string, idea?: Idea, keep = false) {
        // Pin the preference now, but validate it inside the queue so errors reject the promise.
        const relative = kind === 'Marker' ? this.plugin.settings.books.find(b => b.id === book)?.markerFolder ?? '' : '';
        return this.run(async () => {
            if (idea) requireCurrent((await this.load()).ideas.some(i => i.line === idea.line));
            const folder = kind === 'Marker' ? markerDestination(this.plugin, book, relative, true) : this.folder(book);
            const synopsis = idea?.text ?? title;
            const scene = kind === 'Scene' ? await this.nextScene(book, folder, synopsis) : null;
            const path = this.unusedPath(this.noteBase(folder, scene?.prefix ? `${scene.prefix} ${title}` : title));
            this.checkPath(book, path);
            const id = scene?.sceneId ?? generateSceneId(10);
            requireCurrent(!this.matches(id).length);
            const markdown = scene ? `---\n${scene.frontmatter}\n---\n\n` : this.markdown(kind, id, synopsis);
            if (relative) requireCurrent(await prepareMarkerFolder(this.plugin, book, relative) === folder);
            await this.vault.create(path, markdown);
            if (idea && !keep) {
                try {
                    await this.write(ideasFile, raw => { requireCurrent(raw !== null); return removeIdea(raw, idea); });
                } catch {
                    throw new Error(t('designer.kept', { path }));
                }
            }
            return id;
        });
    }
    /** A completed reservation is the migration receipt. No vault-wide switch:
     * a late synced record or interrupted write gets a chance on the next load. */
    async migrateMarkers(markers: ManuscriptMarker[], stopped: () => boolean = () => false) {
        if (!markers.length || stopped()) return [];
        const raw = await this.read(continuityFile);
        const done = new Set(raw === null ? [] : readContinuity(raw).adoptions
            .filter(item => item.complete).map(item => item.marker.id));
        const folders = new Set(getSagaBooks(this.plugin.settings).map(book => normalizePath(book.sourceFolder)));
        const blocked: string[] = [];
        for (const marker of [...markers].sort((a, b) => a.id.localeCompare(b.id))) {
            if (stopped()) break;
            if (done.has(marker.id) || !folders.has(marker.bookFolder)) continue;
            try {
                await this.adopt(marker);
                done.add(marker.id);
            } catch {
                // One missing folder, changed note or pending sketch must not block the rest.
                blocked.push(marker.id);
            }
        }
        return blocked;
    }
    /** Keep the v1 source record in place. Reserve one exact destination before creating its note.
     * An interrupted adoption can resume only with identical source and destination bytes. */
    adopt(marker: ManuscriptMarker) {
        return this.run(async () => {
            const markerPath = systemFolderPath('Markers', marker.id + '.json');
            const verify = async () => {
                const raw = await this.read(markerPath);
                requireCurrent(raw !== null && JSON.stringify(readMarker(raw, marker.id + '.json')) === JSON.stringify(marker));
            };
            await verify();
            const books = this.plugin.settings.books.filter(b => normalizePath(b.sourceFolder) === marker.bookFolder);
            requireCurrent(books.length === 1 && !this.plugin.markerStore.pendingSketchLink(marker.id));
            const book = books[0].id;
            const raw = await this.read(continuityFile);
            let item = raw === null ? undefined : readContinuity(raw).adoptions.find(a => a.marker.id === marker.id);
            if (item?.complete) return item.id;
            // The capture owns the destination, including on another device.
            // Records from before folder selection always belong to the book root.
            const relative = marker.markerFolder === undefined ? '' : marker.markerFolder;
            const folder = markerDestination(this.plugin, book, relative, true);
            const base = this.noteBase(folder, marker.note);
            if (!item) {
                // Independent clients starting from the same legacy records must agree on identity.
                // readMarker above verifies an 8- or 32-digit hexadecimal marker suffix.
                const id = 'scn_' + marker.id.slice(4, 14);
                const markdown = this.markdown('Marker', id, marker.note);
                // The exact generated note can sync before its receipt or metadata cache.
                // Never adopt an author edit or a different path based on ID alone.

                const original = base + '.md';
                const arrived = await this.read(original) === markdown;
                requireCurrent(this.matches(id).every(f => arrived && f.path === original));
                const path = arrived ? original : this.unusedPath(base);
                this.checkPath(book, path);
                const draft = { marker, id, path, markdown, complete: false };
                await this.mutate(data => {
                    requireCurrent(!data.adoptions.some(a => a.marker.id === marker.id));
                    data.adoptions.push(draft);
                });
                item = draft;
            }
            const pending = item;
            requireCurrent(JSON.stringify(pending.marker) === JSON.stringify(marker));
            requireCurrent(pending.markdown === this.markdown('Marker', pending.id, marker.note));
            // A reservation may include the collision suffix generated by unusedPath.
            const suffix = pending.path.slice(base.length);
            requireCurrent(pending.path.startsWith(base) && /^(?: (?:[2-9]|[1-9]\d+))?\.md$/.test(suffix));
            requireCurrent(normalizePath(pending.path) === pending.path && pending.id === 'scn_' + marker.id.slice(4, 14));
            this.checkPath(book, pending.path);
            await verify();
            const existing = await this.read(pending.path);
            if (existing === null) {
                requireCurrent(!this.matches(pending.id).length);
                requireCurrent(this.folder(book) === marker.bookFolder);
                requireCurrent(await prepareMarkerFolder(this.plugin, book, relative) === folder);
                requireCurrent(!this.vault.getAllLoadedFiles().some(f => f.path.toLowerCase() === pending.path.toLowerCase()));
                await this.vault.create(pending.path, pending.markdown);
            }
            requireCurrent(this.matches(pending.id).every(file => file.path === pending.path));
            requireCurrent(await this.read(pending.path) === pending.markdown);
            await verify();
            await this.mutate(data => {
                const current = data.adoptions.find(a => a.marker.id === marker.id);
                requireCurrent(current && JSON.stringify(current) === JSON.stringify(pending));
                current.complete = true;
            });
            return pending.id;
        });
    }
    private matches(id: string) {
        const books = getSagaBooks(this.plugin.settings);
        return this.vault.getMarkdownFiles().filter(f => readSceneId(this.plugin.app.metadataCache.getFileCache(f)?.frontmatter) === id
            && booksForFile(f.path, books).length > 0);
    }
    async previewCopies(id: string, notes: Note[]): Promise<CopyReview> {
        const receipt = (await this.load()).data.adoptions.find(a => a.complete && a.id === id);
        requireCurrent(receipt && notes.length > 1);
        const copies = await Promise.all(notes.map(async note => {
            const path = note.file.path;
            this.checkPath(note.book, path);
            const raw = await this.vault.read(note.file);
            requireCurrent(note.id === id && readSceneId(noteFields(raw)) === id && this.vault.getFileByPath(path) === note.file);
            return { note, path, raw };
        }));
        const matches = new Set(this.matches(id));
        requireCurrent(matches.size === copies.length && copies.every(c => matches.delete(c.note.file)));
        return { id, copies, original: receipt.markdown };
    }
    keepCopy(review: CopyReview, keep: Copy) {
        return this.run(async () => {
            const { id, copies } = review;
            requireCurrent(copies.includes(keep));
            const folder = systemFolderPath('Book Designer', 'Recovered copies');
            const books = this.plugin.settings.books;
            requireCurrent(!booksForFile(folder + '/copy.md', books).length);
            if (!this.vault.getFolderByPath(folder)) await this.vault.createFolder(folder);
            // A sync can change the choice while the inspector is open, or between moves.
            // Recheck the entire remaining set. Never overwrite or rewrite either version.
            const remaining = [...copies];
            for (const other of copies) {
                if (other === keep) continue;
                const current = await this.previewCopies(id, remaining.map(c => c.note)).catch(() => undefined);
                if (!current || current.original !== review.original || current.copies.some((c, i) =>
                    c.path !== remaining[i].path || c.raw !== remaining[i].raw)) {
                    throw new Error(t('designer.copiesChanged'));
                }
                const base = folder + '/' + shortTitle(other.note.file.basename) + ' (recovered)';
                const path = this.unusedPath(base);
                requireCurrent(!booksForFile(path, books).length);
                await this.plugin.app.fileManager.renameFile(other.note.file, path);
                remaining.splice(remaining.indexOf(other), 1);
            }
        });
    }
    private validate(note: Note) {
        this.checkPath(note.book, note.file.path);
        requireCurrent(this.vault.getFileByPath(note.file.path) === note.file);
        if (note.id) {
            const matches = this.matches(note.id);
            requireCurrent(isOpaqueSceneId(note.id) && matches.length === 1 && matches[0] === note.file);
        }
    }
    revise(note: Note, kind: NoteClass, act?: number) {
        return this.run(async () => {
            this.validate(note);
            const id = note.id ?? generateSceneId(10);
            if (!note.id) requireCurrent(!this.matches(id).length);
            const settings = this.plugin.settings;
            const key = authorKeyFor('Class', settings);
            await this.vault.process(note.file, raw => reviseNote(raw, key, note.kind, note.id, id,
                { kind, act: act ? { key: authorKeyFor('Act', settings), value: act, before: note.storedAct } : undefined }));
            return id;
        });
    }
    destination(note: Note, book: string) {
        if (note.id && this.plugin.markerStore.list().some(m => m.sourceSceneId === note.id || m.linkedSceneId === note.id)) {
            throw new Error(t('designer.anchored'));
        }
        const path = this.folder(book) + '/' + note.file.name;
        this.checkPath(book, path);
        requireCurrent(!this.vault.getAllLoadedFiles().some(f => f.path.toLowerCase() === path.toLowerCase()));
        return path;
    }
    move(note: Note, book: string, confirmed: string) {
        return this.run(async () => {
            this.validate(note);
            requireCurrent(note.id && this.destination(note, book) === confirmed);
            const fields = noteFields(await this.vault.read(note.file));
            requireCurrent(readSceneId(fields) === note.id);
            await this.plugin.app.fileManager.renameFile(note.file, confirmed);
        });
    }
}
