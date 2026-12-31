/**
 * The report Community saves under a book is about that book, whichever book
 * is active in the vault. Scenes and the week's counts come from the real
 * readers, which on their own read the active book's folder.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { SceneDataService } from '../services/SceneDataService';
import { WritingSessionService } from '../services/WritingSessionService';
import { formatLocalDateKey } from '../utils/date';
import type { CommunityShareSettings } from '../types/settings';
import { buildCommunityDailyEntries, buildCommunitySharePreview } from './communitySharePreview';
import { buildCommunityShareModeUpdate, buildDefaultCommunityShareSettings } from './communityShareSettings';
import { beginCommunitySharing, publishCommunityShareReport, revokeCommunityShareReport, syncCommunityProjects, syncCommunityShareIfDue } from './communityShareClient';

const today = formatLocalDateKey();
const scene = (stage: string, done = false) => ({ Class: 'Scene', Act: 1, When: '2026-01-01', 'Publish Stage': stage, Status: done ? 'Complete' : 'Working', ...(done ? { Due: today } : {}) });

/** The Moth Atlas: three scenes, one finished this week. The Paper Orchard: two, both at Press and finished. */
const NOTES: Record<string, Record<string, unknown>> = {
    'Books/Moth/1 Dusk.md': scene('Zero'),
    'Books/Moth/2 Lamp.md': scene('Zero'),
    'Books/Moth/3 Wing.md': scene('Author', true),
    'Books/Orchard/1 Bark.md': scene('Press', true),
    'Books/Orchard/2 Ink.md': scene('Press', true),
};
const MOTH = { id: 'moth', title: 'Moth working name', sourceFolder: 'Books/Moth' };
const ORCHARD = { id: 'orchard', title: 'Orchard working name', sourceFolder: 'Books/Orchard' };
const MOTH_MIX = { Zero: 2, Author: 1, House: 0, Press: 0 };

let connection = 0;
/** A vault with no Title set for either book, connected for The Moth Atlas; `active` is the book open in Book Manager. */
function connectedVault({ active = 'orchard', books = [ORCHARD, MOTH], keys = { moth: 'moth', orchard: 'orchard' } as Record<string, string>, notes = NOTES, visibility = 'public' } = {}) {
    const vaultNotes = structuredClone(notes);
    const share: CommunityShareSettings = {
        ...buildDefaultCommunityShareSettings(),
        ...buildCommunityShareModeUpdate('progress'),
        // Its own connection: the client remembers each connection's books.
        connection: { status: 'connected', connectionId: `book-${++connection}`, profileId: 'profile-1', projectId: 'p-moth', secretId: 'rt.community-share.connection-secret' },
    };
    share.fieldPolicy['project.title'] = true;
    share.fieldPolicy['activity.stage_mix'] = true;
    share.fieldPolicy['activity.scenes_completed_by_stage'] = true;
    const local = new Map<string, unknown>();
    const settings = { ...structuredClone(DEFAULT_SETTINGS), books: structuredClone(books), activeBookId: '', sourcePath: '', communityShare: share };
    const app = {
        workspace: { layoutReady: true, onLayoutReady: (run: () => void) => run() },
        vault: {
            getMarkdownFiles: () => Object.keys(vaultNotes).map(path => makeFile(path)),
            getFolderByPath: (path: string) => ({ path }),
            getFileByPath: () => null,
            getAbstractFileByPath: () => null,
        },
        metadataCache: { on: () => ({}), offref: () => undefined, getFileCache: (file: { path: string }) => ({ frontmatter: vaultNotes[file.path] }) },
        secretStorage: { getSecret: () => 'rtcs_current-secret' },
        loadLocalStorage: (key: string) => local.get(key) ?? null,
        saveLocalStorage: (key: string, value: unknown) => { local.set(key, value); },
    };
    const scenes = new SceneDataService(app as never, settings as never);
    const plugin = {
        manifest: { version: '9.6.0' }, app, settings,
        saveSettings: async () => undefined,
        persistBookSettings: async () => undefined,
        getSceneData: (options?: never) => scenes.getSceneData(options),
        getSceneDataService: () => scenes,
        getWritingSessionService: () => sessions,
    };
    const sessions = new WritingSessionService(plugin as never);
    /** As Book Manager does it: the active book's folder becomes the one every reader uses. */
    const activate = (id: string) => {
        settings.activeBookId = id;
        settings.sourcePath = settings.books.find(book => book.id === id)?.sourceFolder ?? '';
    };
    activate(active);

    const community = { connected: 'p-moth', published: [] as Array<Record<string, unknown>>, daily: [] as Array<Record<string, unknown>>, asked: [] as string[], offline: false };
    vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url, body }: { url: string; body: string }) => {
        const endpoint = url.split('/').pop()!;
        community.asked.push(endpoint);
        if (community.offline) throw new Error('offline');
        const answer = (value: unknown) => ({ status: 200, text: JSON.stringify(value) });
        if (endpoint === 'community-share-context') {
            return answer({ ok: true, connected_project_id: community.connected, profile: null, projects: Object.entries(keys).map(([id, key]) => ({ id: `p-${id}`, plugin_book_key: key, title: `${id} on Community`, visibility })) });
        }
        if (endpoint === 'community-project-sync') {
            const projects = Object.entries(keys).map(([id, key]) => ({ id: `p-${id}`, book_key: key, title: `${id} on Community`, visibility }));
            return answer({ ok: true, created: 0, updated: projects.length, projects, connection_project_id: community.connected });
        }
        if (endpoint === 'community-share-publish') {
            community.published.push(JSON.parse(body) as Record<string, unknown>);
            return answer({ ok: true, publish_id: 'publish-1', version_id: `v-${community.published.length}`, public_slug: 'csr_public', status: 'published', published_at: '2026-12-30T19:00:00.000Z', superseded_version_id: null });
        }
        if (endpoint === 'community-daily-sync') {
            community.daily.push(JSON.parse(body) as Record<string, unknown>);
            return answer({ ok: true });
        }
        if (endpoint === 'community-share-revoke') return answer({ ok: true, status: 'revoked', publish_id: 'publish-1' });
        return { status: 500, text: '{}' };
    }) as never);

    /** What Settings → Community does before Begin sharing: build the preview the author reviews. */
    const review = async () => {
        const preview = await buildCommunitySharePreview(plugin as never);
        settings.communityShare.preview = { status: 'ready', generatedAt: '2026-12-30T12:00:00.000Z', previewHash: preview.previewHash, payloadHash: preview.payloadHash, reportPeriod: 'weekly', summary: preview.summary };
        return preview;
    };
    return { plugin: plugin as never, settings, community, notes: vaultNotes, activate, review };
}

