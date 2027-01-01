import { describe, expect, it, vi } from 'vitest';

vi.mock('obsidian', () => ({
    requestUrl: vi.fn()
}));
// The key notice needs Obsidian's Notice and a window; here only whether it is asked for.
vi.mock('./connectionHere', async (importOriginal) => ({
    ...await importOriginal<typeof import('./connectionHere')>(),
    warnIfCommunityNotConnectedHere: vi.fn(async () => 'key_refused_here'),
}));
// Real preview builder behind a spy so a test can interleave an author action
// (Pause) into the await window between "preview built" and "request sent".
vi.mock('./communitySharePreview', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./communitySharePreview')>();
    return { ...actual, buildCommunitySharePreview: vi.fn(actual.buildCommunitySharePreview) };
});

import * as obsidian from 'obsidian';
import { requestDescriptionChange } from './bookDescription';
import { pluginBookTitle, requestTitleChange } from './bookTitle';
import { publishTitleSaved } from '../settings/sections/publish/publicName';
import { sendPublicTitle } from './bookRecognition';
import { CommunityMailbox } from './communityMailbox';
import { bookDetailsVault } from '../../tests/helpers/bookDetailsVault';
import { computerWithFolders, openFrom } from '../../tests/helpers/vaultFolders';
import { learnReportBook } from '../../tests/helpers/reportBookCard';
import { checkCommunityConnectionHere, warnIfCommunityNotConnectedHere } from './connectionHere';
import { buildCommunityShareModeUpdate, buildDefaultCommunityShareSettings, normalizeCommunityShareSettings } from './communityShareSettings';
import { COMMUNITY_DAILY_BACKFILL_VERSION, buildCommunitySharePreview } from './communitySharePreview';
import type { CommunityDailyBackfillRecord } from '../types/settings';
import {
    heldBookNote,
    loadBookCards,
    answeredRevision,
    beginCommunitySharing,
    latestReportState,
    takeOfflineIfPrivate,
    canPostSessionsToFeed,
    connectedVaultConnectionId,
    connectionKeysStoredHere,
    isThisComputersKeyProblem,
    confirmCommunityShareActivation,
    disconnectCommunityShare,
    postSessionToCommunityFeed,
    resumeCommunitySharing,
    fetchCommunityMailbox,
    fetchCommunityShareContext,
    fileBugReportToCommunity,
    pauseCommunitySharing,
    publishCommunityShareReport,
    revokeCommunityShareReport,
    syncCommunityDailyIfEligible,
    syncCommunityProjects,
    communityBookFor,
    PROJECT_SYNC_TIMEOUT_MS,
    syncCommunityProjectsIfConnected,
    syncCommunityShareIfDue,
    syncDeskLamps,
    uploadAprToCommunity
} from './communityShareClient';

function createPluginHarness(options: {
    failConnectionSecretStorage?: boolean;
    poisonConnectionSecretValue?: string;
} = {}) {
    const secrets = new Map<string, string>();
    /** This computer's local storage (Obsidian's loadLocalStorage), never synced. */
    const local = new Map<string, unknown>();
    const plugin = {
        manifest: { version: '7.3.2' },
        app: {
            // The book's public name is its Title in Settings → Publish.
            ...bookDetailsVault({ 'Books/Private Path': 'Public Project Alias' }),
            loadLocalStorage: (key: string) => local.get(key) ?? null,
            saveLocalStorage: (key: string, value: unknown) => { if (value === null) local.delete(key); else local.set(key, value); },
            secretStorage: {
                getSecret: (id: string) => secrets.get(id) ?? null,
                setSecret: (id: string, value: string) => {
                    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
                        throw new Error(`Invalid secret id: ${id}`);
                    }
                    if (options.failConnectionSecretStorage && id === 'rt-community-share-connection-secret') {
                        throw new Error('Secret storage unavailable for connection');
                    }
                    if (options.poisonConnectionSecretValue !== undefined
                        && id === 'rt-community-share-connection-secret'
                        && value === options.poisonConnectionSecretValue) {
                        // Model a replace that clobbers the existing secret and
                        // THEN fails to persist the new value (keychain rejected
                        // the write after clearing the slot).
                        secrets.delete(id);
                        throw new Error('Secret storage rejected the connection secret write');
                    }
                    secrets.set(id, value);
                },
                deleteSecret: (id: string) => {
                    secrets.delete(id);
                },
                listSecrets: () => Array.from(secrets.keys())
            }
        },
        settings: {
            activeBookId: 'book-1',
            books: [{
                id: 'book-1',
                title: 'Private Local Draft Title',
                sourceFolder: 'Books/Private Path'
            }],
            communityShare: buildDefaultCommunityShareSettings()
        },
        getWritingSessionService: () => ({
            getRangeStats: async () => ({
                startDate: '2026-06-21',
                endDate: '2026-06-27',
                days: 7,
                targetMode: 'words',
                minutesLogged: 63,
                sessionsCompleted: 4,
                wordsDrafted: 1234,
                daysWithSessions: 3,
                daysGoalMet: 2,
                sessionCountByMode: { drafting: 4, revising: 0, editing: 0, planning: 0 },
                minutesByMode: { drafting: 63, revising: 0, editing: 0, planning: 0 },
                scenesCompletedByStage: { Zero: 0, Author: 0, House: 0, Press: 0 },
                freshScenesCompleted: 0,
                revisionScenesCompleted: 0,
                sceneCompletionEvents: []
            })
        }),
        getSceneData: async () => [],
        saveSettings: vi.fn(async () => undefined)
    };
    return { plugin, secrets, local };
}

async function armReadyToPublish(harness: ReturnType<typeof createPluginHarness>, tier = 3) {
    const { plugin, secrets } = harness;
    const settings = plugin.settings.communityShare;
    settings.enabled = true;
    settings.tier = tier;
    settings.audience = 'public';
    settings.connection = {
        status: 'connected',
        connectionId: 'conn-1',
        profileId: 'profile-1',
        projectId: 'project-1',
        secretId: 'rt.community-share.connection-secret'
    };
    settings.fieldPolicy['project.title'] = true;
    settings.fieldPolicy['activity.words_added'] = true;
    secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
    await learnReportBook(plugin);
    const preview = await buildCommunitySharePreview(plugin as never);
    settings.preview = {
        status: 'ready',
        generatedAt: '2026-06-27T12:00:00.000Z',
        previewHash: preview.previewHash,
        payloadHash: preview.payloadHash,
        reportPeriod: 'weekly',
        summary: preview.summary
    };
    return preview;
}

const publishedBody = {
    ok: true,
    publish_id: 'publish-1',
    version_id: 'version-1',
    public_slug: 'csr_public',
    status: 'published',
    published_at: '2026-06-27T19:00:00.000Z',
    superseded_version_id: null
};

describe('Community Share mutators write against live state, not a pre-await snapshot', () => {
    it('keeps a Pause that lands while the publish request is in flight', async () => {
        const harness = createPluginHarness();
        const { plugin } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        plugin.settings.communityShare.scheduledPublishEnabled = true;

        // The author clicks Pause while the payload is on the wire. (The pause's
        // own notice goes through this mock too, so the click happens once.)
        let clicked = false;
        vi.spyOn(obsidian, 'requestUrl').mockImplementation(async () => {
            if (!clicked) {
                clicked = true;
                await pauseCommunitySharing(plugin as never);
            }
            return { status: 201, text: JSON.stringify(publishedBody) } as never;
        });

        await publishCommunityShareReport(plugin as never);

        const after = plugin.settings.communityShare;
        // The publish is recorded — the payload did leave…
        expect(after.connection.publicSlug).toBe('csr_public');
        expect(after.publishHistory.map(entry => entry.action)).toEqual(['pause', 'publish']);
        // …but the Pause is not reverted by it.
        expect(after.sharingPaused).toBe(true);
        expect(after.scheduledPublishEnabled).toBe(false);
    });

    it('skips the scheduled sync cleanly when a Pause lands while the preview is building', async () => {
        const harness = createPluginHarness();
        const { plugin } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        plugin.settings.communityShare.scheduledPublishEnabled = true;
        const request = vi.spyOn(obsidian, 'requestUrl');

        const realBuild = (await vi.importActual<typeof import('./communitySharePreview')>('./communitySharePreview')).buildCommunitySharePreview;
        vi.mocked(buildCommunitySharePreview).mockImplementationOnce(async (p) => {
            const preview = await realBuild(p);
            await pauseCommunitySharing(plugin as never);
            return preview;
        });

        const outcome = await syncCommunityShareIfDue(plugin as never);

        expect(outcome).toBe('skipped');
        // Only the pause's own notice left: no report.
        expect(request.mock.calls.map(([args]) => String((args as { url: string }).url).split('/').pop())).toEqual(['community-share-context']);
        const after = plugin.settings.communityShare;
        expect(after.sharingPaused).toBe(true);
        expect(after.scheduledPublishEnabled).toBe(false);
        // No failed-sync entry: a Pause during the build is not an error.
        expect(after.publishHistory.map(entry => entry.action)).toEqual(['pause']);
        expect(after.lastError).toBeUndefined();
    });

    it('shares one in-flight run between overlapping scheduled syncs', async () => {
        const harness = createPluginHarness();
        const { plugin } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        plugin.settings.communityShare.scheduledPublishEnabled = true;

        let release: (() => void) | null = null;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const request = vi.spyOn(obsidian, 'requestUrl').mockImplementation(async () => {
            await gate;
            return { status: 201, text: JSON.stringify(publishedBody) } as never;
        });

        // Startup timer and the settings preview builder overlap.
        const first = syncCommunityShareIfDue(plugin as never);
        const second = syncCommunityShareIfDue(plugin as never);
        expect(second).toBe(first);
        release?.();

        await expect(first).resolves.toBe('synced');
        await expect(second).resolves.toBe('synced');
        expect(request.mock.calls.filter(([args]) => String((args as { url: string }).url).includes('/community-share-publish'))).toHaveLength(1);
        expect(plugin.settings.communityShare.publishHistory.filter(entry => entry.action === 'sync')).toHaveLength(1);

        // The guard releases: a later sync runs on its own.
        const third = syncCommunityShareIfDue(plugin as never);
        expect(third).not.toBe(first);
        await third;
    });
});

describe('Community Share checks the live state right before each request leaves', () => {
    it.each([
        ['connection replacement', 'connection_changed', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.connection.connectionId = 'conn-2'; }],
        ['secret slot replacement', 'connection_changed', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.connection.secretId = 'different-secret'; }],
        ['project replacement', 'connection_changed', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.connection.projectId = 'project-2'; }],
        ['private audience', 'publish_locked', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.audience = 'private_draft'; }],
        ['manual publishing disabled', 'publish_locked', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.manualPublishEnabled = false; }],
        ['tier changed', 'preview_stale', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.tier = 2; }],
        ['field permission withdrawn', 'preview_stale', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.fieldPolicy['project.title'] = false; }],
        ['preview invalidated', 'preview_stale', (s: ReturnType<typeof buildDefaultCommunityShareSettings>) => { s.preview.status = 'stale'; }],
    ] as const)('blocks a report after %s during preview preparation', async (_label, code, mutate) => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        const realBuild = (await vi.importActual<typeof import('./communitySharePreview')>('./communitySharePreview')).buildCommunitySharePreview;
        vi.mocked(buildCommunitySharePreview).mockImplementationOnce(async p => {
            const preview = await realBuild(p);
            mutate(plugin.settings.communityShare);
            return preview;
        });
        await expect(publishCommunityShareReport(plugin as never)).rejects.toMatchObject({ code });
        expect(request).not.toHaveBeenCalled();
        expect(plugin.settings.communityShare.publishHistory).toEqual([]);
    });

    it('blocks a scheduled report if scheduling is disabled during its own preview build', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        plugin.settings.communityShare.scheduledPublishEnabled = true;
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        const realBuild = (await vi.importActual<typeof import('./communitySharePreview')>('./communitySharePreview')).buildCommunitySharePreview;
        vi.mocked(buildCommunitySharePreview).mockImplementationOnce(async p => {
            const preview = await realBuild(p);
            plugin.settings.communityShare.scheduledPublishEnabled = false;
            return preview;
        });
        await expect(publishCommunityShareReport(plugin as never, 'scheduled')).rejects.toMatchObject({ code: 'publish_locked' });
        expect(request).not.toHaveBeenCalled();
    });

    it.each(['projects', 'context', 'apr', 'session', 'revoke'] as const)('blocks %s on connection replacement during secret lookup', async operation => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        plugin.settings.communityShare.publishHistory = [{ id: 'publish-1', publishId: 'publish-1', action: 'publish', status: 'success', at: '2026-09-05T12:00:00Z' }];
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        const storage = plugin.app.secretStorage;
        const original = storage.getSecret;
        storage.getSecret = id => {
            plugin.settings.communityShare.connection.connectionId = 'replacement';
            return original(id);
        };
        const calls = {
            projects: () => syncCommunityProjects(plugin as never),
            context: () => fetchCommunityShareContext(plugin as never),
            apr: () => uploadAprToCommunity(plugin as never, { svg: '<svg/>', width: 100, height: 100, teaserLevel: 'full', updateFrequency: 'manual', bookKey: 'book-1' }),
            session: () => postSessionToCommunityFeed(plugin as never, { audience: 'community', body: 'Session', stats: { minutes: 30, words: 500, mode: 'drafting' } }),
            revoke: () => revokeCommunityShareReport(plugin as never),
        };
        await expect(calls[operation]()).rejects.toMatchObject({ code: 'connection_changed' });
        expect(request).not.toHaveBeenCalled();
    });

    it.each(['apr', 'session', 'daily'] as const)('blocks %s when sharing level drops during secret lookup', async operation => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness, 4);
        const { plugin } = harness;
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        if (operation === 'daily') {
            const now = new Date();
            const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({
                getSettings: () => ({ records: [{ id: 'today', mode: 'drafting', startedAt: now.toISOString(), endedAt: now.toISOString(), sessionDate: date, elapsedMs: 60000, wordsAdded: 50 }] })
            });
        }
        const storage = plugin.app.secretStorage;
        const original = storage.getSecret;
        storage.getSecret = id => {
            plugin.settings.communityShare.tier = 1;
            return original(id);
        };
        if (operation === 'daily') {
            await syncCommunityDailyIfEligible(plugin as never);
        } else {
            const send = operation === 'apr'
                ? uploadAprToCommunity(plugin as never, { svg: '<svg/>', width: 100, height: 100, teaserLevel: 'full', updateFrequency: 'manual', bookKey: 'book-1' })
                : postSessionToCommunityFeed(plugin as never, { audience: 'community', body: 'Session', stats: { minutes: 30, words: 500, mode: 'drafting' } });
            await expect(send).rejects.toMatchObject({ code: 'sharing_level_required' });
        }
        expect(request).not.toHaveBeenCalled();
    });

    it('refuses to publish when a Pause lands while the preview is building', async () => {
        const harness = createPluginHarness();
        const { plugin } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        const request = vi.spyOn(obsidian, 'requestUrl');
        const realBuild = (await vi.importActual<typeof import('./communitySharePreview')>('./communitySharePreview')).buildCommunitySharePreview;
        vi.mocked(buildCommunitySharePreview).mockImplementationOnce(async (p) => {
            const preview = await realBuild(p);
            await pauseCommunitySharing(plugin as never);
            return preview;
        });

        await expect(publishCommunityShareReport(plugin as never)).rejects.toMatchObject({ code: 'sharing_paused' });
        // Only the pause's own notice left: no report.
        expect(request.mock.calls.map(([args]) => String((args as { url: string }).url).split('/').pop())).toEqual(['community-share-context']);
        expect(plugin.settings.communityShare.sharingPaused).toBe(true);
    });

    it('does not send daily aggregates when a disconnect lands while they are being built', async () => {
        const harness = createPluginHarness();
        const { plugin } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness, 4);
        const request = vi.spyOn(obsidian, 'requestUrl');
        const service = plugin.getWritingSessionService();
        (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({
            ...service,
            // The aggregate build reads the session records; a disconnect lands mid-read.
            getSettings: () => {
                plugin.settings.communityShare.connection.status = 'disconnected';
                return { records: [] };
            }
        });

        await syncCommunityDailyIfEligible(plugin as never);

        expect(request).not.toHaveBeenCalled();
    });

    it('refuses a project sync when the vault was disconnected while the secret was being read', async () => {
        const harness = createPluginHarness();
        const { plugin, secrets } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        const request = vi.spyOn(obsidian, 'requestUrl');
        const storage = plugin.app.secretStorage;
        const realGet = storage.getSecret;
        storage.getSecret = (id: string) => {
            // A concurrent disconnect cleared local state before the secret came back.
            plugin.settings.communityShare.connection.status = 'disconnected';
            return realGet.call(storage, id);
        };
        expect(secrets.has('rt-community-share-connection-secret')).toBe(true);

        await expect(syncCommunityProjects(plugin as never)).rejects.toMatchObject({ code: 'connection_required' });
        expect(request).not.toHaveBeenCalled();
    });
});

