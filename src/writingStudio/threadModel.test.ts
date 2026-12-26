import { describe, expect, it } from 'vitest';
import { editorRequest } from './aiNotes';
import { readReviewBook, type ReviewBook, type ReviewMark } from './reviewModel';
import { attachWord, threadOwner, validThread, type Turn } from './threadModel';
import { wordComment } from './wordNotes';

const mark: ReviewMark = {
    id: 'mark', kind: 'question', path: '4 Jane.md', position: 0, quote: '"Wait."', prefix: '', suffix: '',
    sceneId: 'scn_abcdefab', note: 'Too soon?', replacement: '', resolved: false, tags: ['private'],
    receipt: { type: 'file', key: 'author' },
};
const first: Turn = { id: 'n1', kind: 'ai', question: 'Challenge this', by: 'Model', text: 'Maybe.',
    at: 100, file: 'agenda', quote: mark.quote, prompt: mark.note };
const prompt = (m: ReviewMark) => wordComment(m, 'Question');
const reply = { sceneId: mark.sceneId, batch: 'batch', key: 'memo', prompt: prompt(mark), by: 'Editor',
    quote: '“Wait.”', text: 'Human opinion' };
function fixture(): ReviewBook {
    return { schemaVersion: 1, bookId: 'book', current: 'pass', passes: [
        { id: 'pass', author: 'Jane', title: 'Read', marks: [{ ...mark, thread: [first] }] },
    ] };
}

describe('Passage conversations', () => {
    it('finds author, Word and AI links across passes without changing the original receipt', () => {
        const book = fixture();
        expect(attachWord(book, [reply, reply], prompt)).toBe(2);
        const saved = readReviewBook(JSON.stringify(book), 'book');
        const owner = threadOwner(saved, 'memo')!;
        expect(owner.mark.thread).toHaveLength(2);
        expect(owner.mark.receipt).toEqual(mark.receipt);
        expect(threadOwner(saved, first.id)?.mark).toBe(owner.mark);
        expect(threadOwner(saved, mark.id)?.mark).toBe(owner.mark);
        expect(prompt(owner.mark)).toBe(prompt(mark));
    });
    it('connects a second Word round to the author response without repeating the first exchange', () => {
        const book = fixture();
        attachWord(book, [reply], prompt);
        const owner = threadOwner(book, reply.key)!.mark;
        const firstReply = owner.thread![1];
        Object.assign(firstReply, { response: 'Would you cut this?' });
        const again = { ...reply, batch: 'second', key: 'repeated' };
        attachWord(book, [again, { ...again, key: 'new', previous: 'Would you cut this?', text: 'Keep it.' }], prompt);
        expect(owner.thread).toHaveLength(3);
        expect(owner.thread![2].parent).toBe(firstReply.id);
        expect(threadOwner(book, 'repeated')?.mark).toBe(owner);
        expect(validThread(owner.thread)).toBe(true);
    });
    it('keeps independent identical comments separate when a later return is ambiguous', () => {
        const book = fixture();
        attachWord(book, [reply, { ...reply, key: 'another' }], prompt);
        const owner = threadOwner(book, reply.key)!.mark;
        const before = owner.thread!.length;
        attachWord(book, [{ ...reply, batch: 'second', key: 'later' }], prompt);
        expect(owner.thread).toHaveLength(before + 1);
        expect(owner.thread!.at(-1)).toMatchObject({ key: 'later' });
    });
    it('refuses guessed Word links across scenes, prompts, quotations or multiple passes', () => {
        const book = fixture();
        for (const bad of [{ sceneId: 'other' }, { quote: 'Wait.' }, { prompt: 'New' }]) {
            expect(attachWord(book, [{ ...reply, ...bad }], prompt)).toBe(0);
        }
        book.passes.push({ id: 'other', author: 'Jane', title: 'Again', marks: [{ ...mark, id: 'different' }] });
        expect(attachWord(book, [reply], prompt)).toBe(0);
    });
    it('shares only the selected AI branch, never Word feedback, response drafts or sibling branches', () => {
        const book = fixture();
        attachWord(book, [reply], prompt);
        const owner = threadOwner(book, 'memo')!.mark;
        const thread = owner.thread!;
        Object.assign(thread[1], { response: 'Private response' });
        thread.push({ ...first, id: 'sibling', text: 'Other answer' }, { ...first, id: 'child', parent: first.id, text: 'Next' });
        const input = editorRequest([owner], 'Why?', undefined, 'child').userInput!;
        expect(input).toContain('Maybe.');
        expect(input).toContain('Next');
        expect(input).not.toMatch(/private|human opinion|other answer|agenda|memo|scn_/i);
        expect(editorRequest([owner], '').userInput).not.toContain('Maybe.');
        expect(() => editorRequest([owner], 'Why?', undefined, thread[1].id)).toThrow();
    });
    it('rejects broken or cyclic chains, duplicate IDs and bad persisted messages', () => {
        const book = fixture();
        expect(validThread([first, first])).toBe(false);
        expect(validThread([{ ...first, parent: 'n1' }])).toBe(false);
        expect(() => readReviewBook(JSON.stringify(book).replace('"text":"Maybe."', '"text":null'), 'book')).toThrow();
    });
});
