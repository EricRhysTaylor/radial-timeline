/**
 * One home for a book's public name (Decision 2026-12-14): the Title in
 * Settings → Publish. A book with an old Public label keeps it as its public
 * name, over a different Title too (Eric, 2026-12-24), until Use as Title or
 * until the author sends the Title; with neither, the Books name.
 */

import { describe, expect, it, vi } from 'vitest';
import { bookDetailsVault } from '../../../../tests/helpers/bookDetailsVault';
import { pluginBookTitle, hasTitleChange, requestBooksRename, requestTitleChange } from '../../../communityShare/bookTitle';
import { chosenPublicName, publicBookTitle } from '../../../utils/publicBookTitle';
import { bookPublishTitle } from '../../../publishing/activeBookNotes';
import { keepTitleBehindLabel, labelStillReplaces, legacyLabelToOffer, mayReplaceTitle, nameSendState, publicNameLine, publishTitleSaved } from './publicName';
import { confirmWithErtModal } from '../../../modals/ErtConfirmModal';
import { updateBookMetaField } from '../../../utils/bookMetaEditing';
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

vi.mock('../../../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn(async () => true) }));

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

    it('an old Public label stays the name of a book whose Title differs, until the author chooses', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Night Book' }), settings: {} };
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
    });

    it('a book with a Title and no old label, or the same label, is named by its Title', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Night Book' }), settings: {} };
        expect(pluginBookTitle(plugin as never, { title: 'Draft 3', sourceFolder: 'Book 1' })).toBe('Night Book');
        expect(pluginBookTitle(plugin as never, { title: 'Draft 3', publicLabel: 'Night Book', sourceFolder: 'Book 1' })).toBe('Night Book');
    });

    it('never sends the starter title "Untitled Manuscript" as a book\'s name', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Untitled Manuscript' }), settings: {} };
        expect(pluginBookTitle(plugin as never, { title: 'The Paper Orchard', sourceFolder: 'Book 1' })).toBe('The Paper Orchard');
        expect(chosenPublicName({}, 'Untitled Manuscript')).toBeUndefined();
        // A new book in Books starts with the same words.
        expect(publicBookTitle({ title: 'Untitled Manuscript' }, undefined)).toBe('Untitled book');
    });

    it('sends the words a link shows, never its vault path', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': '[[Private Drafts/Night Book]]' }), settings: {} };
        expect(pluginBookTitle(plugin as never, { title: 'Draft 3', sourceFolder: 'Book 1' })).toBe('Night Book');
        expect(chosenPublicName({}, '[[Private Drafts/nb|The Long Night]]')).toBe('The Long Night');
        expect(chosenPublicName({ publicLabel: '[[Aliases/Night]]' }, undefined)).toBe('Night');
        expect(publicBookTitle({ title: '[[Private Drafts/Night Book]]' }, undefined)).toBe('Night Book');
    });

    it('reads each book\'s own Book Details note, not the active book\'s', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Shail + Trisan', 'Book 2': 'Saturn & Jupiter' }), settings: { activeBookId: 'b1' } };
        expect(pluginBookTitle(plugin as never, { title: 'Book 2 Saturn & Jupiter', sourceFolder: 'Book 2' })).toBe('Saturn & Jupiter');
    });

    it('a Title YAML reads as a number, such as 1984, names the book', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 1984 as never }), settings: {} };
        const book = { id: 'b1', title: 'Draft 3', sourceFolder: 'Book 1' };
        expect(pluginBookTitle(plugin as never, book)).toBe('1984');
        const title = bookPublishTitle(plugin as never, book);
        expect(title).toBe('1984');
        expect(publicBookTitle(book, title)).toBe('1984');
    });

    it('a Books name of only spaces syncs as Untitled book, not an empty title', () => {
        expect(publicBookTitle({ title: '   ' }, undefined)).toBe('Untitled book');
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
        expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b1', 'New Title', undefined);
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
        expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b1', 'The Long Night', undefined);
        expect(JSON.stringify(vi.mocked(sendPublicTitle).mock.calls)).not.toContain('Draft 3');
    });
});

