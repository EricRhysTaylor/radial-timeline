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
        read: async () => { if (unreadable) throw new Error('Unreadable'); return raw; },
        process: async (_file: TFile, edit: (current: string) => string) => { raw = edit(raw); },
    } } as unknown as App;
    let unreadable = false;
    return { store: () => new ReviewStore(app, 'book'), raw: () => raw, unreadable: (on: boolean) => { unreadable = on; } };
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
