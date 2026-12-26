import { App, Component, Notice, TAbstractFile, TFile, TFolder } from 'obsidian';
import { t } from '../i18n';
import { rebaseVaultPath } from '../utils/pathScope';
import { isOpaqueSceneId } from '../utils/sceneIds';
import { systemFolderPath } from '../utils/systemFolder';
import { ManuscriptMarker, markerFilePattern, readMarker } from './model';

export const MARKERS_FOLDER = systemFolderPath('Markers');
/** Markers that could not be saved yet, kept in this vault's local storage so a reload or quit does not lose them. */
export const UNSAVED_MARKERS_STORAGE = 'radial-timeline-unsaved-markers';

const PENDING_SKETCH_LINKS_STORAGE = 'radial-timeline-pending-sketch-links';

export class MarkerStore extends Component {
    private records = new Map<string, ManuscriptMarker>();
    private failed = new Map<string, ManuscriptMarker>();
    private pendingSketchLinks = new Map<string, string>();
    private errors = new Set<string>();
    private listeners = new Set<() => void>();
    private queue: Promise<unknown> = Promise.resolve();
    private stopped = false;

    constructor(private app: App, private onCaptureFailed: () => void, private onCaptured?: (marker: ManuscriptMarker) => Promise<unknown>,
        private onLoaded?: (markers: ManuscriptMarker[], stopped: () => boolean) => void) { super(); }

    onload(): void {
        const { vault, workspace } = this.app;
        this.loadUnsaved();
        this.loadPendingSketchLinks();
        const sync = (file: TAbstractFile) => {
            const path = file.path;
            if (file instanceof TFile && this.isMarkerPath(path)) void this.run(() => this.refresh(path));
        };
        this.registerEvent(vault.on('create', sync));
        this.registerEvent(vault.on('modify', sync));
        this.registerEvent(vault.on('delete', file => {
            const path = file.path;
            if (this.isMarkerPath(path)) void this.run(() => this.refresh(path));
        }));
        this.registerEvent(vault.on('rename', (file, oldPath) => {
            if (this.isMarkerPath(oldPath)) void this.run(() => this.refresh(oldPath));
            sync(file);
            if (file instanceof TFolder) void this.rebase(oldPath, file.path);
        }));
        workspace.onLayoutReady(() => {
            if (!this.stopped) void this.run(async () => {
                for (const file of vault.getFiles()) if (this.isMarkerPath(file.path)) await this.refresh(file.path, false);
                this.changed();
                if (this.failed.size) this.onCaptureFailed();
                if (!this.stopped && this.records.size) this.onLoaded?.(this.list(), () => this.stopped);
            });
        });
    }

    onunload(): void {
        this.stopped = true;
        this.listeners.clear();
    }

    list(): ManuscriptMarker[] { return [...this.records.values()]; }
    failures(): ManuscriptMarker[] { return [...this.failed.values()]; }
    errorCount(): number { return this.errors.size; }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private changed(): void { this.listeners.forEach(listener => listener()); }

    private loadUnsaved(): void {
        const stored: unknown = this.app.loadLocalStorage(UNSAVED_MARKERS_STORAGE);
        if (!Array.isArray(stored)) return;
        for (const value of stored) {
            try {
                const id = (value as { id?: unknown } | null)?.id; // SAFE: readMarker checks every field; a missing id fails its file-name check
                const marker = readMarker(JSON.stringify(value), `${String(id)}.json`);
                this.failed.set(marker.id, marker);
            } catch {
                // An entry that is not a whole marker cannot be retried; it is left out.
            }
        }
    }

    private saveUnsaved(): void {
        this.app.saveLocalStorage(UNSAVED_MARKERS_STORAGE, this.failed.size ? [...this.failed.values()] : null);
    }

    private run<T>(operation: () => Promise<T>): Promise<T> {
        const result = this.queue.then(operation);
        this.queue = result.catch(() => undefined);
        return result;
    }

    private isMarkerPath(path: string): boolean {
        return path.startsWith(MARKERS_FOLDER + '/') && markerFilePattern.test(path.slice(MARKERS_FOLDER.length + 1));
    }

    private async refresh(path: string, notify = true): Promise<void> {
        const file = this.isMarkerPath(path) ? this.app.vault.getFileByPath(path) : null;
        if (!file) {
            this.records.delete(path);
            this.errors.delete(path);
            // The marker is gone, deleted here or on another device: there is nothing left to link the sketch to.
            this.clearSketchRetry(path.slice(MARKERS_FOLDER.length + 1, -'.json'.length));
        } else {
            try {
                const marker = readMarker(await this.app.vault.read(file), file.name);
                this.records.set(path, marker);
                this.errors.delete(path);
                // Linked already, to the sketch or to another scene: Retry could only fail.
                if (marker.linkedSceneId) this.clearSketchRetry(marker.id);
            } catch {
                this.records.delete(path);
                if (!this.errors.has(path)) new Notice(t('markers.invalidFile', { file: file.name }));
                this.errors.add(path);
            }
        }
        if (notify) this.changed();
    }

