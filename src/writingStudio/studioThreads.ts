import type RadialTimelinePlugin from '../main';
import { WRITING_STUDIO_VIEW_TYPE } from './constants';
import { openWritingStudio } from './openWritingStudio';
import { WritingStudioView } from './WritingStudioView';
import { label, ReviewStore } from './reviewStore';
import { printedComment } from './wordNotes';
import { attachWord, threadOwner, type WordTurn } from './threadModel';
import type { ReviewBook } from './reviewModel';

// Editorialist sends only successfully imported Word comments. It never has
// to locate, parse or write a Studio review file itself.
export function studioThreads(plugin: RadialTimelinePlugin) {
    function active(folder: string) {
        const book = plugin.getActiveBook();
        if (!book || !folder || book.sourceFolder.replace(/\/$/, '') !== folder.replace(/\/$/, '')) {
            throw new Error(label('sameBook'));
        }
        return book.id;
    }
    function views() {
        return plugin.app.workspace.getLeavesOfType(WRITING_STUDIO_VIEW_TYPE)
            .map(leaf => leaf.view).filter((v): v is WritingStudioView => v instanceof WritingStudioView);
    }
    // Multiple response windows and imports can target the same book, even
    // when no Studio view owns its store. Read the next draft only after the
    // previous write settles. A failed write still rejects its own caller.
    const updates = new Map<string, Promise<number>>();
    async function update(folder: string, change: (book: ReviewBook) => number) {
        const id = active(folder);
        const run = () => applyUpdate(id, folder, change);
        const previous = updates.get(id);
        const next = previous ? previous.then(run, run) : run();
        updates.set(id, next);
        try {
            return await next;
        } finally {
            if (updates.get(id) === next) updates.delete(id);
        }
    }
    async function applyUpdate(id: string, folder: string, change: (book: ReviewBook) => number) {
        if (active(folder) !== id) throw new Error(label('sameBook'));
        const reviews = () => views().flatMap(view => view.threadReview(id) ?? []);
        const deadline = Date.now() + 15000;
        while (reviews().some(review => review.threadBusy)) {
            if (Date.now() >= deadline) throw new Error(label('busy'));
            await new Promise(resolve => window.setTimeout(resolve, 50));
        }
        const owner = reviews()[0];
        const store = owner?.threadStore ?? new ReviewStore(plugin.app, id);
        if (owner) await store.reloadIfChanged();
        else await store.open();
        if (reviews().some(review => review.threadBusy)) throw new Error(label('busy'));
        if (!store.book?.passes.some(pass => pass.marks.length)) return 0;
        const draft = structuredClone(store.book);
        const count = change(draft);
        if (active(folder) !== id) throw new Error(label('sameBook'));
        if (count && JSON.stringify(draft) !== JSON.stringify(store.book)) {
            await store.change((_, data) => { data.passes = draft.passes; });
            // The vault write is final. Other windows also reload on vault events.
            for (const review of reviews()) review.refreshAfterThreadWrite();
        }
        return count;
    }
    return {
        receive: (folder: string, replies: WordTurn[]) => update(folder, book =>
            attachWord(book, replies, mark => printedComment(mark, label(mark.kind)))),
        respond: (folder: string, responses: { key: string; text: string; batch: string }[]) => update(folder, book => {
            let count = 0;
            for (const { key, text, batch } of responses) {
                if (typeof key !== 'string' || !key.trim() || typeof batch !== 'string' || !batch.trim() ||
                    typeof text !== 'string') throw new Error(label('threadMissing'));
                const found = threadOwner(book, key);
                const thread = found?.mark.thread;
                const turn = thread?.find(t => t.kind === 'word' && (t.key === key || t.relatedKeys?.includes(key)));
                if (!thread || turn?.kind !== 'word') continue;
                if (turn.key === key && turn.batch !== batch) throw new Error(label('threadMissing'));
                if (turn.key !== key) {
                    // A different returned document has its own draft. Never
                    // overwrite a response already prepared in an older file.
                    if (!text.trim()) continue;
                    turn.relatedKeys = turn.relatedKeys?.filter(k => k !== key);
                    thread.push({ ...turn, id: crypto.randomUUID(), at: Date.now(), key, batch,
                        parent: turn.id, relatedKeys: [], response: text.trim() });
                } else turn.response = text.trim();
                count++;
            }
            return count;
        }),
        async open(folder: string, key: string) {
            const id = active(folder);
            await openWritingStudio(plugin.app);
            const view = views()[0];
            if (!view || active(folder) !== id) throw new Error(label('sameBook'));
            await view.openThread(id, key);
        },
    };
}
