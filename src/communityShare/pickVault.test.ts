import { describe, expect, it, vi } from 'vitest';

// obsidian is the shared test mock (tests/mocks/obsidian.ts); each test routes requestUrl itself.
import * as obsidian from 'obsidian';
import { buildDefaultCommunityShareSettings } from './communityShareSettings';
import { connectWithCode, decideVault, orderedVaults, vaultBookSceneIds, vaultChoiceLabel, type VaultLook, type VaultPick } from './pickVault';
import { communityBookKeys } from './bookKeys';
import { requestTitleChange } from './bookTitle';
import { fetchCommunityShareContext, fetchTimelineShareStatus, syncCommunityProjects } from './communityShareClient';
import { answerSameBook, sendPublicTitle, checkBookRecognition, declineBookMatch, openBookMatchFor, openBookMatches } from './bookRecognition';
import { bookDetailsVault } from '../../tests/helpers/bookDetailsVault';
import { computerWithFolders, openFrom } from '../../tests/helpers/vaultFolders';

const VAULT_A = '77777777-7777-4777-8777-777777777777';
const VAULT_B = '88888888-8888-4888-8888-888888888888';
const ORIGINAL = 'aaaaaaaa-0000-4000-8000-000000000001';
const TOKEN = 'activation-token-from-website';

function harness(options: { connected?: string } = {}) {
    const secrets = new Map<string, string>();
    const local = new Map<string, unknown>();
    const communityShare = buildDefaultCommunityShareSettings();
    if (options.connected) {
        communityShare.enabled = true;
        communityShare.tier = 2; // Public title and join workflows.
        communityShare.connection = {
            status: 'connected', connectionId: options.connected, profileId: 'profile-1', projectId: null,
            secretId: 'rt.community-share.connection-secret'
        } as never;
        secrets.set('rt-community-share-connection-secret', 'rtcs_this-computer-secret');
    }
    const plugin = {
        manifest: { version: '8.7.0' },
        app: {
            secretStorage: {
                getSecret: (id: string) => secrets.get(id) ?? null,
                setSecret: (id: string, value: string) => { secrets.set(id, value); },
                deleteSecret: (id: string) => { secrets.delete(id); },
                listSecrets: () => Array.from(secrets.keys())
            },
            loadLocalStorage: (key: string) => local.get(key) ?? null,
            saveLocalStorage: (key: string, value: unknown) => { local.set(key, value); },
            workspace: { layoutReady: true },
            // Every note read into Obsidian's metadata cache.
            vault: { getFolderByPath: (path: string) => ({ path }), getMarkdownFiles: () => [] },
            metadataCache: { getFileCache: () => ({ frontmatter: {} }) }
        },
        settings: {
            activeBookId: 'new-key-1',
            books: [
                { id: 'new-key-1', title: 'Book 1 Shail + Trisan', sourceFolder: 'Book 1' },
                { id: 'key-2', title: 'Book 2 Saturn & Jupiter', sourceFolder: 'Book 2' },
                { id: 'key-3', title: 'Empty book', sourceFolder: '' }
            ],
            communityShare
        },
        getSceneDataService: () => ({
            getSceneDataWithBookMeta: async ({ sourcePath }: { sourcePath: string }) => ({
                bookMeta: null,
                items: sourcePath === 'Book 1'
                    ? [
                        { itemType: 'Scene', path: 'Book 1/1 Opening.md', title: 'Opening', sceneId: 'scn_0123abcd' },
                        { itemType: 'Scene', path: 'Book 1/2 Flyer.md', title: 'Flyer', sceneId: 'scn_4567ef01' },
                        { itemType: 'Scene', path: 'Book 1/3 Typed.md', title: 'Typed', sceneId: 'Chapter one' },
                        { itemType: 'Beat', path: 'Book 1/Beat.md', title: 'Beat', sceneId: 'scn_99999999' }
                    ]
                    : [{ itemType: 'Scene', path: 'Book 2/1.md', title: 'One', sceneId: 'scn_abcdef01' }]
            })
        }),
        saveSettings: vi.fn(async () => undefined)
    };
    return { plugin, secrets };
}

/** Give books a Title in Settings → Publish: a Book Details note in each folder named. */
function withBookDetails(plugin: ReturnType<typeof harness>['plugin'], titles: Record<string, string>): void {
    const details = bookDetailsVault(titles);
    plugin.app.vault = { ...plugin.app.vault, getMarkdownFiles: details.vault.getMarkdownFiles } as never;
    plugin.app.metadataCache = details.metadataCache as never;
}