describe('Community Share activation client', () => {
    it('confirms activation with only a hashed installation id and stores the returned secret privately', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({
                connection_id: 'conn-1',
                connection_secret: 'rtcs_returned-secret',
                secret_expires_at: null,
                profile_id: 'profile-1',
                project_id: 'project-1',
                profile_display: 'Eric',
                project_title: 'Book 1'
            })
        } as never);

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        const body = JSON.parse(request.body) as Record<string, unknown>;
        expect(request.url).toContain('/community-activation-confirm');
        expect(body.activation_token).toBe('activation-token-from-website');
        expect(body.plugin_installation_id_hash).toMatch(/^[0-9a-f]{64}$/);
        expect(body.installation_label).toBeUndefined();
        expect(JSON.stringify(body)).not.toContain('rtpi_');
        // The client travels in ONE header, never in the body.
        expect((request as { headers?: Record<string, string> }).headers).toEqual({
            'X-RT-Client': 'plugin=7.3.2; obsidian=1.9.12; platform=macos'
        });
        expect(body).not.toHaveProperty('plugin_version');

        expect(secrets.get('rt-community-share-installation-id')).toMatch(/^rtpi_/);
        expect(secrets.get('rt-community-share-connection-secret')).toBe('rtcs_returned-secret');
        expect(plugin.settings.communityShare.connection.status).toBe('connected');
        expect(plugin.settings.communityShare.connection.secretId).toBe('rt.community-share.connection-secret');
        expect(plugin.settings.communityShare.connection.profileId).toBe('profile-1');
        expect(plugin.settings.communityShare.connection.projectId).toBe('project-1');
        expect(plugin.settings.communityShare.preview.status).toBe('stale');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it.each([['the same account', 'profile-1', true], ['another account', 'profile-2', false]])('a new connection to %s: automatic sharing stays on only for the account it began on', async (_what, profile_id, stays) => {
        const { plugin } = createPluginHarness();
        plugin.settings.communityShare = normalizeCommunityShareSettings({
            ...plugin.settings.communityShare,
            scheduledPublishEnabled: true,
            connection: { status: 'connected', connectionId: 'conn-1', profileId: 'profile-1', projectId: 'project-1', secretId: 'rt.community-share.connection-secret' },
        });
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({ connection_id: 'conn-2', connection_secret: 'rtcs_new-secret', secret_expires_at: null, profile_id, project_id: 'project-1', profile_display: 'Eric', project_title: 'Book 1' })
        } as never);
        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');
        expect(plugin.settings.communityShare.connection.connectionId).toBe('conn-2');
        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(stays);
    });

    it('a new connection clears each book\'s timeline error from the old one, keeping the rest of its record', async () => {
        const { plugin } = createPluginHarness();
        plugin.settings.communityShare = normalizeCommunityShareSettings({
            ...plugin.settings.communityShare,
            timelineShares: {
                'book-1': { profileId: 'profile-1', enabled: true, lastSentAt: '2026-11-18T17:09:30Z', lastError: 'The current connection secret is not valid.' },
            },
        });
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({
                connection_id: 'conn-2', connection_secret: 'rtcs_new-secret', secret_expires_at: null,
                profile_id: 'profile-1', project_id: 'project-1', profile_display: 'Eric', project_title: 'Book 1'
            })
        } as never);

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        expect(plugin.settings.communityShare.timelineShares?.['book-1']).toEqual({
            profileId: 'profile-1', enabled: true, lastSentAt: '2026-11-18T17:09:30Z'
        });
    });

    it('cleans up the server connection if the returned secret cannot be stored locally', async () => {
        const { plugin, secrets } = createPluginHarness({ failConnectionSecretStorage: true });
        vi.clearAllMocks();
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce({
                status: 201,
                text: JSON.stringify({
                    connection_id: 'conn-1',
                    connection_secret: 'rtcs_returned-secret',
                    secret_expires_at: null,
                    profile_id: 'profile-1',
                    project_id: 'project-1'
                })
            } as never)
            .mockResolvedValueOnce({
                status: 200,
                text: JSON.stringify({ ok: true })
            } as never);

        await expect(confirmCommunityShareActivation(plugin as never, 'activation-token-from-website'))
            .rejects
            .toMatchObject({ code: 'secret_storage_failed' });

        expect(secrets.get('rt-community-share-installation-id')).toMatch(/^rtpi_/);
        expect(secrets.has('rt-community-share-connection-secret')).toBe(false);
        expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
        expect(plugin.saveSettings).not.toHaveBeenCalled();

        expect(mockedRequestUrl).toHaveBeenCalledTimes(2);
        const cleanupRequest = mockedRequestUrl.mock.calls[1]?.[0] as { body: string; url: string };
        const cleanupBody = JSON.parse(cleanupRequest.body) as Record<string, unknown>;
        expect(cleanupRequest.url).toContain('/community-share-disconnect');
        expect(cleanupBody.connection_id).toBe('conn-1');
        expect(cleanupBody.current_secret).toBe('rtcs_returned-secret');
        expect(cleanupBody.mode).toBe('disconnect_only');
        expect((cleanupRequest as { headers?: Record<string, string> }).headers?.['X-RT-Client'])
            .toBe('plugin=7.3.2; obsidian=1.9.12; platform=macos');
    });

    it('restores the prior connection secret when a replace fails to store the new one', async () => {
        // A reconnect over a working connection returns a new secret. If the
        // replace clobbers the old secret and then fails to verify, the old
        // still-referenced connection must not be left without its secret.
        const { plugin, secrets } = createPluginHarness({ poisonConnectionSecretValue: 'rtcs_new-secret' });
        vi.clearAllMocks();
        secrets.set('rt-community-share-connection-secret', 'rtcs_old-secret');
        plugin.settings.communityShare = buildDefaultCommunityShareSettings();
        plugin.settings.communityShare.enabled = true;
        plugin.settings.communityShare.connection = {
            status: 'connected',
            connectionId: 'conn-old',
            profileId: 'profile-old',
            projectId: 'project-old',
            secretId: 'rt.community-share.connection-secret'
        };

        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce({
                status: 201,
                text: JSON.stringify({
                    connection_id: 'conn-new',
                    connection_secret: 'rtcs_new-secret',
                    secret_expires_at: null,
                    profile_id: 'profile-new',
                    project_id: 'project-new'
                })
            } as never)
            .mockResolvedValueOnce({
                status: 200,
                text: JSON.stringify({ ok: true })
            } as never);

        await expect(confirmCommunityShareActivation(plugin as never, 'activation-token-from-website'))
            .rejects
            .toMatchObject({ code: 'secret_storage_failed' });

        // The prior working secret is restored, not destroyed.
        expect(secrets.get('rt-community-share-connection-secret')).toBe('rtcs_old-secret');
        // The unstored NEW server-side connection is cleaned up, and settings
        // still reference the old, still-valid connection.
        expect(mockedRequestUrl).toHaveBeenCalledTimes(2);
        expect((mockedRequestUrl.mock.calls[1]?.[0] as { url: string }).url).toContain('/community-share-disconnect');
        expect(plugin.settings.communityShare.connection.connectionId).toBe('conn-old');
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('publishes only after a ready preview and records the returned public slug', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 3;
        settings.audience = 'public';
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        settings.fieldPolicy['project.title'] = true;
        settings.fieldPolicy['activity.words_added'] = true;
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');

        await learnReportBook(plugin);
        const preview = await buildCommunitySharePreview(plugin as never);
        settings.preview = {
            status: 'ready',
            generatedAt: '2026-06-27T12:00:00.000Z',
            previewHash: preview.previewHash,
            payloadHash: preview.payloadHash,
            reportPeriod: 'weekly',
            summary: preview.summary
        };

        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({
                ok: true,
                publish_id: 'publish-1',
                version_id: 'version-1',
                public_slug: 'csr_public',
                status: 'published',
                published_at: '2026-06-27T19:00:00.000Z',
                superseded_version_id: null
            })
        } as never);

        await publishCommunityShareReport(plugin as never);

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        const body = JSON.parse(request.body) as Record<string, unknown>;
        expect(request.url).toContain('/community-share-publish');
        expect(body.current_secret).toBe('rtcs_current-secret');
        expect(body.preview_hash).toBe(preview.previewHash);
        expect(body.payload).toEqual(preview.payload);
        expect(JSON.stringify(body.payload)).not.toContain('Private Local Draft Title');
        expect(plugin.settings.communityShare.connection.publicSlug).toBe('csr_public');
        expect(plugin.settings.communityShare.preview.status).toBe('stale');
        expect(plugin.settings.communityShare.publishHistory[0]?.versionId).toBe('version-1');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('refuses to publish while sharing is paused, even with a ready preview', async () => {
        // Guards the Pause/sync race: a Pause landing after a sync path cleared
        // its own paused-check but before publish runs must still stop the
        // payload from leaving the vault.
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.sharingPaused = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        settings.fieldPolicy['project.title'] = true;
        settings.fieldPolicy['activity.words_added'] = true;
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');

        await learnReportBook(plugin);
        const preview = await buildCommunitySharePreview(plugin as never);
        settings.preview = {
            status: 'ready',
            generatedAt: '2026-06-27T12:00:00.000Z',
            previewHash: preview.previewHash,
            payloadHash: preview.payloadHash,
            reportPeriod: 'weekly',
            summary: preview.summary
        };

        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl');

        await expect(publishCommunityShareReport(plugin as never))
            .rejects
            .toMatchObject({ code: 'sharing_paused' });
        expect(mockedRequestUrl).not.toHaveBeenCalled();
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('revokes the latest published report using the private connection secret', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        settings.publishHistory.push({
            id: 'version-1',
            action: 'publish',
            status: 'success',
            at: '2026-06-27T19:00:00.000Z',
            publishId: 'publish-1',
            versionId: 'version-1',
            publicSlug: 'csr_public'
        });
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true,
                publish_id: 'publish-1',
                status: 'revoked',
                revoked_at: '2026-06-27T20:00:00.000Z'
            })
        } as never);

        await revokeCommunityShareReport(plugin as never);

        const body = JSON.parse((mockedRequestUrl.mock.calls[0]?.[0] as { body: string }).body) as Record<string, unknown>;
        expect(body.publish_id).toBe('publish-1');
        expect(body.current_secret).toBe('rtcs_current-secret');
        expect(plugin.settings.communityShare.publishHistory.at(-1)?.action).toBe('revoke');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('disconnects and removes the local connection secret', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true,
                connection_id: 'conn-1',
                status: 'disconnected',
                mode: 'disconnect_only',
                affected_publishes: 0,
                disconnected_at: '2026-06-27T20:30:00.000Z'
            })
        } as never);

        await disconnectCommunityShare(plugin as never);

        const body = JSON.parse((mockedRequestUrl.mock.calls[0]?.[0] as { body: string }).body) as Record<string, unknown>;
        expect(body.connection_id).toBe('conn-1');
        expect(body.current_secret).toBe('rtcs_current-secret');
        expect(body.mode).toBe('disconnect_only');
        expect(secrets.has('rt-community-share-connection-secret')).toBe(false);
        expect(plugin.settings.communityShare.enabled).toBe(false);
        expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
        expect(plugin.settings.communityShare.connection.secretId).toBeUndefined();
        expect(plugin.settings.communityShare.publishHistory.at(-1)?.action).toBe('disconnect');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('clears local connection state when the local secret is missing, without calling the server', async () => {
        // A vault that lost its secret must still be able to escape "Connected".
        const { plugin } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        // Intentionally do NOT seed the connection secret — it is missing.
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl');

        const result = await disconnectCommunityShare(plugin as never);

        expect(mockedRequestUrl).not.toHaveBeenCalled();
        expect(result.ok).toBe(true);
        expect(plugin.settings.communityShare.enabled).toBe(false);
        expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
        expect(plugin.settings.communityShare.connection.secretId).toBeUndefined();
        expect(plugin.settings.communityShare.publishHistory.at(-1)?.action).toBe('disconnect');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('clears local connection state even when the disconnect server call returns a malformed body', async () => {
        // Best-effort server call: an unexpected 2xx body must not strand the
        // vault in a permanent "Connected" state.
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ unexpected: 'shape' })
        } as never);

        const result = await disconnectCommunityShare(plugin as never);

        expect(result.ok).toBe(true);
        expect(secrets.has('rt-community-share-connection-secret')).toBe(false);
        expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
        expect(plugin.settings.communityShare.connection.secretId).toBeUndefined();
        expect(plugin.settings.communityShare.publishHistory.at(-1)?.action).toBe('disconnect');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('sends the campaign APR to the community site with the connection secret', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 2;
        settings.audience = 'public';
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');

        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true,
                status: 'private',
                teaser_level: 'ring',
                public_url: null,
                updated_at: '2026-07-04T12:00:00.000Z'
            })
        } as never);

        const result = await uploadAprToCommunity(plugin as never, {
            svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
            width: 480,
            height: 480,
            teaserLevel: 'ring',
            updateFrequency: 'daily',
            bookKey: 'book-1',
            campaignLabel: 'Newsletter'
        });

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        const body = JSON.parse(request.body) as Record<string, unknown>;
        expect(request.url).toContain('/community-apr-upload');
        expect(body.current_secret).toBe('rtcs_current-secret');
        expect(body.plugin_book_key).toBe('book-1');
        expect(body.project_id).toBeUndefined();
        expect(body.teaser_level).toBe('ring');
        expect(body.update_frequency).toBe('daily');
        expect(body.campaign_label).toBe('Newsletter');
        expect(result.status).toBe('private');
    });

    it('blocks APR upload while the sharing level is Private', async () => {
        const { plugin } = createPluginHarness();
        plugin.settings.communityShare.enabled = true;
        plugin.settings.communityShare.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };

        await expect(uploadAprToCommunity(plugin as never, {
            svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
            width: 480,
            height: 480,
            teaserLevel: 'ring',
            updateFrequency: 'manual',
            bookKey: 'book-1'
        })).rejects.toMatchObject({ code: 'sharing_level_required' });
    });

    it('runs book-list syncs one at a time, so an older answer never lands last', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        (plugin.settings as { books?: unknown }).books = [{ id: 'book-1', title: 'Night Book' }];
        const answer = (title: string) => ({
            status: 200,
            text: JSON.stringify({ ok: true, created: 0, updated: 1, projects: [{ id: 'p-1', book_key: 'book-1', title, visibility: 'private' }] })
        });
        let finishFirst: ((value: unknown) => void) | undefined;
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl')
            .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }) as never)
            .mockResolvedValueOnce(answer('Night Book') as never);

        const first = syncCommunityProjects(plugin as never);
        const second = syncCommunityProjects(plugin as never);
        await vi.waitFor(() => expect(finishFirst).toBeDefined());
        await new Promise(resolve => setTimeout(resolve, 0));
        // The second sync waits for the first to finish before it reads the books.
        expect(mockedRequestUrl).toHaveBeenCalledTimes(1);
        finishFirst?.(answer('Old Name'));
        await first;
        await second;
        expect(mockedRequestUrl).toHaveBeenCalledTimes(2);
        // The last answer is the one Publish shows.
        expect(communityBookFor(plugin as never, 'book-1')?.title).toBe('Night Book');
    });

    it('fails a book-list sync Community never answers after a minute, and runs the next one', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        (plugin.settings as { books?: unknown }).books = [{ id: 'book-1', title: 'Night Book' }];
        vi.useFakeTimers();
        try {
            const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl')
                .mockImplementationOnce(() => new Promise(() => undefined) as never)
                .mockResolvedValueOnce({
                    status: 200,
                    text: JSON.stringify({ ok: true, created: 0, updated: 1, projects: [{ id: 'p-1', book_key: 'book-1', title: 'Night Book', visibility: 'private' }] })
                } as never);
            const hung = syncCommunityProjects(plugin as never);
            const hungResult = hung.then(() => 'answered', (error: unknown) => error);
            const next = syncCommunityProjects(plugin as never);
            await vi.advanceTimersByTimeAsync(PROJECT_SYNC_TIMEOUT_MS - 1);
            expect(mockedRequestUrl).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(await hungResult).toMatchObject({ code: 'project_sync_timeout' });
            await expect(next).resolves.toMatchObject({ ok: true });
            expect(mockedRequestUrl).toHaveBeenCalledTimes(2);
            expect(communityBookFor(plugin as never, 'book-1')?.title).toBe('Night Book');
        } finally {
            vi.useRealTimers();
        }
    });

    it('sends only this computer’s edits and clears for the mapped book, until acknowledged', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = { status: 'connected', connectionId: 'conn-1', profileId: 'profile-1', projectId: 'p-1', secretId: 'rt.community-share.connection-secret' };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        const book = { id: 'book-1', title: 'First', publicDescription: 'New description' };
        Object.assign(plugin.settings, { books: [book, { id: 'book-2', title: 'Second' }] });
        settings.recognizedBookKeys = [{ profileId: 'profile-1', bookId: book.id, key: 'original' }];
        const requests: Record<string, unknown>[][] = [];
        vi.spyOn(obsidian, 'requestUrl').mockImplementation(async request => {
            requests.push(JSON.parse((request as { body: string }).body).projects);
            if (requests.length === 2) {
                book.publicDescription = '';
                requestDescriptionChange(plugin as never, book);
            }
            return { status: 200, text: JSON.stringify({
                ok: true, description_edits_supported: requests.length !== 1, updated: 1, created: 0,
                projects: [{ id: 'p-1', book_key: 'original', title: 'First', visibility: 'private' }]
            }) } as never;
        });
        requestDescriptionChange(plugin as never, book);
        for (let i = 0; i < 4; i++) await syncCommunityProjects(plugin as never);
        expect(requests.map(rows => rows[0].description_edit)).toEqual(['New description', 'New description', null, undefined]);
        expect(requests.every(rows => rows[0].book_key === 'original' && !('description_edit' in rows[1]))).toBe(true);
    });

    it('syncs Book Manager books as private community project shells', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        // Book 1's public name is its Title in Settings → Publish. Book 2 has
        // only an old Public label, which names it until Use as Title.
        Object.assign(plugin.app, bookDetailsVault({ 'Books/One': 'Public Title' }));
        (plugin.settings as { books?: unknown }).books = [
            {
                id: 'book-1',
                title: 'Private Draft Title',
                sourceFolder: 'Books/One',
                publicDescription: '  A pilot\n\ncrosses the sea.  ',
                // Per-book publishing targets ride along with each book.
                stageTargetDates: {
                    Zero: '2026-07-01',
                    Author: '2026-07-31',
                    House: 'not-a-date' // malformed -> sent as null (clears), never breaks the sync
                }
            },
            { id: 'book-2', title: 'Second Book', publicLabel: 'Old Public Label' },
            { id: 'book-3', title: 'Long Book', publicDescription: 'word '.repeat(200) },
            { id: 'book-4', title: 'Wave Book', publicDescription: 'abcd'.repeat(125).slice(0, 499) + '🌊🌊' }
        ];
        (plugin.settings as { enableZeroDraftMode?: unknown }).enableZeroDraftMode = true;

        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true,
                created: 2,
                updated: 0,
                projects: [
                    { id: 'p-1', book_key: 'book-1', title: 'Public Title', visibility: 'private' },
                    { id: 'p-2', book_key: 'book-2', title: 'Second Book', visibility: 'private' }
                ]
            })
        } as never);

        const result = await syncCommunityProjects(plugin as never);

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        const body = JSON.parse(request.body) as { projects: Array<Record<string, unknown>> };
        expect(request.url).toContain('/community-project-sync');
        expect(body.projects[0]).toEqual({
            book_key: 'book-1',
            rename_title: false,
            title: 'Public Title',
            // The Description from Book details shows with the book on
            // Community (Eric, 2026-12-11), cleaned to one line.
            initial_description: 'A pilot crosses the sea.',
            order_index: 0,
            // Each book carries its OWN targets; malformed/missing dates go as
            // null (clears server value), never as garbage.
            zero_target_date: '2026-07-01',
            author_target_date: '2026-07-31',
            house_target_date: null,
            press_target_date: null,
            // Zero-draft mode is a vault-global working mode -> active book only.
            zero_draft_mode: true
        });
        // A book with a Publish Title sends it, never its working title.
        expect(JSON.stringify(body)).not.toContain('Private Draft Title');
        // A book with no Title keeps its old Public label until Use as Title:
        // its Books name may be a private working name (review 2026-12-15).
        expect(body.projects[1].title).toBe('Old Public Label');
        expect(JSON.stringify(body)).not.toContain('Second Book');
        // The website's logline is its own field: the book list never sets it.
        expect(body.projects[0]).not.toHaveProperty('logline');
        // The initial value can only seed a new project.
        expect(body.projects[1].initial_description).toBeNull();
        expect(body.projects.every(row => !('description' in row) && !('description_edit' in row))).toBe(true);
        // Community keeps 500 characters; the plugin cuts it there first.
        expect(body.projects[2].initial_description).toHaveLength(500);
        // The cut counts characters, so an emoji at the edge stays whole.
        expect(body.projects[3].initial_description).toBe('abcd'.repeat(125).slice(0, 499) + '🌊');
        // A book with neither a Title nor a label sends its working title: the
        // contract's share-surfaces amendment stores every book as a PRIVATE
        // shell that only the author can see on My Books until they switch it
        // on there. See docs/engineering/standards/writing-session-privacy.md,
        // "On connection".
        expect(body.projects[2].title).toBe('Long Book');
        // Book Manager array order rides along so the website can mirror it.
        expect(body.projects[1].order_index).toBe(1);
        // A book without targets still sends its dates (as null) — the plugin
        // is the per-book source of truth — but not the active-only mode flag.
        expect(body.projects[1].zero_target_date).toBeNull();
        expect(body.projects[1].press_target_date).toBeNull();
        expect(body.projects[1]).not.toHaveProperty('zero_draft_mode');
        expect(result.created).toBe(2);

        // Settings → Publish says what Community shows, from this answer...
        expect(communityBookFor(plugin as never, 'book-1')).toEqual({ projectId: 'p-1', title: 'Public Title', visibility: 'private' });
        // ...only while this vault can send to that card. (The sync saved new settings.)
        const live = () => plugin.settings.communityShare;
        live().sharingPaused = true;
        expect(communityBookFor(plugin as never, 'book-1')).toBeUndefined();
        live().sharingPaused = false;
        expect(communityBookFor(plugin as never, 'book-1')).toBeDefined();
        live().connection = { ...live().connection, connectionId: 'conn-2' };
        expect(communityBookFor(plugin as never, 'book-1')).toBeUndefined();
        live().connection = { status: 'disconnected' } as never;
        expect(communityBookFor(plugin as never, 'book-1')).toBeUndefined();
    });

    describe('an old Public label in front of a different Title', () => {
        let connection = 0;
        const SEEN = { bookId: 'book-1', label: 'The Label', title: 'The Title', path: 'Books/One/000 Book Details.md' };
        /** One book. Community shows `shown` on its card, or has no card for it, and takes a rename. */
        const setup = (shown: string | undefined) => {
            const { plugin, secrets, local } = createPluginHarness();
            vi.clearAllMocks();
            const settings = plugin.settings.communityShare;
            settings.enabled = true;
            // Its own connection: the client remembers the names Community showed for each.
            settings.connection = { status: 'connected', connectionId: `label-${++connection}`, profileId: 'profile-1', projectId: 'p-1', secretId: 'rt.community-share.connection-secret' };
            secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
            const titles: Record<string, string | undefined> = { 'Books/One': 'The Title' };
            const book: { id: string; title: string; publicLabel?: string; sourceFolder: string } = { id: 'book-1', title: 'Draft', publicLabel: 'The Label', sourceFolder: 'Books/One' };
            Object.assign(plugin.app, bookDetailsVault(titles));
            Object.assign(plugin.settings, { books: [book] });
            Object.assign(plugin, { persistBookSettings: vi.fn(async () => undefined) });
            const state: { shown?: string; online: boolean; cards: boolean; disconnected?: boolean; visibility?: string } = { shown, online: true, cards: true };
            const sent: Array<{ title: string; rename_title: boolean; labelThen?: string }> = [];
            vi.spyOn(obsidian, 'requestUrl').mockImplementation(async request => {
                if (!state.online) throw new Error('offline');
                const { url, body } = request as { url: string; body: string };
                if (url.endsWith('community-share-context')) {
                    if (!state.cards) return { status: 503, text: '{}' } as never;
                    return { status: 200, text: JSON.stringify({ ok: true, connected_project_id: null, profile: null, projects: state.shown ? [{ id: 'p-1', plugin_book_key: 'book-1', title: state.shown, visibility: state.visibility ?? 'private' }] : [] }) } as never;
                }
                const rows = JSON.parse(body).projects;
                const row = rows.find((candidate: { book_key: string }) => candidate.book_key === 'book-1');
                if (!row) return { status: 200, text: JSON.stringify({ ok: true, created: 0, updated: 1, projects: rows.map((other: { book_key: string; title: string }) => ({ id: 'p-0', book_key: other.book_key, title: other.title, visibility: 'private' })) }) } as never;
                sent.push({ title: row.title, rename_title: row.rename_title, labelThen: book.publicLabel });
                if (state.disconnected && row.share_as_new_book !== true) return { status: 200, text: JSON.stringify({ ok: true, created: 0, updated: 0, projects: [], disconnected: [{ book_key: 'book-1', at: '2026-12-20T10:00:00.000Z' }] }) } as never;
                state.disconnected = false;
                if (row.rename_title || !state.shown) state.shown = row.title;
                return { status: 200, text: JSON.stringify({ ok: true, created: 0, updated: 1, projects: [{ id: 'p-1', book_key: 'book-1', title: state.shown, visibility: state.visibility ?? 'private' }] }) } as never;
            });
            return { plugin, local, titles, book, state, sent };
        };

        it.each([
            ['the label', 'The Label'],
            ['the Title', 'The Title'],
            ['another name', 'A Name Given On Community'],
        ])('sends no name of its own while Community shows %s, and nothing is forgotten', async (_what, shown) => {
            const { plugin, book, sent, state } = setup(shown);
            for (let sync = 0; sync < 2; sync++) await syncCommunityProjects(plugin as never);
            const row = { title: shown, rename_title: false, labelThen: 'The Label' };
            expect(sent).toEqual([row, row]);
            expect(state.shown).toBe(shown);
            expect(book.publicLabel).toBe('The Label');
        });

        it('holds a book Community has no card for, until the author chooses', async () => {
            const { plugin, book, sent } = setup(undefined);
            await syncCommunityProjects(plugin as never);
            expect(sent).toEqual([]);
            expect(heldBookNote(plugin as never)).toBe('Choose a public name in Publish.');
            await sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN);
            expect(sent).toEqual([{ title: 'The Title', rename_title: true, labelThen: 'The Label' }]);
            expect(book).not.toHaveProperty('publicLabel');
            expect(heldBookNote(plugin as never)).toBeNull();
        });

        it('says "Choose a public name in Publish." in the Mailbox and after Sync now, never "just now", when nothing was sent', async () => {
            const { plugin } = setup(undefined);
            const told: string[] = [];
            const notice = vi.spyOn(obsidian, 'Notice').mockImplementation(function (this: object, message: unknown) { told.push(String(message)); } as never);
            const mailbox = new CommunityMailbox(plugin as never);
            await mailbox.syncNow();
            notice.mockRestore();
            expect(told).toEqual(['Choose a public name in Publish.']);
            expect(mailbox.view().sync).toMatchObject({ status: 'pending', held: 'Choose a public name in Publish.' });
        });

        it('Send again, once told the book is disconnected on Community, sends it as a new book under its Title', async () => {
            const { plugin, book, state, sent } = setup(undefined);
            state.disconnected = true;
            await expect(sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN)).rejects.toMatchObject({ code: 'book_disconnected', message: expect.stringMatching(/^Disconnected from this vault on Radial Timeline Community on .*2026.*\. Click Send again to send it as a new book\.$/) });
            expect(book.publicLabel).toBe('The Label');
            await sendPublicTitle(plugin as never, 'book-1', 'The Title', { ...SEEN, asNewBook: true });
            expect(sent.map(row => row.title)).toEqual(['The Title', 'The Title']);
            expect(state.shown).toBe('The Title');
            expect(book).not.toHaveProperty('publicLabel');
        });

        it('Use as Title of a disconnected book points to Keep timeline updated, as it has no Send', async () => {
            const { plugin, titles, state } = setup(undefined);
            state.disconnected = true;
            titles['Books/One'] = 'The Label';
            await expect(sendPublicTitle(plugin as never, 'book-1', 'The Label', { ...SEEN, title: 'The Label' })).rejects.toThrow('Turn Keep timeline updated on');
        });

        it('an older failure leaves the Mailbox once Community answers and every book is held, and no sync is recorded', async () => {
            const { plugin, state } = setup(undefined);
            const mailbox = new CommunityMailbox(plugin as never);
            state.online = false;
            await expect(syncCommunityProjects(plugin as never)).rejects.toThrow();
            expect(mailbox.view().sync).toMatchObject({ status: 'failed' });
            state.online = true;
            await syncCommunityProjects(plugin as never);
            expect(mailbox.view().sync).toMatchObject({ status: 'pending', held: 'Choose a public name in Publish.' });
            const { connection } = plugin.settings.communityShare;
            expect([connection.bookListSyncError, connection.bookListSyncFailedAt, connection.bookListSyncedAt]).toEqual([undefined, undefined, undefined]);
        });

        // Another computer: the settings are there with the label gone, the note is not, or is an older one.
        it.each([undefined, 'An Older Title'])('a computer without the new note yet asks for no rename, so the card keeps its name (%s)', async title => {
            const { plugin, book, titles, state, sent } = setup('The Title');
            delete book.publicLabel;
            titles['Books/One'] = title;
            await syncCommunityProjects(plugin as never);
            expect(sent).toMatchObject([{ rename_title: false }]);
            expect(state.shown).toBe('The Title');
            expect(communityBookFor(plugin as never, 'book-1')?.title).toBe('The Title');
        });

        it('says it waits for the notes while a Title may still be unread', async () => {
            const { plugin, sent } = setup(undefined);
            const { metadataCache } = plugin.app as unknown as ReturnType<typeof bookDetailsVault>;
            const cached = metadataCache.getFileCache;
            metadataCache.getFileCache = () => null;
            await syncCommunityProjects(plugin as never);
            expect(sent).toEqual([]);
            expect(heldBookNote(plugin as never)).toContain('Updates held until Obsidian finishes reading Books/One/000 Book Details.md');
            metadataCache.getFileCache = cached;
            expect(heldBookNote(plugin as never)).toBe('Choose a public name in Publish.');
        });

        it.each([true, false])('never holds a book without a label, whether or not Community answers for the cards (%s)', async cards => {
            const { plugin, book, state } = setup(undefined);
            state.cards = cards;
            Object.assign(plugin.settings, { books: [{ id: 'book-0', title: 'Untitled Manuscript', sourceFolder: 'Books/On its way' }, book, { id: 'book-2', title: 'Third', sourceFolder: '' }] });
            await syncCommunityProjects(plugin as never);
            const lists = vi.mocked(obsidian.requestUrl).mock.calls.map(([request]) => request as { url: string; body: string }).filter(request => request.url.endsWith('community-project-sync'));
            expect(lists).toHaveLength(1);
            expect(JSON.parse(lists[0].body).projects).toMatchObject([{ title: 'Untitled Manuscript', order_index: 0 }, { title: 'Third', order_index: 2 }]);
            expect(heldBookNote(plugin as never)).toBe('Choose a public name in Publish.');
        });

        it('asks again for the report, as a card can have been made private since the last sync', async () => {
            const { plugin, state } = setup('The Label');
            state.visibility = 'public';
            await syncCommunityProjects(plugin as never);
            expect(communityBookFor(plugin as never, 'book-1')?.visibility).toBe('public');
            state.visibility = 'private';
            await loadBookCards(plugin as never, plugin.settings.books as never);
            expect(communityBookFor(plugin as never, 'book-1')?.visibility).toBe('public');
            await loadBookCards(plugin as never, plugin.settings.books as never, { askAgain: true });
            expect(communityBookFor(plugin as never, 'book-1')?.visibility).toBe('private');
        });

        /** Runs `change` while the plugin waits for the cards. */
        const whileCardsLoad = (change: () => void) => {
            const answer = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
            vi.mocked(obsidian.requestUrl).mockImplementation((async (request: { url: string }) => {
                if (request.url.endsWith('community-share-context')) change();
                return answer(request as never);
            }) as never);
        };

        it('posts the books as they are after the card lookup: none removed, none under an older name', async () => {
            const { plugin, book, sent } = setup('The Label');
            const others = [{ id: 'book-2', title: 'Removed', sourceFolder: '' }, { id: 'book-3', title: 'Older Name', sourceFolder: '' }];
            Object.assign(plugin.settings, { books: [book, ...others] });
            // Another computer's settings arrive.
            whileCardsLoad(() => { Object.assign(plugin.settings, { books: [{ ...book }, { ...others[1], title: 'Newer Name' }] }); });
            await syncCommunityProjects(plugin as never);
            const list = vi.mocked(obsidian.requestUrl).mock.calls.map(([request]) => request as { url: string; body: string }).find(request => request.url.endsWith('community-project-sync'))!;
            expect(JSON.parse(list.body).projects.map((row: { title: string }) => row.title)).toEqual(['The Label', 'Newer Name']);
            expect(sent).toHaveLength(1);
        });

        it.each<[string, (its: ReturnType<typeof setup>) => void]>([
            ['Title', its => { its.titles['Books/One'] = 'A Private New Title'; }],
            ['label', its => { its.book.publicLabel = 'Another Label'; }],
            ['book', its => { Object.assign(its.plugin.settings, { books: [] }); }],
        ])('Send posts nothing when the %s changed during the card lookup, and records no failed sync', async (_what, change) => {
            const its = setup('The Label');
            // A second book that only its card can name, so the cards are asked for.
            Object.assign(its.plugin.settings, { books: [its.book, { id: 'book-2', title: 'Other', publicLabel: 'https://example.com/private', sourceFolder: '' }] });
            whileCardsLoad(() => change(its));
            await expect(sendPublicTitle(its.plugin as never, 'book-1', 'The Title', SEEN)).rejects.toMatchObject({ code: 'book_changed' });
            expect(its.sent).toEqual([]);
            expect(its.plugin.settings.communityShare.connection.bookListSyncError).toBeUndefined();
        });

        it.each([['the Title of a labelled book', SEEN], ['a name with no old label', undefined]])('a Send that waited its turn stops when the vault was connected elsewhere meanwhile: %s', async (_what, choice) => {
            const { plugin, book, sent, local } = setup('The Label');
            if (!choice) delete book.publicLabel;
            const { connection } = plugin.settings.communityShare;
            const elsewhere = { ...connection, connectionId: `${connection.connectionId}-b`, profileId: 'profile-2' };
            const answer = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
            // An earlier sync is out; while it is, the author clicks Send and then connects another account.
            let release: () => void = () => undefined;
            const held = new Promise<void>(resolve => { release = resolve; });
            let posts = 0;
            vi.mocked(obsidian.requestUrl).mockImplementation((async (request: { url: string }) => {
                if (request.url.endsWith('community-project-sync') && posts++ === 0) await held;
                return answer(request as never);
            }) as never);
            const earlier = syncCommunityProjects(plugin as never);
            await vi.waitFor(() => expect(posts).toBe(1));
            const send = sendPublicTitle(plugin as never, 'book-1', 'The Title', choice).then(() => undefined, (error: unknown) => error);
            // Past the send's own look at the note.
            await new Promise(resolve => setTimeout(resolve, 0));
            plugin.settings.communityShare.connection = elsewhere;
            release();
            await earlier;
            expect(await send).toMatchObject({ code: 'connection_changed' });
            expect(posts).toBe(1);
            expect(sent).toHaveLength(1);
            expect([...local.keys()].filter(key => key.includes('title-edit:profile-2'))).toEqual([]);
            expect(plugin.settings.communityShare.connection.bookListSyncError).toBeUndefined();
        });

        it.each(['its note is read', 'its settings are saved'])('an answer clears and records nothing once the vault is connected elsewhere while %s', async when => {
            const { plugin, book, state, local } = setup('The Label');
            const others = [{ id: 'book-2', title: 'Second', sourceFolder: '' }, { id: 'book-3', title: 'Third', sourceFolder: '' }];
            Object.assign(plugin.settings, { books: [book, ...others] });
            const answered = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
            const disconnected = [{ book_key: 'book-3', at: '2026-12-20T10:00:00.000Z' }];
            vi.mocked(obsidian.requestUrl).mockImplementation((async (request: { url: string }) => {
                const response = await answered(request as never);
                if (!request.url.endsWith('community-project-sync')) return response;
                const body = JSON.parse(response.text) as { projects: unknown[] };
                return { status: 200, text: JSON.stringify({ ...body, projects: [...body.projects, { id: 'p-2', book_key: 'book-2', title: 'Second', visibility: 'private' }], disconnected }) };
            }) as never);
            // The other account has requests of its own waiting for the same books.
            const connectElsewhere = () => {
                const { connection } = plugin.settings.communityShare;
                plugin.settings.communityShare.connection = { ...connection, connectionId: `${connection.connectionId}-b`, profileId: 'profile-2' };
                for (const other of others) requestTitleChange(plugin as never, other as never, other.title);
            };
            const { vault } = plugin.app as unknown as ReturnType<typeof bookDetailsVault>;
            const read = vault.read;
            let answeredYet = false;
            const post = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
            vi.mocked(obsidian.requestUrl).mockImplementation((async (request: { url: string }) => {
                const response = await post(request as never);
                if (request.url.endsWith('community-project-sync')) answeredYet = true;
                return response;
            }) as never);
            if (when === 'its note is read') vault.read = async file => { if (answeredYet) { answeredYet = false; connectElsewhere(); } return read(file); };
            else Object.assign(plugin, { persistBookSettings: vi.fn(async () => { connectElsewhere(); }) });
            await sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN);
            expect(state.shown).toBe('The Title');
            // The label goes only when it was still this account's answer.
            expect(book.publicLabel).toBe(when === 'its note is read' ? 'The Label' : undefined);
            for (const other of others) expect(local.get(`rt.community-share.title-edit:profile-2:${other.id}`)).toBe(other.title);
            expect(plugin.settings.communityShare.connection.bookListSyncedAt).toBeUndefined();
            expect(communityBookFor(plugin as never, 'book-2')).toBeUndefined();
        });

        it('Use as Title sends nothing when the vault was connected elsewhere after the click', async () => {
            const its = setup('The Label');
            its.titles['Books/One'] = 'The Label';
            await expect(sendPublicTitle(its.plugin as never, 'book-1', 'The Label', { ...SEEN, title: 'The Label', connectionId: 'the-one-at-the-click' })).rejects.toMatchObject({ code: 'connection_changed' });
            expect(its.sent).toEqual([]);
        });

        it.each<[string, (its: ReturnType<typeof setup>) => void]>([
            ['gone and the Title is a link', its => { delete its.book.publicLabel; its.titles['Books/One'] = '[[Private/Draft|The Label]]'; }],
            ['gone', its => { delete its.book.publicLabel; }],
            ['kept, but the Title in the file is newer', its => { Object.assign(its.plugin.app.vault, { read: async () => '---\nClass: BookMeta\nBook:\n  title: Newer in the file\n---\n' }); }],
        ])('Use as Title posts nothing when the label is %s, though Obsidian still shows the same name', async (_what, change) => {
            const its = setup(undefined);
            its.titles['Books/One'] = 'The Label';
            Object.assign(its.plugin.settings, { books: [its.book, { id: 'book-2', title: 'Other', publicLabel: 'https://example.com/private', sourceFolder: '' }] });
            whileCardsLoad(() => change(its));
            await expect(sendPublicTitle(its.plugin as never, 'book-1', 'The Label', { ...SEEN, title: 'The Label' })).rejects.toMatchObject({ code: 'book_changed' });
            expect(its.sent).toEqual([]);
        });

        it('says why nothing was sent when the only book needs its card and Community can\'t be asked', async () => {
            const { plugin, state, sent } = setup('The Label');
            state.cards = false;
            await expect(syncCommunityProjects(plugin as never)).rejects.toThrow();
            expect(sent).toEqual([]);
        });

        it.each(['[Public](https://example.com/private(a(b)c))', '[Public](https://example.com/a\\)private)', '[[Private Drafts/Night', 'https://example.com/private'])('holds a book whose label has a link left in it: %s', async label => {
            const { plugin, book, titles, sent } = setup(undefined);
            book.publicLabel = label;
            for (const title of [undefined, 'The Title', label]) {
                titles['Books/One'] = title;
                await syncCommunityProjects(plugin as never);
            }
            expect(sent).toEqual([]);
        });

        it('a label another computer brings back is kept, and undoes nothing on Community', async () => {
            const { plugin, book, sent, state } = setup('The Label');
            await sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN);
            expect(book).not.toHaveProperty('publicLabel');
            // A settings file from a computer that had not seen the click.
            book.publicLabel = 'Another Label';
            await syncCommunityProjects(plugin as never);
            expect(sent.at(-1)).toEqual({ title: 'The Title', rename_title: false, labelThen: 'Another Label' });
            expect(state.shown).toBe('The Title');
            expect(book.publicLabel).toBe('Another Label');
        });

        it('a rename to the Title that is waiting stays put until the author chooses', async () => {
            const { plugin, book, sent } = setup('The Label');
            requestTitleChange(plugin as never, book as never, 'The Title');
            await syncCommunityProjects(plugin as never);
            expect(sent).toMatchObject([{ title: 'The Label', rename_title: false }]);
            expect(book.publicLabel).toBe('The Label');
            // The click came from another computer, with its settings.
            delete book.publicLabel;
            await syncCommunityProjects(plugin as never);
            expect(sent[1]).toMatchObject({ title: 'The Title', rename_title: true });
        });

        it.each([
            ['Title', (titles: Record<string, string | undefined>) => { titles['Books/One'] = 'A Private New Title'; }],
            ['label', (_titles: object, book: { publicLabel?: string }) => { book.publicLabel = 'Another Label'; }],
        ])('Send keeps the label when the %s changes before Community answers', async (_what, change) => {
            const { plugin, book, titles, state, sent } = setup('The Label');
            const post = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
            vi.mocked(obsidian.requestUrl).mockImplementation((async (request: never) => { change(titles, book); return post(request); }) as never);
            await sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN);
            expect(state.shown).toBe('The Title');
            expect(book.publicLabel).toBeDefined();
            expect(pluginBookTitle(plugin as never, book)).toBe('The Title');
            // Nothing but a new click removes it: not the next syncs either.
            const kept = book.publicLabel!;
            for (let sync = 0; sync < 2; sync++) {
                await syncCommunityProjects(plugin as never);
                expect(book.publicLabel).toBe(kept);
                expect(sent.at(-1)).toMatchObject({ title: 'The Title', rename_title: false });
            }
            vi.mocked(obsidian.requestUrl).mockImplementation(post);
            const title = titles['Books/One']!;
            await sendPublicTitle(plugin as never, 'book-1', title, { ...SEEN, label: kept, title });
            expect(book).not.toHaveProperty('publicLabel');
        });

        it('Send keeps the label until Community has the Title', async () => {
            const { plugin, book, state, sent } = setup('The Label');
            state.online = false;
            await expect(sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN)).rejects.toThrow();
            expect(book.publicLabel).toBe('The Label');
            state.online = true;
            await syncCommunityProjects(plugin as never);
            expect(sent[0]).toEqual({ title: 'The Label', rename_title: false, labelThen: 'The Label' });
            await sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN);
            expect(sent[1]).toEqual({ title: 'The Title', rename_title: true, labelThen: 'The Label' });
            expect(book).not.toHaveProperty('publicLabel');
        });

        it('Send of a book Community doesn\'t list leaves no request when it fails', async () => {
            const { plugin, book, state, sent, local } = setup(undefined);
            state.online = false;
            await expect(sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN)).rejects.toThrow();
            state.online = true;
            await syncCommunityProjects(plugin as never);
            expect(sent).toEqual([]);
            expect(book.publicLabel).toBe('The Label');
            expect([...local.values()]).not.toContain('The Title');
        });

        /** Use as Title, once the note holds the label. */
        const useAsTitle = async ({ plugin, book, titles }: ReturnType<typeof setup>) => {
            const { metadataCache } = plugin.app as unknown as ReturnType<typeof bookDetailsVault>;
            metadataCache.on = ((_event: string, run: (file: { path: string }) => void) => { queueMicrotask(() => run({ path: SEEN.path })); return {}; }) as never;
            titles['Books/One'] = book.publicLabel;
            await publishTitleSaved(plugin as never, book as never, { path: SEEN.path } as never, book.publicLabel!, { ...SEEN, title: book.publicLabel });
        };

        it.each(['An Old Name', undefined])('Use as Title offline, then a start before the notes are read: the Books name never goes (Community shows %s)', async shown => {
            const its = setup(shown);
            const { plugin, book, state, sent } = its;
            state.online = false;
            await useAsTitle(its);
            expect(book.publicLabel).toBe('The Label');
            state.online = true;
            const { metadataCache } = plugin.app as unknown as ReturnType<typeof bookDetailsVault>;
            const cached = metadataCache.getFileCache;
            metadataCache.getFileCache = () => null;
            await syncCommunityProjects(plugin as never);
            expect(sent.map(row => row.title)).toEqual(shown ? [shown] : []);
            metadataCache.getFileCache = cached;
            await syncCommunityProjects(plugin as never);
            expect(sent.at(-1)).toEqual({ title: 'The Label', rename_title: true, labelThen: 'The Label' });
            // Community has it: only now is the label gone.
            expect(book).not.toHaveProperty('publicLabel');
        });

        it('a name with a link in it keeps its label, so the link never goes', async () => {
            const its = setup(undefined);
            its.book.publicLabel = '[[Private/nb|The Night]]';
            its.titles['Books/One'] = its.book.publicLabel;
            await sendPublicTitle(its.plugin as never, 'book-1', 'The Night', { ...SEEN, label: its.book.publicLabel, title: its.book.publicLabel });
            await syncCommunityProjects(its.plugin as never);
            expect(its.sent.map(row => row.title)).toEqual(['The Night', 'The Night']);
            expect(its.book.publicLabel).toBe('[[Private/nb|The Night]]');
        });

        it('a book list that timed out while it asked for the cards posts nothing later', async () => {
            const { plugin, sent } = setup('The Label');
            const answer = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
            let cardsArrive!: () => void;
            vi.mocked(obsidian.requestUrl).mockImplementation((async (request: { url: string }) => {
                if (request.url.endsWith('community-share-context')) await new Promise<void>(resolve => { cardsArrive = resolve; });
                return answer(request as never);
            }) as never);
            vi.useFakeTimers();
            try {
                const failed = expect(syncCommunityProjects(plugin as never)).rejects.toThrow();
                await vi.advanceTimersByTimeAsync(PROJECT_SYNC_TIMEOUT_MS + 1);
                await failed;
                cardsArrive();
                await vi.advanceTimersByTimeAsync(10);
            } finally { vi.useRealTimers(); }
            expect(sent).toEqual([]);
        });

        it('Send refuses a Title that changed since the button was drawn', async () => {
            const { plugin, book, titles, sent } = setup('The Label');
            titles['Books/One'] = 'A Private New Title';
            await expect(sendPublicTitle(plugin as never, 'book-1', 'The Title', SEEN)).rejects.toThrow('The book changed.');
            expect(sent).toEqual([]);
            expect(book.publicLabel).toBe('The Label');
        });
    });

    it('names each book whose Description Community refused, so the author can edit it', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        (plugin.settings as { books?: unknown }).books = [{ id: 'book-1', title: 'Rings', publicDescription: 'Refused words.' }];
        const message = "Community can't show this book's Description. Edit it in Book details in Radial Timeline.";
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true, description_edits_supported: true, created: 0, updated: 1,
                projects: [{ id: 'p-1', book_key: 'book-1', title: 'Rings', visibility: 'private' }],
                descriptions_refused: [{ book_key: 'book-1', title: 'Rings', message }]
            })
        } as never);
        const notices: string[] = [];
        const noticeSpy = vi.spyOn(obsidian, 'Notice').mockImplementation(function (this: unknown, text: unknown) {
            notices.push(String(text));
            return this as never;
        } as never);

        await syncCommunityProjects(plugin as never);
        // The list syncs many times a day: the book is named once.
        await syncCommunityProjects(plugin as never);

        expect(notices).toEqual([`“Rings”: ${message}`]);
        // A refusal after each deliberate rewrite still needs its own notice.
        const book = plugin.settings.books![0];
        for (const text of ['First rewrite', 'Second rewrite']) {
            book.publicDescription = text;
            requestDescriptionChange(plugin as never, book);
            await syncCommunityProjects(plugin as never);
            await syncCommunityProjects(plugin as never);
        }
        expect(notices).toEqual(Array(3).fill(`“Rings”: ${message}`));
        // The sync itself succeeded: nothing is recorded as a failure.
        expect(plugin.settings.communityShare.connection.bookListSyncError).toBeUndefined();
        noticeSpy.mockRestore();
    });

    it('sends two weeks of daily aggregates when the standing share is active at the progress level', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.scheduledPublishEnabled = true;
        settings.fieldPolicy['activity.words_added'] = true;
        // Season backfill already confirmed for this connection: this is the
        // normal 14-day sync.
        settings.dailyBackfill = {
            version: COMMUNITY_DAILY_BACKFILL_VERSION,
            profileId: 'profile-1',
            connectionId: 'conn-1',
            wordsIncluded: true
        };
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        const now = new Date();
        const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({
            getSettings: () => ({
                records: [{
                    id: 'session-1',
                    mode: 'drafting',
                    startedAt: `${todayKey}T09:00:00.000Z`,
                    endedAt: `${todayKey}T10:03:00.000Z`,
                    sessionDate: todayKey,
                    elapsedMs: 63 * 60000,
                    wordsAdded: 1234
                }]
            })
        });

        await learnReportBook(plugin);
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true, upserted: 14 })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        expect(request.url).toContain('/community-daily-sync');
        const body = JSON.parse(request.body) as {
            connection_id: string;
            current_secret: string;
            days: Array<Record<string, unknown>>;
            hour_mode_mix: Record<string, { drafting: number; revising: number; planning: number }>;
        };
        expect(body.connection_id).toBe('conn-1');
        expect(body.current_secret).toBe('rtcs_current-secret');
        expect(body.days).toHaveLength(14);
        const todayEntry = body.days.at(-1);
        expect(todayEntry?.date).toBe(todayKey);
        expect(todayEntry?.minutes_total).toBe(65);
        expect(todayEntry?.words_added).toBe(1250);
        expect(todayEntry?.words_logged).toBe(1250);
        expect(todayEntry?.session_count).toBe(1);
        expect(todayEntry?.mode_mix).toEqual({ drafting: 100 });
        expect(todayEntry?.scenes_completed_by_stage).toEqual({ Zero: 0, Author: 0, House: 0, Press: 0 });
        // Companion trailing-28-day hour x mode rollup rides the same sync,
        // same tier-4 gate, no separate opt-in.
        const startHour = new Date(`${todayKey}T09:00:00.000Z`).getHours();
        expect(body.hour_mode_mix[String(startHour)]).toEqual({ drafting: 63, revising: 0, planning: 0 });
        expect(Object.keys(body.hour_mode_mix)).toHaveLength(1);
        // Aggregates only — no session ids, paths, or timestamps on the wire.
        expect(request.body).not.toContain('session-1');
        expect(request.body).not.toContain('T09:00');
    });

    it('never sends daily aggregates below the progress sharing level', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 2;
        settings.audience = 'public';
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl');

        await syncCommunityDailyIfEligible(plugin as never);

        expect(mockedRequestUrl).not.toHaveBeenCalled();
    });

    it('sends no daily totals to another account connected while the report was on its way', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        Object.assign(plugin.settings.communityShare, { enabled: true, tier: 4, audience: 'public', vaultId: `rtv_${'v'.repeat(32)}` });
        const connection = { status: 'connected' as const, connectionId: 'conn-2', profileId: 'profile-2', projectId: 'project-1', secretId: 'rt.community-share.connection-secret' };
        plugin.settings.communityShare.connection = connection;
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        await learnReportBook(plugin);
        (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({ getSettings: () => ({ records: [] }) });
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true }) } as never);
        request.mockClear();
        await syncCommunityDailyIfEligible(plugin as never, { ...connection, connectionId: 'conn-1', profileId: 'profile-1' });
        expect(request).not.toHaveBeenCalled();
        await syncCommunityDailyIfEligible(plugin as never, connection);
        expect(request).toHaveBeenCalled();
    });

    it('stops scheduled sharing when the daily sync hits a standing-authorization failure', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.scheduledPublishEnabled = true;
        settings.vaultId = `rtv_${'v'.repeat(32)}`;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({
            getSettings: () => ({ records: [] })
        });
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 403,
            text: JSON.stringify({ error: { code: 'connection_not_active', message: 'Share is not active.' } })
        } as never);

        await expect(syncCommunityDailyIfEligible(plugin as never)).resolves.toBeUndefined();

        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(false);
        expect(plugin.settings.communityShare.publishHistory.at(-1)).toMatchObject({
            action: 'sync',
            status: 'failed'
        });
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('reads the canonical website share context with the connection secret', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');

        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true,
                connected_project_id: 'project-1',
                profile: { handle: 'eric', display_name: 'Eric', avatar_url: null, member_role: 'author' },
                projects: [{
                    id: 'project-1',
                    plugin_book_key: 'book-1',
                    title: 'Website Canonical Title',
                    logline: 'Website logline.',
                    status: 'querying',
                    genre_l1: 'Fiction',
                    genre_l2: 'Science Fiction',
                    genre_l3: null,
                    custom_genre_label: 'Solarpunk noir',
                    visibility: 'public'
                }]
            })
        } as never);

        const result = await fetchCommunityShareContext(plugin as never);

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        const body = JSON.parse(request.body) as Record<string, unknown>;
        expect(request.url).toContain('/community-share-context');
        expect(body).toEqual({ connection_id: 'conn-1', current_secret: 'rtcs_current-secret' });
        expect(result.profile?.display_name).toBe('Eric');
        expect(result.projects[0]?.title).toBe('Website Canonical Title');
        expect(result.projects[0]?.status).toBe('querying');
    });

    it('surfaces a clear error when the website context cannot be loaded', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 401,
            text: JSON.stringify({ error: { code: 'connection_secret_invalid', message: 'The current connection secret is not valid.' } })
        } as never);

        await expect(fetchCommunityShareContext(plugin as never))
            .rejects
            .toMatchObject({ code: 'connection_secret_invalid' });
    });
});

