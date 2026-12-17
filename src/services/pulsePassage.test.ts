import { describe, expect, it } from 'vitest';
import { pulseHighlight } from './pulsePassage';

describe('Pulse passage verification', () => {
    const quote = 'Mary wished to say something';
    it('uses current Markdown offsets through edits, metadata, comments, CRLF and Unicode', () => {
        for (const prefix of ['', 'An earlier paragraph.\r\n\r\n']) {
            const content = '---\r\nSynopsis: ' + quote + '\r\n---\r\n' + prefix + '🌙 %% cut %% “' + quote + ' very sensible.”';
            const start = content.lastIndexOf(quote);
            const target = [start, start + quote.length];
            expect(pulseHighlight(content, quote)).toEqual({ content, matches: [target], target });
        }
    });

    it.each([
        '---\nSummary: ' + quote + '\n---\nDifferent prose.',
        'Mary wished to say nothing.',
        quote + '. ' + quote + '.',
        '%% ' + quote + ' %%',
        '<!-- ' + quote + ' -->',
        '~~~editorialist-review\n' + quote + '\n~~~',
        'Mary wished %% cut %%to say something',
        'Mary wished %% cut %%to say something\n<!-- ' + quote + ' -->'
    ])('declines an absent, ambiguous or excluded target in %s', content => {
        expect(pulseHighlight(content, quote)).toBeUndefined();
    });

    it('declines whitespace and overlapping occurrences', () => {
        expect(pulseHighlight('One  two', '  ')).toBeUndefined();
        expect(pulseHighlight('aaaa', 'aaa')).toBeUndefined();
    });
});