describe('a Title an old Public label is kept in front of', () => {
    const NOTE_PATH = 'Book 1/000 Book Details.md';
    /** What the row showed when it was drawn. */
    const SEEN = { bookId: 'b1', label: 'The Long Night', title: 'My Real Title', path: NOTE_PATH };
    const setup = () => {
        const book: { id: string; title: string; publicLabel?: string; sourceFolder: string } = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        const plugin = { app: bookDetailsVault({ 'Book 1': 'My Real Title' }), settings: { books: [book] }, persistBookSettings: vi.fn(async () => undefined) };
        vi.mocked(sendPublicTitle).mockReset().mockResolvedValue(undefined);
        vi.mocked(scheduleCommunityProjectSync).mockClear();
        vi.mocked(communityBookFor).mockReset().mockReturnValue({ projectId: 'p-1', title: 'The Long Night' });
        return { book, plugin };
    };

    it('is not sent when the author only edits it', async () => {
        const { book, plugin } = setup();
        let changed: ((file: { path: string }) => void) | undefined;
        Object.assign(plugin.app.metadataCache, { on: (_name: string, handler: typeof changed) => { changed = handler; return handler; }, offref: () => undefined });
        const saved = publishTitleSaved(plugin as never, book as never, { path: 'n.md' } as never, 'My Real Title');
        changed?.({ path: 'n.md' });
        await saved;
        expect(sendPublicTitle).not.toHaveBeenCalled();
        expect(scheduleCommunityProjectSync).not.toHaveBeenCalled();
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
    });

    it('can be kept when Community hasn\'t listed the book: the label goes, and nothing is sent at once', async () => {
        const { book, plugin } = setup();
        const local = new Map<string, unknown>();
        Object.assign(plugin.app, { loadLocalStorage: (key: string) => local.get(key) ?? null, saveLocalStorage: (key: string, value: unknown) => { local.set(key, value); } });
        Object.assign(plugin.settings, { communityShare: { connection: { profileId: 'profile-1' } } });
        await keepTitleBehindLabel(plugin as never, SEEN);
        expect(book).not.toHaveProperty('publicLabel');
        expect(pluginBookTitle(plugin as never, book)).toBe('My Real Title');
        expect(hasTitleChange(plugin as never, book as never)).toBe(true);
        expect(sendPublicTitle).not.toHaveBeenCalled();
        expect(scheduleCommunityProjectSync).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['the Title was cleared', (plugin: { app: object }) => { Object.assign(plugin.app, bookDetailsVault({ 'Book 1': undefined })); }],
        ['the Title was changed', (plugin: { app: object }) => { Object.assign(plugin.app, bookDetailsVault({ 'Book 1': 'A Private New Title' })); }],
        ['the file has a newer Title that Obsidian has not read', (plugin: { app: { vault: object } }) => { Object.assign(plugin.app.vault, { read: bookDetailsVault({ 'Book 1': 'A Private New Title' }).vault.read }); }],
        ['the label was changed', (_plugin: object, book: { publicLabel?: string }) => { book.publicLabel = 'Another Label'; }],
        ['another note is the Book Details note now', (plugin: { app: { vault: object } }) => {
            const [file] = bookDetailsVault({ 'Book 1': 'My Real Title' }).vault.getMarkdownFiles();
            Object.assign(plugin.app.vault, { getMarkdownFiles: () => [{ ...file, path: 'Book 1/001 Moved.md' }] });
        }],
    ])('Keep the Title changes nothing when %s since the row was drawn', async (_what, change) => {
        const { book, plugin } = setup();
        change(plugin, book);
        const before = { ...book };
        await keepTitleBehindLabel(plugin as never, SEEN);
        expect(book).toEqual(before);
        expect(plugin.persistBookSettings).not.toHaveBeenCalled();
        expect(scheduleCommunityProjectSync).not.toHaveBeenCalled();
    });

    it('Use as Title replaces only the Title the author saw, checked in the file as it is written', async () => {
        const { book, plugin } = setup();
        const write = async (file: string, title: string | undefined) => {
            const fm: Record<string, unknown> = { Class: 'BookMeta', Book: { title, author: 'A' } };
            const app = { fileManager: { processFrontMatter: async (_file: unknown, fn: (fm: Record<string, unknown>) => void) => fn(fm) } };
            const refused = await updateBookMetaField(app as never, { path: file } as never, 'title', SEEN.label, own => labelStillReplaces(plugin as never, SEEN, own, file))
                .then(() => false, () => true);
            return { refused, title: (fm.Book as { title?: string }).title };
        };
        // Obsidian's cache still says "My Real Title" each time.
        expect(await write(NOTE_PATH, 'A Newer Title')).toEqual({ refused: true, title: 'A Newer Title' });
        expect(await write('Book 1/001 Moved.md', 'My Real Title')).toEqual({ refused: true, title: 'My Real Title' });
        expect(await write(NOTE_PATH, 'My Real Title')).toEqual({ refused: false, title: 'The Long Night' });
        book.publicLabel = 'Another Label';
        expect(await write(NOTE_PATH, 'My Real Title')).toEqual({ refused: true, title: 'My Real Title' });
    });

    it('Use as Title writes only to this book\'s own Book Details note', () => {
        const { plugin } = setup();
        const noNote = { ...SEEN, title: undefined, path: undefined };
        const may = (fm: Record<string, unknown>, path = NOTE_PATH, seen: typeof SEEN | typeof noNote = noNote) => labelStillReplaces(plugin as never, seen, fm, path);
        expect(may({ Class: 'BookMeta', Book: { title: 'Untitled Manuscript' } })).toBe(true);
        // A note of the author's that has the file name, but is something else.
        expect(may({ Class: 'Scene' })).toBe(false);
        expect(may({})).toBe(false);
        expect(may({ Class: 'BookMeta', Book: {} }, 'Book 2/000 BookMeta.md')).toBe(false);
        expect(may({ Class: 'Scene', Book: { title: 'My Real Title' } }, NOTE_PATH, SEEN)).toBe(false);
    });

    it('is replaced by the label only after a question that names both', async () => {
        const { plugin } = setup();
        const ask = vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(false);
        expect(await mayReplaceTitle(plugin as never, SEEN)).toBe(false);
        expect(ask.mock.calls[0][1]).toEqual({
            title: 'Replace the Title?',
            message: 'The Title “My Real Title” in your Book Details note becomes “The Long Night”. Your title page and exports use it too.',
            confirmText: 'Replace',
            cancelText: 'Cancel',
        });
        ask.mockResolvedValue(true);
        expect(await mayReplaceTitle(plugin as never, SEEN)).toBe(true);
    });

    it('needs no question when there is no Title', async () => {
        const { plugin } = setup();
        const ask = vi.mocked(confirmWithErtModal).mockReset();
        expect(await mayReplaceTitle(plugin as never, { ...SEEN, title: undefined })).toBe(true);
        expect(ask).not.toHaveBeenCalled();
    });
});

