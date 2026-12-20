import { describe, expect, it, vi } from 'vitest';
import { type App, TFile } from 'obsidian';
import { firstRevision, readReviewBook, summarizePass, type ReviewMark, type StudioBridge } from './reviewModel';
import { ReviewConflict, ReviewStore } from './reviewStore';

const mark: ReviewMark = {
    id: 'one', sceneId: 'scene1', path: 'One.md', kind: 'edit', quote: 'Wait.',
    replacement: 'Stop.', note: '', prefix: '', suffix: '', tags: [], position: 0, resolved: false,
};
const sent = { ...mark, receipt: { type: 'batch' as const, key: 'batch1' }, decision: 'pending' };
const bridge: StudioBridge = { open: vi.fn(), send: vi.fn(), status: vi.fn(), isCleaned: receipt => receipt.key === 'old' };

function fixture() {
    const file = new TFile('review.json');
    let raw = JSON.stringify({ schemaVersion: 1, bookId: 'book', current: 'first', passes: [
        { id: 'first', title: 'First', author: 'Author', marks: [mark] },
        { id: 'later', title: 'Later', author: 'Author', marks: [] },
    ] });
    const app = { vault: {
        getFileByPath: () => file, getAbstractFileByPath: () => file, read: async () => raw,
        process: async (_file: TFile, edit: (current: string) => string) => { raw = edit(raw); },
    } } as unknown as App;
    return { store: () => new ReviewStore(app, 'book'), raw: () => raw };
}

describe('Finishing a review pass', () => {
    it('refuses malformed new conversation data before writing any bytes', async () => {
        const vault = fixture();
        const store = vault.store();
        await store.open();
        const before = vault.raw();
        await expect(store.change(pass => {
            pass.marks[0].thread = [{ id: 'id', kind: 'ai', by: 'AI', text: 'Yes', at: 1, file: '',
                quote: '', question: '', prompt: '' }];
        })).rejects.toThrow(/Invalid/);
        expect(vault.raw()).toBe(before);
        expect(store.pass?.marks[0].thread).toBeUndefined();
    });

    it('merges a Word turn received while a note is being edited without duplicating the note', async () => {
        const store = fixture().store();
        await store.open();
        const baseline = store.pass!.marks[0];
        await store.change(pass => {
            pass.marks[0].thread = [{ id: 'id', kind: 'word', by: 'June', text: 'Yes', at: 1,
                batch: 'a', key: 'k', quote: '', prompt: '' }];
        });
        await store.saveMark('first', baseline, { ...baseline, note: 'New wording' }, false);
        expect(store.pass?.marks).toMatchObject([{ note: 'New wording', thread: [{ key: 'k' }] }]);
    });
    it('invalidates a sharing preview when another window changes the pass', async () => {
        const vault = fixture();
        const viewer = vault.store();
        const writer = vault.store();
        await viewer.load();
        await writer.load();
        const pass = viewer.pass!;
        expect(await viewer.unchanged(pass)).toBe(true);
        await writer.setFinished('first', true);
        expect(await viewer.unchanged(pass)).toBe(false);
    });
    it('persists completion for one pass, preserves the notes and supports reopening', async () => {
        const vault = fixture();
        const initial = vault.store();
        await initial.load();
        expect(initial.pass?.finishedAt).toBeUndefined();
        await initial.setFinished('first', true);
        const reopened = vault.store();
        await reopened.load();
        expect(reopened.pass?.finishedAt).toBeTypeOf('number');
        expect(reopened.pass?.marks).toEqual([mark]);
        expect(reopened.book?.passes[1].finishedAt).toBeUndefined();
        await expect(reopened.saveMark('first', undefined, { ...mark, id: 'two' }, false)).rejects.toThrow();
        await reopened.setFinished('first', false);
        await reopened.saveMark('first', undefined, { ...mark, id: 'two' }, false);
        expect(reopened.pass?.finishedAt).toBeUndefined();
        expect(reopened.pass?.marks).toHaveLength(2);
    });
    it('refuses stale pass changes and invalid saved completion values', async () => {
        const vault = fixture();
        const store = vault.store();
        await store.load();
        await expect(store.setFinished('later', true)).rejects.toThrow(ReviewConflict);
        expect(() => readReviewBook(vault.raw().replace('"marks":', '"finishedAt":"today","marks":'), 'book')).toThrow();
    });
    it('counts distinct scenes without inferring reading progress and separates revisions from references', () => {
        const stats = summarizePass([mark, { ...mark, kind: 'cut' }, { ...mark, kind: 'condense' },
            { ...mark, kind: 'expand' }, { ...mark, kind: 'reference' }, { ...mark, kind: 'comment', sceneId: 'scene2' },
            { ...sent, kind: 'question', receipt: { type: 'file', key: 'agenda' } },
            { ...sent, decision: 'accepted' }, { ...mark, resolved: true }]);
        expect(stats).toMatchObject({ scenes: 2, edits: 4, references: 1, comments: 1, questions: 1, resolved: 2 });
        expect(stats.unsent.map(m => m.kind)).toEqual(['edit', 'cut', 'condense', 'expand', 'comment']);
        expect(stats.linked.map(m => m.kind)).toEqual(['question']);
    });
    it('never offers a handoff for an empty, references-only or fully resolved pass', () => {
        for (const marks of [[], [{ ...mark, kind: 'reference' as const }], [{ ...sent, decision: 'rejected' }]]) {
            expect(summarizePass(marks).unsent).toEqual([]);
            expect(firstRevision(marks, bridge)).toBeUndefined();
        }
    });
    it('opens the first selected live item and resumes without resending linked work', () => {
        const note = { ...sent, kind: 'comment' as const, id: 'note', receipt: { type: 'file' as const, key: 'agenda' } };
        const ordered = [{ ...sent, decision: 'done' }, { ...sent, decision: 'unavailable' },
            { ...sent, receipt: { type: 'batch' as const, key: 'old' } }, note, sent];
        expect(firstRevision(ordered, bridge, new Set(['one']))).toBe(sent);
        expect(firstRevision(ordered, bridge)).toBe(note);
        expect(summarizePass(ordered).unsent).toHaveLength(0);
    });
});

