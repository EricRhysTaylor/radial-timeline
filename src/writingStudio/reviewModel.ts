import { validThread, type Turn } from './threadModel';

export type StudioKind = 'comment' | 'question' | 'edit' | 'cut' | 'expand' | 'condense';

export interface StudioItem {
    id: string;
    kind: StudioKind;
    sceneId: string;
    path: string;
    quote: string;
    note: string;
    replacement: string;
    tags: string[];
}

export interface StudioPass {
    title: string;
    author: string;
    folder: string;
    items: StudioItem[];
}

export interface StudioReceipt {
    type: 'file' | 'batch';
    key: string;
}

export interface StudioFeedback {
    folder: string;
    reviewer: string;
    items: (StudioItem & { answer: string })[];
}

export interface StudioBridge {
    replyToWord?(folder: string, batch: string, key: string): Promise<void>;
    savedReaderFeedback?(feedback: StudioFeedback): Promise<Record<string, string>>;
    importReaderFeedback?(feedback: StudioFeedback): Promise<StudioReceipt>;
    checkFeedback?(feedback: StudioFeedback): Promise<void>;
    importFeedback?(feedback: StudioFeedback): Promise<StudioReceipt>;
    importWord?(folder: string, file: File): Promise<void>;
    isCleaned?(receipt: StudioReceipt): boolean;
    send(pass: StudioPass, linked: (receipt: StudioReceipt, ids: string[]) => Promise<void>): Promise<void>;
    status(receipt: StudioReceipt, items: StudioItem[]): Promise<Record<string, string>>;
    open(receipt: StudioReceipt, item: StudioItem): Promise<void>;
}

export type MarginMode = 'read' | 'time' | 'review';
// Keep the full note path and subpath for navigation, even when a shorter alias is shown.
export function reviewReference(note: string): { target: string; label: string } {
    const [rawTarget, alias] = note.trim().replace(/^\[\[|\]\]$/g, '').split('|', 2);
    const target = rawTarget.trim();
    const [path, ...headings] = target.split('#');
    const name = path.split('/').pop()?.replace(/\.md$/i, '');
    return { target, label: alias?.trim() || [name, ...headings].filter(Boolean).join(' · ') || target };
}

export type MarkKind = StudioKind | 'reference';
export interface Passage {
    quote: string;
    prefix: string;
    suffix: string;
}
export interface ReviewMark extends Passage, Omit<StudioItem, 'kind' | 'quote'> {
    position: number;
    kind: MarkKind;
    resolved: boolean;
    receipt?: StudioReceipt;
    decision?: string;
    sourceQuote?: string;
    thread?: Turn[];
    readerShares?: { id: string; project: string; release: string; version: number; prompt: string; quote: string }[];
}
export interface ReviewPass {
    id: string;
    title: string;
    author: string;
    marks: ReviewMark[];
    finishedAt?: number;
}
export interface ReviewBook {
    schemaVersion: 1;
    bookId: string;
    current: string;
    passes: ReviewPass[];
}

export function readReviewBook(raw: string, bookId: string): ReviewBook {
    const book = JSON.parse(raw) as ReviewBook; // SAFE: validate the persisted shape below.
    const str = (s: unknown) => typeof s === 'string';
    if (book?.schemaVersion !== 1 || book.bookId !== bookId || !Array.isArray(book.passes) ||
        !book.passes.some(pass => pass.id === book.current) ||
        book.passes.some(pass => !str(pass.id) || !str(pass.title) || !str(pass.author) || !Array.isArray(pass.marks) ||
            (pass.finishedAt !== undefined && !Number.isSafeInteger(pass.finishedAt)) ||
            pass.marks.some(m => ![m.id, m.sceneId, m.path, m.quote, m.prefix, m.suffix, m.note, m.replacement].every(str) ||
                (m.readerShares !== undefined && (!Array.isArray(m.readerShares) || m.readerShares.some(s =>
                    !s || ![s.id, s.project, s.release, s.prompt, s.quote].every(str) || !Number.isSafeInteger(s.version)))) ||
                (m.thread !== undefined && !validThread(m.thread)) ||
                (m.sourceQuote !== undefined && !str(m.sourceQuote)) || !Number.isInteger(m.position) || typeof m.resolved !== 'boolean' || !Array.isArray(m.tags) || !m.tags.every(str) ||
                !['comment', 'question', 'reference', 'edit', 'cut', 'expand', 'condense'].includes(m.kind) ||
                (m.receipt && (!str(m.receipt.key) || !['batch', 'file'].includes(m.receipt.type)))))) {
        throw new Error('Invalid Writing Studio review file');
    }
    return book;
}