describe('the report is about the book Community saves it under', () => {
    beforeEach(() => { vi.restoreAllMocks(); });

    it('Begin sharing with the other book active sends the connected book\'s scenes, and names that book', async () => {
        const { plugin, community, review } = connectedVault();
        await review();
        await beginCommunitySharing(plugin);

        const [sent] = community.published;
        expect(sent.publish_mode).toBe('manual');
        expect(sent.plugin_book_key).toBe('moth');
        const payload = sent.payload as Record<string, unknown>;
        expect(payload['activity.stage_mix']).toEqual(MOTH_MIX);
        expect(payload['activity.scenes_completed_by_stage']).toEqual({ Zero: 0, Author: 1, House: 0, Press: 0 });
        // Neither book has a Title, so nothing else in the report says which book it is.
        expect(payload['project.title']).toBeUndefined();
    });

    it('switching the active book after sharing began leaves automatic updates about the connected book', async () => {
        const { plugin, settings, community, notes, activate, review } = connectedVault({ active: 'moth' });
        await review();
        await beginCommunitySharing(plugin);
        settings.communityShare.connection.lastSyncedPayloadHash = settings.communityShare.preview.payloadHash;

        activate('orchard');
        // The connected book hasn't changed, so there is nothing to send.
        await expect(syncCommunityShareIfDue(plugin)).resolves.toBe('skipped');

        notes['Books/Moth/2 Lamp.md'] = scene('Author', true);
        await expect(syncCommunityShareIfDue(plugin)).resolves.toBe('synced');
        expect(community.published.map(sent => [sent.publish_mode, sent.plugin_book_key])).toEqual([['manual', 'moth'], ['scheduled', 'moth']]);
        const payload = community.published[1].payload as Record<string, unknown>;
        expect(payload['activity.stage_mix']).toEqual({ Zero: 1, Author: 2, House: 0, Press: 0 });
        expect(payload['activity.scenes_completed_by_stage']).toEqual({ Zero: 0, Author: 2, House: 0, Press: 0 });
    });

    it('follows My Books when progress posts go to another book', async () => {
        const { plugin, community, review } = connectedVault({ active: 'moth' });
        expect((await review()).bookId).toBe('moth');
        community.connected = 'p-orchard';
        await syncCommunityProjects(plugin);
        await review();
        await publishCommunityShareReport(plugin);
        expect(community.published[0].plugin_book_key).toBe('orchard');
        expect((community.published[0].payload as Record<string, unknown>)['activity.stage_mix']).toEqual({ Zero: 0, Author: 0, House: 0, Press: 2 });
    });

    it('names a recognized book by the key Community has for it', async () => {
        const { plugin, settings, community, review } = connectedVault({ keys: { moth: 'first-computer-key', orchard: 'orchard' } });
        settings.communityShare.recognizedBookKeys = [{ profileId: 'profile-1', bookId: 'moth', key: 'first-computer-key' }];
        expect((await review()).payload['activity.stage_mix']).toEqual(MOTH_MIX);
        await publishCommunityShareReport(plugin);
        expect(community.published[0].plugin_book_key).toBe('first-computer-key');
    });

    it('asks Community once, then remembers the book', async () => {
        const { community, review } = connectedVault();
        await review();
        await review();
        expect(community.asked).toEqual(['community-share-context']);
    });

    it('sends nothing, by hand or automatically, when the connected book is not in this vault', async () => {
        const { plugin, settings, community, review } = connectedVault({ books: [ORCHARD] });
        await expect(review()).rejects.toMatchObject({ code: 'report_book_missing' });
        settings.communityShare.scheduledPublishEnabled = true;
        await expect(syncCommunityShareIfDue(plugin)).resolves.toBe('failed');
        expect(community.published).toEqual([]);
        // Sharing stays on: the next update goes once the book is back, or another is chosen on My Books.
        expect(settings.communityShare.scheduledPublishEnabled).toBe(true);
    });

    it('can still be taken offline after weeks of updates that could not go', async () => {
        const { plugin, settings, community, review } = connectedVault();
        await review();
        await beginCommunitySharing(plugin);
        settings.books = settings.books.filter(book => book.id !== 'moth');
        await syncCommunityProjects(plugin);
        community.connected = 'p-gone';
        settings.communityShare.connection.projectId = 'p-gone';
        for (let run = 0; run < 30; run++) await expect(syncCommunityShareIfDue(plugin)).resolves.toBe('failed');
        expect(settings.communityShare.publishHistory).toHaveLength(25);
        expect(settings.communityShare.publishHistory.filter(entry => entry.action === 'publish' && entry.status === 'success')).toHaveLength(1);

        await revokeCommunityShareReport(plugin);
        expect(community.asked.at(-1)).toBe('community-share-revoke');
        // Taken offline is now the newest word, and stays so.
        expect(settings.communityShare.publishHistory.at(-1)).toMatchObject({ action: 'revoke', status: 'success' });
    });

    it('counts the scenes finished each day in the same book', async () => {
        const { plugin, settings, community, review } = connectedVault();
        settings.communityShare.tier = 4;
        await review();
        await beginCommunitySharing(plugin);
        const days = community.daily[0].days as Array<Record<string, unknown>>;
        expect(days.at(-1)?.scenes_completed_by_stage).toEqual({ Zero: 0, Author: 1, House: 0, Press: 0 });
        expect((community.published[0].payload as Record<string, unknown>)['activity.scenes_completed_by_stage']).toEqual({ Zero: 0, Author: 1, House: 0, Press: 0 });
        expect(await buildCommunityDailyEntries(plugin)).toHaveLength(14);
    });

    it('names the connected book only when it is the active one, and public on Community', async () => {
        const notes = { ...NOTES, 'Books/Moth/0 Book Details.md': { Class: 'BookMeta', Book: { title: 'The Moth Atlas' } } };
        expect((await connectedVault({ notes, active: 'moth' }).review()).payload['project.title']).toBe('The Moth Atlas');
        expect((await connectedVault({ notes, active: 'moth', visibility: 'private' }).review()).payload['project.title']).toBeUndefined();
        // Sharing details show The Paper Orchard's name then: neither name goes.
        const named = structuredClone(notes) as typeof notes & Record<string, Record<string, unknown>>;
        named['Books/Orchard/0 Book Details.md'] = { Class: 'BookMeta', Book: { title: 'The Paper Orchard' } };
        const other = (await connectedVault({ notes: named }).review()).payload;
        expect(other['project.title']).toBeUndefined();
        expect(other['project.alias']).toBeUndefined();
    });

    it('makes no report about a guessed book when Community can\'t be asked', async () => {
        const { community, review } = connectedVault();
        community.offline = true;
        await expect(review()).rejects.toThrow();
        expect(community.published).toEqual([]);
    });

    it('a connected book with no folder has no scenes to count, never the active book\'s', async () => {
        const { review } = connectedVault({ books: [ORCHARD, { ...MOTH, sourceFolder: '' }] });
        expect((await review()).payload['activity.stage_mix']).toEqual({ Zero: 0, Author: 0, House: 0, Press: 0 });
    });

    it('before a book is connected, the preview is of the active book and asks nothing', async () => {
        const { settings, community, review } = connectedVault();
        settings.communityShare.connection.projectId = undefined;
        expect((await review()).payload['activity.stage_mix']).toEqual({ Zero: 0, Author: 0, House: 0, Press: 2 });
        expect(community.asked).toEqual([]);
    });
});