describe('Community mailbox client', () => {
    function connectedHarness() {
        const harness = createPluginHarness();
        vi.clearAllMocks();
        const settings = harness.plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: null,
            secretId: 'rt.community-share.connection-secret'
        };
        harness.secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        return harness;
    }
    const mailboxBody = { ok: true, support_unread: 2, replies: { count: 1, latest_post_id: '55555555-5555-4555-8555-555555555555' }, desk_lamp_invites: 1, admin: null };

    it('reads the mailbox with only the connection id and secret, even while sharing is paused', async () => {
        const { plugin } = connectedHarness();
        plugin.settings.communityShare.sharingPaused = true;
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify(mailboxBody)
        } as never);

        const result = await fetchCommunityMailbox(plugin as never);

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        expect(request.url).toContain('/community-mailbox');
        expect(JSON.parse(request.body)).toEqual({ connection_id: 'conn-1', current_secret: 'rtcs_current-secret' });
        expect(result).toEqual(mailboxBody);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('sends no book shells once the author chooses Private (Eric, 2026-10-03)', async () => {
        const { plugin } = connectedHarness();
        plugin.settings.communityShare.enabled = false; // the author chose Private
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        await expect(syncCommunityProjects(plugin as never)).rejects.toMatchObject({ code: 'connection_required' });
        await syncCommunityProjectsIfConnected(plugin as never);
        expect(request).not.toHaveBeenCalled();
    });

    it('reads at the Private level too: choosing Private stops sharing, not reading your replies', async () => {
        const { plugin } = connectedHarness();
        plugin.settings.communityShare.enabled = false;
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify(mailboxBody) } as never);
        await expect(fetchCommunityMailbox(plugin as never)).resolves.toEqual(mailboxBody);
    });

    it('never calls the server for a vault that is not connected', async () => {
        const { plugin } = createPluginHarness();
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        await expect(fetchCommunityMailbox(plugin as never)).rejects.toMatchObject({ code: 'connection_required' });
        expect(request).not.toHaveBeenCalled();
    });

    it.each([
        ['a count without a question', { replies: { count: 2, latest_post_id: null } }],
        ['a question id that is not a UUID', { replies: { count: 1, latest_post_id: '../admin' } }],
        ['a yes/no instead of a count', { support_unread: true }],
        ['no Desk Lamp invite count', { desk_lamp_invites: undefined }],
    ])('rejects a malformed answer: %s', async (_name, patch) => {
        const { plugin } = connectedHarness();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
            status: 200,
            text: JSON.stringify({ ...mailboxBody, ...patch })
        } as never);
        await expect(fetchCommunityMailbox(plugin as never)).rejects.toMatchObject({ code: 'invalid_response' });
    });

    it('passes server refusals through', async () => {
        const { plugin } = connectedHarness();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
            status: 409,
            text: JSON.stringify({ error: { code: 'connection_disconnected', message: 'This connection has been disconnected.' } })
        } as never);
        await expect(fetchCommunityMailbox(plugin as never))
            .rejects
            .toMatchObject({ code: 'connection_disconnected', message: 'This connection has been disconnected.' });
    });
});

