import { describe, it, expect, vi } from 'vitest';
import { selectedReply, validList, selectedBatch, keepBatch } from './roundReplies';
const scene = 'scn_12345678';
const id = (n: number) => '11111111-2222-4333-8444-' + String(n).padStart(12, '0');
const meta = { id: id(2), round: id(3), item: id(4), title: 'Crossing', question: 'Pace?', version: 1, handle: 'fern', sentAt: '2026-12-23T18:00Z' };
const index = { project: id(1), scene, replies: [meta, { ...meta, id: id(6), handle: 'kai' }] };
const preview = { ...meta, note: 'Here I slowed down.', quote: 'Across the bay', question: 'Pace?', pasted: false };
const response = { ...index, replies: [preview] };
const make = () => ({ preview: [preview], fresh: async () => [preview], current: () => true, folder: 'Book', scene,
    path: 'Book/1 Crossing.md', context: () => 'Crossing v1 · Pace? · Across the bay',
    bridge: { savedReaderFeedback: vi.fn(async (): Promise<Record<string, string>> => ({})),
        importReaderFeedback: vi.fn(async () => ({ type: 'file' as const, key: 'Review.md' })) } });
describe('single round reply', () => {
    it('rejects extra threads, drafts and a changed scene, book, version or handle', () => {
        expect(validList(index, scene, null)).toBe(true);
        expect(validList(response, scene, null)).toBe(false);
        expect(selectedReply(index, meta.id, response)).toEqual(preview);
        for (const bad of [{ project: id(5) }, { scene: 'scn_87654321' }, { replies: [preview, preview] },
            ...[{ draft: 'private' }, { question: 'Other round' }, { version: 2 }, { handle: 'kai' }, { item: id(9) }].map(p => ({ replies: [{ ...preview, ...p }] }))]) {
            expect(selectedReply(index, meta.id, { ...response, ...bad })).toBeNull();
        }
    });
    it('rechecks before writing, including revocation and account changes', async () => {
        for (const updated of [null, { ...preview, note: 'Edited' }, { ...preview, quote: 'Changed' }]) {
            const args = make();
            expect(await keepBatch({ ...args, fresh: async () => updated && [updated] })).toBeNull();
            expect(args.bridge.importReaderFeedback).not.toHaveBeenCalled();
        }
        const args = make();
        let current = true;
        await keepBatch({ ...args, current: () => current, fresh: async () => { current = false; return [preview]; } });
        expect(args.bridge.importReaderFeedback).not.toHaveBeenCalled();
    });
    it('checks for an existing task after the network recheck', async () => {
        const args = make();
        const result = await keepBatch({ ...args, fresh: async () => {
            args.bridge.savedReaderFeedback.mockResolvedValue({ [meta.id]: 'Already.md' });
            return [preview];
        } });
        expect(result).toEqual({ saved: 0, skipped: 1, files: ['Already.md'] });
        expect(args.bridge.importReaderFeedback).not.toHaveBeenCalled();
    });
    it('keeps only the chosen feedback with its original context and recovers the same file on retry', async () => {
        const args = make();
        const saved = await keepBatch(args);
        expect(args.bridge.importReaderFeedback).toHaveBeenCalledWith({ reviewer: 'Community readers', folder: 'Book',
            items: [{ id: meta.id, kind: 'comment', sceneId: scene, path: args.path, tags: [], replacement: '',
                quote: '', note: args.context(), answer: '@fern · Here I slowed down.' }] });
        args.bridge.savedReaderFeedback.mockResolvedValue({ [meta.id]: 'Review.md' });
        expect(saved).toEqual({ saved: 1, skipped: 0, files: ['Review.md'] });
        expect(await keepBatch(args)).toEqual({ saved: 0, skipped: 1, files: ['Review.md'] });
        expect(args.bridge.importReaderFeedback).toHaveBeenCalledTimes(1);
    });
});

const batch = [preview, { ...preview, ...index.replies[1], note: 'Please cut.' }];
const ids = batch.map(r => r.id);
it('requires the complete selection from one round and version', () => {
    const input = { ...index, replies: batch };
    expect(selectedBatch(index, ids, input)).toEqual(batch);
    for (const bad of [[], [meta.id], ids.slice().reverse(), [meta.id, meta.id]]) {
        expect(selectedBatch(index, bad, input)).toBeNull();
    }
    const mixed = [preview, { ...batch[1], item: id(9) }];
    expect(selectedBatch({ ...index, replies: [meta, { ...index.replies[1], item: id(9) }] }, ids,
        { ...index, replies: mixed })).toBeNull();
});
it('writes a batch once, excludes duplicates and refuses a stale or concurrent import', async () => {
    const args = { ...make(), preview: batch, fresh: async () => batch };
    expect(await keepBatch({ ...args, fresh: async () => [preview] })).toBeNull();
    const pending = keepBatch(args);
    expect(await keepBatch(args)).toBeNull();
    expect(await pending).toEqual({ saved: 2, skipped: 0, files: ['Review.md'] });
    expect(args.bridge.importReaderFeedback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        items: batch.map(row => expect.objectContaining({ id: row.id, kind: 'comment', replacement: '' })),
    }));
    args.bridge.savedReaderFeedback.mockResolvedValue({ [preview.id]: 'Old.md' });
    expect(await keepBatch(args)).toEqual({ saved: 1, skipped: 1, files: ['Old.md', 'Review.md'] });
    expect(args.bridge.importReaderFeedback).toHaveBeenLastCalledWith(expect.objectContaining({
        items: [expect.objectContaining({ id: ids[1] })],
    }));
});
