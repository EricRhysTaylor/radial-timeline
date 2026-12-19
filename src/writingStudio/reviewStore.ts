import { App, Notice, TFile } from 'obsidian';
import { t } from '../i18n';
import { systemFolderPath } from '../utils/systemFolder';
import { readReviewBook, type ReviewBook, type ReviewPass, type StudioBridge } from './reviewModel';

export const label = (key: string, vars?: Record<string, string | number>) => t('ui.studioReview.' + key, vars);

export function editorialist(app: App): StudioBridge | undefined {
    const host = app as App & { plugins?: { plugins?: { editorialist?: { writingStudioV1?: StudioBridge } } } };
    return host.plugins?.plugins?.editorialist?.writingStudioV1;
}

export function report(error: unknown): void {
    new Notice(error instanceof Error ? error.message : label('failed'));
}

/** A vault-local, versioned file per book. A stale window cannot replace another window's notes. */
export class ReviewStore {
    private raw: string | null = null;
    private data?: ReviewBook;
    private busy = false;
    private readonly path: string;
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
                    if (current !== this.raw) throw new Error(label('conflict'));
                    return content;
                });
            } else throw new Error(label('conflict'));
            this.raw = content;
            this.data = next;
        } finally { this.busy = false; }
    }
}