describe('syncDeskLamps', () => {
    const FRIEND = '11111111-1111-4111-8111-111111111111';
    const LIGHT = { state: 'lit' as const, mode: 'drafting' as const, lit_at: '2026-10-04T09:10:00.000Z', audience: [FRIEND] };
    const deskLampsBody = {
        ok: true,
        light: { state: 'lit', audience: [FRIEND] },
        lamps: [{ profile_id: FRIEND, handle: 'maya', display_name: 'Maya Chen' }],
        lit: [{ profile_id: FRIEND, handle: 'maya', display_name: 'Maya Chen', place: 'Portland', state: 'lit', mode: 'drafting', lit_at: '2026-10-04T09:10:00Z' }],
        invites_received: 1
    };

    // A connected vault at the Private level (Community off): Desk Lamps works there (D12).
    function privateLevelHarness() {
        const harness = createPluginHarness();
        vi.clearAllMocks();
        harness.plugin.settings.communityShare.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: null,
            secretId: 'rt.community-share.connection-secret'
        };
        harness.secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        return harness;
    }

    const ok = () => vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify(deskLampsBody) } as never);
    const sentBody = (mock: ReturnType<typeof ok>) => JSON.parse((mock.mock.calls[0]?.[0] as { body: string }).body) as Record<string, unknown>;

    it('reads with only the connection id and secret, at the Private level', async () => {
        const { plugin } = privateLevelHarness();
        const request = ok();
        const result = await syncDeskLamps(plugin as never);
        expect((request.mock.calls[0]?.[0] as { url: string }).url).toContain('/community-desk-lamps');
        expect(sentBody(request)).toEqual({ connection_id: 'conn-1', current_secret: 'rtcs_current-secret' });
        expect(result).toEqual(deskLampsBody);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('sends the lamp as given, and null to turn it off', async () => {
        const { plugin } = privateLevelHarness();
        let request = ok();
        await syncDeskLamps(plugin as never, LIGHT);
        expect(sentBody(request)).toEqual({ connection_id: 'conn-1', current_secret: 'rtcs_current-secret', light: LIGHT });
        request.mockClear();
        request = ok();
        await syncDeskLamps(plugin as never, null);
        expect(sentBody(request)).toEqual({ connection_id: 'conn-1', current_secret: 'rtcs_current-secret', light: null });
    });

    it('while sharing is paused, reads and turns off but never lights', async () => {
        const { plugin } = privateLevelHarness();
        plugin.settings.communityShare.sharingPaused = true;
        const request = ok();
        await expect(syncDeskLamps(plugin as never, LIGHT)).rejects.toMatchObject({ code: 'sharing_paused' });
        expect(request).not.toHaveBeenCalled();
        await syncDeskLamps(plugin as never, null);
        await syncDeskLamps(plugin as never);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('never calls the server for a vault that is not connected', async () => {
        const { plugin } = createPluginHarness();
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        await expect(syncDeskLamps(plugin as never)).rejects.toMatchObject({ code: 'connection_required' });
        expect(request).not.toHaveBeenCalled();
    });

    it.each([
        ['a lit lamp with an exact-millisecond start', { lit: [{ ...deskLampsBody.lit[0], lit_at: '2026-10-04T09:10:00.123Z' }] }],
        ['a lit lamp in an unknown state', { lit: [{ ...deskLampsBody.lit[0], state: 'idle' }] }],
        ['a friend whose id is not a UUID', { lamps: [{ profile_id: '../admin', handle: 'x', display_name: 'X' }] }],
        ['an invite count that is not a count', { invites_received: -1 }],
    ])('rejects a malformed answer: %s', async (_name, patch) => {
        const { plugin } = privateLevelHarness();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({ status: 200, text: JSON.stringify({ ...deskLampsBody, ...patch }) } as never);
        await expect(syncDeskLamps(plugin as never)).rejects.toMatchObject({ code: 'invalid_response' });
    });

    it('passes server refusals through', async () => {
        const { plugin } = privateLevelHarness();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
            status: 409,
            text: JSON.stringify({ error: { code: 'sharing_paused', message: "Sharing is paused, so your lamp can't be lit." } })
        } as never);
        await expect(syncDeskLamps(plugin as never, LIGHT)).rejects.toMatchObject({ code: 'sharing_paused' });
    });
});