    private async ensureFolder(): Promise<void> {
        const { vault } = this.app;
        let path = '';
        for (const segment of MARKERS_FOLDER.split('/')) {
            path = path ? path + '/' + segment : segment;
            if (vault.getFolderByPath(path)) continue;
            try {
                await vault.createFolder(path);
            } catch (error) {
                if (!vault.getFolderByPath(path)) throw error;
            }
        }
    }

    retry(marker: ManuscriptMarker): Promise<void> {
        return this.capture(marker, true);
    }

    async capture(marker: ManuscriptMarker, retry = false): Promise<void> {
        await this.run(async () => {
            if (retry && this.failed.get(marker.id) !== marker) return;
            const path = systemFolderPath('Markers', marker.id + '.json');
            try {
                await this.ensureFolder();
                const existing = this.app.vault.getFileByPath(path);
                if (existing) {
                    const current = readMarker(await this.app.vault.read(existing), existing.name);
                    // An earlier save wrote the file, and the note was edited while it ran: this retry carries the edit.
                    const earlierSave = retry && current.createdAt === marker.createdAt && current.updatedAt < marker.updatedAt;
                    if (earlierSave) await this.write(current, marker);
                    else if (JSON.stringify(current) !== JSON.stringify(marker)) throw new Error(t('markers.changed'));
                } else {
                    await this.app.vault.create(path, JSON.stringify(marker, null, 2) + '\n');
                }
                this.records.set(path, marker);
                // The note may have been edited while this save ran: write the edit too, or keep it to retry.
                const edited = this.failed.get(marker.id);
                if (edited && edited !== marker) await this.write(marker, edited);
                this.failed.delete(marker.id);
                await this.onCaptured?.(edited ?? marker);
            } catch {
                // Keep the newest version: an edit made while this save ran, or this marker.
                if (!this.failed.has(marker.id)) this.failed.set(marker.id, marker);
                this.onCaptureFailed();
            }
            this.saveUnsaved();
            this.changed();
        });
    }

    editFailure(marker: ManuscriptMarker, note: string): void {
        const current = this.failed.get(marker.id);
        if (!current || current.note !== marker.note) throw new Error(t('markers.changed'));
        this.failed.set(marker.id, { ...current, note, updatedAt: new Date().toISOString() });
        this.saveUnsaved();
        this.changed();
    }

    /**
     * The author gives up an unsaved marker: one that can never save stops coming back at every start. It waits for a
     * Retry already running: a Retry that fails can't put the marker back. One that succeeds has saved it, and the
     * marker shows as saved.
     */
    discardFailure(marker: ManuscriptMarker): Promise<void> {
        return this.run(async () => {
            if (!this.failed.delete(marker.id)) return;
            this.saveUnsaved();
            this.changed();
        });
    }

    update(marker: ManuscriptMarker, changes: Partial<Pick<ManuscriptMarker, 'note' | 'anchor' | 'linkedSceneId' | 'sourceSceneId' | 'bookFolder' | 'markerFolder'>>): Promise<void> {
        return this.run(() => this.write(marker, {
            ...marker, ...changes, updatedAt: new Date().toISOString(),
        }));
    }

    pendingSketchLink(markerId: string): string | undefined {
        return this.pendingSketchLinks.get(markerId);
    }

    /** Create the file once. Keep its ID on this device if attaching it to the marker takes another try. */
    createLinkedSketch(marker: ManuscriptMarker, createSketch: () => Promise<string>): Promise<'linked' | 'retry' | 'retry-this-session'> {
        return this.run(async () => {
            if (marker.linkedSceneId || this.pendingSketchLinks.has(marker.id)) throw new Error(t('markers.changed'));
            const file = this.getMarkerFile(marker.id);
            this.checkVersion(await this.app.vault.read(file), file, marker);
            const sceneId = await createSketch();
            this.pendingSketchLinks.set(marker.id, sceneId);
            const persisted = this.savePendingSketchLinks();
            try {
                await this.attachSketch(marker, sceneId);
                return 'linked';
            } catch {
                this.changed();
                return persisted ? 'retry' : 'retry-this-session';
            }
        });
    }

    retrySketchLink(marker: ManuscriptMarker, canLink: (sceneId: string) => boolean): Promise<void> {
        return this.run(async () => {
            const sceneId = this.pendingSketchLinks.get(marker.id);
            if (!sceneId) return;
            if (!canLink(sceneId)) throw new Error(t('markers.sketchUnavailable'));
            await this.attachSketch(marker, sceneId);
        });
    }

    keepSketchUnlinked(markerId: string): Promise<void> {
        return this.run(async () => {
            const sceneId = this.pendingSketchLinks.get(markerId);
            if (!sceneId) return;
            this.pendingSketchLinks.delete(markerId);
            if (!this.savePendingSketchLinks()) {
                this.pendingSketchLinks.set(markerId, sceneId);
                throw new Error(t('markers.sketchRetryStorageFailed'));
            }
            this.changed();
        });
    }

