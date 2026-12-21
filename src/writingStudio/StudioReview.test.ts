import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type App, TFile } from 'obsidian';
import { StudioReview } from './StudioReview';
import { ReviewStore } from './reviewStore';
import type { ReviewBook, ReviewMark, StudioBridge } from './reviewModel';

/*
 * The Studio review controller's wiring to the vault and to Editorialist: opening
 * the book's review file, rereading it when another window or Sync writes it, and
 * copying Editorialist's decisions back onto linked marks. Rendering is not covered
 * here (the suite runs without a DOM); the pure review model has its own tests.
 */

const BOOK_ID = 'book-1';
const PATH = new ReviewStore({} as App, BOOK_ID).path;

type Handler = (file: { path: string }) => void;

function fakeVault(initial?: string) {
    const files = new Map<string, string>();
    if (initial !== undefined) files.set(PATH, initial);
    const handlers: Record<string, Handler[]> = {};
    const vault = {
        files,
        handlers,
        getFileByPath: (path: string) => (files.has(path) ? new TFile(path) : null),
        getAbstractFileByPath: (path: string) => (files.has(path) ? new TFile(path) : null),
        getFolderByPath: () => ({}),
        createFolder: vi.fn(async () => undefined),
        read: vi.fn(async (file: TFile) => files.get(file.path) ?? ''),
        create: vi.fn(async (path: string, content: string) => { files.set(path, content); }),
        process: vi.fn(async (file: TFile, fn: (current: string) => string) => {
            const next = fn(files.get(file.path) ?? '');
            files.set(file.path, next);
            return next;
        }),
        on: (name: string, handler: Handler) => { (handlers[name] ??= []).push(handler); return {}; },
    };
    return vault;
}

function mark(id: string, extra: Partial<ReviewMark> = {}): ReviewMark {
    return { id, sceneId: 'scn_aaaa1234', path: 'Book/1 Door.md', kind: 'edit', quote: 'She nearly stopped.',
        replacement: 'She paused.', position: 0, prefix: '', suffix: '', resolved: false, tags: [], note: '', ...extra };
}

function bookFile(marks: ReviewMark[]): string {
    const book: ReviewBook = { schemaVersion: 1, bookId: BOOK_ID, current: 'p1',
        passes: [{ id: 'p1', title: 'First pass', author: 'Author', marks }] };
    return JSON.stringify(book, null, 2);
}

function setup(initial?: string, bridge?: StudioBridge) {
    const vault = fakeVault(initial);
    const app = { vault, workspace: { on: () => ({}) },
        plugins: { plugins: bridge ? { editorialist: { writingStudioV1: bridge } } : {} } } as unknown as App;
    const doc = new EventTarget();
    const text = Object.assign(new EventTarget(), { ownerDocument: doc, parentElement: new EventTarget(), win: new EventTarget() });
    const host = {
        plugin: {}, text, head: {}, details: {},
        book: () => null, folder: () => 'Book', current: () => 0, enabled: () => true,
        visible: () => new Set<number>(), prose: () => undefined,
        refresh: vi.fn(), jump: vi.fn(), panel: vi.fn(),
    };
    // SAFE: the controller only touches the host members faked above in these paths
    const review = new StudioReview(app, host as unknown as ConstructorParameters<typeof StudioReview>[1], BOOK_ID);
    return { review, vault, host };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
    vi.stubGlobal('window', { setTimeout, clearTimeout });
});
afterEach(() => vi.unstubAllGlobals());

describe('Writing Studio review controller', () => {
    it('opens the book review file on load and refreshes the view', async () => {
        const { review, vault, host } = setup(bookFile([mark('m1')]));
        review.load();
        await settle();
        expect(vault.read).toHaveBeenCalledTimes(1);
        expect(host.refresh).toHaveBeenCalled();
        review.unload();
    });

    it('starts a new pass without writing anything when the book has no review file', async () => {
        const { review, vault, host } = setup();
        review.load();
        await settle();
        expect(host.refresh).toHaveBeenCalled();
        expect(vault.create).not.toHaveBeenCalled();
        expect(vault.files.size).toBe(0);
        review.unload();
    });

    it('rereads the review file when another window writes it, and ignores other files', async () => {
        const { review, vault, host } = setup(bookFile([mark('m1')]));
        review.load();
        await settle();
        host.refresh.mockClear();
        vault.read.mockClear();

        for (const handler of vault.handlers.modify) handler({ path: 'Book/1 Door.md' });
        await settle();
        expect(vault.read).not.toHaveBeenCalled();
        expect(host.refresh).not.toHaveBeenCalled();

        vault.files.set(PATH, bookFile([mark('m1'), mark('m2')]));
        for (const handler of vault.handlers.modify) handler({ path: PATH });
        await settle();
        expect(host.refresh).toHaveBeenCalledTimes(1);

        // The same text again is not a change.
        for (const handler of vault.handlers.modify) handler({ path: PATH });
        await settle();
        expect(host.refresh).toHaveBeenCalledTimes(1);
        review.unload();
    });

    it("copies Editorialist's decisions onto linked marks and leaves unlinked marks alone", async () => {
        const receipt = { type: 'batch' as const, key: 'r1' };
        const status = vi.fn(async () => ({ m1: 'accepted' }));
        const bridge = { status, send: vi.fn(), open: vi.fn() } as unknown as StudioBridge;
        const { review, vault } = setup(bookFile([mark('m1', { receipt }), mark('m2')]), bridge);
        review.load();
        await settle();
        await settle();

        expect(status).toHaveBeenCalledTimes(1);
        expect(status.mock.calls[0][0]).toEqual(receipt);
        const saved = JSON.parse(vault.files.get(PATH) ?? '{}') as ReviewBook;
        const [m1, m2] = saved.passes[0].marks;
        expect(m1.decision).toBe('accepted');
        expect(m2.decision).toBeUndefined();
        review.unload();
    });

    it('does not rewrite the file when Editorialist reports no new decision', async () => {
        const receipt = { type: 'batch' as const, key: 'r1' };
        const bridge = { status: vi.fn(async () => ({})), send: vi.fn(), open: vi.fn() } as unknown as StudioBridge;
        const { review, vault } = setup(bookFile([mark('m1', { receipt })]), bridge);
        review.load();
        await settle();
        await settle();
        expect(vault.process).not.toHaveBeenCalled();
        review.unload();
    });
});