describe('fileBugReportToCommunity', () => {
    const REQUEST_ID = '44444444-4444-4444-8444-444444444444';
    const answer = { request: { id: REQUEST_ID, kind: 'bug' }, screenshots: 1 };

    // A connected vault at the Private level (Community off), sharing paused:
    // a bug report shares nothing, so it still goes.
    function privatePausedHarness() {
        const harness = createPluginHarness();
        vi.clearAllMocks();
        harness.plugin.settings.communityShare.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: null,
            secretId: 'rt.community-share.connection-secret'
        };
        harness.plugin.settings.communityShare.sharingPaused = true;
        harness.secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        return harness;
    }

    it('files the report with its view, error text and screenshot, at the Private level while paused', async () => {
        const { plugin } = privatePausedHarness();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 201, text: JSON.stringify(answer) } as never);
        const filed = await fileBugReportToCommunity(plugin as never, {
            description: '  Spacing is lost after a sync.  ',
            errorText: '  TypeError: spacing  ',
            view: 'inquiry',
            screenshot: { type: 'image/png', base64: 'iVBORw0KGgo=' }
        });
        expect(filed).toEqual({ requestId: REQUEST_ID, screenshots: 1 });
        const call = request.mock.calls[0]?.[0] as { url: string; body: string; headers: Record<string, string> };
        expect(call.url).toContain('/community-support-plugin');
        expect(call.headers['X-RT-Client']).toContain('plugin=7.3.2');
        expect(JSON.parse(call.body)).toEqual({
            connection_id: 'conn-1',
            current_secret: 'rtcs_current-secret',
            description: 'Spacing is lost after a sync.',
            error_text: 'TypeError: spacing',
            view: 'inquiry',
            screenshot: { type: 'image/png', data: 'iVBORw0KGgo=' }
        });
    });

    it('leaves out an empty error text and a missing screenshot', async () => {
        const { plugin } = privatePausedHarness();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 201, text: JSON.stringify({ ...answer, screenshots: 0 }) } as never);
        await fileBugReportToCommunity(plugin as never, { description: 'Blank timeline.', errorText: '   ', view: 'timeline', screenshot: null });
        const body = JSON.parse((request.mock.calls[0]?.[0] as { body: string }).body) as Record<string, unknown>;
        expect(body).not.toHaveProperty('error_text');
        expect(body).not.toHaveProperty('screenshot');
        expect(body.view).toBe('timeline');
    });

    it('never calls the server for a vault that is not connected', async () => {
        const { plugin } = createPluginHarness();
        const request = vi.spyOn(obsidian, 'requestUrl');
        request.mockClear();
        await expect(fileBugReportToCommunity(plugin as never, { description: 'Blank timeline.', errorText: '', view: 'timeline', screenshot: null }))
            .rejects.toMatchObject({ code: 'connection_required' });
        expect(request).not.toHaveBeenCalled();
    });

    it('passes the server refusal and its message through', async () => {
        const { plugin } = privatePausedHarness();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
            status: 409,
            text: JSON.stringify({ error: { code: 'duplicate', message: 'You already sent this.' } })
        } as never);
        await expect(fileBugReportToCommunity(plugin as never, { description: 'Blank timeline.', errorText: '', view: 'timeline', screenshot: null }))
            .rejects.toMatchObject({ code: 'duplicate', message: 'You already sent this.' });
    });

    it('rejects an answer without the request id', async () => {
        const { plugin } = privatePausedHarness();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({ status: 201, text: JSON.stringify({ request: {}, screenshots: 0 }) } as never);
        await expect(fileBugReportToCommunity(plugin as never, { description: 'Blank timeline.', errorText: '', view: 'timeline', screenshot: null }))
            .rejects.toMatchObject({ code: 'invalid_response' });
    });
});

