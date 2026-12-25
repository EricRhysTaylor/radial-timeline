/*
 * Sketch placement sidecar
 * ------------------------
 * Where each sketch sits among the scenes (the scene it follows and its order
 * there) is plugin state, not the author's writing, so it lives in
 * `Radial Timeline/Sketch Placement/placements.json`, which syncs with the
 * vault, and never in the sketch note. Modeled on the Scene Time sidecar:
 * keyed by note path, kept current as notes are renamed, moved or deleted.
 *
 * Earlier versions wrote `Place after scene` and `Sketch order` into sketch
 * notes. While the vault has no sidecar yet, those values are read once into
 * it; the lines stay in the notes as the author has them and are not read
 * again. From then on the sidecar is the only source.
 */

import { Component, Notice, TAbstractFile, TFile, getFrontMatterInfo, normalizePath, parseYaml } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { readFrontmatterProperty } from '../utils/frontmatterKeys';
import { buildTableRow } from './timetableModel';
import { LEGACY_SKETCH_AFTER_SCENE, LEGACY_SKETCH_ORDER, type SketchPlacement } from './sketchPlacementFields';
import { showWriteFailedNotice } from './writeFailedNotice';

const ROOT_DIR = 'Radial Timeline';
const STORE_DIR = `${ROOT_DIR}/Sketch Placement`;
export const SKETCH_PLACEMENT_PATH = `${STORE_DIR}/placements.json`;

interface PlacementFile { schemaVersion: 1; sketches: Record<string, SketchPlacement> }

export function parsePlacementFile(raw: string): PlacementFile {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('schemaVersion' in value) || value.schemaVersion !== 1
        || !('sketches' in value) || !value.sketches || typeof value.sketches !== 'object' || Array.isArray(value.sketches)) {
        throw new Error(t('sketchPlacement.unsupportedFile'));
    }
    const sketches: Record<string, SketchPlacement> = {};
    for (const [path, entry] of Object.entries(value.sketches as Record<string, unknown>)) { // SAFE: non-array object validated above
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(t('sketchPlacement.unsupportedFile'));
        const placement = cleanPlacement(entry);
        if (placement) sketches[path] = placement;
    }
    return { schemaVersion: 1, sketches };
}

/** Only a non-empty scene ID and a finite order are kept; an entry with neither is no entry. */
function cleanPlacement(entry: { after?: unknown; order?: unknown }): SketchPlacement | null {
    const placement: SketchPlacement = {};
    if (typeof entry.after === 'string' && entry.after.trim()) placement.after = entry.after.trim();
    if (typeof entry.order === 'number' && Number.isFinite(entry.order)) placement.order = entry.order;
    return placement.after === undefined && placement.order === undefined ? null : placement;
}

/** Placement written in a note by an earlier version, or null when it has none. */
export function legacyNotePlacement(frontmatter: Record<string, unknown> | undefined): SketchPlacement | null {
    return cleanPlacement({
        after: readFrontmatterProperty(frontmatter, LEGACY_SKETCH_AFTER_SCENE),
        order: readFrontmatterProperty(frontmatter, LEGACY_SKETCH_ORDER),
    });
}

export class SketchPlacementStore extends Component {
    private data: PlacementFile = { schemaVersion: 1, sketches: {} };
    private hasFile = false;
    private importStarted = false;
    private importDone!: () => void;
    /**
     * Until the one-time import has read the notes: the author's own changes,
     * apart from what is copied, and the renames and deletions seen meanwhile.
     * Both follow the notes in the order things happen. A sidecar that syncs in
     * drops the ones before it: they are about what was there then. Null from then on.
     */
    private early: { placed: Map<string, SketchPlacement | null>; events: Array<(sketches: PlacementFile['sketches']) => void> } | null = { placed: new Map(), events: [] };
    /** The save that ends the import, with the early changes in it. */
    private earlySaved!: { resolve: () => void; reject: (error: unknown) => void };
    private readonly earlySave = new Promise<void>((resolve, reject) => { this.earlySaved = { resolve, reject }; });
    /** Moves wait for the one-time import, so it never misses a note. */
    private readonly importReady = new Promise<void>(resolve => { this.importDone = resolve; });
    private pendingWrite: Promise<void> = Promise.resolve();
    private readonly listeners = new Set<() => void>();
    error: string | null = null;

    constructor(private readonly plugin: RadialTimelinePlugin) {
        super();
        this.earlySave.catch(() => undefined); // SAFE: copyFromNotes shows the failure; each early change also gets it
    }