const look = (overrides: Partial<VaultLook> = {}): VaultLook => ({
    vaults: [
        { connection_id: VAULT_A, books: [{ title: 'Book 1 Shail + Trisan' }, { title: 'Book 2 Saturn & Jupiter' }], book_count: 2, computers: 2, last_synced_at: '2026-11-23T10:00:00.000Z', matched_scenes: 3 },
        { connection_id: VAULT_B, books: [{ title: 'Pride and Prejudice' }], book_count: 1, computers: 1, last_synced_at: '2026-11-20T10:00:00.000Z', matched_scenes: 0 }
    ],
    suggested_connection_id: VAULT_A,
    code_vault_connection_id: null,
    ...overrides
});

const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body) } as never);
const confirmAnswer = (connectionId: string, addedComputer: boolean) => answer(201, {
    connection_id: connectionId, connection_secret: 'rtcs_new-computer-secret', secret_expires_at: null,
    profile_id: 'profile-1', project_id: null, profile_display: 'Eric', project_title: null, added_computer: addedComputer
});
const bodyOf = (request: ReturnType<typeof vi.spyOn>, call: number) =>
    JSON.parse((request.mock.calls[call]?.[0] as { body: string }).body) as Record<string, unknown>;

describe('Pick your vault: deciding', () => {
    it('joins the vault these settings name when Community lists it, asking nothing', () => {
        expect(decideVault(look(), VAULT_B)).toEqual({ kind: 'join', connectionId: VAULT_B });
    });
    it('asks when the settings name no listed vault', () => {
        expect(decideVault(look(), null)).toEqual({ kind: 'ask' });
        expect(decideVault(look(), '12121212-1212-4212-8212-121212121212')).toEqual({ kind: 'ask' });
    });
    it('connects a new vault for an account with none, and an add-computer code joins its own', () => {
        expect(decideVault(look({ vaults: [], suggested_connection_id: null }), null)).toEqual({ kind: 'new' });
        expect(decideVault(look({ code_vault_connection_id: VAULT_B }), null)).toEqual({ kind: 'join', connectionId: VAULT_B });
    });
    it('names a vault by its books, the suggested one first', () => {
        const [first, second] = orderedVaults(look({ suggested_connection_id: VAULT_B }));
        expect(first.connection_id).toBe(VAULT_B);
        expect(vaultChoiceLabel(first)).toBe('The vault with Pride and Prejudice');
        expect(vaultChoiceLabel(second)).toBe('The vault with Book 1 Shail + Trisan and 1 other book');
        expect(vaultChoiceLabel({ ...second, book_count: 4 })).toBe('The vault with Book 1 Shail + Trisan and 3 other books');
        expect(vaultChoiceLabel({ ...second, books: [], book_count: 0 })).toBe('A vault with no books yet');
    });
});

