import { App, Notice, TFile } from 'obsidian';
import { t } from '../i18n';
import { systemFolderPath } from '../utils/systemFolder';
import { readReviewBook, type ReviewBook, type ReviewMark, type ReviewPass, type StudioBridge } from './reviewModel';

export const label = (key: string, vars?: Record<string, string | number>) => t('ui.studioReview.' + key, vars);

export function editorialist(app: App): StudioBridge | undefined {
    const host = app as App & { plugins?: { plugins?: { editorialist?: { writingStudioV1?: StudioBridge } } } };
    return host.plugins?.plugins?.editorialist?.writingStudioV1;
}

export function report(error: unknown): void {
    new Notice(error instanceof Error ? error.message : label('failed'));
}

export class ReviewConflict extends Error {
    constructor() { super(label('conflict')); }
}

/** A vault-local, versioned file per book. A stale window cannot replace another window's notes. */
export class ReviewStore {
    private raw: string | null = null;
    private data?: ReviewBook;
    private busy = false;
    readonly path: string;
    /** Called after the store reread the file because another window or Sync changed it. */
    onReload?: () => void;
    constructor(private app: App, readonly id: string) {
        this.path = systemFolderPath('Reviews', encodeURIComponent(id) + '.json');
    }

    get book() { return this.data; }
    get pass() { return this.data?.passes.find(pass => pass.id === this.data?.current); }
    get locked() { return this.busy; }

    async load(): Promise<void> {
        const file = this.app.vault.getFileByPath(this.path);
        if (file) {
            const raw = await this.app.vault.read(file);
            this.data = readReviewBook(raw, this.id);
            this.raw = raw;
        } else {
            const initial = { id: crypto.randomUUID(), title: label('first'), author: label('author'), marks: [] };
            this.data = { schemaVersion: 1, bookId: this.id, current: initial.id, passes: [initial] };
            this.raw = null;
        }
    }

    /** Reread the file when it differs from what this window last read or wrote. */
    async reloadIfChanged(): Promise<boolean> {
        if (this.busy) return false;
        const file = this.app.vault.getFileByPath(this.path);
        if (!file) return false;
        const raw = await this.app.vault.read(file);
        if (raw === this.raw || this.busy) return false;
        return this.reload();
    }

    /** After a refused write, read the file again so the next action starts from what is on disk. */
    private async reload(): Promise<boolean> {
        try { await this.load(); }
        catch { return false; } // SAFE: an unreadable file keeps the last good copy; the next write still refuses
        this.onReload?.();
        return true;
    }

    /**
     * Record that Editorialist received these marks. The marks were already sent,
     * so a refused write is read again and retried once: setting a receipt on the
     * same ids is safe on fresh data, and leaving it unset would offer them again.
     */
    async linkReceipts(owner: string, ids: string[], receipt: ReviewMark['receipt'], sourceQuotes: Map<string, string>) {
        const edit = (_: ReviewPass, book: ReviewBook) => {
            const pass = book.passes.find(p => p.id === owner);
            if (!pass) throw new Error(label('passGone'));
            for (const m of pass.marks) if (ids.includes(m.id)) {
                m.receipt = receipt;
                const source = sourceQuotes.get(m.id);
                if (source !== undefined && source !== m.quote) m.sourceQuote = source;
            }
        };
        try { await this.change(edit); }
        catch (error) {
            if (!(error instanceof ReviewConflict)) throw error;
            await this.change(edit);
        }
    }

    async setFinished(owner: string, finished: boolean) {
        await this.change(pass => {
            if (pass.id !== owner) throw new ReviewConflict();
            if (finished) pass.finishedAt ??= Date.now();
            else delete pass.finishedAt;
        });
    }

    async saveMark(owner: string, baseline: ReviewMark | undefined, next: ReviewMark, retry: boolean) {
        if (this.busy) throw new Error(label('busy'));
        const firstSave = this.raw === null;
        if (retry) await this.load();
        await this.change((current, book) => {
            const pass = book.passes.find(p => p.id === owner) ?? (firstSave && !baseline ? current : undefined);
            if (!pass) throw new Error(label('passGone'));
            if (pass.finishedAt !== undefined && !baseline) throw new Error(label('reopenFirst'));
            const i = pass.marks.findIndex(m => m.id === next.id);
            const existing = pass.marks[i];
            if (JSON.stringify(existing) !== JSON.stringify(baseline)) {
                // The author explicitly chose to retry. Keep both versions when
                // the same note was edited, removed or sent in another window.
                if (!retry) throw new ReviewConflict();
                next.id = crypto.randomUUID();
                pass.marks.push(next);
            } else if (i < 0) pass.marks.push(next);
            else pass.marks[i] = next;
            book.current = pass.id;
        });
    }

    async change(edit: (pass: ReviewPass, book: ReviewBook) => void): Promise<void> {
        if (!this.data || this.busy) throw new Error(label('busy'));
        this.busy = true;
        try {
            const next = readReviewBook(JSON.stringify(this.data), this.id);
            const pass = next.passes.find(p => p.id === next.current);
            if (!pass) throw new Error(label('failed'));
            edit(pass, next);
            const content = JSON.stringify(next, null, 2);
            const vault = this.app.vault;
            const file = vault.getAbstractFileByPath(this.path);
            if (!file && this.raw === null) {
                const folder = systemFolderPath('Reviews');
                if (!vault.getFolderByPath(folder)) await vault.createFolder(folder);
                await vault.create(this.path, content);
            } else if (file instanceof TFile) {
                await vault.process(file, current => {
                    if (current !== this.raw) throw new ReviewConflict();
                    return content;
                });
            } else throw new ReviewConflict();
            this.raw = content;
            this.data = next;
        } catch (error) {
            this.busy = false;
            if (error instanceof ReviewConflict) await this.reload();
            throw error;
        } finally { this.busy = false; }
    }
}
