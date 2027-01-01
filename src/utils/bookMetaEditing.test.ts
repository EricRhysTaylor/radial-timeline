import { describe, expect, it } from 'vitest';
import {
    applyBookMetaFieldUpdate,
    normalizeBookMetaEditValue,
    replaceBookTitle,
    withBookTitle,
} from './bookMetaEditing';
import { frontmatterValues, readFrontmatterText } from './frontmatterText';

describe('bookMetaEditing', () => {
    it('normalizes required text fields', () => {
        expect(normalizeBookMetaEditValue('title', '  Example Title  ')).toEqual({
            ok: true,
            normalizedValue: 'Example Title',
        });
        expect(normalizeBookMetaEditValue('title', '   ').ok).toBe(false);
    });

    it('normalizes optional fields to null when blank', () => {
        expect(normalizeBookMetaEditValue('isbn', '   ')).toEqual({
            ok: true,
            normalizedValue: null,
        });
    });

    it('validates rights year as a 4-digit year', () => {
        expect(normalizeBookMetaEditValue('rights-year', '2026')).toEqual({
            ok: true,
            normalizedValue: 2026,
        });
        expect(normalizeBookMetaEditValue('rights-year', '26').ok).toBe(false);
    });

    it('applies nested BookMeta updates without scrambling other fields', () => {
        const frontmatter: Record<string, unknown> = {
            Class: 'BookMeta',
            Book: { title: 'Old Title', author: 'Author' },
            Rights: { copyright_holder: 'Old Holder', year: 2025 },
        };

        applyBookMetaFieldUpdate(frontmatter, 'title', 'New Title');
        applyBookMetaFieldUpdate(frontmatter, 'copyright-holder', 'New Holder');

        expect(frontmatter).toEqual({
            Class: 'BookMeta',
            Book: { title: 'New Title', author: 'Author' },
            Rights: { copyright_holder: 'New Holder', year: 2025 },
        });
    });

    it('removes optional nested fields cleanly when cleared', () => {
        const frontmatter: Record<string, unknown> = {
            Class: 'BookMeta',
            Identifiers: { isbn_paperback: '9780000000000' },
        };

        applyBookMetaFieldUpdate(frontmatter, 'isbn', null);

        expect(frontmatter).toEqual({
            Class: 'BookMeta',
        });
    });
});

describe('Use as Title changes only the Title', () => {
    const wrap = (yaml: string, eol = '\n') => `---\n${yaml}---\n# My notes\n`.replace(/\n/g, eol);

    it.each([
        ['a plain Title with a comment', 'Class: BookMeta # mine\nBook:\n    title: Old   # working\n    author: "A"\n# end\n', 'Class: BookMeta # mine\nBook:\n    title: New Name   # working\n    author: "A"\n# end\n'],
        ['a quoted Title', "Book:\n  author: A\n  title: 'It''s old'\nClass: BookMeta\n", 'Book:\n  author: A\n  title: New Name\nClass: BookMeta\n'],
        ['an unreadable Title', 'Class: BookMeta\nBook:\n  title: "![[cover.png]]"\n', 'Class: BookMeta\nBook:\n  title: New Name\n'],
        ['a Title in braces', 'Class: BookMeta\nBook: { title: Old, author: A } # one line\n', 'Class: BookMeta\nBook: { title: New Name, author: A } # one line\n'],
        ['an empty Title', 'Class: BookMeta\nBook:\n  title:\n  author: A # me\n', 'Class: BookMeta\nBook:\n  title: New Name\n  author: A # me\n'],
        ['no Title', 'Class: BookMeta\nBook:\n  # who\n  author: A # me\n', 'Class: BookMeta\nBook:\n  # who\n  title: New Name\n  author: A # me\n'],
        ['a lowercase book', 'Class: BookMeta\nbook:\n  title: Old # mine\n', 'Class: BookMeta\nbook:\n  title: New Name # mine\n'],
        ['an empty Book', 'Class: BookMeta\nBook:\nRights:\n  year: 2026 # now\n', 'Class: BookMeta\nBook:\n  title: New Name\nRights:\n  year: 2026 # now\n'],
    ])('%s', (_what, before, after) => {
        for (const eol of ['\n', '\r\n']) expect(withBookTitle(wrap(before, eol), 'New Name')).toBe(wrap(after, eol));
    });

    it('a Title over several lines', () => {
        expect(withBookTitle(wrap('Book:\n  title: >-\n    Old\n    name\n  author: A # me\n'), 'New Name')).toBe(wrap('Book:\n  title: New Name\n  author: A # me\n'));
    });

    it('a Title over several lines that only looks like it has comments', () => {
        expect(withBookTitle(wrap('Book:\n  title: |\n    # Old\n    # name\n  # who\n  author: A\n'), 'New Name')).toBe(wrap('Book:\n  title: New Name\n  # who\n  author: A\n'));
    });

    it.each(['Paris, 1945', 'Night [draft]', 'a {b} c', 'Plain'])('replaces a Title between braces with %s', name => {
        const next = withBookTitle(wrap('Book: { title: Old, author: A } # mine\n'), name);
        expect(next).toBe(wrap(`Book: { title: ${name === 'Plain' ? name : JSON.stringify(name)}, author: A } # mine\n`));
    });

    it('adds the group when the note has no Book', () => {
        expect(withBookTitle(wrap('Class: BookMeta # mine\n'), 'New Name')).toBe(wrap('Class: BookMeta # mine\nBook:\n  title: New Name\n'));
    });

    it('quotes a name YAML would read as something else', () => {
        for (const name of ['1984', 'Dawn: a novel', 'yes', '# One', "It's"]) {
            const next = withBookTitle(wrap('Book:\n  title: Old # keep\n'), name);
            expect(next).toContain(' # keep\n');
            expect(frontmatterValues(readFrontmatterText(next)!)).toEqual({ Book: { title: name } });
        }
    });

    it.each([
        ['Book is plain text', 'Class: BookMeta\nBook: My book\n'],
        ['a comment sits on a Title over several lines', 'Book:\n  title: >- # keep this\n    Old\n    name\n'],
        ['another property takes the Title from it', 'Book:\n  title: &name Old\nAlias: *name\n'],
    ])('writes nothing when %s', (_what, before) => {
        expect(() => withBookTitle(wrap(before), 'New Name')).toThrow();
    });

    it('writes nothing when the note may no longer change', async () => {
        const app = { vault: { process: async (_file: unknown, fn: (content: string) => string) => fn(wrap('Book:\n  title: Newer\n')) } };
        await expect(replaceBookTitle(app as never, {} as never, 'New Name', own => (own.Book as { title: string }).title === 'Old')).rejects.toThrow('The book changed.');
    });
});