describe('Pick your vault: the requests', () => {
    it('sends each book\'s own scene IDs, skipping typed ids, beats and books without a folder', async () => {
        const { plugin } = harness();
        expect(await vaultBookSceneIds(plugin as never)).toEqual([
            { key: 'new-key-1', scene_ids: ['scn_0123abcd', 'scn_4567ef01'] },
            { key: 'key-2', scene_ids: ['scn_abcdef01'] }
        ]);
    });

    // Code fixes 2026-12-02 (CODEFIX-2026-12-02): the book check sent at most 10,000 scene IDs per vault, yet
    // marked every book checked, so a book past that point never got the question.
    it('the book check splits the vault into requests Community takes, so every book is checked', async () => {
        const { sceneIdBatches } = await import('./pickVault');
        const book = (key: string, count: number) => ({ key, scene_ids: Array.from({ length: count }, (_, i) => `scn_${key}${i}`) });
        const batches = sceneIdBatches([book('a', 6000), book('b', 6000), book('c', 12000), book('d', 10)]);
        expect(batches.map(batch => batch.map(b => [b.key, b.scene_ids.length]))).toEqual([
            [['a', 6000]], [['b', 6000]], [['c', 10000]], [['d', 10]],
        ]);
        expect(batches.every(batch => batch.reduce((sum, b) => sum + b.scene_ids.length, 0) <= 10000)).toBe(true);
        expect(sceneIdBatches(Array.from({ length: 450 }, (_, i) => book(`k${i}`, 1))).map(batch => batch.length)).toEqual([200, 200, 50]);
        const { plugin } = harness();
        expect((await vaultBookSceneIds(plugin as never, Infinity)).map(b => b.key)).toEqual(['new-key-1', 'key-2']);
        // Each request names every book, so Community never offers a card that another book of the vault carries.
        const { bookCheckRequests, bestMatchPerCard } = await import('./pickVault');
        const requests = bookCheckRequests([book('a', 6000), book('b', 6000)]);
        expect(requests.map(request => request.map(b => [b.key, b.scene_ids.length]))).toEqual([[['a', 6000], ['b', 0]], [['b', 6000], ['a', 0]]]);
        // Release review 2026-12-11: never more than Community's 200 books in one request.
        const many = bookCheckRequests(Array.from({ length: 450 }, (_, i) => book(`k${i}`, 1)));
        expect(many.map(request => request.length)).toEqual([200, 200, 200]);
        expect(many.map(request => request.filter(b => b.scene_ids.length > 0).length)).toEqual([200, 200, 50]);
        expect(new Set(many.flatMap(request => request.filter(b => b.scene_ids.length > 0).map(b => b.key))).size).toBe(450);
        // A card matched by books in two requests goes to the better match, as Community does within one.
        expect(bestMatchPerCard([{ key: 'a', project_id: 'p', matched: 3 }, { key: 'b', project_id: 'p', matched: 9 }, { key: 'a', project_id: 'q', matched: 1 }]))
            .toEqual([{ key: 'b', project_id: 'p', matched: 9 }, { key: 'a', project_id: 'q', matched: 1 }]);
    });

    it('a fresh vault looks without an installation hash, asks, and joins the vault picked', async () => {
        const { plugin, secrets } = harness();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, look()))
            .mockResolvedValueOnce(confirmAnswer(VAULT_A, true));
        const ask = vi.fn(async () => ({ kind: 'join' as const, connectionId: VAULT_A }));

        const result = await connectWithCode(plugin as never, TOKEN, ask);

        expect(ask).toHaveBeenCalledTimes(1);
        const lookBody = bodyOf(request, 0);
        expect(lookBody).toMatchObject({ action: 'look', supports_pick_vault: true, activation_token: TOKEN });
        expect(lookBody).not.toHaveProperty('plugin_installation_id_hash');
        expect(lookBody.scene_ids).toEqual(['scn_0123abcd', 'scn_4567ef01', 'scn_abcdef01']);
        const confirmBody = bodyOf(request, 1);
        expect(confirmBody).toMatchObject({ supports_pick_vault: true, join_connection_id: VAULT_A });
        expect(confirmBody).not.toHaveProperty('vault_connection_id');
        expect(confirmBody).not.toHaveProperty('action');
        expect(result?.added_computer).toBe(true);
        // The joined vault is now this vault's connection, so its settings name it.
        expect(plugin.settings.communityShare.connection.connectionId).toBe(VAULT_A);
        expect(plugin.settings.communityShare.connection.status).toBe('connected');
        expect(secrets.get('rt-community-share-connection-secret')).toBe('rtcs_new-computer-secret');
    });

    it('a vault whose settings name a listed vault joins it without asking, naming it', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, look()))
            .mockResolvedValueOnce(confirmAnswer(VAULT_A, true));
        const ask = vi.fn(async () => null);

        await connectWithCode(plugin as never, TOKEN, ask);

        expect(ask).not.toHaveBeenCalled();
        expect(bodyOf(request, 1)).toMatchObject({ join_connection_id: VAULT_A, vault_connection_id: VAULT_A });
    });

    it('A new vault connects as before; closing the window uses nothing', async () => {
        const { plugin } = harness();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, look()))
            .mockResolvedValueOnce(confirmAnswer(VAULT_B, false));
        await connectWithCode(plugin as never, TOKEN, async () => ({ kind: 'new' as const }));
        expect(bodyOf(request, 1)).not.toHaveProperty('join_connection_id');
        expect(bodyOf(request, 1)).not.toHaveProperty('supports_pick_vault');

        // Closing the window, on a vault that names no vault yet.
        const fresh = harness().plugin;
        vi.clearAllMocks();
        const closed = vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(answer(200, look()));
        expect(await connectWithCode(fresh as never, TOKEN, async () => null)).toBeNull();
        expect(closed).toHaveBeenCalledTimes(1);
    });

    it('A new vault copied from another vault\'s folder gets an ID of its own; any other vault keeps its ID', async () => {
        const COPIED = `rtv_${'a'.repeat(32)}`;
        const connect = async (pick: VaultPick, connection: string, joined: boolean, copyHere?: string) => {
            const { plugin, secrets } = harness();
            if (copyHere) secrets.set('rt-community-share-vault-id', copyHere);
            plugin.settings.communityShare.vaultId = COPIED;
            vi.spyOn(obsidian, 'requestUrl')
                .mockResolvedValueOnce(answer(200, look()))
                .mockResolvedValueOnce(confirmAnswer(connection, joined));
            await connectWithCode(plugin as never, TOKEN, async () => pick);
            return plugin.settings.communityShare.vaultId;
        };
        const own = await connect({ kind: 'new' }, VAULT_B, false);
        expect(own).toMatch(/^rtv_[A-Za-z0-9_-]{32}$/);
        expect(own).not.toBe(COPIED);
        expect(await connect({ kind: 'join', connectionId: VAULT_A }, VAULT_A, true)).toBe(COPIED);
        // The vault itself, connected again beside the vaults listed.
        expect(await connect({ kind: 'new' }, VAULT_B, false, COPIED)).toBe(COPIED);
        // A vault with an ID of its own that got another vault's settings.
        const ITS_OWN = `rtv_${'c'.repeat(32)}`;
        expect(await connect({ kind: 'new' }, VAULT_B, false, ITS_OWN)).toBe(ITS_OWN);
    });

    it('a vault connected without the question: a copied folder gets its own ID wherever it is opened, the vault itself keeps its ID', async () => {
        const ID = `rtv_${'a'.repeat(32)}`;
        const connect = async (folder: string | null, copyHere?: string) => {
            const { plugin, secrets } = harness();
            if (copyHere) secrets.set('rt-community-share-vault-id', copyHere);
            plugin.settings.communityShare.vaultId = ID;
            if (folder) openFrom(plugin, folder);
            vi.spyOn(obsidian, 'requestUrl')
                .mockResolvedValueOnce(answer(200, look({ vaults: [], suggested_connection_id: null })))
                .mockResolvedValueOnce(confirmAnswer(VAULT_B, false));
            const ask = vi.fn(async () => null);
            await connectWithCode(plugin as never, TOKEN, ask);
            expect(ask).not.toHaveBeenCalled();
            return plugin.settings.communityShare.vaultId;
        };
        const mac = computerWithFolders('/Books/First', '/Books/Copy');
        try {
            mac.remember(ID, '/Books/First');
            const copy = await connect('/Books/Copy');
            expect(copy).toMatch(/^rtv_[A-Za-z0-9_-]{32}$/);
            expect(copy).not.toBe(ID);
            expect(await connect('/Books/First', ID)).toBe(ID);
        } finally { mac.restore(); }
        // Taken to another computer, or to an iPad, where no list says whose the ID is.
        const otherMac = computerWithFolders('/Books/Copy');
        try { expect(await connect('/Books/Copy')).not.toBe(ID); } finally { otherMac.restore(); }
        const onIPad = await connect(null);
        expect(onIPad).toMatch(/^rtv_[A-Za-z0-9_-]{32}$/);
        expect(onIPad).not.toBe(ID);
        expect(await connect(null, ID)).toBe(ID);
    });

    it('A new vault waits while this computer\'s copy of the ID can\'t be read, and the code stays good', async () => {
        const { plugin, secrets } = harness();
        const OWN = `rtv_${'c'.repeat(32)}`;
        secrets.set('rt-community-share-vault-id', OWN);
        plugin.settings.communityShare.vaultId = `rtv_${'a'.repeat(32)}`;
        const storage = (plugin.app as unknown as { secretStorage: { getSecret: (id: string) => unknown } }).secretStorage;
        const read = storage.getSecret.bind(storage);
        let refuse = true;
        storage.getSecret = id => {
            if (refuse && id === 'rt-community-share-vault-id') throw new Error('locked');
            return read(id);
        };
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(answer(200, look()));
        const before = request.mock.calls.length;
        await expect(connectWithCode(plugin as never, TOKEN, async () => ({ kind: 'new' as const }))).rejects.toMatchObject({ code: 'secret_storage_unavailable' });
        expect(request.mock.calls.length - before).toBe(1);
        refuse = false;
        request.mockResolvedValueOnce(answer(200, look())).mockResolvedValueOnce(confirmAnswer(VAULT_B, false));
        await connectWithCode(plugin as never, TOKEN, async () => ({ kind: 'new' as const }));
        expect(plugin.settings.communityShare.vaultId).toBe(OWN);
    });

    it('a Community without look yet: the code connects as it always has', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(400, { error: { code: 'invalid_request', message: 'plugin_installation_id_hash is required and must be a 64-character sha256 hex string.' } }))
            .mockResolvedValueOnce(confirmAnswer(VAULT_A, false));
        const ask = vi.fn(async () => ({ kind: 'join' as const, connectionId: VAULT_B }));
        await connectWithCode(plugin as never, TOKEN, ask);
        expect(ask).not.toHaveBeenCalled();
        const body = bodyOf(request, 1);
        expect(body).not.toHaveProperty('join_connection_id');
        expect(body.vault_connection_id).toBe(VAULT_A);
        expect(typeof body.plugin_installation_id_hash).toBe('string');
    });

    it('any other invalid request is shown, and nothing is used', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(400, { error: { code: 'invalid_request', message: 'scene_ids must be an array of scene IDs.' } }));
        await expect(connectWithCode(plugin as never, TOKEN, async () => ({ kind: 'join' as const, connectionId: VAULT_A }))).rejects.toThrow('scene_ids must be an array');
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('a refused look stops before anything is used, in Community\'s words', async () => {
        const { plugin } = harness();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(400, { error: { code: 'activation_token_expired', message: 'This activation code has expired. Generate a new one.' } }));
        await expect(connectWithCode(plugin as never, TOKEN, async () => ({ kind: 'join' as const, connectionId: VAULT_A }))).rejects.toThrow('This activation code has expired');
        expect(request).toHaveBeenCalledTimes(1);
    });
});

