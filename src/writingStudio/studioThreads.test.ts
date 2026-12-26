import { expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { studioThreads } from './studioThreads';
import { label, ReviewStore } from './reviewStore';
import { printedComment } from './wordNotes';
import type { ReviewMark } from './reviewModel';
import { WritingStudioView } from './WritingStudioView';

vi.mock('./WritingStudioView', () => ({ WritingStudioView: class {} }));
vi.mock('./openWritingStudio', () => ({ openWritingStudio: vi.fn() }));

async function fixture(open = true) {
    const mark: ReviewMark = { id: 'note', sceneId: 'scene', quote: 'Here', note: 'Why?', kind: 'question',
        path: '1.md', prefix: '', suffix: '', position: 0, replacement: '', resolved: false, tags: [] };
    const file = new TFile('book.json');
    let raw = JSON.stringify({ schemaVersion: 1, bookId: 'book', current: 'p',
        passes: [{ id: 'p', title: 'Read', author: 'Me', marks: [mark] }] });
    const view = Object.create(WritingStudioView.prototype) as WritingStudioView;
    const app = { workspace: { getLeavesOfType: () => open ? [{ view }] : [] }, vault: {
        getFileByPath: () => file, getAbstractFileByPath: () => file, read: async () => raw,
        process: async (_: TFile, edit: (s: string) => string) => { raw = edit(raw); },
    } } as unknown as App;
    const store = new ReviewStore(app, 'book');
    await store.open();
    const review = { threadStore: store, threadBusy: false, refreshAfterThreadWrite: vi.fn() };
    Object.assign(view, { threadReview: () => review, openThread: vi.fn() });
    const threads = studioThreads({ app, getActiveBook: () => ({ id: 'book', sourceFolder: 'Book' }) } as unknown as RadialTimelinePlugin);
    const row = { key: 'key', batch: 'batch', sceneId: 'scene', prompt: printedComment(mark, label('question')),
        quote: mark.quote, text: 'Yes', by: 'Jane' };
    const draft = { key: row.key, batch: row.batch, text: 'Thanks' };
    return { threads, row, draft, view, review, store, read: () => raw };
}

it.each([true, false])('writes overlapping Word responses in order with an open view: %s', async open => {
    const { threads, row, draft, review, read } = await fixture(open);
    await threads.receive('Book', [row]);
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    try {
        review.threadBusy = true;
        const first = threads.respond('Book', [draft]);
        const last = threads.respond('Book', [{ ...draft, text: 'Latest text' }]);
        expect(vi.getTimerCount()).toBe(open ? 1 : 0);
        review.threadBusy = false;
        await vi.advanceTimersByTimeAsync(50);
        expect(await Promise.all([first, last])).toEqual([1, 1]);
        expect(JSON.parse(read()).passes[0].marks[0].thread[0].response).toBe('Latest text');
    } finally {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    }
});

it('queues imports and drafts together and recovers after a refused draft', async () => {
    const { threads, row, draft, read } = await fixture(false);
    const received = threads.receive('Book', [row]);
    const refused = threads.respond('Book', [{ ...draft, batch: 'wrong' }]);
    const saved = threads.respond('Book', [draft]);
    await expect(received).resolves.toBe(1);
    await expect(refused).rejects.toThrow();
    await expect(saved).resolves.toBe(1);
    expect(JSON.parse(read()).passes[0].marks[0].thread[0].response).toBe('Thanks');
});

it('routes received comments, repeated Word batches, replies and opens through the active review', async () => {
    const { threads, row, draft, view, store, read } = await fixture();
    expect(await threads.receive('Book', [row])).toBe(1);
    expect(await threads.respond('Book', [draft])).toBe(1);
    await threads.receive('Book', [{ ...row, key: 'next', batch: 'second' }]);
    const before = read();
    for (const invalid of [{ ...draft, key: '' }, { ...draft, batch: '' }, { ...draft, batch: 'wrong' }]) {
        await expect(threads.respond('Book', [invalid])).rejects.toThrow();
    }
    expect(read()).toBe(before);
    expect(await threads.respond('Book', [{ key: 'next', batch: 'second', text: 'Again' }])).toBe(1);
    expect(store.pass?.marks[0].thread).toMatchObject([{ response: 'Thanks' }, { response: 'Again' }]);
    const third = { ...row, key: 'third', batch: 'third-file' };
    expect(await threads.receive('Book', [third, third])).toBe(2);
    expect(store.pass?.marks[0].thread).toMatchObject([
        { response: 'Thanks' }, { response: 'Again', relatedKeys: ['third'] },
    ]);
    expect(await threads.respond('Book', [{ key: third.key, batch: third.batch, text: 'One more' }])).toBe(1);
    expect(store.pass?.marks[0].thread).toMatchObject([
        { response: 'Thanks' }, { response: 'Again' }, { response: 'One more' },
    ]);
    await threads.open('Book', 'next');
    expect(view.openThread).toHaveBeenCalledWith('book', 'next');
    await expect(threads.open('Other', 'next')).rejects.toThrow();
});
