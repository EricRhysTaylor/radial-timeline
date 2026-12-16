/**
 * One home for a book's public name (Decision 2026-12-14): the Title in
 * Settings → Publish. An old Public label stays the public name until the
 * author picks (Use as Title, or Show the Title); with neither, the Books name.
 */

import { describe, expect, it, vi } from 'vitest';
import { bookDetailsVault } from '../../../../tests/helpers/bookDetailsVault';
import { pluginBookTitle, hasTitleChange, requestBooksRename } from '../../../communityShare/bookTitle';
import { publicBookTitle } from '../../../utils/publicBookTitle';
import { forgetLegacyLabel, legacyLabelToOffer, nameSendState, publicNameLine, publishTitleSaved, showTitleOverLabel } from './publicName';
import { communityBookFor, CommunityShareError, scheduleCommunityProjectSync } from '../../../communityShare/communityShareClient';
import { sendPublicTitle } from '../../../communityShare/bookRecognition';

vi.mock('../../../communityShare/communityShareClient', async importOriginal => ({
    ...(await importOriginal<typeof import('../../../communityShare/communityShareClient')>()),
    scheduleCommunityProjectSync: vi.fn(async () => undefined),
    communityBookFor: vi.fn(() => undefined),
}));
vi.mock('../../../communityShare/bookRecognition', async importOriginal => ({
    ...(await importOriginal<typeof import('../../../communityShare/bookRecognition')>()),
    sendPublicTitle: vi.fn(async () => undefined),
}));

describe('a book\'s public name', () => {
    it('is the Title in Publish, over the Books name', () => {
        expect(publicBookTitle({ title: 'Book 1 Shail + Trisan' }, 'Shail + Trisan')).toBe('Shail + Trisan');
    });

    it('is the Books name while Publish has no Title', () => {
        expect(publicBookTitle({ title: 'Book 1 Shail + Trisan' }, undefined)).toBe('Book 1 Shail + Trisan');
        expect(publicBookTitle({ title: 'Book 1 Shail + Trisan' }, '   ')).toBe('Book 1 Shail + Trisan');
    });

    it('an old Public label names a book with no Title until Use as Title, never its Books name', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': undefined }), settings: {} };
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
        expect(publicBookTitle(book, undefined)).toBe('The Long Night');
    });

    it('an old Public label keeps naming a book with a different Title until the author picks', () => {
        // 8.11.0 showed the label over the Title. Updating must not change what readers see.
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Night Book' }), settings: {} };
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
        // Once the author picks the Title, the label is forgotten and the Title names the book.
        const { publicLabel: _forgotten, ...picked } = book;
        expect(pluginBookTitle(plugin as never, picked)).toBe('Night Book');
    });

    it('reads each book\'s own Book Details note, not the active book\'s', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Shail + Trisan', 'Book 2': 'Saturn & Jupiter' }), settings: { activeBookId: 'b1' } };
        expect(pluginBookTitle(plugin as never, { title: 'Book 2 Saturn & Jupiter', sourceFolder: 'Book 2' })).toBe('Saturn & Jupiter');
    });

});

describe('saving a Title in Publish', () => {
    const NOTE = 'Book 1/000 Book Details.md';
    const setup = (title: string | undefined) => {
        const local = new Map<string, unknown>();
        const titles: Record<string, string | undefined> = { 'Book 1': title };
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
        vi.mocked(sendPublicTitle).mockReset().mockResolvedValue(undefined);
        vi.mocked(scheduleCommunityProjectSync).mockClear();
        vi.mocked(communityBookFor).mockReset().mockReturnValue(undefined);
        const reread = (next: string | undefined) => { titles['Book 1'] = next; changed?.({ path: NOTE }); };
        return { plugin, local, reread };
    };

    it('sends a listed book\'s new Title once the note says it, and says it is sending meanwhile', async () => {
        const { plugin, local, reread } = setup('Old Title');
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Old Title' });
        const book = { id: 'b1', title: 'Book 1', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'New Title');
        // Obsidian hasn't read the note again yet: nothing goes, and the line says it is sending.
        expect(local.size).toBe(0);
        expect(sendPublicTitle).not.toHaveBeenCalled();
        expect(nameSendState('b1')).toEqual({ kind: 'sending', title: 'New Title' });
        reread('New Title');
        await saved;
        expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b1', 'New Title');
        expect(nameSendState('b1')).toBeUndefined();
    });

    it('says why a send failed, so the line can offer Send again', async () => {
        const { plugin, reread } = setup('Old Title');
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Old Title' });
        vi.mocked(sendPublicTitle).mockRejectedValue(new CommunityShareError('book_disconnected', 'You disconnected this book on Community.'));
        const book = { id: 'b1', title: 'Book 1', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'New Title');
        reread('New Title');
        await saved;
        expect(nameSendState('b1')).toEqual({ kind: 'failed', reason: 'You disconnected this book on Community.' });
    });

    it('asks a book Community hasn\'t listed to take the name at its next book-list sync', async () => {
        const { plugin, reread } = setup('Old Title');
        const book = { id: 'b1', title: 'Book 1', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'New Title');
        expect(nameSendState('b1')).toBeUndefined();
        reread('New Title');
        await saved;
        expect(sendPublicTitle).not.toHaveBeenCalled();
        expect(hasTitleChange(plugin as never, book as never)).toBe(true);
        expect(scheduleCommunityProjectSync).toHaveBeenCalledTimes(1);
    });

    it('Use as Title keeps the label until the note is read again, so the Books name never goes', async () => {
        const { plugin, reread } = setup(undefined);
        const book: { id: string; title: string; publicLabel?: string; sourceFolder: string } = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        const forget = vi.fn(async () => { delete book.publicLabel; });
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'The Long Night', forget);
        // Before Obsidian reads the note, a sync still names the book by its label.
        expect(forget).not.toHaveBeenCalled();
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
        reread('The Long Night');
        await saved;
        expect(forget).toHaveBeenCalledTimes(1);
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
    });

    it('clearing the Title of a book with an old label sends the label, never the Books name', async () => {
        const { plugin, reread } = setup('Old Title');
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Old Title' });
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, null);
        reread(undefined);
        await saved;
        expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b1', 'The Long Night');
        expect(JSON.stringify(vi.mocked(sendPublicTitle).mock.calls)).not.toContain('Draft 3');
    });
});