describe('standing-share exits: begin, pause, resume, session post', () => {
    it('beginCommunitySharing publishes, then turns the standing share on and unpaused', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify(publishedBody) } as never);

        const result = await beginCommunitySharing(plugin as never);

        expect(result.publish_id).toBe('publish-1');
        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(true);
        expect(plugin.settings.communityShare.sharingPaused).toBe(false);
        expect(plugin.saveSettings).toHaveBeenCalled();
    });

    it.each([
        ['connected to another account', (share: { connection: object }) => { Object.assign(share.connection, { connectionId: 'conn-other', profileId: 'profile-other' }); }],
        ['disconnected', (share: { connection: object }) => { Object.assign(share.connection, { status: 'disconnected' }); }],
        ['set to another level', (share: { connection: object }) => { Object.assign(share, { tier: 4 }); }],
        ['set to share another field', (share: { connection: object }) => { Object.assign((share as unknown as { fieldPolicy: object }).fieldPolicy, { 'activity.streak': true }); }],
    ])('beginCommunitySharing turns on no schedule when the vault was %s while the first report was on its way', async (_what, change) => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        plugin.settings.communityShare.scheduledPublishEnabled = false;
        const request = vi.spyOn(obsidian, 'requestUrl').mockImplementation((async () => {
            change(plugin.settings.communityShare);
            return { status: 200, text: JSON.stringify(publishedBody) };
        }) as never);
        request.mockClear();

        expect((await beginCommunitySharing(plugin as never)).publish_id).toBe('publish-1');

        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(false);
        // Nor does the daily activity go to the new connection.
        expect(request).toHaveBeenCalledOnce();
    });

    it('beginCommunitySharing leaves the schedule off when another account finishes connecting during the last save', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify(publishedBody) } as never);
        request.mockClear();
        plugin.saveSettings.mockImplementation(async () => {
            const share = plugin.settings.communityShare;
            if (share.scheduledPublishEnabled) Object.assign(share.connection, { connectionId: 'conn-other', profileId: 'profile-other' });
        });
        await beginCommunitySharing(plugin as never);
        expect(plugin.settings.communityShare).toMatchObject({ scheduledPublishEnabled: false, connection: { connectionId: 'conn-other' } });
        expect(request).toHaveBeenCalledOnce();
    });

    // Private means nothing of this report is public, however the two cross.
    const choosePrivate = (plugin: ReturnType<typeof createPluginHarness>['plugin']) => {
        Object.assign(plugin.settings.communityShare, buildCommunityShareModeUpdate('private'), { scheduledPublishEnabled: false });
    };
    const sentTo = (request: { mock: { calls: unknown[][] } }) => request.mock.calls
        .map(([sent]) => (sent as { url: string }).url.split('/').pop());

    it('takes the first report offline when Private was chosen while it was on its way', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        const request = vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url }: { url: string }) => {
            if (url.endsWith('community-share-publish')) choosePrivate(plugin);
            return { status: 200, text: JSON.stringify(url.endsWith('community-share-revoke') ? { ok: true, status: 'revoked', revoked_at: '2026-06-27T19:00:05.000Z' } : publishedBody) };
        }) as never);
        request.mockClear();

        await beginCommunitySharing(plugin as never);

        expect(sentTo(request)).toEqual(['community-share-publish', 'community-share-revoke']);
        const share = plugin.settings.communityShare as never;
        expect(latestReportState(share)).toBe('revoked');
        expect(share).toMatchObject({ enabled: false, tier: 0, scheduledPublishEnabled: false });
    });

    it('stays Private when the report cannot be taken offline, and the next sync takes it down', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url }: { url: string }) => {
            if (url.endsWith('community-share-revoke')) throw new Error('offline');
            choosePrivate(plugin);
            return { status: 200, text: JSON.stringify(publishedBody) };
        }) as never);

        await expect(beginCommunitySharing(plugin as never)).rejects.toMatchObject({ code: 'take_offline_failed' });

        expect(latestReportState(plugin.settings.communityShare as never)).toBe('live');
        expect(plugin.settings.communityShare).toMatchObject({ enabled: false, tier: 0, scheduledPublishEnabled: false });
        expect(plugin.settings.communityShare.lastError).toContain('still on Community');

        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true, status: 'revoked', revoked_at: '2026-06-27T19:00:05.000Z' }) } as never);
        request.mockClear();
        await syncCommunityShareIfDue(plugin as never);
        await syncCommunityShareIfDue(plugin as never);
        expect(sentTo(request)).toEqual(['community-share-revoke']);
        expect(latestReportState(plugin.settings.communityShare as never)).toBe('revoked');
        expect(plugin.settings.communityShare.lastError).toBeUndefined();
    });

    it('takes the report offline at Private even when saving that it was sent fails', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        const request = vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url }: { url: string }) => {
            if (url.endsWith('community-share-publish')) {
                choosePrivate(plugin);
                plugin.saveSettings.mockRejectedValueOnce(new Error('disk full'));
            }
            return { status: 200, text: JSON.stringify(url.endsWith('community-share-revoke') ? { ok: true, status: 'revoked', revoked_at: '2026-06-27T19:00:05.000Z' } : publishedBody) };
        }) as never);
        request.mockClear();
        await expect(beginCommunitySharing(plugin as never)).rejects.toThrow('disk full');
        expect(sentTo(request)).toEqual(['community-share-publish', 'community-share-revoke']);
    });

    it('takes a report offline once when the level menu and the send both find it', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        const before = normalizeCommunityShareSettings(plugin.settings.communityShare as never);
        const request = vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url }: { url: string }) => (
            { status: 200, text: JSON.stringify(url.endsWith('community-share-revoke') ? { ok: true, status: 'revoked' } : publishedBody) })) as never);
        await publishCommunityShareReport(plugin as never);
        request.mockClear();
        choosePrivate(plugin);

        await Promise.all([takeOfflineIfPrivate(plugin as never, before), takeOfflineIfPrivate(plugin as never, before)]);
        await takeOfflineIfPrivate(plugin as never, before);

        expect(sentTo(request)).toEqual(['community-share-revoke']);
    });

    it('beginCommunitySharing leaves the schedule off when another level is chosen during the last save', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify(publishedBody) } as never);
        request.mockClear();
        plugin.saveSettings.mockImplementation(async () => {
            const share = plugin.settings.communityShare;
            if (share.scheduledPublishEnabled) share.tier = 4;
        });
        await beginCommunitySharing(plugin as never);
        expect(plugin.settings.communityShare).toMatchObject({ scheduledPublishEnabled: false, tier: 4 });
        expect(request).toHaveBeenCalledOnce();
    });

    it('beginCommunitySharing keeps a pause made while the first report was on its way', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        vi.spyOn(obsidian, 'requestUrl').mockImplementation((async () => {
            Object.assign(plugin.settings.communityShare, { sharingPaused: true, scheduledPublishEnabled: false });
            return { status: 200, text: JSON.stringify(publishedBody) };
        }) as never);
        await beginCommunitySharing(plugin as never);
        expect(plugin.settings.communityShare).toMatchObject({ sharingPaused: true, scheduledPublishEnabled: false });
    });

    it('pauseCommunitySharing freezes every exit and records the pause', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        plugin.settings.communityShare.scheduledPublishEnabled = true;

        await pauseCommunitySharing(plugin as never);

        const share = plugin.settings.communityShare;
        expect(share.sharingPaused).toBe(true);
        expect(share.scheduledPublishEnabled).toBe(false);
        expect(share.publishHistory.at(-1)?.action).toBe('pause');
        expect(canPostSessionsToFeed(plugin as never)).toBe(false);
    });

    it('resumeCommunitySharing lifts the freeze, records the resume, and lets the syncs run', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness);
        const { plugin } = harness;
        await pauseCommunitySharing(plugin as never);
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify(publishedBody) } as never);

        await resumeCommunitySharing(plugin as never);

        const share = plugin.settings.communityShare;
        expect(share.sharingPaused).toBe(false);
        expect(share.scheduledPublishEnabled).toBe(true);
        expect(share.publishHistory.some(entry => entry.action === 'resume')).toBe(true);
        expect(canPostSessionsToFeed(plugin as never)).toBe(true);
        // Nothing the resume triggers may throw; the syncs own their failures.
        expect(request).toHaveBeenCalled();
    });

    it('resumeCommunitySharing sends nothing about the old book when Community has another one, or does not say', async () => {
        for (const answer of [{ ok: true, connected_project_id: 'project-2', profile: null, projects: [] }, null]) {
            const harness = createPluginHarness();
            await armReadyToPublish(harness, 4);
            const { plugin } = harness;
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await pauseCommunitySharing(plugin as never);
            const request = vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url }: { url: string }) => {
                if (!url.endsWith('community-share-context')) return { status: 200, text: JSON.stringify(publishedBody) };
                if (!answer) throw new Error('offline');
                return { status: 200, text: JSON.stringify(answer) };
            }) as never);
            request.mockClear();

            await resumeCommunitySharing(plugin as never);

            expect(plugin.settings.communityShare.connection.projectId).toBe(answer ? 'project-2' : 'project-1');
            expect(sentTo(request)).not.toContain('community-share-publish');
            expect(sentTo(request)).not.toContain('community-daily-sync');
        }
    });

    it('Level 4 keeps the session feed: it includes Level 3\'s writing activity', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness, 4);
        const { plugin } = harness;
        expect(canPostSessionsToFeed(plugin as never)).toBe(true);
        plugin.settings.communityShare.sceneTextLevel = true;
        expect(canPostSessionsToFeed(plugin as never)).toBe(true);
        // Level 2 does not share writing activity, so no feed.
        plugin.settings.communityShare.sceneTextLevel = false;
        plugin.settings.communityShare.tier = 2;
        expect(canPostSessionsToFeed(plugin as never)).toBe(false);
    });

    it('postSessionToCommunityFeed needs Level 3 and sends only the post body and stats', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness, 2);
        const { plugin } = harness;
        const post = { audience: 'community' as const, body: 'Drafted 500 words.', stats: { minutes: 30, words: 500, mode: 'drafting' as const } };

        await expect(postSessionToCommunityFeed(plugin as never, post)).rejects.toMatchObject({ code: 'sharing_level_required' });

        plugin.settings.communityShare.tier = 3;
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true }) } as never);
        await postSessionToCommunityFeed(plugin as never, post);

        const call = request.mock.calls.at(-1)?.[0] as { url: string; body: string };
        expect(call.url.endsWith('/community-session-post')).toBe(true);
        const sent = JSON.parse(call.body) as Record<string, unknown>;
        expect(sent).toEqual({
            connection_id: 'conn-1',
            current_secret: 'rtcs_current-secret',
            body: 'Drafted 500 words.',
            session: { minutes: 30, words: 500, mode: 'drafting' }
        });

        // With the session's book, its Book Manager id goes as plugin_book_key, and nothing else is added.
        await postSessionToCommunityFeed(plugin as never, { ...post, bookKey: 'book-2' });
        const withBook = JSON.parse((request.mock.calls.at(-1)?.[0] as { body: string }).body) as Record<string, unknown>;
        expect(withBook).toEqual({
            connection_id: 'conn-1',
            current_secret: 'rtcs_current-secret',
            body: 'Drafted 500 words.',
            session: { minutes: 30, words: 500, mode: 'drafting' },
            plugin_book_key: 'book-2'
        });
    });

    it('postSessionToCommunityFeed surfaces the server error code and treats a 2xx without ok as invalid', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness, 3);
        const { plugin } = harness;
        const post = { audience: 'community' as const, body: 'x', stats: { minutes: 1, mode: 'planning' as const } };
        const request = vi.spyOn(obsidian, 'requestUrl');

        request.mockResolvedValueOnce({ status: 403, text: JSON.stringify({ error: { code: 'scope_rejected', message: 'nope' } }) } as never);
        await expect(postSessionToCommunityFeed(plugin as never, post)).rejects.toMatchObject({ code: 'scope_rejected', message: 'nope' });

        request.mockResolvedValueOnce({ status: 200, text: JSON.stringify({ ok: false }) } as never);
        await expect(postSessionToCommunityFeed(plugin as never, post)).rejects.toMatchObject({ code: 'invalid_response' });
    });
});

// Activation without a book (decision 2026-09-23 "Community middle ground —
// membership without a vault", third finding): the server may confirm a
// connection with project_id null; the first project sync binds it and
// returns connection_project_id. Context and sync must run unbound; calls
// that attach data to a project refuse until the binding exists.
describe('Community Share activation without a book', () => {
    function connectUnbound(harness: ReturnType<typeof createPluginHarness>) {
        const { plugin, secrets } = harness;
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: null,
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        return settings;
    }

    it('accepts a confirm response with a null project and stores the connection with no bound project', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({
                connection_id: 'conn-1',
                connection_secret: 'rtcs_returned-secret',
                secret_expires_at: null,
                profile_id: 'profile-1',
                project_id: null,
                profile_display: 'Eric',
                project_title: null
            })
        } as never);

        const result = await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        expect(result.project_id).toBeNull();
        expect(result.project_title).toBeNull();
        expect(secrets.get('rt-community-share-connection-secret')).toBe('rtcs_returned-secret');
        const connection = plugin.settings.communityShare.connection;
        expect(connection.status).toBe('connected');
        expect(connection.connectionId).toBe('conn-1');
        expect(connection.profileId).toBe('profile-1');
        expect(connection.projectId).toBeNull();
        expect(plugin.settings.communityShare.enabled).toBe(true);
        expect(plugin.saveSettings).toHaveBeenCalled();
    });

    it('declares project-less activation support on every confirm request', async () => {
        const { plugin } = createPluginHarness();
        vi.clearAllMocks();
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({
                connection_id: 'conn-1',
                connection_secret: 'rtcs_returned-secret',
                secret_expires_at: null,
                profile_id: 'profile-1',
                project_id: null,
                profile_display: 'Eric',
                project_title: null
            })
        } as never);

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body: string; url: string };
        const body = JSON.parse(request.body) as Record<string, unknown>;
        expect(request.url).toContain('/community-activation-confirm');
        expect(body.supports_projectless_activation).toBe(true);
        expect(Object.keys(body).sort()).toEqual([
            'activation_token',
            'plugin_installation_id_hash',
            'supports_add_computer',
            'supports_projectless_activation'
        ]);
    });

    it('surfaces the server message unchanged when the server demands a plugin update', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 409,
            text: JSON.stringify({
                error: {
                    code: 'plugin_update_required',
                    message: 'Update the Radial Timeline plugin to connect without a book.'
                }
            })
        } as never);

        await expect(confirmCommunityShareActivation(plugin as never, 'activation-token-from-website'))
            .rejects.toMatchObject({
                code: 'plugin_update_required',
                message: 'Update the Radial Timeline plugin to connect without a book.'
            });
        expect(secrets.has('rt-community-share-connection-secret')).toBe(false);
        expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('still rejects a confirm response whose project_id is missing rather than null', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 201,
            text: JSON.stringify({
                connection_id: 'conn-1',
                connection_secret: 'rtcs_returned-secret',
                secret_expires_at: null,
                profile_id: 'profile-1'
            })
        } as never);

        await expect(confirmCommunityShareActivation(plugin as never, 'activation-token-from-website'))
            .rejects.toMatchObject({ code: 'invalid_response' });
        expect(secrets.has('rt-community-share-connection-secret')).toBe(false);
        expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
    });

    it('loads the website share context for a connection with no bound project', async () => {
        const harness = createPluginHarness();
        connectUnbound(harness);
        const { plugin } = harness;
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true, connected_project_id: null, profile: null, projects: [] })
        } as never);

        const context = await fetchCommunityShareContext(plugin as never);

        const call = request.mock.calls[0]?.[0] as { url: string; body: string };
        expect(call.url).toContain('/community-share-context');
        expect(JSON.parse(call.body)).toEqual({ connection_id: 'conn-1', current_secret: 'rtcs_current-secret' });
        expect(context.connected_project_id).toBeNull();
    });

    function syncBody(connectionProjectId: string | null) {
        return {
            status: 200,
            text: JSON.stringify({
                ok: true,
                created: 1,
                updated: 0,
                projects: [{ id: 'p-1', book_key: 'book-1', title: 'Public Project Alias', visibility: 'private' }],
                connection_project_id: connectionProjectId
            })
        };
    }

    it('stores the project the server binds on the first sync', async () => {
        const harness = createPluginHarness();
        connectUnbound(harness);
        const { plugin } = harness;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(syncBody('p-1') as never);

        await syncCommunityProjects(plugin as never);

        expect(plugin.settings.communityShare.connection.projectId).toBe('p-1');
        expect(plugin.settings.communityShare.connection.connectionId).toBe('conn-1');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('keeps the binding the plugin already holds, and a ready preview, when the server reports the same one', async () => {
        const harness = createPluginHarness();
        const settings = connectUnbound(harness);
        settings.connection.projectId = 'p-1';
        settings.preview = { ...settings.preview, status: 'ready', previewHash: 'preview-hash', payloadHash: 'payload-hash' };
        const { plugin } = harness;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(syncBody('p-1') as never);

        await syncCommunityProjects(plugin as never);

        expect(plugin.settings.communityShare.connection.projectId).toBe('p-1');
        expect(plugin.settings.communityShare.preview.status).toBe('ready');
        // The one write is the sync's own record (bookListSyncedAt).
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('follows a book changed on the website: the next sync stores the new binding and stales a ready preview', async () => {
        const harness = createPluginHarness();
        const settings = connectUnbound(harness);
        settings.connection.projectId = 'p-1';
        settings.preview = { ...settings.preview, status: 'ready', previewHash: 'preview-hash', payloadHash: 'payload-hash' };
        const { plugin } = harness;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(syncBody('p-2') as never);

        await syncCommunityProjects(plugin as never);

        const live = plugin.settings.communityShare;
        expect(live.connection.projectId).toBe('p-2');
        expect(live.connection.connectionId).toBe('conn-1');
        expect(live.preview.status).toBe('stale');
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('keeps an unbound connection unbound when the server reports null', async () => {
        const harness = createPluginHarness();
        connectUnbound(harness);
        const { plugin } = harness;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(syncBody(null) as never);

        await syncCommunityProjects(plugin as never);

        expect(plugin.settings.communityShare.connection.projectId).toBeNull();
    });

    it('rejects a sync response whose connection_project_id is neither a string nor null', async () => {
        const harness = createPluginHarness();
        connectUnbound(harness).connection.projectId = 'p-1';
        const { plugin } = harness;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
            status: 200,
            text: JSON.stringify({ ok: true, created: 0, updated: 1, projects: [], connection_project_id: 42 })
        } as never);

        await expect(syncCommunityProjects(plugin as never)).rejects.toMatchObject({ code: 'invalid_response' });
        expect(plugin.settings.communityShare.connection.projectId).toBe('p-1');
        expect(plugin.settings.communityShare.connection.bookListSyncError).toBe('The project sync returned an unexpected response.');
    });

    it('leaves the connection unbound when an older server omits connection_project_id', async () => {
        const harness = createPluginHarness();
        connectUnbound(harness);
        const { plugin } = harness;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                ok: true,
                created: 1,
                updated: 0,
                projects: [{ id: 'p-1', book_key: 'book-1', title: 'Public Project Alias', visibility: 'private' }]
            })
        } as never);

        await syncCommunityProjects(plugin as never);

        expect(plugin.settings.communityShare.connection.projectId).toBeNull();
    });

    describe('book-list sync record (the Mailbox Community sync row)', () => {
        it('stamps the time of a successful sync and clears an earlier failure', async () => {
            const harness = createPluginHarness();
            const settings = connectUnbound(harness);
            settings.connection.bookListSyncedAt = '2026-10-01T00:00:00.000Z';
            settings.connection.bookListSyncError = 'Could not reach the Community website.';
            settings.connection.bookListSyncFailedAt = '2026-10-02T00:00:00.000Z';
            const { plugin } = harness;
            vi.clearAllMocks();
            vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce(syncBody(null) as never);
            const before = Date.now();

            await syncCommunityProjects(plugin as never);

            const connection = plugin.settings.communityShare.connection;
            expect(Date.parse(connection.bookListSyncedAt ?? '')).toBeGreaterThanOrEqual(before);
            expect(connection.bookListSyncError).toBeUndefined();
            expect(connection.bookListSyncFailedAt).toBeUndefined();
            expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
        });

        it('records why a sync failed and when, keeping the last success', async () => {
            const harness = createPluginHarness();
            const settings = connectUnbound(harness);
            settings.connection.bookListSyncedAt = '2026-10-01T00:00:00.000Z';
            const { plugin } = harness;
            vi.clearAllMocks();
            vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
                status: 503,
                text: JSON.stringify({ error: { code: 'unavailable', message: 'The Community website is resting.' } })
            } as never);
            const before = Date.now();

            await expect(syncCommunityProjects(plugin as never)).rejects.toMatchObject({ code: 'unavailable' });

            const connection = plugin.settings.communityShare.connection;
            expect(connection.bookListSyncError).toBe('The Community website is resting.');
            expect(Date.parse(connection.bookListSyncFailedAt ?? '')).toBeGreaterThanOrEqual(before);
            expect(connection.bookListSyncedAt).toBe('2026-10-01T00:00:00.000Z');
            expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
        });

        it('records neither this computer\'s missing or removed key nor a sync refused because the author chose Private', async () => {
            // The connection record syncs to the vault's other computers: a key
            // problem here must not show there as a failed sync.
            const missing = createPluginHarness();
            connectUnbound(missing);
            missing.secrets.clear();
            vi.clearAllMocks();
            await expect(syncCommunityProjects(missing.plugin as never)).rejects.toMatchObject({ code: 'connection_secret_missing' });
            expect(missing.plugin.settings.communityShare.connection.bookListSyncError).toBeUndefined();
            expect(missing.plugin.saveSettings).not.toHaveBeenCalled();

            const removed = createPluginHarness();
            connectUnbound(removed);
            vi.clearAllMocks();
            vi.spyOn(obsidian, 'requestUrl').mockResolvedValueOnce({
                status: 409,
                text: JSON.stringify({ error: { code: 'computer_removed', message: 'This computer was removed from Community. On My Books, under Plugin connection, choose Add a computer to this vault.' } })
            } as never);
            await expect(syncCommunityProjects(removed.plugin as never)).rejects.toMatchObject({ code: 'computer_removed' });
            expect(removed.plugin.settings.communityShare.connection.bookListSyncError).toBeUndefined();
            expect(removed.secrets.size).toBe(0);

            const privateLevel = createPluginHarness();
            connectUnbound(privateLevel).enabled = false;
            vi.clearAllMocks();
            await expect(syncCommunityProjects(privateLevel.plugin as never)).rejects.toMatchObject({ code: 'connection_required' });
            expect(privateLevel.plugin.settings.communityShare.connection.bookListSyncError).toBeUndefined();
            expect(privateLevel.plugin.saveSettings).not.toHaveBeenCalled();
        });

        it('drops an outcome for a connection that changed while the sync was out', async () => {
            const harness = createPluginHarness();
            connectUnbound(harness);
            const { plugin } = harness;
            vi.clearAllMocks();
            vi.spyOn(obsidian, 'requestUrl').mockImplementationOnce(async () => {
                plugin.settings.communityShare.connection = { status: 'disconnected' };
                return syncBody(null) as never;
            });

            await syncCommunityProjects(plugin as never);

            expect(plugin.settings.communityShare.connection.bookListSyncedAt).toBeUndefined();
            expect(plugin.saveSettings).not.toHaveBeenCalled();
        });

        it('starts a new connection without the old connection\'s record', async () => {
            const harness = createPluginHarness();
            const settings = connectUnbound(harness);
            settings.connection.bookListSyncedAt = '2026-10-01T00:00:00.000Z';
            settings.connection.bookListSyncError = 'Could not reach the Community website.';
            settings.connection.bookListSyncFailedAt = '2026-10-02T00:00:00.000Z';
            const { plugin } = harness;
            vi.clearAllMocks();
            vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
                status: 201,
                text: JSON.stringify({
                    connection_id: 'conn-2',
                    connection_secret: 'rtcs_returned-secret',
                    secret_expires_at: null,
                    profile_id: 'profile-1',
                    project_id: null,
                    profile_display: 'Eric',
                    project_title: null
                })
            } as never);

            await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

            const connection = plugin.settings.communityShare.connection;
            expect(connection.connectionId).toBe('conn-2');
            expect(connection.bookListSyncedAt).toBeUndefined();
            expect(connection.bookListSyncError).toBeUndefined();
            expect(connection.bookListSyncFailedAt).toBeUndefined();
        });
    });

    it('refuses an APR upload before a book is synced and bound, without calling the server', async () => {
        const harness = createPluginHarness();
        const settings = connectUnbound(harness);
        settings.tier = 2;
        settings.audience = 'public';
        const { plugin } = harness;
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl');

        await expect(uploadAprToCommunity(plugin as never, {
            svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
            width: 480,
            height: 480,
            teaserLevel: 'ring',
            updateFrequency: 'manual',
            bookKey: 'book-1'
        })).rejects.toMatchObject({
            code: 'project_required',
            message: 'Sync a book from Book Manager before sharing progress.'
        });
        expect(request).not.toHaveBeenCalled();
    });

    it('refuses a session feed post before the connection is bound to a book', async () => {
        const harness = createPluginHarness();
        await armReadyToPublish(harness, 3);
        const { plugin } = harness;
        plugin.settings.communityShare.connection.projectId = null;
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl');

        await expect(postSessionToCommunityFeed(plugin as never, {
            audience: 'community' as const,
            body: 'Drafted 500 words.',
            stats: { minutes: 30, words: 500, mode: 'drafting' as const }
        })).rejects.toMatchObject({ code: 'project_required' });
        expect(request).not.toHaveBeenCalled();
    });
});

