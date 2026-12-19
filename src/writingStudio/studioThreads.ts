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
    async function update(folder: string, change: (book: ReviewBook) => number) {
        const id = active(folder);
        const store = new ReviewStore(plugin.app, id);
        await store.load();
        if (!store.book?.passes.some(pass => pass.marks.length)) return 0;
        const draft = structuredClone(store.book);
        const count = change(draft);
        if (active(folder) !== id) throw new Error(label('sameBook'));
        if (count && JSON.stringify(draft) !== JSON.stringify(store.book)) {
            await store.change((_, data) => { data.passes = draft.passes; });
            await Promise.all(views().map(view => view.refreshThreads(id)));
        }
        return count;
    }
    return {
        receive: (folder: string, replies: WordTurn[]) => update(folder, book =>
            attachWord(book, replies, mark => printedComment(mark, label(mark.kind)))),
        respond: (folder: string, responses: { key: string; text: string; batch: string }[]) => update(folder, book => {
            let count = 0;
            for (const { key, text, batch } of responses) {
                const found = threadOwner(book, key);
                const thread = found?.mark.thread;
                const turn = thread?.find(t => t.kind === 'word' && (t.key === key || t.relatedKeys?.includes(key)));
                if (!thread || turn?.kind !== 'word') continue;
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
