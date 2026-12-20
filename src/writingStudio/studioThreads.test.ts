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

it('routes received comments, repeated Word batches, replies and opens through the active review', async () => {
    const mark: ReviewMark = { id: 'note', sceneId: 'scene', quote: 'Here', note: 'Why?', kind: 'question',
        path: '1.md', prefix: '', suffix: '', position: 0, replacement: '', resolved: false, tags: [] };
    const file = new TFile('book.json');
    let raw = JSON.stringify({ schemaVersion: 1, bookId: 'book', current: 'p',
        passes: [{ id: 'p', title: 'Read', author: 'Me', marks: [mark] }] });
    const view = Object.create(WritingStudioView.prototype) as WritingStudioView;
    const app = { workspace: { getLeavesOfType: () => [{ view }] }, vault: {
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
    expect(await threads.receive('Book', [row])).toBe(1);
    const draft = { key: row.key, batch: row.batch, text: 'Thanks' };
    expect(await threads.respond('Book', [draft])).toBe(1);
    await threads.receive('Book', [{ ...row, key: 'next', batch: 'second' }]);
    const before = raw;
    for (const invalid of [{ ...draft, key: '' }, { ...draft, batch: '' }, { ...draft, batch: 'wrong' }]) {
        await expect(threads.respond('Book', [invalid])).rejects.toThrow();
    }
    expect(raw).toBe(before);
    expect(await threads.respond('Book', [{ key: 'next', batch: 'second', text: 'Again' }])).toBe(1);
    expect(store.pass?.marks[0].thread).toMatchObject([{ response: 'Thanks' }, { response: 'Again' }]);
    await threads.open('Book', 'next');
    expect(view.openThread).toHaveBeenCalledWith('book', 'next');
    await expect(threads.open('Other', 'next')).rejects.toThrow();
});
