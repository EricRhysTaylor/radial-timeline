import { normalizePath, stringifyYaml, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { type ManuscriptMarker, readMarker } from '../markers/model';
import { booksForFile } from '../markers/sceneContext';
import { getSagaBooks } from '../utils/books';
import { generateSceneId, isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { safeTitle } from '../utils/noteTitle';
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
    private path(book: string, title: string) {
        const folder = this.folder(book);
        const name = safeTitle(title).slice(0, 85).replace(/^[. ]+|[. ]+$/g, '') || t('designer.marker');
        const existing = new Set(this.vault.getAllLoadedFiles().map(f => f.path.toLowerCase()));
        let path = folder + '/' + name + '.md';
        for (let i = 2; existing.has(path.toLowerCase()); i++) path = folder + '/' + name + ' ' + i + '.md';
        this.checkPath(book, path);
        return path;
    }
    private markdown(kind: NoteClass, id: string, synopsis: string) {
        const key = (name: string) => authorKeyFor(name, this.plugin.settings);
        return '---\n' + stringifyYaml({ [key('Class')]: kind, ID: id, [key('Synopsis')]: synopsis }).trimEnd() + '\n---\n\n';
    }
    create(book: string, kind: NoteClass, title: string, idea?: Idea, keep = false) {
        return this.run(async () => {
            if (idea) requireCurrent((await this.load()).ideas.some(i => i.line === idea.line));
            const path = this.path(book, title);
            const id = generateSceneId(10);
            requireCurrent(!this.matches(id).length);
            await this.vault.create(path, this.markdown(kind, id, idea?.text ?? title));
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
            if (!item) {
                // Independent clients starting from the same legacy records must agree on identity.
                // readMarker above verifies an 8- or 32-digit hexadecimal marker suffix.
                const id = 'scn_' + marker.id.slice(4, 14);
                requireCurrent(!this.matches(id).length);
                const draft = { marker, id, path: this.path(book, marker.note), markdown: this.markdown('Marker', id, marker.note), complete: false };
                await this.mutate(data => {
                    requireCurrent(!data.adoptions.some(a => a.marker.id === marker.id));
                    data.adoptions.push(draft);
                });
                item = draft;
            }
            const pending = item;
            requireCurrent(JSON.stringify(pending.marker) === JSON.stringify(marker));
            requireCurrent(pending.markdown === this.markdown('Marker', pending.id, marker.note));
            requireCurrent(normalizePath(pending.path) === pending.path && pending.path.split('/').slice(0,-1).join('/') === this.folder(book));
            this.checkPath(book, pending.path);
            await verify();
            const existing = await this.read(pending.path);
            if (existing === null) {
                requireCurrent(!this.matches(pending.id).length);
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
