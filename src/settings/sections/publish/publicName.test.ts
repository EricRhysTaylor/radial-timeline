/**
 * One home for a book's public name (Decision 2026-12-14): the Title in
 * Settings → Publish, or the Books name while Publish has none. An old
 * Public label names nothing; Publish offers it once as the Title.
 */

import { describe, expect, it, vi } from 'vitest';
import { bookDetailsVault } from '../../../../tests/helpers/bookDetailsVault';
import { pluginBookTitle, hasTitleChange } from '../../../communityShare/bookTitle';
import { publicBookTitle } from '../../../utils/publicBookTitle';
import { forgetLegacyLabel, legacyLabelToOffer, publicNameLine, publishTitleSaved } from './publicName';

vi.mock('../../../communityShare/communityShareClient', async importOriginal => ({
    ...(await importOriginal<typeof import('../../../communityShare/communityShareClient')>()),
    scheduleCommunityProjectSync: vi.fn(async () => undefined),
}));

describe('a book\'s public name', () => {
    it('is the Title in Publish, over the Books name', () => {
        expect(publicBookTitle({ title: 'Book 1 Shail + Trisan' }, 'Shail + Trisan')).toBe('Shail + Trisan');
    });

    it('is the Books name while Publish has no Title', () => {
        expect(publicBookTitle({ title: 'Book 1 Shail + Trisan' }, undefined)).toBe('Book 1 Shail + Trisan');
        expect(publicBookTitle({ title: 'Book 1 Shail + Trisan' }, '   ')).toBe('Book 1 Shail + Trisan');
    });

    it('an old Public label no longer names the book', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': undefined }), settings: {} };
        const book = { id: 'b1', title: 'Book 1 Shail + Trisan', publicLabel: 'Book 2', sourceFolder: 'Book 1' };
        expect(pluginBookTitle(plugin as never, book)).toBe('Book 1 Shail + Trisan');
    });

    it('reads each book\'s own Book Details note, not the active book\'s', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Shail + Trisan', 'Book 2': 'Saturn & Jupiter' }), settings: { activeBookId: 'b1' } };
        expect(pluginBookTitle(plugin as never, { title: 'Book 2 Saturn & Jupiter', sourceFolder: 'Book 2' })).toBe('Saturn & Jupiter');
    });

    it('asks for the rename only once the note says the new Title', async () => {
        const local = new Map<string, unknown>();
        const titles: Record<string, string | undefined> = { 'Book 1': 'Old Title' };
        const vault = bookDetailsVault(titles);
        let changed: ((file: { path: string }) => void) | undefined;
        const plugin = {
            app: {
                ...vault,
                metadataCache: {
                    ...vault.metadataCache,
                    on: (_name: string, handler: (file: { path: string }) => void) => { changed = handler; return handler; },
                    offref: () => { changed = undefined; },
                },
                loadLocalStorage: (key: string) => local.get(key) ?? null,
                saveLocalStorage: (key: string, value: unknown) => { local.set(key, value); },
            },
            settings: { communityShare: { connection: { profileId: 'profile-1' } } },
        };
        const book = { id: 'b1', title: 'Book 1', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: 'Book 1/000 Book Details.md' } as never, 'New Title');
        // Obsidian hasn't read the note again yet: nothing is asked, so a sync now renames nothing.
        expect(local.size).toBe(0);
        expect(hasTitleChange(plugin as never, book as never)).toBe(false);
        titles['Book 1'] = 'New Title';
        changed?.({ path: 'Book 1/000 Book Details.md' });
        await saved;
        expect(hasTitleChange(plugin as never, book as never)).toBe(true);
    });
});

describe('Publish → Title, the Community line', () => {
    it('says nothing for a book Community hasn\'t listed', () => {
        expect(publicNameLine({ title: 'Book 1' }, 'Shail + Trisan', undefined)).toEqual({ kind: 'none' });
    });

    it('says Community shows this name when it does', () => {
        expect(publicNameLine({ title: 'Book 1' }, 'Shail + Trisan', { projectId: 'p-1', title: 'Shail + Trisan' }))
            .toEqual({ kind: 'same', projectId: 'p-1' });
    });

    it('names the other name, and this vault\'s, when they differ', () => {
        expect(publicNameLine({ title: 'Book 1 Shail + Trisan' }, 'Shail + Trisan', { projectId: 'p-1', title: 'Book 2' }))
            .toEqual({ kind: 'differs', projectId: 'p-1', communityTitle: 'Book 2', vaultTitle: 'Shail + Trisan' });
    });
});

describe('Publish → the old Public label row', () => {
    it('offers a label as Title only while Publish has no Title', () => {
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, undefined)).toBe('Shail + Trisan');
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Shail + Trisan')).toBeUndefined();
    });

    it('offers nothing for no label, or a label that is the Books name', () => {
        expect(legacyLabelToOffer({ title: 'Book 1' }, undefined)).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, undefined)).toBeUndefined();
    });

    it('forgets the label once it is the Title', async () => {
        const plugin = { persistBookSettings: vi.fn(async () => undefined) };
        const book = { id: 'b1', title: 'Book 1', publicLabel: 'Shail + Trisan' };
        await forgetLegacyLabel(plugin as never, book as never);
        expect(book).not.toHaveProperty('publicLabel');
        expect(plugin.persistBookSettings).toHaveBeenCalledTimes(1);
    });
});
