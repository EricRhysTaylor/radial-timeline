import { describe, expect, it } from 'vitest';
import { editorRequest } from './aiNotes';
import { chosenReaders, followRequest, isReaderList, linkAnswers, questionOwner, readerAnchor, readReceipt, replyKey } from './readerNotes';
import { readReviewBook, type ReviewMark } from './reviewModel';
import { threadOwner } from './threadModel';

const id = '9b07b9da-1f4b-4cc8-bc92-99bea8073e36';
const reply = { id, unread: true, stamp: id, handle: 'jane', parent_id: null, prompt: 'Public to named readers?', revision: 'a'.repeat(32), waiting: null, pasted: false, text: 'A private reply.' };
const question = { id, release_id: id, version: 2, scene_id: 'scn_abcdefab', prompt: 'Public to named readers?', recipients: [reply.handle], replies: [reply] };
const mark: ReviewMark = {
    id: 'mark', kind: 'question', sceneId: question.scene_id, quote: 'Still here', note: 'Original private wording',
    path: '1 One.md', prefix: '', suffix: '', tags: [], position: 0, replacement: '', resolved: false,
    readerShares: [{ id, release: id, project: id, version: 2, prompt: question.prompt, quote: 'Old quote' }],
};

describe('Community questions', () => {
    it('keeps a historic answer accessible after revocation but refuses private follow-ups', () => {
        const revoked = { ...question, recipients: [] };
        expect(isReaderList({ project_id: id, questions: [revoked], audiences: [{ release_id: id, people: [], revision: reply.revision }] })).toBe(true);
        expect(followRequest(id, revoked, reply, 'More?')).toBeNull();
    });

    it('links by feedback ID even if wording changed or a child arrived first', () => {
        const root = { id: 'root', kind: 'reader' as const, by: 'Jane', file: 'A.md', at: 1, text: 'Yes',
            quote: 'Here', prompt: 'OK?', questionId: id, feedbackId: 'original', pasted: false, followUp: ' Why?' };
        const child = { ...root, id: 'child', feedbackId: 'next', parentFeedbackId: 'original', prompt: 'Why?', followUp: undefined };
        for (const [first, second] of [[root, child], [child, root]]) {
            const thread = linkAnswers({ ...mark, thread: [first] }, [second]);
            expect(thread).toMatchObject([{ id: 'root', followUp: 'Why?' }, { id: 'child', parent: 'root' }]);
        }
    });

    it('validates and acknowledges only the exact reply revision without its contents', () => {
        const data = { project_id: id, audiences: [], questions: [question] };
        expect(isReaderList(data)).toBe(true);
        expect(isReaderList({ ...data, questions: [{ ...question, replies: [{ ...reply, stamp: '' }] }] })).toBe(false);
        expect(readReceipt(question, reply)).toEqual({ question_id: id, id, stamp: id });
    });
    it('makes a separate explicit choice per note and sends no handles or private words in follow-ups', () => {
        const people = [{ id, handle: 'jane' }, { id: 'second', handle: 'liz' }];
        expect(chosenReaders(people, [id])).toEqual([id]);
        expect(chosenReaders(people, ['second'])).toEqual(['second']);
        for (const invalid of [[], ['other'], [id, id]]) expect(chosenReaders(people, invalid)).toBeNull();
        expect(followRequest(id, question, reply, ' Why? ')).toEqual({
            action: 'studio_follow', project_id: id, question_id: id, parent_id: id, revision: reply.revision, prompt: 'Why?',
        });
        expect(followRequest(id, question, { ...reply, handle: 'liz' }, 'Why?')).toBeNull();
        expect(followRequest(id, question, reply, '  ')).toBeNull();
        const closed = { ...reply, revision: null };
        expect(followRequest(id, { ...question, replies: [closed] }, closed, 'Why?')).toBeNull();
    });
    it('counts Unicode positions in the released blocks across emphasis, breaks and repeated whitespace', () => {
        expect(readerAnchor([{ kind: 'p', runs: ['🌊  ', { em: 'Wait' }] }, { kind: 'break' },
            { kind: 'p', runs: ['for me.'] }], 'Wait\n\nfor me')).toEqual({
            start_block: 0, end_block: 2, start_offset: 3, end_offset: 6,
        });
        for (const t of ['again again', 'gone', 'x'.repeat(2001)]) {
            expect(readerAnchor([{ kind: 'p', runs: [t] }], t.startsWith('x') ? t : 'again')).toBeNull();
        }
    });
    it('refuses cross-book, stale, altered and ambiguous links even for the same quote', () => {
        expect(questionOwner(id, question, [mark])?.share.quote).toBe('Old quote');
        expect(questionOwner('other', question, [mark])).toBeUndefined();
        expect(questionOwner(id, question, [mark, mark])).toBeUndefined();
        for (const diff of [{ version: 3 }, { scene_id: 'another' }, { release_id: 'another' }, { prompt: 'Other' }]) {
            expect(questionOwner(id, { ...question, ...diff }, [mark])).toBeUndefined();
        }
    });
    it('validates the feedback envelope and makes retries safe without conflating changes', async () => {
        const list = { project_id: id, audiences: [], questions: [question] };
        expect(isReaderList(list)).toBe(true);
        expect(isReaderList({ ...list, questions: [{ ...question, replies: [{}] }] })).toBe(false);
        const key = await replyKey(id, reply);
        expect(await replyKey(id, { ...reply, handle: 'another-name' })).toBe(key);
        expect(await replyKey(id, { ...reply, text: 'Revised' })).not.toBe(key);
        expect(await replyKey('other', reply)).not.toBe(key);
    });
    it('opens the original thread by Editorialist task and excludes the answer from AI', () => {
        const thread = [{ kind: 'reader', by: 'Reader 1', file: 'Feedback.md', id: 'key', at: 1, questionId: id,
            feedbackId: id, text: reply.text, pasted: false, quote: mark.quote, prompt: question.prompt }];
        const pass = { id, title: 'Pass', author: 'Author', marks: [{ ...mark, thread }] };
        const pair = [{ ...thread[0], followUp: 'Why?' }, { ...thread[0], id: 'child', prompt: 'Why?', parent: 'key' }];
        const raw = (turns: typeof pair) => JSON.stringify({ schemaVersion: 1, bookId: id,
            passes: [{ ...pass, marks: [{ ...mark, thread: turns }] }], current: id });
        expect(threadOwner(readReviewBook(raw(pair), id), 'child')?.mark.id).toBe(mark.id);
        expect(() => readReviewBook(raw([pair[0], { ...pair[1], questionId: 'other' }]), id)).toThrow();
        const saved = readReviewBook(JSON.stringify({ schemaVersion: 1, bookId: id, passes: [pass], current: id }), id);
        const owner = threadOwner(saved, 'key')!.mark;
        expect(owner.id).toBe('mark');
        expect(editorRequest([owner], '').userInput).not.toContain(reply.text);
        expect(() => editorRequest([owner], 'follow', undefined, 'key')).toThrow();
    });
});
