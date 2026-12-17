import { describe, expect, it } from 'vitest';
import { readSampleVaultManifest, registerSampleBookProfiles, addSampleWorlds, withSampleNarrationDefaults } from './sampleVault';
import type { PlanetaryProfile } from '../types/settings';

describe('a sample\'s invented worlds', () => {
    const world: PlanetaryProfile = { id: 'sample-world', label: 'The Otherworld', hoursPerDay: 24, daysPerWeek: 9, daysPerYear: 360, zones: [{ name: 'Aeaea', offsetMinutes: 50 }] };
    const mars: PlanetaryProfile = { id: 'mars', label: 'Mars', hoursPerDay: 24.66, daysPerWeek: 7, daysPerYear: 668 };

    it("adds a world after the author's own, into the same list, as its own copy, and only once", () => {
        const settings = { planetaryProfiles: [mars] };
        const list = settings.planetaryProfiles;
        expect(addSampleWorlds(settings, [world])).toBe(1);
        expect(settings.planetaryProfiles).toBe(list);
        expect(list).toEqual([mars, world]);
        expect(list[0]).toBe(mars);
        expect(list[1]).not.toBe(world);
        expect(list[1].zones).not.toBe(world.zones);
        expect(addSampleWorlds(settings, [world])).toBe(0);
        expect(list).toHaveLength(2);
        const empty: { planetaryProfiles?: PlanetaryProfile[] } = {};
        expect(addSampleWorlds(empty, [world])).toBe(1);
        expect(empty.planetaryProfiles).toEqual([world]);
    });

    it("keeps a world the author already has by that name, or a renamed copy of the sample's", () => {
        const mine = { ...mars, id: 'mine', label: ' the otherworld ' };
        expect(addSampleWorlds({ planetaryProfiles: [mine] }, [world])).toBe(0);
        const renamed = { ...world, label: 'Underworld' };
        expect(addSampleWorlds({ planetaryProfiles: [renamed] }, [world])).toBe(0);
        expect(addSampleWorlds({ planetaryProfiles: [mars] }, undefined)).toBe(0);
    });
});

const novels = [
    ['A Study in Scarlet', '01 A Study in Scarlet'],
    ['The Sign of the Four', '02 The Sign of the Four'],
    ['The Hound of the Baskervilles', '03 The Hound of the Baskervilles'],
    ['The Valley of Fear', '04 The Valley of Fear']
].map(([title, source_folder]) => ({ title, source_folder }));

const manifest = { rt_sample_vault: true, schema_version: 1, display_name: 'Sherlock Holmes', books: novels };

