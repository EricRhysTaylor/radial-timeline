/**
 * A Book Details note is read in one place. YAML reads a bare number as a
 * number (`Title: 1984`), and every reader of Book Details expects text.
 */

import { describe, expect, it } from 'vitest';
import { parseBookMetaFromFrontmatter } from './PublishingValidationService';

describe('reading a Book Details note', () => {
    it('reads a Title, edition or ISBN YAML holds as a number as its digits', () => {
        const meta = parseBookMetaFromFrontmatter({
            Class: 'BookMeta',
            Book: { title: 1984, author: 'A. Writer' },
            Identifiers: { isbn_paperback: 9781234567897 },
            Publisher: { name: 'Press', edition: 2 },
            Rights: { copyright_holder: 'A. Writer', year: '2026' },
        }, 'Book 1/000 Book Details.md');
        expect(meta.title).toBe('1984');
        expect(meta.identifiers?.isbn_paperback).toBe('9781234567897');
        expect(meta.publisher?.edition).toBe('2');
        expect(meta.rights?.year).toBe(2026);
        expect(meta.title?.trim()).toBe('1984');
    });

    it('an ISBN-10 YAML cut short by a leading zero is no ISBN, never a wrong one; an empty year is no year', () => {
        const meta = parseBookMetaFromFrontmatter({
            Class: 'BookMeta',
            Identifiers: { isbn_paperback: 306406152 },
            Rights: { year: '  ' },
        }, 'Book 1/000 Book Details.md');
        expect(meta.identifiers?.isbn_paperback).toBeUndefined();
        expect(meta.rights?.year).toBeUndefined();
        const ten = parseBookMetaFromFrontmatter({ Identifiers: { isbn_paperback: 1234567890 } }, 'x.md');
        expect(ten.identifiers?.isbn_paperback).toBe('1234567890');
        const quoted = parseBookMetaFromFrontmatter({ Identifiers: { isbn_paperback: '0-306-40615-2' } }, 'x.md');
        expect(quoted.identifiers?.isbn_paperback).toBe('0-306-40615-2');
    });

    it('a list, a map or true/false is no value, and text stays as written', () => {
        const meta = parseBookMetaFromFrontmatter({
            Class: 'BookMeta',
            Book: { title: [['Link']], subtitle: true, author: { name: 'x' } },
            Publisher: { name: 'Night Press', imprint: '' },
        }, 'Book 1/000 Book Details.md');
        expect(meta.title).toBeUndefined();
        expect(meta.subtitle).toBeUndefined();
        expect(meta.author).toBeUndefined();
        expect(meta.publisher?.name).toBe('Night Press');
        expect(meta.publisher?.imprint).toBeUndefined();
    });
});
