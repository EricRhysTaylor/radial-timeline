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
