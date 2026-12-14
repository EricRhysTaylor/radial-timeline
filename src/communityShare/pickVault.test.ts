import { describe, expect, it, vi } from 'vitest';

// obsidian is the shared test mock (tests/mocks/obsidian.ts); each test routes requestUrl itself.
import * as obsidian from 'obsidian';
import { buildDefaultCommunityShareSettings } from './communityShareSettings';
import { connectWithCode, decideVault, orderedVaults, vaultBookSceneIds, vaultChoiceLabel, type VaultLook } from './pickVault';
import { communityBookKeys } from './bookKeys';
import { fetchCommunityShareContext, fetchTimelineShareStatus, syncCommunityProjects } from './communityShareClient';
import { answerSameBook, editPluginTitle, checkBookRecognition, declineBookMatch, openBookMatchFor, openBookMatches } from './bookRecognition';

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

        expect(await answerSameBook(plugin as never, match)).toBe('Book 1 Shail + Trisan');

        expect(bodyOf(request, 1)).toMatchObject({ action: 'same_book', key: 'new-key-1', project_id: ORIGINAL });
        expect((bodyOf(request, 1).books as unknown[]).length).toBe(2);
        expect((request.mock.calls[2]?.[0] as { url: string }).url).toContain('community-project-sync');
        expect(openBookMatches(plugin as never)).toEqual([]);
    });

    it('keeps the confirmed title through the next sync even when an older server echoes the stale card', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const book = Object.assign(plugin.settings.books[0], { publicLabel: 'Book 2' });
        const original = { ...match, title: 'Shail + Trisan' };
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: ORIGINAL, title: 'Book 2' } }))
            .mockResolvedValueOnce(answer(200, { ok: true, created: 0, updated: 2, projects: [] }));
        expect(await answerSameBook(plugin as never, original)).toBe(original.title);
        expect(bodyOf(request, 0)).toMatchObject({ expected_title: original.title });
        expect(book.title).toBe('Book 1 Shail + Trisan');
        expect(book.publicLabel).toBe(original.title);
        expect(bodyOf(request, 1).projects).toMatchObject([
            { book_key: match.key, title: original.title, rename_title: false },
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
        next.settings.communityShare.connection.connectionId = VAULT_B;
        expect(communityBookKeys(next as never).send(match.key)).toBe(match.key);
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
        const book = Object.assign(plugin.settings.books[0], { publicLabel: 'Book 2' });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce(answer(200, { ok: true, project: { id: VAULT_B, title: 'Wrong book' } }));
        await expect(answerSameBook(plugin as never, match)).rejects.toMatchObject({ code: 'book_changed' });
        expect(request).toHaveBeenCalledTimes(1);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect(book.publicLabel).toBe('Book 2');
    });

    it('fixes the existing source by key once, leaves the actual second book alone and does not repeat the edit', async () => {
        const { plugin } = harness({ connected: VAULT_A });
        const book = Object.assign(plugin.settings.books[0], { publicLabel: 'Book 2' });
        plugin.settings.books.reverse();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(answer(200, {
            ok: true, created: 0, updated: 1,
            projects: [{ book_key: match.key, title: 'Shail + Trisan', id: ORIGINAL, visibility: 'public' }],
        }));
        await editPluginTitle(plugin as never, match.key, 'Book 2', 'Shail + Trisan');
        expect(book).toMatchObject({ title: 'Book 1 Shail + Trisan', publicLabel: 'Shail + Trisan' });
        expect(bodyOf(request, 0).projects).toMatchObject([
            { book_key: 'key-3', rename_title: false },
            { book_key: 'key-2', title: 'Book 2 Saturn & Jupiter', rename_title: false },
            { book_key: match.key, title: 'Shail + Trisan', rename_title: true },
        ]);
        await syncCommunityProjects(plugin as never);
        expect((bodyOf(request, 1).projects as { rename_title: boolean }[]).every(project => !project.rename_title)).toBe(true);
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
