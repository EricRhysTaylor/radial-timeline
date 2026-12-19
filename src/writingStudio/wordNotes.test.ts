import { describe, expect, it } from 'vitest';
import { shareable, wordComment, wordRange } from './wordNotes';
import type { ReviewMark } from './reviewModel';

const note: ReviewMark = {
    id: 'private-id', path: 'Private.md', sceneId: 'scn_aaaabbbb', quote: 'Come here.',
    kind: 'question', note: 'Is this clear?', tags: ['Private tag'], replacement: 'Old draft',
    sourceQuote: '*Come here.*', prefix: '', suffix: '', position: 0, resolved: false,
};

describe('Word review copies', () => {
    it('includes only the visible note and its type, with proposed wording only for edits', () => {
        expect(wordComment({ ...note, kind: 'cut', note: '' }, 'Cut')).toBe('Studio · Cut · Come here.');
        expect(wordComment(note, 'Question')).toBe('Studio · Question · Is this clear?');
        expect(wordComment({ ...note, kind: 'edit' }, 'Edit')).toBe('Studio · Edit · Old draft · Is this clear?');
    });
    it('never shares references, resolved marks or accepted edits', () => {
        const hidden: ReviewMark[] = [{ ...note, kind: 'reference' }, { ...note, resolved: true }, { ...note, decision: 'accepted' }];
        expect(shareable([...hidden, note])).toEqual([note]);
        for (const mark of hidden) expect(() => wordComment(mark, 'Note')).toThrow();
    });
    it('maps smart punctuation and paragraph breaks without altering the rendered text', () => {
        const text = 'She whispered, “Come here.”\n\nHe waited… Then left.';
        const range = wordRange(text, { ...note, quote: '"Come here."  He waited...', prefix: 'She whispered, ', suffix: ' Then left.' });
        expect(range && text.slice(range.from, range.to)).toBe('“Come here.”\n\nHe waited…');
    });
    it('requires context for ambiguous or changed passages and supports a scene note', () => {
        expect(wordRange('Come here. Come here.', note)).toBeNull();
        expect(wordRange('Come home.', note)).toBeNull();
        expect(wordRange('Come here. Come here.', { ...note, prefix: 'here. ' })).toEqual({ from: 11, to: 21 });
        expect(wordRange('  First line', { ...note, quote: '' })).toEqual({ from: 2, to: 7 });
    });
});
