import type { ReviewBook, ReviewMark } from './reviewModel';

// Each turn stores what was discussed at the time. A later revision of the
// note or its anchor must not rewrite a prior conversation.
export type Turn = {
    id: string;
    by: string;
    at: number;
    text: string;
    quote: string;
    prompt: string;
    parent?: string;
} & (
    { kind: 'reader'; file: string; questionId: string; feedbackId: string; pasted: boolean; followUp?: string; pendingFollowUp?: string; parentFeedbackId?: string } |
    { kind: 'ai'; file: string; question: string } |
    { kind: 'word'; batch: string; key: string; response?: string; relatedKeys?: string[] }
);

export interface WordTurn {
    sceneId: string;
    batch: string;
    previous?: string;
    key: string;
    by: string;
    prompt: string;
    quote: string;
    text: string;
}

export function validThread(turns: unknown): boolean {
    if (!Array.isArray(turns)) return false;
    const seen = new Set<string>();
    const prior = new Map<string, Turn>();
    for (const t of turns as Turn[]) {
        if (!t || ![t.id, t.by, t.text, t.quote, t.prompt].every(s => typeof s === 'string') ||
            !t.id || seen.has(t.id) || !Number.isSafeInteger(t.at) || !t.text.trim()) return false;
        if (t.parent !== undefined) {
            const parent = prior.get(t.parent);
            if (!parent || parent.kind !== t.kind || (parent.kind === 'reader' && t.kind === 'reader' &&
                (t.questionId !== parent.questionId || t.prompt !== parent.followUp))) return false;
        }
        seen.add(t.id);
        prior.set(t.id, t);
        if (t.kind === 'ai') {
            if (typeof t.file !== 'string' || !t.file || typeof t.question !== 'string') return false;
        } else if (t.kind === 'reader') {
            if ([t.pendingFollowUp, t.parentFeedbackId].some(value => value !== undefined && (typeof value !== 'string' || !value.trim()))) return false;
            if (t.followUp !== undefined && (typeof t.followUp !== 'string' || !t.followUp.trim())) return false;
            if (![t.file, t.questionId, t.feedbackId].every(s => typeof s === 'string' && s) || typeof t.pasted !== 'boolean') return false;
        } else if (t.kind !== 'word' || typeof t.batch !== 'string' || !t.batch ||
            (t.relatedKeys !== undefined && (!Array.isArray(t.relatedKeys) || !t.relatedKeys.every(k => typeof k === 'string'))) ||
            typeof t.key !== 'string' || !t.key || (t.response !== undefined && typeof t.response !== 'string')) return false;
    }
    return true;
}

export function aiBranch(mark: ReviewMark, parent: string) {
    const turns = mark.thread ?? [];
    if (!validThread(turns)) throw new Error('Invalid conversation');
    const history: { question: string; answer: string }[] = [];
    for (let id: string | undefined = parent; id;) {
        const turn = turns.find(t => t.id === id);
        if (turn?.kind !== 'ai') throw new Error('Missing AI reply');
        history.unshift({ question: turn.question, answer: turn.text });
        id = turn.parent;
    }
    return history;
}

export function threadOwner(book: ReviewBook, key: string) {
    const hits = book.passes.flatMap(pass => pass.marks.filter(mark => mark.id === key ||
        mark.thread?.some(t => t.kind !== 'word' ? t.id === key : t.key === key || t.relatedKeys?.includes(key))).map(mark => ({ pass, mark })));
    return hits.length === 1 ? hits[0] : undefined;
}

function printed(text: string) {
    return text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '...')
        .replace(/—/g, '---').replace(/–/g, '--').replace(/\s+/g, ' ').trim();
}

// Never route by a Word comment number (Word renumbers them), scene alone,
// or a partial quotation. Repeated prompts in separate passes are ambiguous.
export function attachWord(book: ReviewBook, rows: WordTurn[], prompt: (m: ReviewMark) => string) {
    const marks = book.passes.flatMap(p => p.marks).filter(m => m.kind !== 'reference');
    let matched = 0;
    for (const row of rows) {
        if (!row.text.trim() || !row.by.trim() || !row.key || !row.batch) continue;
        const hits = marks.filter(m => m.sceneId === row.sceneId && printed(prompt(m)) === printed(row.prompt) &&
            (!m.quote || printed(m.quote) === printed(row.quote)));
        if (hits.length !== 1) continue;
        const mark = hits[0];
        const existing = threadOwner(book, row.key);
        if (existing) {
            if (existing.mark === mark) matched++;
            continue;
        }
        const thread = mark.thread ??= [];
        // A later returned file can contain both the previous exchange and
        // the editor's next answer. Keep the original Word response editable
        // against its own batch, with a link back from the repeated comment.
        const repeated = thread.filter(t => t.kind === 'word' && t.by === row.by &&
            t.prompt === row.prompt && t.text === row.text && t.quote === mark.quote);
        // Drafts in later files fork a copy of the same comment. Only link
        // a repeat if every copy descends from one matching original.
        const ids = new Set(repeated.map(turn => turn.id));
        const prior = repeated[repeated.length - 1];
        if (prior?.kind === 'word' && repeated.every((turn, index) =>
            turn.kind === 'word' && turn.batch !== row.batch &&
            (index === 0 || (turn.parent !== undefined && ids.has(turn.parent))))) {
            (prior.relatedKeys ??= []).push(row.key);
            matched++;
            continue;
        }
        const parents = row.previous ? thread.filter(t => t.kind === 'word' &&
            printed(t.response || t.text) === printed(row.previous ?? '')) : [];
        const parent = parents.length === 1 ? parents[0].id : undefined;
        thread.push({ kind: 'word', id: crypto.randomUUID(), parent, by: row.by, at: Date.now(), text: row.text,
            batch: row.batch, key: row.key, prompt: row.prompt, quote: mark.quote });
        matched++;
    }
    return matched;
}