describe('A review file changed by another window or Sync', () => {
    async function twoWindows() {
        const vault = fixture();
        const here = vault.store();
        const other = vault.store();
        await here.load();
        await other.load();
        await other.saveMark('first', undefined, { ...mark, id: 'theirs' }, false);
        return { vault, here };
    }
    it('refuses the first stale write, then the next action works without reopening Studio', async () => {
        const { vault, here } = await twoWindows();
        const reloaded = vi.fn();
        here.onReload = reloaded;
        await expect(here.setFinished('first', true)).rejects.toThrow(ReviewConflict);
        expect(reloaded).toHaveBeenCalledOnce();
        await here.setFinished('first', true);
        const saved = readReviewBook(vault.raw(), 'book').passes[0];
        expect(saved.finishedAt).toBeTypeOf('number');
        expect(saved.marks.map(m => m.id)).toEqual(['one', 'theirs']);
    });
    const item = { id: 'one', kind: 'edit' as const, sceneId: 'scene1', path: 'One.md', quote: 'Wait.', note: '', replacement: 'Stop.', tags: [] };
    it('records the receipt for marks already sent, so they are not offered again', async () => {
        const { vault, here } = await twoWindows();
        expect(await here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [item])).toBe(1);
        const saved = readReviewBook(vault.raw(), 'book').passes[0];
        expect(saved.marks.find(m => m.id === 'one')?.receipt).toEqual({ type: 'batch', key: 'batch1' });
        expect(saved.marks.find(m => m.id === 'theirs')).toBeDefined();
        expect(summarizePass(saved.marks).unsent.map(m => m.id)).toEqual(['theirs']);
    });
    it('leaves a mark unlinked when another window changed its wording after it was sent', async () => {
        const vault = fixture();
        const here = vault.store();
        const other = vault.store();
        await here.load();
        await other.load();
        await other.saveMark('first', mark, { ...mark, replacement: 'Halt.' }, false);
        expect(await here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [item])).toBe(0);
        expect(readReviewBook(vault.raw(), 'book').passes[0].marks[0].receipt).toBeUndefined();
    });
    it('reads the file again when it changes on disk, and not after its own write', async () => {
        const { here } = await twoWindows();
        expect(await here.reloadIfChanged()).toBe(true);
        expect(here.pass?.marks.map(m => m.id)).toEqual(['one', 'theirs']);
        await here.setFinished('first', true);
        expect(await here.reloadIfChanged()).toBe(false);
    });
});

describe('Rereading and writing the review file one at a time', () => {
    const book = (marks: ReviewMark[]) => JSON.stringify({ schemaVersion: 1, bookId: 'book', current: 'first', passes: [
        { id: 'first', title: 'First', author: 'Author', marks },
    ] });
    function gatedVault(initial: string | null) {
        const file = new TFile('review.json');
        let raw = initial;
        const gates: Array<() => void> = [];
        let held = false;
        const read = async () => {
            const snapshot = raw;
            if (held) await new Promise<void>(resolve => gates.push(resolve));
            return snapshot as string;
        };
        const app = { vault: {
            getFileByPath: () => (raw === null ? null : file),
            getAbstractFileByPath: () => (raw === null ? null : file),
            getFolderByPath: () => ({}), createFolder: async () => {},
            create: async (_path: string, content: string) => { raw = content; },
            read,
            process: async (_file: TFile, edit: (current: string) => string) => { raw = edit(await read()); },
        } } as unknown as App;
        return {
            store: () => new ReviewStore(app, 'book'), raw: () => raw, set: (next: string) => { raw = next; },
            hold: (on: boolean) => { held = on; }, release: () => gates.shift()?.(),
        };
    }
    const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

    it('never writes over another window\'s note while a reread is in progress', async () => {
        const vault = gatedVault(book([mark]));
        const here = vault.store();
        await here.load();
        vault.set(book([mark, { ...mark, id: 'theirs' }]));
        vault.hold(true);
        const rereading = here.reloadIfChanged();
        await settle();
        vault.release(); // the reread's first read finishes; a second read may follow
        await settle();
        // The author clicks Resolve while the reread is still under way.
        const resolving = here.change(pass => { pass.marks[0].resolved = true; }).catch(() => undefined);
        await settle();
        vault.release();
        await settle();
        vault.release();
        await settle();
        vault.hold(false);
        vault.release();
        await rereading;
        await resolving;
        expect(readReviewBook(vault.raw()!, 'book').passes[0].marks.map(m => m.id)).toContain('theirs');
    });
    it('saves a first note with Reload and retry when another window created the file first', async () => {
        const vault = gatedVault(null);
        const here = vault.store();
        await here.load();
        const owner = here.pass!.id;
        const other = vault.store();
        await other.load();
        await other.saveMark(other.pass!.id, undefined, { ...mark, id: 'theirs' }, false);
        await expect(here.saveMark(owner, undefined, { ...mark, id: 'mine' }, false)).rejects.toThrow(ReviewConflict);
        await here.saveMark(owner, undefined, { ...mark, id: 'mine' }, true);
        expect(readReviewBook(vault.raw()!, 'book').passes[0].marks.map(m => m.id)).toEqual(['theirs', 'mine']);
    });
});
