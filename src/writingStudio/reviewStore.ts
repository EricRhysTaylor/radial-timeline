import { App, Notice, TFile } from 'obsidian';
import { t } from '../i18n';
import { systemFolderPath } from '../utils/systemFolder';
import { readReviewBook, type ReviewBook, type ReviewMark, type ReviewPass, type StudioBridge, type StudioItem } from './reviewModel';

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

/**
 * A vault-local, versioned file per book. A stale window cannot replace another window's notes.
 * Every read and write holds `busy`, so a reread never lands inside a write.
 */
export class ReviewStore {
    private raw: string | null = null;
    private data?: ReviewBook;
    private busy = false;
    /** The pass this window made up before any file existed; another window may have written the file first. */
    private unsavedPass?: string;
    readonly path: string;
    /** Called after the store reread the file because another window or Sync changed it. */
    onReload?: () => void;
    constructor(private app: App, readonly id: string) {
        this.path = systemFolderPath('Reviews', encodeURIComponent(id) + '.json');
    }

    get book() { return this.data; }
    get pass() { return this.data?.passes.find(pass => pass.id === this.data?.current); }
    get locked() { return this.busy; }

    /** Recheck the saved pass before any remote sharing, including edits in other windows. */
    async unchanged(pass: ReviewPass): Promise<boolean> {
        const file = this.app.vault.getFileByPath(this.path);
        const saved = file ? await this.app.vault.read(file) : null;
        return !this.busy && this.pass === pass && this.raw !== null && this.raw === saved;
    }

    async load(): Promise<void> {
        const file = this.app.vault.getFileByPath(this.path);
        if (file) {
            this.apply(await this.app.vault.read(file));
        } else {
            const initial = { id: crypto.randomUUID(), title: label('first'), author: label('author'), marks: [] };
            this.data = { schemaVersion: 1, bookId: this.id, current: initial.id, passes: [initial] };
            this.raw = null;
            this.unsavedPass = initial.id;
        }
    }

    /** Read the file when Studio opens, holding the lock so a background reread cannot land in between. */
    async open(): Promise<void> {
        if (this.busy) throw new Error(label('busy'));
        this.busy = true;
        try { await this.load(); } finally { this.busy = false; }
    }

    private apply(raw: string) {
        this.data = readReviewBook(raw, this.id);
        this.raw = raw;
    }

    /** Reread the file when it differs from what this window last read or wrote. */
    async reloadIfChanged(): Promise<boolean> {
        if (this.busy) return false;
        const file = this.app.vault.getFileByPath(this.path);
        if (!file) return false;
        this.busy = true;
        let changed = false;
        try {
            const raw = await this.app.vault.read(file);
            if (raw !== this.raw) { this.apply(raw); changed = true; }
        } finally { this.busy = false; }
        if (changed) this.onReload?.();
        return changed;
    }

    /** Read the file again inside a refused write, while `busy` is still held. */
    private async reread(): Promise<boolean> {
        try { await this.load(); return true; }
        catch { return false; } // SAFE: an unreadable file keeps the last good copy; the next write still refuses
    }

    /**
     * Record that Editorialist received these marks. A refused write is read again
     * and retried once, because leaving the receipt unset would offer the marks again.
     * Only a mark that still has no receipt and still says what was sent is linked.
     * Returns how many marks were linked.
     */
    async linkReceipts(owner: string, receipt: NonNullable<ReviewMark['receipt']>, sent: StudioItem[]): Promise<number> {
        let linked = 0;
        const edit = (_: ReviewPass, book: ReviewBook) => {
            linked = 0;
            const pass = book.passes.find(p => p.id === owner);
            if (!pass) throw new Error(label('passGone'));
            for (const m of pass.marks) {
                const item = sent.find(s => s.id === m.id);
                // The sent quote may be the scene's Markdown for the same words, so the
                // note and the proposed wording are what show another window's edit.
                if (!item || m.receipt || m.note !== item.note || (m.replacement ?? '') !== (item.replacement ?? '')) continue;
                m.receipt = receipt;
                if (item.quote !== m.quote) m.sourceQuote = item.quote;
                linked++;
            }
        };
        try { await this.change(edit); }
        catch (error) {
            if (!(error instanceof ReviewConflict)) throw error;
            await this.change(edit);
        }
        return linked;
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
        // A first note made before any file existed goes to the current pass,
        // even when another window wrote the file first.
        const firstSave = !baseline && (this.raw === null || owner === this.unsavedPass);
        if (retry) {
            this.busy = true;
            try { await this.load(); } finally { this.busy = false; }
        }
        await this.change((current, book) => {
            const pass = book.passes.find(p => p.id === owner) ?? (firstSave ? current : undefined);
            if (!pass) throw new Error(label('passGone'));
            if (pass.finishedAt !== undefined && !baseline) throw new Error(label('reopenFirst'));
            const i = pass.marks.findIndex(m => m.id === next.id);
            const existing = pass.marks[i];
            // Merge conversation-only updates received while the edit form was open.
            if (existing && baseline && JSON.stringify({ ...existing, thread: undefined }) === JSON.stringify({ ...baseline, thread: undefined })) {
                next.thread = existing.thread;
                pass.marks[i] = next;
            } else if (JSON.stringify(existing) !== JSON.stringify(baseline)) {
                // The author explicitly chose to retry. Keep both versions when
                // the same note was edited, removed or sent in another window.
                if (!retry) throw new ReviewConflict();
                next.id = crypto.randomUUID();
                delete next.thread;
                delete next.readerShares;
                pass.marks.push(next);
            } else if (i < 0) pass.marks.push(next);
            else pass.marks[i] = next;
            book.current = pass.id;
        });
    }

    async change(edit: (pass: ReviewPass, book: ReviewBook) => void): Promise<void> {
        if (!this.data || this.busy) throw new Error(label('busy'));
        this.busy = true;
        let reloaded = false;
        try {
            // The text this edit is based on, taken with the data in one step.
            const base = this.raw;
            const next = readReviewBook(JSON.stringify(this.data), this.id);
            const pass = next.passes.find(p => p.id === next.current);
            if (!pass) throw new Error(label('failed'));
            edit(pass, next);
            const content = JSON.stringify(next, null, 2);
            readReviewBook(content, this.id);
            const vault = this.app.vault;
            const file = vault.getAbstractFileByPath(this.path);
            if (!file && base === null) {
                const folder = systemFolderPath('Reviews');
                if (!vault.getFolderByPath(folder)) await vault.createFolder(folder);
                await vault.create(this.path, content);
            } else if (file instanceof TFile) {
                await vault.process(file, current => {
                    if (current !== base) throw new ReviewConflict();
                    return content;
                });
            } else throw new ReviewConflict();
            this.raw = content;
            this.data = next;
        } catch (error) {
            if (error instanceof ReviewConflict) reloaded = await this.reread();
            throw error;
        } finally {
            this.busy = false;
            if (reloaded) this.onReload?.();
        }
    }
}