describe('Community daily season backfill', () => {
    const CONFIRMED_CONN_1 = {
        version: COMMUNITY_DAILY_BACKFILL_VERSION,
        profileId: 'profile-1',
        connectionId: 'conn-1',
        wordsIncluded: true
    };

    function armDailySync(options: { backfill?: CommunityDailyBackfillRecord; wordsOn?: boolean } = {}) {
        const harness = createPluginHarness();
        const { plugin, secrets } = harness;
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.scheduledPublishEnabled = true;
        settings.fieldPolicy['activity.words_added'] = options.wordsOn !== false;
        settings.dailyBackfill = options.backfill;
        settings.vaultId = `rtv_${'v'.repeat(32)}`;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_current-secret');
        const now = new Date();
        const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({
            getSettings: () => ({
                records: [{
                    id: 'session-1',
                    mode: 'revising',
                    startedAt: `${todayKey}T09:00:00.000Z`,
                    endedAt: `${todayKey}T09:30:00.000Z`,
                    sessionDate: todayKey,
                    elapsedMs: 30 * 60000,
                    wordsAdded: 557
                }]
            })
        });
        return harness;
    }

    beforeEach(() => learnReportBook(armDailySync().plugin));

    function sentDays(mock: { mock: { calls: unknown[][] } }): Array<Array<Record<string, unknown>>> {
        return mock.mock.calls.map(call => (JSON.parse((call[0] as { body: string }).body) as { days: Array<Record<string, unknown>> }).days);
    }

    describe('the vault\'s own ID', () => {
        const COPY = 'rt-community-share-vault-id';
        const ID_A = `rtv_${'a'.repeat(32)}`;
        const ID_B = `rtv_${'B'.repeat(32)}`;
        type SentIds = { vault_id?: string; former_vault_id?: string; days: unknown[] };
        function arm(vaultId?: string, copy?: string) {
            const harness = armDailySync({ backfill: CONFIRMED_CONN_1 });
            harness.plugin.settings.communityShare.vaultId = vaultId;
            if (copy) harness.secrets.set(COPY, copy);
            const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true }) } as never);
            return { ...harness, request, sent: () => request.mock.calls.map(call => JSON.parse((call[0] as { body: string }).body) as SentIds) };
        }

        it('is made once, saved in the settings, and sent every time', async () => {
            const { plugin, secrets, sent } = arm();
            await syncCommunityDailyIfEligible(plugin as never);
            await syncCommunityDailyIfEligible(plugin as never);
            const id = plugin.settings.communityShare.vaultId;
            expect(id).toMatch(/^rtv_[A-Za-z0-9_-]{32}$/);
            expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
            expect(secrets.get(COPY)).toBe(id);
            expect(sent().map(body => [body.vault_id, body.former_vault_id])).toEqual([[id, undefined], [id, undefined]]);
        });

        it('comes from the settings on a computer that has never sent', async () => {
            const { plugin, sent } = arm(ID_A);
            await syncCommunityDailyIfEligible(plugin as never);
            expect(sent()[0]).toMatchObject({ vault_id: ID_A });
            expect(plugin.saveSettings).not.toHaveBeenCalled();
        });

        it('is kept on that computer too, which can then give it back', async () => {
            const { plugin, secrets, sent } = arm(ID_A);
            await syncCommunityDailyIfEligible(plugin as never);
            expect(secrets.get(COPY)).toBe(ID_A);
            plugin.settings.communityShare.vaultId = undefined;
            await syncCommunityDailyIfEligible(plugin as never);
            expect(plugin.settings.communityShare.vaultId).toBe(ID_A);
            expect(sent().map(body => [body.vault_id, body.former_vault_id])).toEqual([[ID_A, undefined], [ID_A, undefined]]);
        });

        it('is not made anew while the copy can\'t be read', async () => {
            const { plugin, secrets, sent } = arm(undefined, ID_A);
            const storage = (plugin.app as unknown as { secretStorage: { getSecret: (id: string) => unknown } }).secretStorage;
            const read = storage.getSecret.bind(storage);
            let refuse = true;
            storage.getSecret = id => {
                if (id === COPY && refuse) throw new Error('locked');
                return read(id);
            };
            await syncCommunityDailyIfEligible(plugin as never);
            expect(sent()).toEqual([]);
            expect(secrets.get(COPY)).toBe(ID_A);
            refuse = false;
            await syncCommunityDailyIfEligible(plugin as never);
            expect(sent()[0]).toMatchObject({ vault_id: ID_A });
        });

        it('is named as given up by the scheduled sync too, when another computer sent the report', async () => {
            const { plugin, secrets, request, sent } = arm(ID_A, ID_B);
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            plugin.settings.communityShare.connection.lastSyncedPayloadHash = 'unchanged';
            vi.mocked(buildCommunitySharePreview).mockResolvedValueOnce({ payloadHash: 'unchanged' } as never)
                .mockResolvedValueOnce({ payloadHash: 'unchanged' } as never).mockResolvedValueOnce({ payloadHash: 'unchanged' } as never);
            request.mockResolvedValueOnce({ status: 503, text: JSON.stringify({ error: { code: 'unavailable', message: 'Try later.' } }) } as never);
            for (let i = 0; i < 3; i++) await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('skipped');
            expect(sent().filter(body => body.days).map(body => [body.vault_id, body.former_vault_id])).toEqual([[ID_A, ID_B], [ID_A, ID_B]]);
            expect(secrets.get(COPY)).toBe(ID_A);
            warn.mockRestore();
        });

        it('comes back after the settings were lost', async () => {
            const { plugin, sent } = arm(undefined, ID_A);
            await syncCommunityDailyIfEligible(plugin as never);
            expect(plugin.settings.communityShare.vaultId).toBe(ID_A);
            expect(sent()[0]).toMatchObject({ vault_id: ID_A });
        });

        it('settles on the one in the settings, naming the other until Community has heard, in the usual two weeks', async () => {
            const { plugin, secrets, request, sent } = arm(ID_A, ID_B);
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            request.mockResolvedValueOnce({ status: 503, text: JSON.stringify({ error: { code: 'unavailable', message: 'Try later.' } }) } as never);
            await syncCommunityDailyIfEligible(plugin as never);
            expect(secrets.get(COPY)).toBe(ID_B);
            await syncCommunityDailyIfEligible(plugin as never);
            expect(secrets.get(COPY)).toBe(ID_A);
            await syncCommunityDailyIfEligible(plugin as never);
            expect(sent().map(body => [body.vault_id, body.former_vault_id, body.days.length])).toEqual([[ID_A, ID_B, 14], [ID_A, ID_B, 14], [ID_A, undefined, 14]]);
            warn.mockRestore();
        });

        it('is kept on a computer that never sends the report itself', async () => {
            const { plugin, secrets, request } = arm(ID_A);
            plugin.settings.communityShare.connection.lastSyncedPayloadHash = 'unchanged';
            vi.mocked(buildCommunitySharePreview).mockResolvedValueOnce({ payloadHash: 'unchanged' } as never).mockResolvedValueOnce({ payloadHash: 'unchanged' } as never);
            const key = secrets.get('rt-community-share-connection-secret');
            secrets.delete('rt-community-share-connection-secret');
            await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('skipped');
            expect(secrets.get(COPY)).toBeUndefined();
            secrets.set('rt-community-share-connection-secret', key ?? '');
            await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('skipped');
            expect(secrets.get(COPY)).toBe(ID_A);
            expect(request.mock.calls.filter(call => (call[0] as { body: string }).body.includes('"days"'))).toEqual([]);
        });

        it('is not another folder\'s: a copied vault sends its own and gives none up', async () => {
            const mac = computerWithFolders('/Books/First', '/Books/Copy');
            try {
                const first = arm();
                openFrom(first.plugin, '/Books/First');
                await syncCommunityDailyIfEligible(first.plugin as never);
                const id = first.plugin.settings.communityShare.vaultId;

                const copy = arm(id);
                openFrom(copy.plugin, '/Books/Copy');
                copy.request.mockClear();
                await syncCommunityDailyIfEligible(copy.plugin as never);
                await syncCommunityDailyIfEligible(copy.plugin as never);
                const own = copy.plugin.settings.communityShare.vaultId;
                expect(own).not.toBe(id);
                expect(copy.sent().map(body => [body.vault_id, body.former_vault_id])).toEqual([[own, undefined], [own, undefined]]);

                // The first vault, renamed: still itself.
                mac.move('/Books/First', '/Books/Renamed');
                openFrom(first.plugin, '/Books/Renamed');
                first.request.mockClear();
                await syncCommunityDailyIfEligible(first.plugin as never);
                expect(first.sent()[0]).toMatchObject({ vault_id: id });
            } finally { mac.restore(); }
        });

        it('stays through a disconnect, and anything else in its place is dropped', async () => {
            const { plugin } = arm(ID_A);
            vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true, status: 'disconnected' }) } as never);
            await disconnectCommunityShare(plugin as never);
            expect(plugin.settings.communityShare.connection.status).toBe('disconnected');
            expect(plugin.settings.communityShare.vaultId).toBe(ID_A);
            expect(normalizeCommunityShareSettings({ vaultId: 'My Novel' }).vaultId).toBeUndefined();
        });
    });

    it('sends the 84-day backfill on the first sync, records the marker, then resumes 14-day syncs', async () => {
        const { plugin } = armDailySync();
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);

        await syncCommunityDailyIfEligible(plugin as never);

        const [first, second] = sentDays(mockedRequestUrl);
        expect(first).toHaveLength(84);
        expect(second).toHaveLength(14);
        // A revising-only day: drafting words 0, all-modes words 557 -> 550.
        expect(first.at(-1)).toMatchObject({ words_added: 0, words_logged: 550 });
        expect(second.at(-1)).toMatchObject({ words_added: 0, words_logged: 550 });
        // The second sync did not touch settings again.
        expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
    });

    it('runs a due backfill from the scheduled sync even when the report is unchanged, once', async () => {
        const { plugin } = armDailySync();
        vi.mocked(buildCommunitySharePreview)
            .mockResolvedValueOnce({ payloadHash: 'unchanged' } as never)
            .mockResolvedValueOnce({ payloadHash: 'unchanged' } as never);
        plugin.settings.communityShare.connection.lastSyncedPayloadHash = 'unchanged';
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('skipped');
        const urls = mockedRequestUrl.mock.calls.map(([args]) => String((args as { url: string }).url));
        // No report publish (nothing changed) — only the daily backfill left.
        expect(urls.some(url => url.includes('/community-share-publish'))).toBe(false);
        expect(sentDays(mockedRequestUrl)).toHaveLength(1);
        expect(sentDays(mockedRequestUrl)[0]).toHaveLength(84);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);

        // Backfill done: an unchanged report sends nothing at all.
        await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('skipped');
        expect(mockedRequestUrl).toHaveBeenCalledTimes(1);
    });

    it('leaves the backfill due when the backfill sync fails, and retries it next time', async () => {
        const { plugin } = armDailySync();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce({ status: 503, text: JSON.stringify({ error: { code: 'unavailable', message: 'Try later.' } }) } as never)
            .mockResolvedValueOnce({ status: 200, text: JSON.stringify({ ok: true }) } as never);

        await syncCommunityDailyIfEligible(plugin as never);
        expect(plugin.settings.communityShare.dailyBackfill).toBeUndefined();
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith('Community daily activity sync failed:', 'Try later.');

        await syncCommunityDailyIfEligible(plugin as never);
        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84, 84]);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
        warn.mockRestore();
    });

    it('falls back to 14 days in the same sync when the server rejects the backfill with too_many_days', async () => {
        const { plugin } = armDailySync();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl')
            .mockResolvedValueOnce({ status: 400, text: JSON.stringify({ error: { code: 'too_many_days', message: 'days is limited to 30 entries per sync.' } }) } as never)
            .mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true }) } as never);

        await syncCommunityDailyIfEligible(plugin as never);

        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84, 14]);
        // The fallback is logged, not swallowed, and the backfill stays due.
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]?.[0])).toContain('too_many_days');
        expect(String(warn.mock.calls[0]?.[0])).toContain('retried on the next sync');
        expect(plugin.settings.communityShare.dailyBackfill).toBeUndefined();
        // Not a standing-authorization failure: sharing keeps running.
        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(true);

        // Next sync tries the backfill again (exactly once), then falls back again.
        await syncCommunityDailyIfEligible(plugin as never);
        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84, 14, 84]);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
        warn.mockRestore();
    });

    it('holds the backfill to the same pause, tier, and disconnect gates as the normal sync', async () => {
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl');

        const paused = armDailySync();
        paused.plugin.settings.communityShare.sharingPaused = true;
        await syncCommunityDailyIfEligible(paused.plugin as never);

        const level2 = armDailySync();
        level2.plugin.settings.communityShare.tier = 2;
        await syncCommunityDailyIfEligible(level2.plugin as never);

        const disconnected = armDailySync();
        disconnected.plugin.settings.communityShare.connection.status = 'disconnected';
        await syncCommunityDailyIfEligible(disconnected.plugin as never);

        expect(mockedRequestUrl).not.toHaveBeenCalled();
        for (const harness of [paused, level2, disconnected]) {
            expect(harness.plugin.settings.communityShare.dailyBackfill).toBeUndefined();
        }
    });

    it('sends the backfill without either word field when the words field policy is off', async () => {
        const { plugin } = armDailySync({ wordsOn: false });
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);

        const [days] = sentDays(mockedRequestUrl);
        expect(days).toHaveLength(84);
        for (const day of days) {
            expect(day).not.toHaveProperty('words_added');
            expect(day).not.toHaveProperty('words_logged');
        }
        // The record says what was actually delivered: no words.
        expect(plugin.settings.communityShare.dailyBackfill).toEqual({ ...CONFIRMED_CONN_1, wordsIncluded: false });
    });

    it('gives a newly activated profile its own backfill instead of inheriting the previous one', async () => {
        const { plugin } = armDailySync();
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);
        await syncCommunityDailyIfEligible(plugin as never);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);

        // Activate profile B in the same vault (activation spreads the prior
        // settings, so the old record survives it — and must not count for B).
        mockedRequestUrl.mockResolvedValueOnce({
            status: 201,
            text: JSON.stringify({
                connection_id: 'conn-2',
                connection_secret: 'rtcs_profile-b-secret',
                secret_expires_at: null,
                profile_id: 'profile-2',
                project_id: 'project-2'
            })
        } as never);
        const toProfileA = mockedRequestUrl.mock.calls.length;
        await confirmCommunityShareActivation(plugin as never, 'activation-token-for-profile-b');
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
        expect(toProfileA).toBe(1);
        await learnReportBook(plugin);

        await syncCommunityDailyIfEligible(plugin as never);
        await syncCommunityDailyIfEligible(plugin as never);

        const dailyCalls = mockedRequestUrl.mock.calls.filter(([args]) => String((args as { url: string }).url).includes('/community-daily-sync'));
        const windows = dailyCalls.map(call => (JSON.parse((call[0] as { body: string }).body) as { days: unknown[] }).days.length);
        // The new profile's own two syncs; the first profile's one was before them.
        expect(windows).toEqual([84, 14]);
        const lastBody = JSON.parse((dailyCalls[1]?.[0] as { body: string }).body) as { connection_id: string };
        expect(lastBody.connection_id).toBe('conn-2');
        expect(plugin.settings.communityShare.dailyBackfill).toEqual({
            version: COMMUNITY_DAILY_BACKFILL_VERSION,
            profileId: 'profile-2',
            connectionId: 'conn-2',
            wordsIncluded: true
        });
    });

    it('re-sends the backfill once when words are turned on after a words-off backfill', async () => {
        const { plugin } = armDailySync({ backfill: { ...CONFIRMED_CONN_1, wordsIncluded: false } });
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);
        await syncCommunityDailyIfEligible(plugin as never);

        const [backfill, normal] = sentDays(mockedRequestUrl);
        expect(backfill).toHaveLength(84);
        expect(normal).toHaveLength(14);
        for (const day of backfill) {
            expect(day).toHaveProperty('words_added');
            expect(day).toHaveProperty('words_logged');
        }
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
    });

    it('does not re-send when words are turned off after a words-included backfill', async () => {
        const { plugin } = armDailySync({ backfill: CONFIRMED_CONN_1, wordsOn: false });
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);

        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([14]);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('re-sends the backfill for a record from an older backfill version', async () => {
        const { plugin } = armDailySync({ backfill: { ...CONFIRMED_CONN_1, version: COMMUNITY_DAILY_BACKFILL_VERSION - 1 } });
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);

        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84]);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
    });

    it('does not stamp an in-flight backfill onto a connection that replaced it mid-request', async () => {
        const { plugin } = armDailySync();
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockImplementationOnce(async () => {
            // A reconnect lands while the backfill request is out.
            plugin.settings.communityShare.connection = {
                ...plugin.settings.communityShare.connection,
                connectionId: 'conn-2',
                profileId: 'profile-2'
            };
            return { status: 200, text: JSON.stringify({ ok: true }) } as never;
        }).mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true }) } as never);

        await syncCommunityDailyIfEligible(plugin as never);
        expect(plugin.settings.communityShare.dailyBackfill).toBeUndefined();
        expect(plugin.saveSettings).not.toHaveBeenCalled();

        // The replacement connection still gets its own backfill.
        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84]);
        await learnReportBook(plugin);
        await syncCommunityDailyIfEligible(plugin as never);
        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84]);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual({
            ...CONFIRMED_CONN_1,
            profileId: 'profile-2',
            connectionId: 'conn-2'
        });
    });

    it('drops the legacy vault-wide dailyBackfillVersion marker and re-sends the backfill once', async () => {
        const { plugin } = armDailySync();
        // Pre-fix data: one scalar per vault, no recipient.
        (plugin.settings.communityShare as unknown as Record<string, unknown>).dailyBackfillVersion = COMMUNITY_DAILY_BACKFILL_VERSION; // SAFE: seeding the retired key the normalizer must strip
        const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 200,
            text: JSON.stringify({ ok: true })
        } as never);

        await syncCommunityDailyIfEligible(plugin as never);
        await syncCommunityDailyIfEligible(plugin as never);

        expect(sentDays(mockedRequestUrl).map(days => days.length)).toEqual([84, 14]);
        expect(plugin.settings.communityShare.dailyBackfill).toEqual(CONFIRMED_CONN_1);
        expect(plugin.settings.communityShare).not.toHaveProperty('dailyBackfillVersion');
    });
});