describe('an old Public label that is no name, such as "Untitled Manuscript"', () => {
    const book = { id: 'b1', title: 'Draft 3', publicLabel: 'Untitled Manuscript', sourceFolder: 'Book 1' };
    const plugin = { app: bookDetailsVault({ 'Book 1': 'My Real Title' }), settings: {} };

    it('lets neither the Title nor the Books name out until the author chooses', () => {
        expect(pluginBookTitle(plugin as never, book)).toBe('Untitled book');
        expect(publicBookTitle(book, undefined)).toBe('Untitled book');
        expect(chosenPublicName(book, 'My Real Title')).toBeUndefined();
        expect(requestBooksRename(plugin as never, book as never)).toBe(false);
    });

    it('offers the choice for the Title, and no name to send on the Community line', () => {
        expect(legacyLabelToOffer(book, 'My Real Title')).toBe('Untitled Manuscript');
        expect(legacyLabelToOffer(book, undefined)).toBeUndefined();
        expect(publicNameLine(book, 'My Real Title', { projectId: 'p-1', title: 'Untitled Manuscript' }))
            .toEqual({ kind: 'differs', projectId: 'p-1', communityTitle: 'Untitled Manuscript' });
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

    it('asks for the new name while the Title is still the starter "Untitled Manuscript"', () => {
        const { plugin, local } = vaultWith({ 'Book 1': 'Untitled Manuscript' });
        const book = { id: 'b1', title: 'The Paper Orchard', sourceFolder: 'Book 1' };
        expect(requestBooksRename(plugin as never, book as never)).toBe(true);
        expect([...local.values()]).toEqual(['The Paper Orchard']);
    });

    it('waits while Obsidian has not read the notes, and keeps a rename to the Title that is waiting', () => {
        const { plugin, local } = vaultWith({ 'Book 1': 'My Real Title' });
        const book = { id: 'b1', title: 'Draft 3', sourceFolder: 'Book 1' };
        requestTitleChange(plugin as never, book as never);
        plugin.app.metadataCache.getFileCache = () => null;
        expect(requestBooksRename(plugin as never, book as never)).toBe(false);
        expect([...local.values()]).toEqual(['My Real Title', true]);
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
    it('offers a label while Publish has no Title, or a different one', () => {
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, undefined)).toBe('Shail + Trisan');
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Shail + Trisan')).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Untitled Manuscript')).toBe('Shail + Trisan');
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, 'My Real Title')).toBe('Book 1');
    });

    it('offers nothing for no label, or a label that is the Books name', () => {
        expect(legacyLabelToOffer({ title: 'Book 1' }, undefined)).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, undefined)).toBeUndefined();
    });
});