describe('portable sample collections', () => {
    it('assigns catalog narration only to matching new book definitions', () => {
        const definitions = [{ title: 'My title', sourceFolder: 'Book' }, { title: 'Other', sourceFolder: 'Other', narrationMode: 'third' as const }];
        expect(withSampleNarrationDefaults(definitions, [{ title: 'Book', sourceFolder: 'Book', narrationMode: 'first' }, { title: 'Other', sourceFolder: 'Other', narrationMode: 'omni' }])).toEqual([
            { title: 'My title', sourceFolder: 'Book', narrationMode: 'first' }, { title: 'Other', sourceFolder: 'Other', narrationMode: 'third' }
        ]);
        expect(definitions[0]).not.toHaveProperty('narrationMode');
    });
    it('registers all four novels in order and opens Scarlet on a fresh install', () => {
        const config = readSampleVaultManifest(manifest)!;
        let id = 0;
        const registered = registerSampleBookProfiles([], config.books!, config.bookFolder!, () => `book-${++id}`);
        expect(registered.books.map(book => book.title)).toEqual(novels.map(book => book.title));
        expect(registered.books.map(book => book.sourceFolder)).toEqual(novels.map(book => book.source_folder));
        expect(registered.targetId).toBe('book-1');
    });

    it('carries a book narration default in a portable manifest without changing existing profiles', () => {
        const config = readSampleVaultManifest({ rt_sample_vault: true, schema_version: 1, books: [{ title: 'Book', source_folder: 'Book', narration_mode: 'omni' }] })!;
        expect(registerSampleBookProfiles([], config.books!, 'Book', () => 'new').books[0].narrationMode).toBe('omni');
        const existing = [{ id: 'existing', title: 'Mine', sourceFolder: 'Book', narrationMode: 'third' as const }];
        expect(registerSampleBookProfiles(existing, config.books!, 'Book').books).toEqual(existing);
        expect(() => readSampleVaultManifest({ rt_sample_vault: true, schema_version: 1, books: [{ title: 'Book', source_folder: 'Book', narration_mode: 'not-a-mode' }] })).toThrow('invalid narration');
    });

    it('carries a book home time zone in a portable manifest, and refuses a zone no clock can read', () => {
        const config = readSampleVaultManifest({ rt_sample_vault: true, schema_version: 1, books: [{ title: 'Book', source_folder: 'Book', home_time_zone: 'Europe/London' }] })!;
        expect(registerSampleBookProfiles([], config.books!, 'Book', () => 'new').books[0].homeTimeZone).toBe('Europe/London');
        const existing = [{ id: 'existing', title: 'Mine', sourceFolder: 'Book', homeTimeZone: 'America/Chicago' }];
        expect(registerSampleBookProfiles(existing, config.books!, 'Book').books).toEqual(existing);
        expect(readSampleVaultManifest({ rt_sample_vault: true, schema_version: 1, books: [{ title: 'Book', source_folder: 'Book', home_time_zone: ' europe/london ' }] })!.books![0].homeTimeZone).toBe('Europe/London');
        expect(() => readSampleVaultManifest({ rt_sample_vault: true, schema_version: 1, books: [{ title: 'Book', source_folder: 'Book', home_time_zone: 'Baker Street' }] })).toThrow('invalid Setting time zone');
        expect(() => readSampleVaultManifest({ rt_sample_vault: true, schema_version: 1, books: [{ title: 'Book', source_folder: 'Book', home_time_zone: 7 }] })).toThrow('invalid Setting time zone');
    });

    it('fills a home time zone from the catalog only where the manifest has none', () => {
        const catalog = [{ title: 'Book', sourceFolder: 'Book', narrationMode: 'first' as const, homeTimeZone: 'Europe/London' }];
        expect(withSampleNarrationDefaults([{ title: 'Book', sourceFolder: 'Book' }], catalog))
            .toEqual([{ title: 'Book', sourceFolder: 'Book', narrationMode: 'first', homeTimeZone: 'Europe/London' }]);
        expect(withSampleNarrationDefaults([{ title: 'Book', sourceFolder: 'Book', homeTimeZone: 'America/Denver' }], catalog)[0].homeTimeZone).toBe('America/Denver');
        expect(withSampleNarrationDefaults([{ title: 'Other', sourceFolder: 'Other' }], catalog)).toEqual([{ title: 'Other', sourceFolder: 'Other' }]);
    });

    it('keeps author IDs, edits, saga choice and unrelated books when reopened', () => {
        const config = readSampleVaultManifest(manifest)!;
        const existing = [
            { id: 'author-book', title: 'My Novel', sourceFolder: 'My Novel' },
            { id: 'my-scarlet', title: 'My Scarlet title', sourceFolder: novels[0].source_folder, includeInSaga: false }
        ];
        let id = 0;
        const first = registerSampleBookProfiles(existing, config.books!, config.bookFolder!, () => `new-${++id}`);
        const second = registerSampleBookProfiles(first.books, config.books!, config.bookFolder!, () => { throw new Error('Duplicate registration'); });
        expect(first.targetId).toBe('my-scarlet');
        expect(first.books.slice(0, 2)).toEqual(existing);
        expect(first.books).toHaveLength(5);
        expect(second).toEqual(first);
        expect(existing).toHaveLength(2);
    });

    it('retains the existing single-book manifest contract', () => {
        expect(readSampleVaultManifest({ rt_sample_vault: true, display_name: 'Pride & Prejudice', book_folder: 'Pride & Prejudice' }))
            .toEqual({ displayName: 'Pride & Prejudice', bookFolder: 'Pride & Prejudice' });
        expect(readSampleVaultManifest({ books: novels })).toBeNull();
    });

    it.each([
        { ...manifest, schema_version: 2 },
        { ...manifest, books: [] },
        { ...manifest, books: 'not a list' },
        { ...manifest, books: [null] },
        { ...manifest, books: [{ title: 'Bad', source_folder: '../Outside' }] },
        { ...manifest, books: [{ title: 'Bad', source_folder: '/Outside' }] },
        { ...manifest, books: [{ title: 'Bad', source_folder: '.obsidian' }] },
        { ...manifest, books: [novels[0], novels[0]] },
        { ...manifest, books: [novels[0], { title: 'Nested', source_folder: novels[0].source_folder + '/Nested' }] },
        { ...manifest, book_folder: 'Not in collection' }
    ])('refuses malformed or overlapping collections before registration', invalid => {
        expect(() => readSampleVaultManifest(invalid)).toThrow();
    });
});