export function passage(text: string, start: number, end: number): Passage | null {
    const raw = text.slice(start, end);
    const quote = raw.trim();
    if (!quote) return null;
    const at = start + raw.indexOf(quote);
    return { quote, prefix: text.slice(Math.max(0, at - 48), at), suffix: text.slice(at + quote.length, at + quote.length + 48) };
}

// Never guess between repeated passages. A short quote that loses its context
// is unsafe even when there is just one occurrence left after an edit.
export function locate(text: string, anchor: Passage): number | null {
    const { quote, prefix, suffix } = anchor;
    if (!quote) return null;
    const hits: number[] = [];
    for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) hits.push(i);
    const exact = hits.filter(i => text.slice(0, i).endsWith(prefix) && text.slice(i + quote.length).startsWith(suffix));
    if (exact.length === 1) return exact[0];
    if (hits.length !== 1 || quote.length < 16) return null;
    const i = hits[0];
    return text.slice(0, i).endsWith(prefix.slice(-12)) || text.slice(i + quote.length).startsWith(suffix.slice(0, 12)) ? i : null;
}

export function destination(kind: MarkKind): 'file' | 'batch' | 'private' {
    if (kind === 'reference') return 'private';
    return kind === 'comment' || kind === 'question' ? 'file' : 'batch';
}

// Number the whole pass in manuscript order before filtering either the margin or the sidebar.
export function numberPass(ordered: readonly ReviewMark[]) {
    const numbers = new Map<ReviewMark, number>();
    const open: ReviewMark[] = [];
    ordered.forEach((mark, index) => {
        numbers.set(mark, index + 1);
        if (!isClosed(mark)) open.push(mark);
    });
    return { numbers, open };
}

export function isClosed(mark: ReviewMark): boolean {
    return mark.resolved || decided(mark.decision);
}

export function inMarginWindow(index: number, current: number, width: number, visible = false): boolean {
    return width >= 720 && (visible || Math.abs(index - current) <= 1);
}

export function decided(status?: string): boolean {
    return ['done', 'accepted', 'rejected', 'rewritten'].includes(status ?? '');
}

export function decisionFor(mark: ReviewMark, status?: string) {
    return !status || (decided(mark.decision) && (status === 'unavailable' || status === 'cleaned')) ? mark.decision : status;
}

/** Counts are for the whole pass, even when the sidebar is filtered. A mark
 * tells us which scene was annotated, never how much of the book was read. */
export function summarizePass(marks: readonly ReviewMark[]) {
    const open = marks.filter(mark => !isClosed(mark));
    const editorial = open.filter(mark => mark.kind !== 'reference');
    return {
        scenes: new Set(marks.map(mark => mark.sceneId)).size,
        edits: editorial.filter(mark => destination(mark.kind) === 'batch').length,
        comments: editorial.filter(mark => mark.kind === 'comment').length,
        questions: editorial.filter(mark => mark.kind === 'question').length,
        references: open.length - editorial.length,
        resolved: marks.length - open.length,
        unsent: editorial.filter(mark => !mark.receipt),
        linked: editorial.filter(mark => mark.receipt),
    };
}

/** Only a live item in this pass can be opened. After a partial selection
 * start at the first one the author chose, in manuscript order. */
export function firstRevision(ordered: readonly ReviewMark[], bridge: StudioBridge, selected?: ReadonlySet<string>) {
    return ordered.find(mark => mark.receipt && mark.kind !== 'reference' && !isClosed(mark)
        && mark.decision !== 'unavailable' && mark.decision !== 'cleaned'
        && !bridge.isCleaned?.(mark.receipt) && (!selected || selected.has(mark.id)));
}
