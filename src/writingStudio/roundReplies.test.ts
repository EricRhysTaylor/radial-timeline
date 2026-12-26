import { describe, it, expect, vi } from 'vitest';
import { selectedReply, validList, keepReply } from './roundReplies';
const scene = 'scn_12345678';
const id = (n: number) => '11111111-2222-4333-8444-' + String(n).padStart(12, '0');
const meta = { id: id(2), round: id(3), item: id(4), title: 'Crossing', question: 'Pace?', version: 1, handle: 'fern', sentAt: '2026-12-23T18:00Z' };
const index = { project: id(1), scene, replies: [meta, { ...meta, id: id(6), handle: 'kai' }] };
const preview = { ...meta, note: 'Here I slowed down.', quote: 'Across the bay', question: 'Pace?', pasted: false };
const response = { ...index, replies: [preview] };
const make = () => ({ preview, fresh: async () => preview, current: () => true, folder: 'Book', scene,
    path: 'Book/1 Crossing.md', context: 'Crossing v1 · Pace? · Across the bay',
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
            expect(await keepReply({ ...args, fresh: async () => updated })).toBeNull();
            expect(args.bridge.importReaderFeedback).not.toHaveBeenCalled();
        }
        const args = make();
        let current = true;
        await keepReply({ ...args, current: () => current, fresh: async () => { current = false; return preview; } });
        expect(args.bridge.importReaderFeedback).not.toHaveBeenCalled();
    });
    it('checks for an existing task after the network recheck', async () => {
        const args = make();
        const result = await keepReply({ ...args, fresh: async () => {
            args.bridge.savedReaderFeedback.mockResolvedValue({ [meta.id]: 'Already.md' });
            return preview;
        } });
        expect(result).toEqual({ type: 'file', key: 'Already.md' });
        expect(args.bridge.importReaderFeedback).not.toHaveBeenCalled();
    });
    it('keeps only the chosen feedback with its original context and recovers the same file on retry', async () => {
        const args = make();
        const saved = await keepReply(args);
        expect(args.bridge.importReaderFeedback).toHaveBeenCalledWith({ reviewer: 'Community readers', folder: 'Book',
            items: [{ id: meta.id, kind: 'comment', sceneId: scene, path: args.path, tags: [], replacement: '',
                quote: '', note: args.context, answer: '@fern · Here I slowed down.' }] });
        args.bridge.savedReaderFeedback.mockResolvedValue({ [meta.id]: 'Review.md' });
        expect(await keepReply(args)).toEqual(saved);
        expect(args.bridge.importReaderFeedback).toHaveBeenCalledTimes(1);
    });
});