    private loadPendingSketchLinks(): void {
        const pending = this.app.loadLocalStorage(PENDING_SKETCH_LINKS_STORAGE) as { schemaVersion?: unknown; links?: unknown } | null;
        if (pending?.schemaVersion !== 1 || !Array.isArray(pending.links)) return;
        for (const entry of pending.links) {
            if (!Array.isArray(entry)) continue;
            const markerId: unknown = entry[0];
            const sceneId: unknown = entry[1];
            if (typeof markerId === 'string' && markerFilePattern.test(markerId + '.json')
                && typeof sceneId === 'string' && isOpaqueSceneId(sceneId)) this.pendingSketchLinks.set(markerId, sceneId);
        }
    }

    private savePendingSketchLinks(): boolean {
        const pending = this.pendingSketchLinks.size ? { schemaVersion: 1, links: [...this.pendingSketchLinks] } : null;
        try {
            this.app.saveLocalStorage(PENDING_SKETCH_LINKS_STORAGE, pending);
            return true;
        } catch (error) {
            console.warn('Could not save pending marker links on this device.', error);
            return false;
        }
    }

    private clearSketchRetry(markerId: string): void {
        if (!this.pendingSketchLinks.delete(markerId)) return;
        this.savePendingSketchLinks();
        this.changed();
    }

    private async attachSketch(marker: ManuscriptMarker, sceneId: string): Promise<void> {
        const file = this.getMarkerFile(marker.id);
        await this.app.vault.process(file, raw => {
            const latest = readMarker(raw, file.name);
            if (latest.bookFolder !== marker.bookFolder || latest.sourceSceneId !== marker.sourceSceneId || sceneId === latest.sourceSceneId) {
                throw new Error(t('markers.changed'));
            }
            if (latest.linkedSceneId === sceneId) return raw;
            if (latest.linkedSceneId) throw new Error(t('markers.changed'));
            return JSON.stringify({ ...latest, linkedSceneId: sceneId, updatedAt: new Date().toISOString() }, null, 2) + '\n';
        });
        this.clearSketchRetry(marker.id);
        await this.refresh(file.path);
    }

    private getMarkerFile(markerId: string): TFile {
        const file = this.app.vault.getFileByPath(systemFolderPath('Markers', markerId + '.json'));
        if (!file) throw new Error(t('markers.changed'));
        return file;
    }

    private checkVersion(raw: string, file: TFile, marker: ManuscriptMarker): void {
        if (JSON.stringify(readMarker(raw, file.name)) !== JSON.stringify(marker)) throw new Error(t('markers.changed'));
    }

    private async write(previous: ManuscriptMarker, next: ManuscriptMarker): Promise<void> {
        const file = this.getMarkerFile(previous.id);
        await this.app.vault.process(file, raw => {
            this.checkVersion(raw, file, previous);
            return JSON.stringify(next, null, 2) + '\n';
        });
        await this.refresh(file.path);
    }

    delete(marker: ManuscriptMarker): Promise<void> {
        return this.run(async () => {
            const file = this.getMarkerFile(marker.id);
            this.checkVersion(await this.app.vault.read(file), file, marker);
            await this.app.fileManager.trashFile(file);
            this.clearSketchRetry(marker.id);
            await this.refresh(file.path);
        });
    }

    private rebase(oldPath: string, newPath: string): Promise<void> {
        return this.run(async () => {
            for (const file of this.app.vault.getFiles()) {
                const path = file.path;
                if (!this.isMarkerPath(path)) continue;
                await this.refresh(path, false);
                const marker = this.records.get(path);
                if (!marker || rebaseVaultPath(marker.bookFolder, oldPath, newPath) === marker.bookFolder) continue;
                try {
                    await this.app.vault.process(file, raw => {
                        const latest = readMarker(raw, file.name);
                        const bookFolder = rebaseVaultPath(latest.bookFolder, oldPath, newPath);
                        if (bookFolder === latest.bookFolder) return raw;
                        return JSON.stringify({ ...latest, bookFolder, updatedAt: new Date().toISOString() }, null, 2) + '\n';
                    });
                } catch {
                    new Notice(t('markers.rebaseFailed'));
                }
                await this.refresh(path, false);
            }
            for (const [id, marker] of this.failed) {
                const bookFolder = rebaseVaultPath(marker.bookFolder, oldPath, newPath);
                if (bookFolder !== marker.bookFolder) this.failed.set(id, { ...marker, bookFolder });
            }
            this.saveUnsaved();
            this.changed();
        });
    }

    export(fileStem: string, markdown: string): Promise<TFile> {
        return this.run(async () => {
            await this.ensureFolder();
            let path = systemFolderPath('Markers', fileStem + '.md');
            let version = 2;
            while (this.app.vault.getAbstractFileByPath(path)) {
                path = systemFolderPath('Markers', fileStem + ' (' + version++ + ').md');
            }
            return this.app.vault.create(path, markdown);
        });
    }
}
