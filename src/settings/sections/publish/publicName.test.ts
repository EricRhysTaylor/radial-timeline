/**
 * One home for a book's public name (Decision 2026-12-14): the Title in
 * Settings → Publish, else the Books name. While an old Public label differs
 * from the Title, the author hasn't chosen: the name Community shows stays
 * (Eric, 2026-12-24) until a click on Use as Title, Send or Keep the Title.
 */

import { describe, expect, it, vi } from 'vitest';
import { bookDetailsVault } from '../../../../tests/helpers/bookDetailsVault';
import { pluginBookTitle, hasTitleChange, nameToSend, requestBooksRename, requestTitleChange } from '../../../communityShare/bookTitle';
import { chosenPublicName, ownPublicName } from '../../../utils/publicBookTitle';
import { bookPublishTitle } from '../../../publishing/activeBookNotes';
import { keepTitleBehindLabel, labelStillReplaces, legacyLabelToOffer, mayReplaceTitle, nameSendState, publicNameLine, publishTitleSaved } from './publicName';
import { confirmWithErtModal } from '../../../modals/ErtConfirmModal';
import { replaceBookTitle } from '../../../utils/bookMetaEditing';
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
        expect(ownPublicName({ title: 'Book 1 Shail + Trisan' }, 'Shail + Trisan')).toBe('Shail + Trisan');
    });

    it('is the Books name while Publish has no Title', () => {
        expect(ownPublicName({ title: 'Book 1 Shail + Trisan' }, undefined)).toBe('Book 1 Shail + Trisan');
        expect(ownPublicName({ title: 'Book 1 Shail + Trisan' }, '   ')).toBe('Book 1 Shail + Trisan');
    });

    it('an old Public label names a book with no Title until Use as Title, never its Books name', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': undefined }), settings: {} };
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
        expect(ownPublicName(book, undefined)).toBeUndefined();
        vi.mocked(communityBookFor).mockReturnValueOnce({ projectId: 'p-1', title: 'Named On Community' });
        expect(pluginBookTitle(plugin as never, book)).toBe('Named On Community');
    });

    it('a book whose Title differs from its old Public label has no name of its own until the author chooses', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': 'Night Book' }), settings: {} };
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        expect(ownPublicName(book, 'Night Book')).toBeUndefined();
        expect(nameToSend(plugin as never, book)).toBeUndefined();
        vi.mocked(communityBookFor).mockReturnValueOnce({ projectId: 'p-1', title: 'Night Book' });
        expect(nameToSend(plugin as never, book)).toBe('Night Book');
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
        expect(ownPublicName({ title: 'Untitled Manuscript' }, undefined)).toBeUndefined();
    });

    it('sends the words a link shows, never its vault path', () => {
        const plugin = { app: bookDetailsVault({ 'Book 1': '[[Private Drafts/Night Book]]' }), settings: {} };
        expect(pluginBookTitle(plugin as never, { title: 'Draft 3', sourceFolder: 'Book 1' })).toBe('Night Book');
        expect(chosenPublicName({}, '[[Private Drafts/nb|The Long Night]]')).toBe('The Long Night');
        expect(chosenPublicName({ publicLabel: '[[Aliases/Night]]' }, 'Night')).toBe('Night');
        expect(ownPublicName({ title: '[[Private Drafts/Night Book]]' }, undefined)).toBe('Night Book');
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
        expect(ownPublicName(book, title)).toBe('1984');
    });

    it('a Books name of only spaces is no name', () => {
        expect(ownPublicName({ title: '   ' }, undefined)).toBeUndefined();
    });

    it('a name with link syntax left in it is no name, and a Title like that never falls back to the Books name', () => {
        for (const link of ['[Public](https://example.com/private(a(b)c))', '[[Private Drafts/Night', '![[cover.png]]']) {
            expect(ownPublicName({ title: 'Draft 3' }, link)).toBeUndefined();
            expect(ownPublicName({ title: link }, undefined)).toBeUndefined();
        }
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
        const forget = vi.fn(async () => { delete book.publicLabel; return true; });
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'The Long Night', forget);
        // Before Obsidian reads the note, a sync still names the book by its label.
        expect(forget).not.toHaveBeenCalled();
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
        reread('The Long Night');
        await saved;
        expect(forget).toHaveBeenCalledTimes(1);
        expect(pluginBookTitle(plugin as never, book)).toBe('The Long Night');
    });

    it('Use as Title sends nothing when the label could not be settled', async () => {
        const { plugin, reread } = setup(undefined);
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Old Title' });
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'The Long Night', async () => false);
        reread('The Long Night');
        await saved;
        expect(sendPublicTitle).not.toHaveBeenCalled();
        expect(nameSendState('b1')).toBeUndefined();
    });

    it('clearing the Title of a book with an old label sends nothing', async () => {
        const { plugin, local, reread } = setup('Old Title');
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Old Title' });
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, null);
        reread(undefined);
        await saved;
        expect(sendPublicTitle).not.toHaveBeenCalled();
        expect(local.size).toBe(0);
    });

    it('clearing the Title of a book still named "Untitled Manuscript" sends nothing', async () => {
        const { plugin, reread } = setup('Old Title');
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Old Title' });
        const saved = publishTitleSaved(plugin as never, { id: 'b1', title: 'Untitled Manuscript', sourceFolder: 'Book 1' } as never, { path: NOTE } as never, null);
        reread(undefined);
        await saved;
        expect(sendPublicTitle).not.toHaveBeenCalled();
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
        const write = async (file: string, title: string) => {
            let text = `---\nClass: BookMeta # mine\nBook:\n  title: ${title}   # working title\n  author: 'A'\n---\nNotes.\n`;
            const app = { vault: { process: async (_file: unknown, fn: (content: string) => string) => { text = fn(text); } } };
            const refused = await replaceBookTitle(app as never, { path: file } as never, SEEN.label, own => labelStillReplaces(plugin as never, SEEN, own, file))
                .then(() => false, () => true);
            expect(text).toContain('Class: BookMeta # mine\n');
            expect(text).toContain("   # working title\n  author: 'A'\n---\nNotes.\n");
            return { refused, title: /title: (.*?) {3}#/.exec(text)![1] };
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

    it.each(['Untitled Manuscript', '![[cover.png]]', '[Public](https://example.com/private(a(b)c))'])('is asked about even when readers never see it: %s', async title => {
        const { plugin } = setup();
        const ask = vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(false);
        expect(await mayReplaceTitle(plugin as never, { ...SEEN, title })).toBe(false);
        expect(ask).toHaveBeenCalledTimes(1);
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
        vi.mocked(communityBookFor).mockReset().mockReturnValue(undefined);
        expect(nameToSend(plugin as never, book)).toBeUndefined();
        expect(ownPublicName(book, undefined)).toBeUndefined();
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
        requestTitleChange(plugin as never, book as never, 'My Real Title');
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

    it('offers no name to send while an old label is not settled, or when there is none', () => {
        const community = { projectId: 'p-1', title: 'On Community' };
        const nothingToSend = { kind: 'differs', projectId: 'p-1', communityTitle: 'On Community' };
        expect(publicNameLine({ title: 'Draft', publicLabel: 'The Label' }, 'The Title', community)).toEqual(nothingToSend);
        expect(publicNameLine({ title: 'Untitled Manuscript' }, undefined, community)).toEqual(nothingToSend);
        expect(publicNameLine({ title: 'Draft' }, '![[cover.png]]', community)).toEqual(nothingToSend);
        expect(publicNameLine({ title: 'Draft', publicLabel: 'The Label' }, 'The Title', { projectId: 'p-1', title: 'The Title' })).toEqual({ kind: 'same', projectId: 'p-1' });
    });
});

describe('Publish → the old Public label row', () => {
    it('offers a label while Publish has no Title, or a different one', () => {
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, undefined)).toBe('Shail + Trisan');
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Shail + Trisan')).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, 'Untitled Manuscript')).toBe('Shail + Trisan');
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, 'My Real Title')).toBe('Book 1');
        // A Title readers can't be shown.
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Shail + Trisan' }, '![[cover.png]]')).toBe('Shail + Trisan');
    });

    it('offers nothing while Community already shows the Title', () => {
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Old Label' }, 'My Real Title', 'My Real Title')).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Old Label' }, 'My Real Title', 'Old Label')).toBe('Old Label');
    });

    it('offers nothing for no label, or a label that is the Books name', () => {
        expect(legacyLabelToOffer({ title: 'Book 1' }, undefined)).toBeUndefined();
        expect(legacyLabelToOffer({ title: 'Book 1', publicLabel: 'Book 1' }, undefined)).toBeUndefined();
    });
});