    /** Read the sidecar, before the vault index is ready. */
    async initialize(): Promise<void> {
        try {
            const io = this.plugin.app.vault.adapter; // SAFE: JSON sidecar loads before the Vault index is ready
            this.hasFile = await io.exists(SKETCH_PLACEMENT_PATH);
            if (this.hasFile) this.data = parsePlacementFile(await io.read(SKETCH_PLACEMENT_PATH));
        } catch (error) {
            this.error = t('sketchPlacement.loadFailed', { detail: error instanceof Error ? error.message : String(error) });
            new Notice(this.error, 0);
        }
    }

    onload(): void {
        const { vault, workspace } = this.plugin.app;
        workspace.onLayoutReady(() => { void this.importFromNotes(); });
        this.registerEvent(vault.on('rename', (file, oldPath) => this.moved(file, oldPath)));
        this.registerEvent(vault.on('delete', file => this.deleted(file)));
        // The sidecar changed on disk (another device synced it): read it again.
        this.registerEvent(vault.on('modify', file => { if (file.path === SKETCH_PLACEMENT_PATH) void this.reload(); }));
        this.registerEvent(vault.on('create', file => { if (file.path === SKETCH_PLACEMENT_PATH) void this.reload(); }));
        this.register(() => this.listeners.clear());
    }