describe('Is this book on Community?', () => {
    const match = { key: 'new-key-1', project_id: ORIGINAL, title: 'Book 1 Shail + Trisan', matched: 2, total: 2 };

    it('asks with every book\'s scene IDs and keeps the question until answered', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(answer(200, { matches: [match] }));

        const fresh = await checkBookRecognition(plugin as never);

        expect(fresh).toEqual([match]);
        expect(bodyOf(request, 0)).toMatchObject({
            action: 'match', connection_id: VAULT_A, current_secret: 'rtcs_this-computer-secret',
            books: [{ key: 'new-key-1', scene_ids: ['scn_0123abcd', 'scn_4567ef01'] }, { key: 'key-2', scene_ids: ['scn_abcdef01'] }]
        });
        expect(openBookMatchFor(plugin as never, 'new-key-1')).toEqual(match);
        expect(openBookMatchFor(plugin as never, 'key-2')).toBeUndefined();
    });

    it('No, a new book is not asked again on this computer', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(answer(200, { matches: [match] }));
        await checkBookRecognition(plugin as never);
        declineBookMatch(plugin as never, match);
        expect(openBookMatches(plugin as never)).toEqual([]);
        expect(await checkBookRecognition(plugin as never)).toEqual([]);
        expect(openBookMatches(plugin as never)).toEqual([]);
    });

    it('Yes, same book sends the pair with every book, then syncs the book list', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { matches: [match] }))
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: 'Book 1 Shail + Trisan' } }))
            .mockResolvedValueOnce(answer(200, { ok: true, created: 0, updated: 2, projects: [] }));
        await checkBookRecognition(plugin as never);

        expect(await answerSameBook(plugin as never, match)).toEqual({ title: 'Book 1 Shail + Trisan' });

        expect(bodyOf(request, 1)).toMatchObject({ action: 'same_book', key: 'new-key-1', project_id: ORIGINAL });
        expect((bodyOf(request, 1).books as unknown[]).length).toBe(2);
        expect((request.mock.calls[2]?.[0] as { url: string }).url).toContain('community-project-sync');
        expect(openBookMatches(plugin as never)).toEqual([]);
    });

    // Eric's Book 1 came to be named "Book 2" this way (2026-12-14): joining
    // the books wrote the original card's title into the vault's Public label.
    it('joining books leaves this vault\'s public name alone and renames nothing', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        withBookDetails(plugin, { 'Book 1': 'Shail + Trisan' });
        const book = plugin.settings.books[0];
        const original = { ...match, title: 'Book 2' };
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: 'Book 2' } }))
            .mockResolvedValueOnce(answer(200, { ok: true, created: 0, updated: 2, projects: [] }));
        expect(await answerSameBook(plugin as never, original)).toEqual({ title: original.title });
        expect(bodyOf(request, 0)).toMatchObject({ expected_title: original.title });
        expect(book).toEqual({ id: 'new-key-1', title: 'Book 1 Shail + Trisan', sourceFolder: 'Book 1' });
        expect(bodyOf(request, 1).projects).toMatchObject([
            { book_key: match.key, title: 'Shail + Trisan', rename_title: false },
            { book_key: 'key-2', title: 'Book 2 Saturn & Jupiter', rename_title: false },
            { book_key: 'key-3' },
        ]);
    });

    it('keeps both computers on one project after a join and a plugin restart', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const key = 'original-computer-key';
        const reply = { ok: true, updated: 1, created: 0, projects: [{ id: ORIGINAL, title: match.title, book_key: key }] };
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: key } }))
            .mockResolvedValueOnce(answer(200, reply))
            .mockResolvedValueOnce(answer(200, reply))
            .mockResolvedValueOnce(answer(200, { matches: [] }))
            .mockResolvedValueOnce(answer(200, { ok: true, shared: false, project_id: ORIGINAL }))
            .mockResolvedValueOnce(answer(200, { ok: true, projects: [{ id: ORIGINAL, plugin_book_key: key }] }));
        await answerSameBook(plugin as never, match);
        expect(bodyOf(request, 0)).toMatchObject({ key: match.key, retain_book_key: true });
        expect((bodyOf(request, 1).projects as unknown[])[0]).toMatchObject({ book_key: key });
        const next = harness({ connected: VAULT_A }).plugin;
        next.settings = JSON.parse(JSON.stringify(plugin.settings));
        expect(next.settings.books[0].id).toBe(match.key);
        const response = await syncCommunityProjects(next as never);
        expect((bodyOf(request, 2).projects as unknown[])[0]).toMatchObject({ book_key: key });
        expect(response.projects[0].book_key).toBe(match.key);
        expect(await checkBookRecognition(next as never)).toEqual([]);
        expect((bodyOf(request, 3).books as unknown[])[0]).toMatchObject({ key });
        await fetchTimelineShareStatus(next as never, match.key);
        expect(bodyOf(request, 4).plugin_book_key).toBe(key);
        const context = await fetchCommunityShareContext(next as never);
        expect(context.projects[0].plugin_book_key).toBe(match.key);
        // Disconnect and a new code on the same account: Community keys books by
        // profile, so the link holds (review 2026-12-15, finding 2).
        next.settings.communityShare.connection.connectionId = VAULT_B;
        expect(communityBookKeys(next as never).send(match.key)).toBe(key);
        // Another Community account, or the test server instead of live: never.
        next.settings.communityShare.connection.profileId = 'profile-2';
        expect(communityBookKeys(next as never).send(match.key)).toBe(match.key);
    });

    it('saves the original key before anything else can stop the join (review 2026-12-15, finding 1)', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const key = 'original-computer-key';
        const book = plugin.settings.books[0] as { title: string };
        vi.clearAllMocks();
        // The author renames the book while Community joins the books.
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockImplementationOnce((async () => {
                book.title = 'Edited meanwhile';
                requestTitleChange(plugin as never, book as never);
                return answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: key } });
            }) as never)
            .mockResolvedValueOnce(answer(200, { ok: true, created: 0, updated: 1, projects: [] }));
        expect(await answerSameBook(plugin as never, match)).toEqual({ title: match.title });
        expect(communityBookKeys(plugin as never).send(match.key)).toBe(key);
        expect(openBookMatches(plugin as never)).toEqual([]);
        // The newer edit stays, and goes to the original book as a rename.
        expect(book.title).toBe('Edited meanwhile');
        expect((bodyOf(request, 1).projects as unknown[])[0]).toMatchObject({ book_key: key, title: 'Edited meanwhile', rename_title: true });
    });

    it('saves the original key when the vault is disconnected while Community joins the books', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const key = 'original-computer-key';
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockImplementationOnce((async () => {
                plugin.settings.communityShare.connection.status = 'disconnected';
                return answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: key } });
            }) as never);
        // The join is reported, then why nothing more was sent (review 2026-12-15, nit).
        const result = await answerSameBook(plugin as never, match);
        expect(result.title).toBe(match.title);
        expect(result.syncError).toMatchObject({ code: 'connection_required' });
        expect(request).toHaveBeenCalledTimes(1);
        expect(plugin.saveSettings).toHaveBeenCalled();
        expect(plugin.settings.communityShare.recognizedBookKeys).toEqual([{ profileId: 'profile-1', bookId: match.key, key }]);
    });

    it('sends no book list when the vault is connected elsewhere while the closing one waits its turn', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const posts: string[] = [];
        let release: () => void = () => undefined;
        const gate = new Promise<void>(resolve => { release = resolve; });
        vi.spyOn(obsidian, 'requestUrl').mockReset().mockImplementation((async ({ url }: { url: string }) => {
            posts.push(url.split('/').at(-1)!);
            if (url.endsWith('community-book-recognize')) return answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: 'original-computer-key' } });
            await gate;
            return answer(200, { ok: true, created: 0, updated: 1, projects: [] });
        }) as never);
        const earlier = syncCommunityProjects(plugin as never);
        await vi.waitFor(() => expect(posts).toHaveLength(1));
        const joined = answerSameBook(plugin as never, match);
        await vi.waitFor(() => expect(posts).toHaveLength(2));
        await new Promise(resolve => setTimeout(resolve, 0));
        plugin.settings.communityShare.connection = { ...plugin.settings.communityShare.connection, connectionId: VAULT_B, profileId: 'profile-2' };
        release();
        await earlier;
        expect(await joined).toMatchObject({ title: match.title, syncError: { code: 'connection_changed' } });
        expect(posts).toEqual(['community-project-sync', 'community-book-recognize']);
    });

    it('a book deleted while Community joins it still reports the join', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockImplementationOnce((async () => {
                plugin.settings.books = plugin.settings.books.filter((book: { id: string }) => book.id !== match.key);
                return answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: 'original-computer-key' } });
            }) as never);
        const result = await answerSameBook(plugin as never, match);
        expect(result.title).toBe(match.title);
        expect(result.syncError).toMatchObject({ code: 'book_changed' });
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('a failed closing sync still reports the join (review 2026-12-15, finding 3)', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const key = 'original-computer-key';
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: key } }))
            .mockResolvedValueOnce(answer(500, { error: { code: 'server_error', message: 'Could not sync projects. Try again.' } }));
        const result = await answerSameBook(plugin as never, match);
        expect(result.title).toBe(match.title);
        expect(result.syncError).toBeDefined();
        expect(communityBookKeys(plugin as never).send(match.key)).toBe(key);
        expect(openBookMatches(plugin as never)).toEqual([]);
    });

    it('a returned key this computer cannot use is reported as that, not as a failed join', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        plugin.app.saveLocalStorage('rt.community-share.open-book-matches', [match]);
        expect(openBookMatches(plugin as never)).toHaveLength(1);
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: ' padded ' } }))
            .mockResolvedValue(answer(200, { matches: [match] }));
        await expect(answerSameBook(plugin as never, match)).rejects.toMatchObject({ code: 'book_key_refused' });
        expect(plugin.settings.communityShare.recognizedBookKeys).toBeUndefined();
        // Community already retired the fresh key, so the question closes rather than loop,
        // and stays closed when Community offers the same pair again (third review 2026-12-15).
        expect(openBookMatches(plugin as never)).toEqual([]);
        expect(await checkBookRecognition(plugin as never)).toEqual([]);
        expect(openBookMatches(plugin as never)).toEqual([]);
    });

    it('confirms a Community title longer than the 140 characters the plugin sends', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const long = { ...match, title: 'A'.repeat(160) };
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: long.title, plugin_book_key: 'original-computer-key' } }))
            .mockResolvedValueOnce(answer(200, { ok: true, created: 0, updated: 1, projects: [] }));
        expect(await answerSameBook(plugin as never, long)).toEqual({ title: long.title });
        expect(bodyOf(request, 0)).toMatchObject({ expected_title: long.title });
        // The vault keeps its own name: the join renames nothing here.
        const own = plugin.settings.books.find(book => book.id === match.key)!.title;
        expect((bodyOf(request, 1).projects as unknown[])[0]).toMatchObject({ title: own, rename_title: false });
    });

    it('a bad saved link stops only its own book, never the vault', () => {
        const { plugin } = harness({ connected: VAULT_A });
        plugin.settings.communityShare.recognizedBookKeys = [
            { profileId: 'profile-1', bookId: 'new-key-1', key: 'original-1' },
            // Would send Book 2 under Book 1's own ID.
            { profileId: 'profile-1', bookId: 'key-2', key: 'new-key-1' },
            // Two links for one book: neither is used.
            { profileId: 'profile-1', bookId: 'key-3', key: 'shared' },
            { profileId: 'profile-1', bookId: 'key-3', key: 'shared-2' },
        ];
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const keys = communityBookKeys(plugin as never);
        expect(keys.send('new-key-1')).toBe('original-1');
        expect(keys.send('key-2')).toBe('key-2');
        expect(keys.send('key-3')).toBe('key-3');
        expect(keys.local('original-1')).toBe('new-key-1');
        // Every request reads the links; each bad one is reported once.
        const warned = warn.mock.calls.length;
        expect(warned).toBe(3);
        communityBookKeys(plugin as never);
        expect(warn).toHaveBeenCalledTimes(warned);
        warn.mockRestore();
    });

    it('stops if a match would send two local books under one key', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: match.title, plugin_book_key: 'key-2' } }));
        await expect(answerSameBook(plugin as never, match)).rejects.toThrow();
        expect(request).toHaveBeenCalledTimes(1);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('refuses an unexpected project without touching either title or syncing', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const book = plugin.settings.books[0];
        const title = book.title;
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: VAULT_B, title: 'Wrong book' } }));
        await expect(answerSameBook(plugin as never, match)).rejects.toMatchObject({ code: 'book_changed' });
        expect(request).toHaveBeenCalledTimes(1);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect(book.title).toBe(title);
    });

    it('sends this vault\'s name for one book by key, leaves the second book alone and does not repeat it', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        withBookDetails(plugin, { 'Book 1': 'Shail + Trisan' });
        plugin.settings.books.reverse();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(answer(200, {
            ok: true, created: 0, updated: 1,
            projects: [{ book_key: match.key, title: 'Shail + Trisan', id: ORIGINAL, visibility: 'public' }],
        }));
        await sendPublicTitle(plugin as never, match.key, 'Shail + Trisan');
        expect(bodyOf(request, 0).projects).toMatchObject([
            { book_key: 'key-3', rename_title: false },
            { book_key: 'key-2', title: 'Book 2 Saturn & Jupiter', rename_title: false },
            { book_key: match.key, title: 'Shail + Trisan', rename_title: true },
        ]);
        await syncCommunityProjects(plugin as never);
        expect((bodyOf(request, 1).projects as { rename_title: boolean }[]).every(project => !project.rename_title)).toBe(true);
    });

    it('Send refuses a name changed since the button was drawn, and sends nothing', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        withBookDetails(plugin, { 'Book 1': 'Shail + Trisan' });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl');
        await expect(sendPublicTitle(plugin as never, match.key, 'An older name'))
            .rejects.toMatchObject({ code: 'book_changed' });
        expect(request).not.toHaveBeenCalled();
    });

    it('Send on a book disconnected on Community says so, and the name is not sent again', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        withBookDetails(plugin, { 'Book 1': 'Shail + Trisan' });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(answer(200, {
            ok: true, created: 0, updated: 1, projects: [],
            disconnected: [{ book_key: match.key, at: '2026-12-10T10:00:00.000Z' }],
        }));
        await expect(sendPublicTitle(plugin as never, match.key, 'Shail + Trisan'))
            .rejects.toMatchObject({ code: 'book_disconnected' });
        expect((bodyOf(request, 0).projects as unknown[])[0]).toMatchObject({ book_key: match.key, rename_title: true });
        await syncCommunityProjects(plugin as never);
        expect((bodyOf(request, 1).projects as { rename_title: boolean }[]).every(project => !project.rename_title)).toBe(true);
    });

    it('a rename request left behind by a later title change is not sent when the title comes back', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const book = plugin.settings.books[0] as { title: string };
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(answer(200, { ok: true, created: 0, updated: 1, projects: [] }));
        book.title = 'Asked for';
        requestTitleChange(plugin as never, book as never);
        // Another title arrives without a request (a settings file from another computer).
        book.title = 'Something else';
        await syncCommunityProjects(plugin as never);
        book.title = 'Asked for';
        await syncCommunityProjects(plugin as never);
        expect((bodyOf(request, 0).projects as unknown[])[0]).toMatchObject({ title: 'Something else', rename_title: false });
        expect((bodyOf(request, 1).projects as unknown[])[0]).toMatchObject({ title: 'Asked for', rename_title: false });
    });

    it('sends nothing when the vault is disconnected while its books are read', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(answer(200, { matches: [match] }));
        const read = plugin.getSceneDataService().getSceneDataWithBookMeta;
        plugin.getSceneDataService = () => ({
            getSceneDataWithBookMeta: async (args: { sourcePath: string }) => {
                plugin.settings.communityShare.connection = { ...plugin.settings.communityShare.connection, status: 'disconnected' } as never;
                return read(args);
            }
        });

        await expect(checkBookRecognition(plugin as never)).rejects.toMatchObject({ code: 'connection_required' });
        plugin.settings.communityShare.connection = { ...plugin.settings.communityShare.connection, status: 'connected' } as never;
        await expect(answerSameBook(plugin as never, match)).rejects.toMatchObject({ code: 'connection_required' });
        expect(request).not.toHaveBeenCalled();
    });
});
