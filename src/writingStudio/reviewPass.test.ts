import { describe, expect, it, vi } from 'vitest';
import { type App, TFile } from 'obsidian';
import { numberPass, firstRevision, readReviewBook, summarizePass, type ReviewMark, type StudioBridge } from './reviewModel';
import { ReviewConflict, ReviewStore } from './reviewStore';
import { StudioReview } from './StudioReview';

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
        getFileByPath: () => file, getAbstractFileByPath: () => file,
        read: async () => { if (unreadable) throw new Error('Unreadable'); await held; return raw; },
        process: async (_file: TFile, edit: (current: string) => string) => { raw = edit(raw); },
        on: () => ({}),
    }, workspace: { on: () => ({}) } } as unknown as App;
    let unreadable = false;
    let held: Promise<void> | undefined;
    return {
        app, store: () => new ReviewStore(app, 'book'), raw: () => raw, unreadable: (on: boolean) => { unreadable = on; },
        /** The next reads take until `until` settles, as a read from disk takes a moment. */
        holdReads: (until: Promise<void>) => { held = until; },
    };
}

describe('Finishing a review pass', () => {
    it('keeps passage numbers in both lists and in the margin when a mark is resolved', () => {
        const first = { ...mark, resolved: true };
        const second = { ...mark, id: 'two' };
        const { numbers, open } = numberPass([first, second]);
        expect(numbers.get(first)).toBe(1);
        expect(open).toEqual([second]);
        expect(numbers.get(open[0])).toBe(2);
        first.resolved = false;
        expect(numberPass([first, second]).numbers.get(second)).toBe(2);
    });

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
        expect(await here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [item], [mark])).toBe(1);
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
        expect(await here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [item], [mark])).toBe(0);
        expect(readReviewBook(vault.raw(), 'book').passes[0].marks[0].receipt).toBeUndefined();
    });
    it('keeps the receipt when the file could not be read again, and saves it with the next change', async () => {
        const { vault, here } = await twoWindows();
        vault.unreadable(true);
        await expect(here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [item], [mark])).rejects.toThrow();
        expect(summarizePass(here.pass!.marks).unsent).toEqual([]);
        vault.unreadable(false);
        // The other window's note arrives; the sent one is still not offered again.
        await here.reloadIfChanged();
        expect(summarizePass(here.pass!.marks).unsent.map(m => m.id)).toEqual(['theirs']);
        await here.setFinished('first', true);
        const saved = readReviewBook(vault.raw(), 'book').passes[0];
        expect(saved.marks.find(m => m.id === 'one')?.receipt).toEqual({ type: 'batch', key: 'batch1' });
        expect(saved.marks.map(m => m.id)).toEqual(['one', 'theirs']);
    });
    it.each([
        ['moved to another passage', { quote: 'Go.', prefix: 'Then ' }],
        ['moved to the same words elsewhere', { prefix: 'Later, ' }],
        ['moved to another scene', { sceneId: 'scene2', path: 'Two.md' }],
        ['turned into a question', { kind: 'question' as const }],
        ['tagged', { tags: ['pacing'] }],
        ['gave another note', { note: 'Too slow.' }],
        ['gave another replacement', { replacement: 'Halt.' }],
    ])('does not put a waiting receipt on a note that another window %s', async (_, change) => {
        const vault = fixture();
        const here = vault.store();
        const other = vault.store();
        await here.load();
        await other.load();
        await other.saveMark('first', mark, { ...mark, ...change }, false);
        vault.unreadable(true);
        await expect(here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [item], [mark])).rejects.toThrow();
        vault.unreadable(false);
        await here.reloadIfChanged();
        expect(summarizePass(here.pass!.marks).unsent.map(m => m.id)).toEqual(['one']);
        await here.setFinished('first', true);
        const saved = readReviewBook(vault.raw(), 'book').passes[0].marks[0];
        expect(saved).toMatchObject(change);
        expect(saved.receipt).toBeUndefined();
    });
    it('still puts a waiting receipt on its note when the scene was only renamed', async () => {
        const vault = fixture();
        const here = vault.store();
        const other = vault.store();
        await here.load();
        await other.load();
        await other.saveMark('first', mark, { ...mark, path: 'Renamed.md' }, false);
        vault.unreadable(true);
        // The sent words were the scene's Markdown, and the marks sent are this window's own.
        await expect(here.linkReceipts('first', { type: 'batch', key: 'batch1' }, [{ ...item, quote: '*Wait.*' }], here.pass!.marks)).rejects.toThrow();
        vault.unreadable(false);
        await here.reloadIfChanged();
        await here.setFinished('first', true);
        expect(readReviewBook(vault.raw(), 'book').passes[0].marks[0]).toMatchObject({ path: 'Renamed.md', receipt: { key: 'batch1' }, sourceQuote: '*Wait.*' });
    });
    it('saves a note in its own pass without moving the other windows back to it', async () => {
        const vault = fixture();
        const here = vault.store();
        await here.load();
        const other = vault.store();
        await other.load();
        await other.change((_, book) => { book.current = 'later'; });
        // The note was begun in the first pass before the other window moved on.
        await here.saveMark('first', undefined, { ...mark, id: 'mine' }, true);
        const saved = readReviewBook(vault.raw(), 'book');
        expect(saved.passes[0].marks.map(m => m.id)).toEqual(['one', 'mine']);
        expect(saved.current).toBe('later');
    });
    it('keeps reader questions on their original scene until withdrawn and rechecks after waiting', async () => {
        const vault = fixture();
        const store = vault.store();
        await store.load();
        const share = { id: 'q', project: 'book', release: 'r', version: 1, prompt: 'Why?', quote: mark.quote };
        await store.change(pass => { pass.marks[0].readerShares = [share]; });
        const list = vi.fn().mockResolvedValue({ project_id: 'book', questions: [{ id: 'q' }] });
        const review = Object.assign(Object.create(StudioReview.prototype) as object, {
            store, sending: false, host: { refresh: vi.fn() }, readerService: () => ({ list }),
        }) as unknown as { reattach(id: string, place: Partial<ReviewMark>): Promise<void> };
        await review.reattach('one', { sceneId: 'scene1', quote: 'Later.' });
        expect(list).not.toHaveBeenCalled();
        const target = { sceneId: 'scene2', path: 'Two.md', quote: 'Go.' };
        const before = vault.raw();
        await expect(review.reattach('one', target)).rejects.toThrow('Withdraw this question');
        expect(vault.raw()).toBe(before);
        list.mockImplementationOnce(async () => {
            await store.change(pass => { pass.marks[0].readerShares!.push({ ...share, id: 'another' }); });
            return { project_id: 'book', questions: [] };
        });
        await expect(review.reattach('one', target)).rejects.toThrow('changed elsewhere');
        expect(store.pass?.marks[0].sceneId).toBe('scene1');
        list.mockResolvedValue({ project_id: 'book', questions: [] });
        await review.reattach('one', target);
        expect(readReviewBook(vault.raw(), 'book').passes[0].marks[0]).toMatchObject(target);
    });
    it('says so when the note being reattached is gone or was sent meanwhile', async () => {
        const vault = fixture();
        const store = vault.store();
        await store.load();
        const review = Object.assign(Object.create(StudioReview.prototype) as object, { store, sending: false, host: { refresh: vi.fn() } }) as unknown as {
            reattach(id: string, place: Partial<ReviewMark>): Promise<void>;
        }; // SAFE: the real move with only the store and the redraw it calls
        await review.reattach('one', { quote: 'Go.' });
        expect(store.pass?.marks[0].quote).toBe('Go.');
        await expect(review.reattach('removed', { quote: 'No.' })).rejects.toThrow('changed elsewhere');
        await store.change(pass => { pass.marks[0].receipt = { type: 'batch', key: 'batch1' }; });
        await expect(review.reattach('one', { quote: 'No.' })).rejects.toThrow('changed elsewhere');
        expect(store.pass?.marks[0].quote).toBe('Go.');
    });
    it('leaves attach mode when the note to move is gone or was sent, and keeps it while the store is busy', async () => {
        const vault = fixture();
        const store = vault.store();
        await store.load();
        const review = Object.assign(Object.create(StudioReview.prototype) as object, { store, sending: false, attaching: '', host: { refresh: vi.fn() } }) as unknown as {
            attaching: string;
            sending: boolean;
            reattach(id: string, place: Partial<ReviewMark>): Promise<void>;
        }; // SAFE: the real move with only the store and the redraw it calls
        review.attaching = 'removed';
        await expect(review.reattach('removed', { quote: 'No.' })).rejects.toThrow('changed elsewhere');
        expect(review.attaching).toBe('');

        review.attaching = 'one';
        review.sending = true;
        await expect(review.reattach('one', { quote: 'Go.' })).rejects.toThrow();
        expect(review.attaching).toBe('one');
        review.sending = false;
        await review.reattach('one', { quote: 'Go.' });
        expect(review.attaching).toBe('');

        await store.change(pass => { pass.marks[0].receipt = { type: 'batch', key: 'batch1' }; });
        review.attaching = 'one';
        await expect(review.reattach('one', { quote: 'No.' })).rejects.toThrow('changed elsewhere');
        expect(review.attaching).toBe('');
    });
    it.each([
        ['removed', (marks: ReviewMark[]) => { marks.splice(0, 1); }, ''],
        ['sent', (marks: ReviewMark[]) => { marks[0].receipt = { type: 'batch', key: 'batch1' }; }, ''],
        // The note is still there to move: the next try works.
        ['left alone, adding a note of its own', (marks: ReviewMark[]) => { marks.push({ ...mark, id: 'theirs' }); }, 'one'],
    ])('leaves attach mode when another window has %s the note and this one has not read the file again yet', async (_what, change, attaching) => {
        const vault = fixture();
        const store = vault.store();
        const other = vault.store();
        await store.load();
        await other.load();
        const review = Object.assign(Object.create(StudioReview.prototype) as object, { store, sending: false, attaching: 'one', host: { refresh: vi.fn() } }) as unknown as {
            attaching: string;
            reattach(id: string, place: Partial<ReviewMark>): Promise<void>;
        }; // SAFE: the real move with only the store and the redraw it calls
        await other.change(pass => change(pass.marks));
        // This window still holds the note as it was, so the move is refused only when it is written.
        await expect(review.reattach('one', { quote: 'Go.' })).rejects.toThrow(ReviewConflict);
        expect(review.attaching).toBe(attaching);
        if (!attaching) return;
        await review.reattach('one', { quote: 'Go.' });
        expect(review.attaching).toBe('');
        expect(readReviewBook(vault.raw(), 'book').passes[0].marks.map(m => [m.id, m.quote])).toEqual([['one', 'Go.'], ['theirs', 'Wait.']]);
    });
    it.each([
        ['removed', (marks: ReviewMark[]) => { marks.splice(0, 1); }, ''],
        ['sent', (marks: ReviewMark[]) => { marks[0].receipt = { type: 'batch', key: 'batch1' }; }, ''],
        ['left alone, adding a note of its own', (marks: ReviewMark[]) => { marks.push({ ...mark, id: 'theirs' }); }, 'one'],
    ])('leaves attach mode once the file is read again, when another window has %s the note and the move came during that read', async (_what, change, attaching) => {
        const vault = fixture();
        const refresh = vi.fn();
        const host = { text: { ownerDocument: {}, parentElement: {}, win: {} }, enabled: () => true, refresh };
        // The real Studio review, loaded as Writing Studio loads it: its own store, and its own answer to a reread.
        const studio = new StudioReview(vault.app, host as unknown as ConstructorParameters<typeof StudioReview>[1], 'book'); // SAFE: only what loading and a reread use
        studio.load();
        await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
        const review = studio as unknown as {
            attaching: string;
            store: ReviewStore;
            reattach(id: string, place: Partial<ReviewMark>): Promise<void>;
        }; // SAFE: the private state and move of the real review
        const other = vault.store();
        await other.load();
        await other.change(pass => change(pass.marks));
        review.attaching = 'one';
        // The file changed, so this window reads it again. The author picks the new passage before that ends.
        let finishRead = () => {};
        vault.holdReads(new Promise(resolve => { finishRead = resolve; }));
        const reread = review.store.reloadIfChanged();
        await expect(review.reattach('one', { quote: 'Go.' })).rejects.toThrow('A review is saving');
        // Nothing is known yet: this window still holds the note as it was.
        expect(review.attaching).toBe('one');
        finishRead();
        expect(await reread).toBe(true);
        expect(review.attaching).toBe(attaching);
        studio.unload();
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
        let failing = false;
        const read = async () => {
            const snapshot = raw;
            if (held) await new Promise<void>(resolve => gates.push(resolve));
            if (failing) { failing = false; throw new Error('Vault write failed'); }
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
            /** The held step fails once released. */
            fail: () => { failing = true; },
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

    const itemOf = (m: ReviewMark) => ({ id: m.id, kind: m.kind, sceneId: m.sceneId, path: m.path, quote: m.quote, note: m.note, replacement: m.replacement, tags: m.tags });
    const receiptOf = (id: string) => ({ type: 'batch' as const, key: 'batch-' + id });
    const linkIn = (store: ReviewStore, m: ReviewMark) => store.linkReceipts('first', receiptOf(m.id), [itemOf(m)], [m]);
    const saved = (raw: string | null) => Object.fromEntries(readReviewBook(raw!, 'book').passes[0].marks.map(m => [m.id, m.receipt?.key]));
    const two = { ...mark, id: 'two' };
    const three = { ...mark, id: 'three' };
    /** Let every held vault step finish, however many the store makes. */
    async function drain(vault: ReturnType<typeof gatedVault>) {
        for (let i = 0; i < 20; i++) { vault.release(); await settle(); }
    }

    it.each([
        ['two', [mark, two]],
        ['three', [mark, two, three]],
    ])('saves %s receipts that arrive while the first is still being written', async (_, marks) => {
        const vault = gatedVault(book(marks));
        const here = vault.store();
        await here.load();
        vault.hold(true);
        const linking = Promise.allSettled(marks.map(m => linkIn(here, m)));
        await settle();
        // Shown as sent at once, and still after the first write replaced this window's data.
        expect(summarizePass(here.pass!.marks).unsent).toEqual([]);
        vault.release();
        await settle();
        expect(summarizePass(here.pass!.marks).unsent).toEqual([]);
        await drain(vault);
        expect(await linking).toEqual(marks.map(() => ({ status: 'fulfilled', value: 1 })));
        const all = Object.fromEntries(marks.map(m => [m.id, 'batch-' + m.id]));
        expect(saved(vault.raw())).toEqual(all);
        const reopened = vault.store();
        vault.hold(false);
        await reopened.load();
        expect(summarizePass(reopened.pass!.marks).unsent).toEqual([]);
    });
    it('saves a waiting receipt, and the failed one with it, when the write before it fails', async () => {
        const vault = gatedVault(book([mark, two]));
        const here = vault.store();
        await here.load();
        vault.hold(true);
        const first = linkIn(here, mark);
        const second = linkIn(here, two);
        const outcome = Promise.allSettled([first, second]);
        await settle();
        vault.fail();
        await drain(vault);
        expect((await outcome).map(o => o.status)).toEqual(['rejected', 'fulfilled']);
        expect(saved(vault.raw())).toEqual({ one: 'batch-one', two: 'batch-two' });
    });
    it('saves both receipts when another window changed the file before the first write', async () => {
        const vault = gatedVault(book([mark, two]));
        const here = vault.store();
        await here.load();
        vault.set(book([mark, two, { ...mark, id: 'theirs' }]));
        vault.hold(true);
        const linking = Promise.all([linkIn(here, mark), linkIn(here, two)]);
        await settle();
        await drain(vault);
        expect(await linking).toEqual([1, 1]);
        expect(saved(vault.raw())).toEqual({ one: 'batch-one', two: 'batch-two', theirs: undefined });
    });
    it('keeps a receipt that arrives while another pass is made current', async () => {
        const vault = gatedVault(JSON.stringify({ schemaVersion: 1, bookId: 'book', current: 'first', passes: [
            { id: 'first', title: 'First', author: 'Author', marks: [mark] },
            { id: 'later', title: 'Later', author: 'Author', marks: [] },
        ] }));
        const here = vault.store();
        await here.load();
        vault.hold(true);
        const switching = here.change((_, b) => { b.current = 'later'; });
        await settle();
        const linking = linkIn(here, mark);
        await drain(vault);
        await switching;
        expect(await linking).toBe(1);
        expect(readReviewBook(vault.raw()!, 'book').current).toBe('later');
        expect(saved(vault.raw())).toEqual({ one: 'batch-one' });
    });
    it('does not link a mark that the write in progress edits or removes', async () => {
        const vault = gatedVault(book([mark, two]));
        const here = vault.store();
        await here.load();
        vault.hold(true);
        const changing = here.change(pass => {
            pass.marks = pass.marks.filter(m => m.id !== 'two');
            pass.marks[0].replacement = 'Halt.';
        });
        await settle();
        const linking = Promise.all([linkIn(here, mark), linkIn(here, two)]);
        await drain(vault);
        await changing;
        expect(await linking).toEqual([0, 0]);
        expect(readReviewBook(vault.raw()!, 'book').passes[0].marks).toMatchObject([{ id: 'one', replacement: 'Halt.' }]);
        expect(saved(vault.raw())).toEqual({ one: undefined });
    });
    it('refuses an edit begun before the note was sent, while its receipt still waits', async () => {
        const vault = gatedVault(book([mark]));
        const here = vault.store();
        await here.load();
        // The edit dialog holds this window's own mark, and copies it when it opens.
        const baseline = here.pass!.marks[0];
        const next = { ...baseline, note: 'Too slow.' };
        vault.hold(true);
        const linking = linkIn(here, mark).catch(() => undefined);
        await settle();
        vault.fail();
        await drain(vault);
        await linking;
        vault.hold(false);
        await expect(here.saveMark('first', baseline, next, false)).rejects.toThrow(ReviewConflict);
        await here.setFinished('first', true);
        expect(saved(vault.raw())).toEqual({ one: 'batch-one' });
    });
});