    get(path: string): SketchPlacement | undefined {
        return this.data.sketches[path];
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Set or clear several sketches' placements in one write. A null placement clears it. */
    set(changes: Iterable<readonly [string, SketchPlacement | null]>): Promise<void> {
        const list = [...changes].map(([path, placement]) => [path, placement ? cleanPlacement(placement) : null] as const);
        if (this.early) {
            for (const [path, clean] of list) this.early.placed.set(path, clean);
            return this.earlySave;
        }
        return this.write(data => {
            for (const [path, clean] of list) {
                if (clean) data.sketches[path] = clean;
                else delete data.sketches[path];
            }
        });
    }

    /** Wait for the initial import and refuse a move before it changes notes. */
    async assertWritable(): Promise<void> {
        await this.importReady;
        await this.pendingWrite;
        if (this.error) throw new Error(this.error);
    }

    /**
     * The one-time import: while the vault has no sidecar, copy every sketch
     * note's old placement lines into one. The notes are not edited. With
     * nothing to copy, no file is made; the first placement makes it.
     */
    importFromNotes(): Promise<void> {
        if (!this.importStarted) {
            this.importStarted = true;
            void this.copyFromNotes().finally(() => this.importDone());
        }
        return this.importReady;
    }

    private async copyFromNotes(): Promise<void> {
        try {
            const found = this.hasFile || this.error ? [] : await this.placementsInNotes();
            await this.write(data => this.finishImport(data.sketches, found));
            this.earlySaved.resolve();
        } catch (error) {
            console.error('[Sketch placement] Could not copy the sketch positions from the notes', error);
            this.earlySaved.reject(error);
            showWriteFailedNotice(error);
        } finally {
            this.early = null;
        }
    }

    private async placementsInNotes(): Promise<Array<[TFile, SketchPlacement]>> {
        const { app, settings } = this.plugin;
        const found: Array<[TFile, SketchPlacement]> = [];
        for (const file of app.vault.getMarkdownFiles()) {
            const frontmatter = await this.noteProperties(file);
            const placement = legacyNotePlacement(frontmatter);
            if (placement && buildTableRow(file.path, file.basename, frontmatter, settings).kind === 'sketch') found.push([file, placement]);
        }
        return found;
    }

    /**
     * Put the copied placements in, then the author's own over them. Returns
     * false when there is nothing to save. A copied place the author cleared is
     * saved even when none is left: with no file, the next start copies it again.
     */
    private finishImport(sketches: PlacementFile['sketches'], found: Array<[TFile, SketchPlacement]>): void | false {
        const before = JSON.stringify(sketches);
        const { placed, events } = this.early ?? { placed: new Map<string, SketchPlacement | null>(), events: [] };
        this.early = null;
        if (this.hasFile) {
            // Reading the notes takes time. A sidecar another device synced in meanwhile
            // wins outright, and only what happened after it came is followed (reload).
            for (const follow of events) follow(sketches);
        } else {
            // A note renamed meanwhile is saved under its new name. One deleted
            // meanwhile is left out, even when another note has its path now.
            for (const [file, placement] of found) {
                if (this.plugin.app.vault.getAbstractFileByPath(file.path) === file) sketches[file.path] = placement;
            }
        }
        let cleared = false;
        for (const [path, placement] of placed) {
            if (placement) sketches[path] = placement;
            else if (sketches[path]) {
                delete sketches[path];
                cleared = true;
            }
        }
        if (!cleared && JSON.stringify(sketches) === before) return false;
    }

    /**
     * A note's properties for the import. Obsidian's cache has them once it has
     * read the note. At startup with an empty cache it has not, and its
     * `resolved` signal comes after each note, not once at the end, so the
     * import reads such a note itself: its placement would be missed for good.
     */
    private async noteProperties(file: TFile): Promise<Record<string, unknown> | undefined> {
        const { vault, metadataCache } = this.plugin.app;
        const cache = metadataCache.getFileCache(file);
        if (cache) return cache.frontmatter;
        let text: string;
        try {
            text = await vault.cachedRead(file);
        } catch (error) {
            // A note that cannot be read has no placement anyone can copy.
            console.warn('[Sketch placement] Could not read a note for its old sketch position', file.path, error);
            return undefined;
        }
        try {
            const info = getFrontMatterInfo(text);
            const parsed: unknown = info.exists ? parseYaml(info.frontmatter) : null;
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
        } catch {
            // Properties that do not parse: Obsidian's cache has none for such a note either.
            return undefined;
        }
    }

    private moved(file: TAbstractFile, oldPath: string): void {
        this.follow(file, oldPath, file.path);
    }

    private deleted(file: TAbstractFile): void {
        this.follow(file, file.path, null);
    }

    /**
     * Follow a rename or a deletion. It is queued at once, so it keeps its place
     * among the other changes, and its entries are looked up when its turn
     * comes: a save still running may add one. A note that takes over the path
     * later is changed later, so its own place is safe.
     */
    private follow(file: TAbstractFile, oldPath: string, newPath: string | null): void {
        const oldPaths = (paths: Iterable<string>) => [...paths].filter(path => path === oldPath || (!(file instanceof TFile) && path.startsWith(`${oldPath}/`)));
        const change = (sketches: PlacementFile['sketches']): void | false => {
            const paths = oldPaths(Object.keys(sketches));
            for (const path of paths) {
                const placement = sketches[path];
                delete sketches[path];
                if (newPath !== null) sketches[`${newPath}${path.slice(oldPath.length)}`] = placement;
            }
            if (paths.length === 0) return false;
        };
        if (this.early) {
            const { placed, events } = this.early;
            events.push(change);
            for (const path of oldPaths(placed.keys())) {
                const placement = placed.get(path) ?? null;
                placed.delete(path);
                if (newPath !== null) placed.set(`${newPath}${path.slice(oldPath.length)}`, placement);
            }
            return;
        }
        void this.write(data => change(data.sketches)).catch(error => new Notice(String(error)));
    }

    private reload(): Promise<void> {
        const before = new Set(this.early?.events);
        const operation = this.pendingWrite.then(async () => {
            const io = this.plugin.app.vault.adapter; // SAFE: the sidecar is read directly, as at load
            if (!(await io.exists(SKETCH_PLACEMENT_PATH))) return;
            const next = parsePlacementFile(await io.read(SKETCH_PLACEMENT_PATH));
            this.hasFile = true;
            this.error = null;
            // Even when it says the same: what happened before it came is not about what it holds.
            if (this.early) this.early.events = this.early.events.filter(event => !before.has(event));
            if (JSON.stringify(next) === JSON.stringify(this.data)) return;
            this.data = next;
            this.notify();
        });
        this.pendingWrite = operation.catch(error => {
            this.error = t('sketchPlacement.loadFailed', { detail: error instanceof Error ? error.message : String(error) });
            new Notice(this.error, 0);
        });
        return this.pendingWrite;
    }

    /** An update that returns false had nothing to change: nothing is written. */
    private write(update: (data: PlacementFile) => void | false): Promise<void> {
        const operation = this.pendingWrite.then(async () => {
            const next = parsePlacementFile(JSON.stringify(this.data));
            if (update(next) === false) return;
            if (this.error) throw new Error(this.error);
            const io = this.plugin.app.vault.adapter; // SAFE: serialized JSON sidecar writes; no note is modified
            if (!(await io.exists(normalizePath(ROOT_DIR)))) await io.mkdir(normalizePath(ROOT_DIR));
            if (!(await io.exists(STORE_DIR))) await io.mkdir(STORE_DIR);
            await io.write(SKETCH_PLACEMENT_PATH, JSON.stringify(next, null, 2));
            this.data = next;
            this.hasFile = true;
            this.notify();
        });
        // The caller receives the failure; release the queue so a later explicit retry can run.
        this.pendingWrite = operation.catch(() => {}); // SAFE: failure is returned to the caller for a visible Notice
        return operation;
    }

    private notify(): void {
        this.listeners.forEach(listener => listener());
    }
}
