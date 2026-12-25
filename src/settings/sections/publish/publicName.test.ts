/**
 * One home for a book's public name (Decision 2026-12-14): the Title in
 * Settings → Publish, else the Books name. While an old Public label differs
 * from the Title, the author hasn't chosen: the name Community shows stays
 * (Eric, 2026-12-24) until a click on Use as Title or Send.
 */

import { describe, expect, it, vi } from 'vitest';
import { Setting } from 'obsidian';
import { bookDetailsVault } from '../../../../tests/helpers/bookDetailsVault';
import { bookIfUnchanged, pluginBookTitle, hasTitleChange, nameToSend, requestBooksRename, requestTitleChange } from '../../../communityShare/bookTitle';
import { labelUnsettled, ownPublicName, shownName } from '../../../communityShare/publicLabel';
import { bookPublishTitle } from '../../../publishing/activeBookNotes';
import { labelStillReplaces, legacyLabelToOffer, mayReplaceTitle, nameSendState, publicNameLine, publishTitleSaved, renderLegacyLabelRow } from './publicName';
import { confirmWithErtModal } from '../../../modals/ErtConfirmModal';
import { replaceBookTitle } from '../../../utils/bookMetaEditing';
import { communityBookFor, CommunityShareError, scheduleCommunityProjectSync } from '../../../communityShare/communityShareClient';
import { sendPublicTitle } from '../../../communityShare/bookRecognition';
import { mergeSettings } from '../../settingsMerge';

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

    it('a labelled book\'s name goes as the words its link shows, and is held with any other link in it', () => {
        expect(shownName('[[Private Drafts/nb|The Long Night]]')).toBe('The Long Night');
        expect(shownName('[Night](https://example.com/private)')).toBe('Night');
        expect(labelUnsettled({ title: 'Draft', publicLabel: '[[Aliases/Night]]' }, 'Night')).toBe(false);
        for (const link of ['[Public](https://example.com/private(a(b)c))', '[Public](https://example.com/a\\)private)', '[Public](a "b) private")', '[[Private Drafts/Night', '![[cover.png]]', 'https://example.com/private']) {
            expect(shownName(link)).toBeUndefined();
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

    it.each([['a book Community lists', { projectId: 'p-1', title: 'Old Name' }], ['one it doesn\'t', undefined]])('Use as Title sends the name of %s once the note is read again, and leaves the label to the answer', async (_what, card) => {
        const { plugin, reread } = setup(undefined);
        vi.mocked(communityBookFor).mockReturnValue(card);
        const book = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' };
        const used = { bookId: 'b1', label: 'The Long Night', title: 'The Long Night', path: NOTE };
        const saved = publishTitleSaved(plugin as never, book as never, { path: NOTE } as never, 'The Long Night', used);
        expect(sendPublicTitle).not.toHaveBeenCalled();
        reread('The Long Night');
        await saved;
        expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b1', 'The Long Night', used);
        expect(book.publicLabel).toBe('The Long Night');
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

});

describe('a labelled book whose folder goes back because another computer gave it to another book', () => {
    const labelled = { id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Third' };
    const other = { id: 'b2', title: 'Draft 4', sourceFolder: 'Book 2' };
    const notes = { 'Book 1': 'First Title', Third: 'Third Title' };
    const NOTE = 'Third/000 Book Details.md';

    it.each([
        ['its folder in the arriving file', [{ ...labelled, sourceFolder: 'Book 1' }], 'Book 1', undefined],
        // With no folder it has no Title: its label, never its Books name, is what a new card gets.
        ['no folder, as that file lacks the book', [], '', 'The Long Night'],
    ])('%s: it keeps its label and its name on Community, and an earlier click no longer counts', async (_where, before, folder, newCard) => {
        const theirs = { books: [...before, { ...other, sourceFolder: 'Third' }] };
        const was = { books: [...before, other] };
        const { books } = mergeSettings({ here: was, there: was, thereToo: was }, { books: [labelled, other] }, theirs) as { books: typeof labelled[] };
        const book = books.find(({ id }) => id === 'b1')!;
        expect(books.map(({ id, sourceFolder }) => [id, sourceFolder]).sort()).toEqual([['b1', folder], ['b2', 'Third']]);
        expect(book.publicLabel).toBe('The Long Night');

        const local = new Map<string, unknown>();
        const plugin = {
            app: { ...bookDetailsVault(notes), loadLocalStorage: (key: string) => local.get(key) ?? null, saveLocalStorage: (key: string, value: unknown) => { local.set(key, value); } },
            settings: { books, communityShare: { connection: { connectionId: 'c-1', profileId: 'p' } } },
        };
        vi.mocked(communityBookFor).mockReturnValue(undefined);
        expect(nameToSend(plugin as never, book)).toBe(newCard);
        vi.mocked(communityBookFor).mockReturnValue({ projectId: 'p-1', title: 'Named On Community' });
        expect(nameToSend(plugin as never, book)).toBe('Named On Community');
        expect(nameToSend(plugin as never, books.find(({ id }) => id === 'b2')!)).toBe('Third Title');
        // What the author clicked or asked for was the Title in the folder that is the other book's now.
        requestTitleChange(plugin as never, book, 'Third Title');
        expect(hasTitleChange(plugin as never, book)).toBe(false);
        const seen = { bookId: 'b1', label: 'The Long Night', title: 'Third Title', path: NOTE, written: 'Third Title' };
        expect(await bookIfUnchanged(plugin as never, seen)).toBeUndefined();
        expect(labelStillReplaces(plugin as never, seen, { Class: 'BookMeta', Book: { title: 'Third Title' } }, NOTE)).toBe(false);
        vi.mocked(communityBookFor).mockReset();
    });
});

describe('an old label gone on one computer, while the other changed something else about the book', () => {
    const before = { books: [{ id: 'b1', title: 'Draft 3', publicLabel: 'The Long Night', sourceFolder: 'Book 1' }] };
    const settled = { books: [{ id: 'b1', title: 'Draft 3', sourceFolder: 'Book 1' }] };
    const other = { books: [{ ...before.books[0], publicDescription: 'A night at sea.' }] };

    it.each([['the computer that sent the Title', settled, other], ['the other computer', other, settled]])('stays gone on %s, which keeps both changes', (_where, ours, theirs) => {
        const { books: [book] } = mergeSettings({ here: before, there: before, thereToo: before }, ours, theirs) as { books: [{ title: string; publicDescription?: string }] };
        expect(book).toEqual({ id: 'b1', title: 'Draft 3', sourceFolder: 'Book 1', publicDescription: 'A night at sea.' });
        expect(nameToSend({ app: bookDetailsVault({ 'Book 1': 'My Real Title' }), settings: {} } as never, book)).toBe('My Real Title');
    });
});

describe('a Title an old Public label is kept in front of', () => {
    const NOTE_PATH = 'Book 1/000 Book Details.md';
    /** What the row showed when it was drawn. */
    const SEEN = { bookId: 'b1', label: 'The Long Night', title: 'My Real Title', path: NOTE_PATH, written: 'My Real Title' };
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

    describe('its row', () => {
        /** The row's buttons, by name. */
        const row = (title: string | undefined, { connected = true, card = undefined as string | undefined, label = 'The Long Night', written = title as unknown, connectionId = 'c-1', path = NOTE_PATH } = {}) => {
            const { book, plugin } = setup();
            book.publicLabel = label;
            Object.assign(plugin.app, bookDetailsVault({ 'Book 1': written as string }));
            Object.assign(plugin.settings, { communityShare: { enabled: true, tier: 1, connection: { status: connected ? 'connected' : 'disconnected', connectionId, secretId: 's-1' } } });
            vi.mocked(communityBookFor).mockReturnValue(card === undefined ? undefined : { projectId: 'p-1', title: card });
            const buttons = new Map<string, () => Promise<void>>();
            const add = vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function (this: Setting, build: (button: never) => void) {
                let name = '';
                const button = { setButtonText: (text: string) => { name = text; return button; }, setCta: () => button, setDisabled: () => button, onClick: (run: () => Promise<void>) => { buttons.set(name, run); return button; } };
                build(button as never);
                return this;
            } as never);
            const use = vi.fn(async () => undefined);
            renderLegacyLabelRow({} as never, plugin as never, book as never, { title, path }, use, () => undefined);
            add.mockRestore();
            return { buttons, use, plugin };
        };

        it.each([undefined, 'The Long Night'])('has Send and Use as Title, whether or not Community lists the book (%s)', async card => {
            const { buttons, plugin } = row('My Real Title', { card });
            expect([...buttons.keys()]).toEqual(['Send “My Real Title”', 'Use as Title']);
            await buttons.get('Send “My Real Title”')!();
            expect(sendPublicTitle).toHaveBeenCalledWith(plugin, 'b1', 'My Real Title', expect.objectContaining(SEEN));
        });

        it('Send goes as a new book only on the click after the author was told the book is disconnected', async () => {
            const { buttons } = row('My Real Title');
            const send = buttons.get('Send “My Real Title”')!;
            const asNew = () => (vi.mocked(sendPublicTitle).mock.calls.at(-1)![3] as { asNewBook?: true }).asNewBook;
            vi.mocked(sendPublicTitle).mockRejectedValueOnce(new Error('offline'));
            await send();
            expect(asNew()).toBeUndefined();
            vi.mocked(sendPublicTitle).mockRejectedValueOnce(new CommunityShareError('book_disconnected', 'Disconnected.'));
            await send();
            expect(asNew()).toBeUndefined();
            await send();
            expect(asNew()).toBe(true);
            await send();
            expect(asNew()).toBeUndefined();
        });

        it.each([
            ['connection', { connectionId: 'c-2' }],
            ['label', { label: 'Another Label' }],
            ['Title', { title: 'Another Title' }],
            ['note', { path: 'Book 1/Details.md' }],
        ])('Send tells the author again, before it makes a new book, when the %s is another one since', async (_what, { title = 'My Real Title', ...since }: { title?: string; connectionId?: string; label?: string; path?: string }) => {
            const asNew = () => (vi.mocked(sendPublicTitle).mock.calls.at(-1)![3] as { asNewBook?: true }).asNewBook;
            const disconnected = () => vi.mocked(sendPublicTitle).mockRejectedValueOnce(new CommunityShareError('book_disconnected', 'Disconnected.'));
            const first = row('My Real Title').buttons.get('Send “My Real Title”')!;
            disconnected();
            await first();
            expect(nameSendState('b1')).toMatchObject({ kind: 'failed', reason: 'Disconnected.' });
            const send = row(title, since).buttons.get(`Send “${title}”`)!;
            disconnected();
            await send();
            expect(asNew()).toBeUndefined();
            // Told about this one now, so the next click is the author's yes.
            await send();
            expect(asNew()).toBe(true);
        });

        it('is not shown in a vault that is not connected', () => {
            expect(row('My Real Title', { connected: false }).buttons.size).toBe(0);
            expect(row(undefined, { connected: false }).buttons.size).toBe(0);
        });

        it.each(['[[Private/nb|The Night]]', '[Night](https://example.com/private)', 'https://example.com/private'])('has no Send for a Title with a link in it: %s', title => {
            expect([...row(title).buttons.keys()]).toEqual(['Use as Title']);
            expect(row(title, { label: 'Untitled Manuscript' }).buttons.size).toBe(0);
        });

        it.each([[true, 'true'], [false, 'false'], [0, '0'], [1984, '1984'], [['A', 'B'], '["A","B"]']])('Use as Title asks about a Title that holds %j', async (written, shown) => {
            const ask = vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(false);
            const title = typeof written === 'number' ? String(written) : undefined;
            const { buttons, use, plugin } = row(title, { written });
            await buttons.get('Use as Title')!();
            expect(ask.mock.calls[0][1].message).toContain(`The Title “${shown}” in`);
            expect(use).not.toHaveBeenCalled();
            // A yes to one value is no yes to another.
            ask.mockResolvedValue(true);
            await buttons.get('Use as Title')!();
            const [[seen]] = use.mock.calls as unknown as [[typeof SEEN]];
            expect(labelStillReplaces(plugin as never, seen, { Class: 'BookMeta', Book: { title: written } }, NOTE_PATH)).toBe(true);
            expect(labelStillReplaces(plugin as never, seen, { Class: 'BookMeta', Book: { title: ['Other'] } }, NOTE_PATH)).toBe(false);
        });

        it('Use as Title asks about the Title that is in the note when it is clicked, and may replace that one', async () => {
            const ask = vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(true);
            // The author changed the Title in Publish: the row has the new one, Obsidian hasn't read the note again.
            const { buttons, use, plugin } = row('A Newer Title', { written: 'My Real Title' });
            const file = (title: string) => { plugin.app.vault.read = async () => `---\nClass: BookMeta\nBook: ${JSON.stringify({ title })}\n---\n`; };
            const click = async () => {
                await buttons.get('Use as Title')!();
                return (use.mock.calls as unknown as [typeof SEEN][]).at(-1)![0];
            };
            for (const title of ['A Newer Title', 'From Another Computer']) {
                file(title);
                const seen = await click();
                expect(ask.mock.calls.at(-1)![1].message).toContain(`The Title “${title}” in`);
                expect(seen).toMatchObject({ label: 'The Long Night', title, folder: 'Book 1', connectionId: 'c-1' });
                expect(labelStillReplaces(plugin as never, seen, { Class: 'BookMeta', Book: { title } }, NOTE_PATH)).toBe(true);
                expect(labelStillReplaces(plugin as never, seen, { Class: 'BookMeta', Book: { title: 'My Real Title' } }, NOTE_PATH)).toBe(false);
            }
            // The note has the label already: nothing is replaced, so nothing is asked.
            ask.mockClear();
            file('The Long Night');
            expect(await click()).toMatchObject({ title: 'The Long Night' });
            expect(ask).not.toHaveBeenCalled();
        });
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
        const noNote = { ...SEEN, title: undefined, path: undefined, written: undefined };
        const may = (fm: Record<string, unknown>, path = NOTE_PATH, seen: typeof SEEN | typeof noNote = noNote) => labelStillReplaces(plugin as never, seen, fm, path);
        expect(may({ Class: 'BookMeta', Book: { title: 'Untitled Manuscript' } })).toBe(true);
        // Written into the new note before the label could be.
        for (const title of ['![[cover.png]]', 'My Own', undefined]) expect(may({ Class: 'BookMeta', Book: { title } })).toBe(false);
        // A note of the author's that has the file name, but is something else.
        expect(may({ Class: 'Scene' })).toBe(false);
        expect(may({})).toBe(false);
        expect(may({ Class: 'BookMeta', Book: {} }, 'Book 2/000 BookMeta.md')).toBe(false);
        expect(may({ Class: 'Scene', Book: { title: 'My Real Title' } }, NOTE_PATH, SEEN)).toBe(false);
    });

    it('Use as Title changes nothing when Sync has brought a second Book Details note that the book is read from now', () => {
        const { plugin } = setup();
        const may = (seen: Partial<typeof SEEN>, title: string) => labelStillReplaces(plugin as never, { ...SEEN, ...seen } as never, { Class: 'BookMeta', Book: { title } }, NOTE_PATH);
        const noNote = { title: undefined, path: undefined, written: undefined };
        const ownNote = plugin.app.vault.getMarkdownFiles();
        // A note this click made, which Obsidian hasn't read yet.
        plugin.app.vault.getMarkdownFiles = () => [];
        expect(may(noNote, 'Untitled Manuscript')).toBe(true);
        plugin.app.vault.getMarkdownFiles = () => [...ownNote, { ...ownNote[0], path: 'Book 1/000 Arrived.md' }];
        expect(may({}, 'My Real Title')).toBe(false);
        expect(may(noNote, 'Untitled Manuscript')).toBe(false);
    });

    it('is replaced by the label only after a question that names both', async () => {
        const { plugin } = setup();
        const ask = vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(false);
        expect(await mayReplaceTitle(plugin as never, SEEN)).toBe(false);
        expect(ask.mock.calls[0][1]).toEqual({
            title: 'Replace the Title?',
            message: 'The Title “My Real Title” in your Book Details note becomes “The Long Night”. Your title page and exports use it too. The old Title isn’t kept.',
            confirmText: 'Replace',
            cancelText: 'Cancel',
        });
        ask.mockResolvedValue(true);
        expect(await mayReplaceTitle(plugin as never, SEEN)).toBe(true);
    });

    it.each(['Untitled Manuscript II', '![[cover.png]]', '[Public](https://example.com/private(a(b)c))'])('is asked about even when readers never see it: %s', async title => {
        const { plugin } = setup();
        const ask = vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(false);
        expect(await mayReplaceTitle(plugin as never, { ...SEEN, written: title })).toBe(false);
        expect(ask).toHaveBeenCalledTimes(1);
    });

    it('needs no question when there is no Title, or exactly the starter one', async () => {
        const { plugin } = setup();
        const ask = vi.mocked(confirmWithErtModal).mockReset();
        expect(await mayReplaceTitle(plugin as never, { ...SEEN, written: undefined })).toBe(true);
        expect(await mayReplaceTitle(plugin as never, { ...SEEN, written: 'Untitled Manuscript' })).toBe(true);
        expect(ask).not.toHaveBeenCalled();
    });
});

describe('an old Public label that is no name, such as "Untitled Manuscript"', () => {
    const book = { id: 'b1', title: 'Draft 3', publicLabel: 'Untitled Manuscript', sourceFolder: 'Book 1' };
    const plugin = { app: bookDetailsVault({ 'Book 1': 'My Real Title' }), settings: {} };

    it('lets neither the Title nor the Books name out until the author chooses', () => {
        vi.mocked(communityBookFor).mockReset().mockReturnValue(undefined);
        expect(nameToSend(plugin as never, book)).toBeUndefined();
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

    it('offers no name to send while an old label is not settled', () => {
        const community = { projectId: 'p-1', title: 'On Community' };
        const nothingToSend = { kind: 'differs', projectId: 'p-1', communityTitle: 'On Community' };
        expect(publicNameLine({ title: 'Draft', publicLabel: 'The Label' }, 'The Title', community)).toEqual(nothingToSend);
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