describe('renaming a book in Books', () => {
    const vaultWith = (titles: Record<string, string | undefined>) => {
        const local = new Map<string, unknown>();
        return {
            local,
            plugin: {
                app: {
                    ...bookDetailsVault(titles),
                    loadLocalStorage: (key: string) => local.get(key) ?? null,
                    saveLocalStorage: (key: string, value: unknown) => { local.set(key, value); },
                },
                settings: { communityShare: { connection: { profileId: 'profile-1' } } },
            },
        };
    };

    it('asks Community to take the new name while it is the public name', () => {
        const { plugin, local } = vaultWith({ 'Book 1': undefined });
        const book = { id: 'b1', title: 'Draft 3', sourceFolder: 'Book 1' };
        expect(requestBooksRename(plugin as never, book as never)).toBe(true);
        expect([...local.values()]).toEqual(['Draft 3']);
    });

    it('keeps a private working name off Community while an old Public label waits for Use as Title', () => {
        const { plugin, local } = vaultWith({ 'Book 1': undefined });
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        expect(requestBooksRename(plugin as never, book as never)).toBe(false);
        expect(local.size).toBe(0);
    });

    it('leaves the name to Publish when the book has a Title', () => {
        const { plugin, local } = vaultWith({ 'Book 1': 'The Long Night' });
        const book = { id: 'b1', title: 'Draft 3', sourceFolder: 'Book 1' };
        expect(requestBooksRename(plugin as never, book as never)).toBe(false);
        expect(local.size).toBe(0);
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
    it('offers a label as Title while Publish has no Title', () => {
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, undefined)).toEqual({ kind: 'use', label: 'Shail + Trisan' });
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Shail + Trisan')).toBeUndefined();
    });

    it('offers the choice of names when the label and the Title differ', () => {
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Night Book'))
            .toEqual({ kind: 'choose', label: 'Shail + Trisan', title: 'Night Book' });
        // A label that is the Books name was still what readers saw.
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, 'Night Book'))
            .toEqual({ kind: 'choose', label: 'Book 1', title: 'Night Book' });
    });

    it('offers nothing for no label, or a label that is the Books name with no Title', () => {
        expect(legacyLabelToOffer({ title: 'Book 1' }, undefined)).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1' }, 'Night Book')).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, undefined)).toBeUndefined();
    });

    it('showing the Title forgets the label and sends the Title to a book Community lists', async () => {
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Shail + Trisan' } as never);
        vi.mocked(sendPublicTitle).mockClear();
        const plugin = { persistBookSettings: vi.fn(async () => undefined) };
        const book = { id: 'b-show', title: 'Book 1', publicLabel: 'Shail + Trisan' };
        await showTitleOverLabel(plugin as never, book as never, 'Night Book');
        expect(book).not.toHaveProperty('publicLabel');
        expect(plugin.persistBookSettings).toHaveBeenCalledTimes(1);
        expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b-show', 'Night Book');
        vi.mocked(communityBookFor).mockReturnValue(undefined);
    });

    it('forgets the label once it is the Title', async () => {
        const plugin = { persistBookSettings: vi.fn(async () => undefined) };
        const book = { id: 'b1', title: 'Book 1', publicLabel: 'Shail + Trisan' };
        await forgetLegacyLabel(plugin as never, book as never);
        expect(book).not.toHaveProperty('publicLabel');
        expect(plugin.persistBookSettings).toHaveBeenCalledTimes(1);
    });
});