// One vault on several computers (Community migration *_connection_computers):
// one connection, a key per computer. The vault's settings travel between the
// computers through Sync; a key never does.
describe('One vault on several computers', () => {
    const VAULT_CONNECTION = '0b4f1d0e-6a1c-4d55-9a37-1f3c9d2e7a10';

    function connectedHarness(overrides: Record<string, unknown> = {}, options: Parameters<typeof createPluginHarness>[0] = {}) {
        const harness = createPluginHarness(options);
        harness.plugin.settings.communityShare = normalizeCommunityShareSettings({
            ...harness.plugin.settings.communityShare,
            enabled: true,
            sharingPaused: true,
            sharingPausedAt: '2026-11-29T10:00:00.000Z',
            connection: {
                status: 'connected',
                connectionId: VAULT_CONNECTION,
                profileId: 'profile-1',
                projectId: 'project-1',
                connectedAt: '2026-11-01T00:00:00.000Z',
                secretId: 'rt.community-share.connection-secret'
            },
            ...overrides
        });
        return harness;
    }

    function confirmAnswer(addedComputer: boolean | undefined) {
        return {
            status: 201,
            text: JSON.stringify({
                connection_id: VAULT_CONNECTION, connection_secret: 'rtcs_this-computer', secret_expires_at: null,
                profile_id: 'profile-1', project_id: 'project-1', profile_display: 'Eric', project_title: 'Book 1',
                ...(addedComputer === undefined ? {} : { added_computer: addedComputer })
            })
        } as never;
    }

    it('names the vault\'s own connection when this computer connects', async () => {
        const { plugin } = connectedHarness();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(confirmAnswer(true));

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        const body = JSON.parse((request.mock.calls[0]?.[0] as { body: string }).body) as Record<string, unknown>;
        expect(body.vault_connection_id).toBe(VAULT_CONNECTION);
        expect(body.supports_add_computer).toBe(true);
    });

    it('sends no vault connection from a vault that is not connected', async () => {
        const { plugin } = createPluginHarness();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(confirmAnswer(false));

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        const body = JSON.parse((request.mock.calls[0]?.[0] as { body: string }).body) as Record<string, unknown>;
        expect(body).not.toHaveProperty('vault_connection_id');
    });

    it('a computer added to the vault keeps the vault\'s settings as they are and stores only its key', async () => {
        const { plugin, secrets } = connectedHarness();
        const before = JSON.parse(JSON.stringify(plugin.settings.communityShare)) as Record<string, unknown>;
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(confirmAnswer(true));
        const keys = connectionKeysStoredHere();
        let keysAtSave = keys;
        plugin.saveSettings.mockImplementation(async () => { keysAtSave = connectionKeysStoredHere(); });

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        // The settings don't change, so this count is how the Mailbox learns of the new key.
        expect(keysAtSave).toBe(keys + 1);
        expect(secrets.get('rt-community-share-connection-secret')).toBe('rtcs_this-computer');
        const after = plugin.settings.communityShare;
        // A pause made on the other computer stands.
        expect(after.sharingPaused).toBe(true);
        expect(after.sharingPausedAt).toBe('2026-11-29T10:00:00.000Z');
        expect(after.connection.connectedAt).toBe('2026-11-01T00:00:00.000Z');
        expect(after.connection).toEqual((before as { connection: unknown }).connection);
    });

    it('a key this computer cannot save leaves the vault connected on its other computers', async () => {
        const { plugin } = connectedHarness({}, { failConnectionSecretStorage: true });
        const before = JSON.parse(JSON.stringify(plugin.settings.communityShare)) as Record<string, unknown>;
        const keys = connectionKeysStoredHere();
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(confirmAnswer(true));

        await expect(confirmCommunityShareActivation(plugin as never, 'activation-token-from-website'))
            .rejects.toMatchObject({ code: 'secret_storage_failed', message: expect.stringContaining('Your other computers stay connected') });
        expect(connectionKeysStoredHere()).toBe(keys);

        const urls = request.mock.calls.map(([options]) => (options as { url: string }).url);
        expect(urls.some(url => url.endsWith('community-share-disconnect'))).toBe(false);
        expect(plugin.settings.communityShare).toEqual(before);
    });

    it('a vault connected afresh whose key cannot be saved is disconnected again, as before', async () => {
        const { plugin } = connectedHarness({}, { failConnectionSecretStorage: true });
        vi.clearAllMocks();
        const request = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(confirmAnswer(false));

        await expect(confirmCommunityShareActivation(plugin as never, 'activation-token-from-website'))
            .rejects.toMatchObject({ code: 'secret_storage_failed' });

        const urls = request.mock.calls.map(([options]) => (options as { url: string }).url);
        expect(urls.some(url => url.endsWith('community-share-disconnect'))).toBe(true);
    });

    it('a vault connected afresh starts its settings over, as before', async () => {
        const { plugin } = connectedHarness();
        vi.clearAllMocks();
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue(confirmAnswer(false));

        await confirmCommunityShareActivation(plugin as never, 'activation-token-from-website');

        expect(plugin.settings.communityShare.sharingPaused).toBe(false);
        expect(plugin.settings.communityShare.connection.connectedAt).not.toBe('2026-11-01T00:00:00.000Z');
    });

    it('a removed computer forgets its key and leaves the vault\'s settings alone', async () => {
        const harness = createPluginHarness();
        const { plugin, secrets } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        plugin.settings.communityShare.scheduledPublishEnabled = true;
        plugin.settings.communityShare.connection.connectionId = VAULT_CONNECTION;
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 409,
            text: JSON.stringify({
                error: { code: 'computer_removed', message: 'This computer was removed from Community. On My Books, under Plugin connection, choose Add a computer to this vault.' },
                removed_at: '2026-11-30T20:00:00.000Z',
                side: 'community'
            })
        } as never);

        await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('failed');

        const after = plugin.settings.communityShare;
        expect(secrets.get('rt-community-share-connection-secret')).toBeUndefined();
        expect(after.connection.status).toBe('connected');
        expect(after.connection.connectionId).toBe(VAULT_CONNECTION);
        expect(after.scheduledPublishEnabled).toBe(true);
        expect(after.lastError).toBeUndefined();
        expect(after.publishHistory.filter(entry => entry.status === 'failed')).toEqual([]);
    });

    it('a refusal that arrives after this computer was connected again leaves its new key alone', async () => {
        const harness = createPluginHarness();
        const { plugin, secrets } = harness;
        vi.clearAllMocks();
        await armReadyToPublish(harness);
        plugin.settings.communityShare.scheduledPublishEnabled = true;
        plugin.settings.communityShare.connection.connectionId = VAULT_CONNECTION;
        vi.spyOn(obsidian, 'requestUrl').mockImplementation((async () => {
            // While the request was out, this computer was connected again.
            secrets.set('rt-community-share-connection-secret', 'rtcs_the-new-key');
            return {
                status: 409,
                text: JSON.stringify({ error: { code: 'computer_removed', message: 'This computer was removed from Community.' } })
            };
        }) as never);

        await expect(syncCommunityShareIfDue(plugin as never)).resolves.toBe('failed');

        expect(secrets.get('rt-community-share-connection-secret')).toBe('rtcs_the-new-key');
    });

    it('a key problem on this computer does not stop the daily sync for the other computers', async () => {
        const { plugin, secrets } = createPluginHarness();
        vi.clearAllMocks();
        const settings = plugin.settings.communityShare;
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.scheduledPublishEnabled = true;
        settings.vaultId = `rtv_${'v'.repeat(32)}`;
        settings.connection = {
            status: 'connected',
            connectionId: 'conn-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        secrets.set('rt-community-share-connection-secret', 'rtcs_old-secret');
        (plugin as { getWritingSessionService: unknown }).getWritingSessionService = () => ({
            getSettings: () => ({ records: [] })
        });
        vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
            status: 401,
            text: JSON.stringify({ error: { code: 'connection_secret_invalid', message: 'The current connection secret is not valid.' } })
        } as never);

        await expect(syncCommunityDailyIfEligible(plugin as never)).resolves.toBeUndefined();

        expect(plugin.settings.communityShare.scheduledPublishEnabled).toBe(true);
        expect(plugin.settings.communityShare.publishHistory).toEqual([]);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('an invalid or expired key is recorded on this computer, said once, and cleared when Community accepts the key', async () => {
        for (const code of ['connection_secret_invalid', 'connection_secret_expired']) {
            const { plugin, secrets, local } = createPluginHarness();
            vi.clearAllMocks();
            const settings = plugin.settings.communityShare;
            settings.enabled = true;
            settings.connection = {
                status: 'connected',
                connectionId: 'conn-1',
                profileId: 'profile-1',
                projectId: 'project-1',
                secretId: 'rt.community-share.connection-secret'
            };
            secrets.set('rt-community-share-connection-secret', 'rtcs_old-secret');
            const synced = JSON.stringify(plugin.settings);
            const refused = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
                status: 401,
                text: JSON.stringify({ error: { code, message: 'The current connection secret is not valid.' } })
            } as never);
            await expect(fetchCommunityShareContext(plugin as never)).rejects.toMatchObject({ code });
            await expect(fetchCommunityShareContext(plugin as never)).rejects.toMatchObject({ code });
            expect(await checkCommunityConnectionHere(plugin.app as never, normalizeCommunityShareSettings(plugin.settings.communityShare))).toBe('key_refused_here');
            expect(warnIfCommunityNotConnectedHere).toHaveBeenCalledTimes(1);
            // data.json travels to the vault's other computers: it is untouched.
            expect(JSON.stringify(plugin.settings)).toBe(synced);
            expect(plugin.saveSettings).not.toHaveBeenCalled();
            expect(local.size).toBe(1);

            refused.mockResolvedValue({ status: 200, text: JSON.stringify({ ok: true, profile: null, projects: [] }) } as never);
            await fetchCommunityShareContext(plugin as never);
            expect(await checkCommunityConnectionHere(plugin.app as never, normalizeCommunityShareSettings(plugin.settings.communityShare))).toBe('connected_here');
            expect(local.size).toBe(0);
        }
    });

    it('names the codes that belong to this computer only', () => {
        expect(['connection_secret_missing', 'connection_secret_invalid', 'connection_secret_expired', 'computer_removed']
            .every(isThisComputersKeyProblem)).toBe(true);
        expect(isThisComputersKeyProblem('connection_disconnected')).toBe(false);
        expect(isThisComputersKeyProblem('connection_not_active')).toBe(false);
    });

    it('reads the vault connection only from a connected vault with a real id', () => {
        const settings = normalizeCommunityShareSettings(buildDefaultCommunityShareSettings());
        expect(connectedVaultConnectionId(settings)).toBeNull();
        expect(connectedVaultConnectionId({ ...settings, connection: { status: 'connected', connectionId: 'conn-1' } })).toBeNull();
        expect(connectedVaultConnectionId({ ...settings, connection: { status: 'disconnected', connectionId: VAULT_CONNECTION } })).toBeNull();
        expect(connectedVaultConnectionId({ ...settings, connection: { status: 'connected', connectionId: VAULT_CONNECTION } })).toBe(VAULT_CONNECTION);
    });

    it('takes a timeline revision only when it is a whole number', () => {
        const answer = { ok: true, shared: true, project_id: 'p' } as const;
        expect(answeredRevision({ ...answer, share: { status: 'private', scene_count: 1, revealed_count: 0, hidden_scene_fields: [], generic_subplot_names: false, document_revision: 7 } })).toBe(7);
        expect(answeredRevision({ ...answer, share: { status: 'private', scene_count: 1, revealed_count: 0, hidden_scene_fields: [], generic_subplot_names: false, document_revision: 1.5 } })).toBeUndefined();
        expect(answeredRevision(answer)).toBeUndefined();
    });

    it('keeps the revision a vault last saw in its synced settings', () => {
        const settings = normalizeCommunityShareSettings({
            ...buildDefaultCommunityShareSettings(),
            timelineShares: {
                'book-1': { profileId: 'profile-1', enabled: true, documentRevision: 12 },
                'book-2': { profileId: 'profile-1', enabled: true, documentRevision: 0 },
            }
        });
        expect(settings.timelineShares?.['book-1']?.documentRevision).toBe(12);
        expect(settings.timelineShares?.['book-2']).not.toHaveProperty('documentRevision');
    });
});
