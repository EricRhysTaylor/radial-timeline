/*
 * A vault connected to Community on one computer, opened on another through
 * Obsidian Sync: data.json carries the connection record, secret storage on
 * the new computer has no key. The record is kept as it is, and the check
 * names the state so the plugin can say "This computer isn't connected".
 */
import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { buildDefaultCommunityShareSettings, normalizeCommunityShareSettings } from './communityShareSettings';
import { checkCommunityConnectionHere, clearKeyRefusedHere, recordKeyRefusedHere } from './connectionHere';
import type { CommunityShareSettings } from '../types/settings';

/** The shape of the record the Mac Studio wrote (2026-11-23 snapshot), with made-up ids. */
function connectedRecord(): CommunityShareSettings {
    return normalizeCommunityShareSettings({
        ...buildDefaultCommunityShareSettings(),
        enabled: true,
        tier: 4,
        audience: 'public',
        scheduledPublishEnabled: true,
        connection: {
            status: 'connected',
            connectionId: 'conn-example',
            profileId: 'profile-example',
            projectId: '00000000-0000-4000-8000-000000000001',
            connectedAt: '2026-09-15T20:06:55.924Z',
            lastSyncedAt: '2026-11-23T17:29:40.586Z',
            secretId: 'radial-timeline-community-connection',
            bookListSyncedAt: '2026-11-23T22:18:33.451Z',
        },
        publishHistory: Array.from({ length: 25 }, (_, i) => ({ id: `sync-${i}`, action: 'sync' as const, status: 'success' as const, at: '2026-11-23T17:29:40.586Z' })),
    });
}

function appWithSecrets(secrets: Record<string, string> | null, local = new Map<string, unknown>()): App {
    if (secrets === null) return {} as App;
    return {
        loadLocalStorage: (key: string) => local.get(key) ?? null,
        saveLocalStorage: (key: string, value: unknown) => { if (value === null) local.delete(key); else local.set(key, value); },
        secretStorage: {
            getSecret: async (id: string) => secrets[id] ?? null,
            setSecret: async () => undefined,
        },
    } as unknown as App; // SAFE: a stand-in for Obsidian's secret storage, which the public typings do not carry
}

describe('is this computer connected to Community', () => {
    it('loading a synced connected record keeps every part of it', () => {
        const record = connectedRecord();
        const reloaded = normalizeCommunityShareSettings(JSON.parse(JSON.stringify(record)));
        expect(reloaded).toEqual(record);
        expect(reloaded.connection.connectionId).toBe('conn-example');
        expect(reloaded.publishHistory).toHaveLength(25);
    });

    it('a connected record with no key on this computer is key_missing_here, and the record is untouched', async () => {
        const record = connectedRecord();
        const before = JSON.stringify(record);
        expect(await checkCommunityConnectionHere(appWithSecrets({}), record)).toBe('key_missing_here');
        expect(JSON.stringify(record)).toBe(before);
    });

    it('the computer that connected holds the key', async () => {
        const app = appWithSecrets({ 'radial-timeline-community-connection': 'secret' });
        expect(await checkCommunityConnectionHere(app, connectedRecord())).toBe('connected_here');
    });

    it('a key Community refused is key_refused_here, kept on this computer only, until Community accepts it or a new key comes', async () => {
        const local = new Map<string, unknown>();
        const secrets = { 'radial-timeline-community-connection': 'rtcs_refused' };
        const app = appWithSecrets(secrets, local);
        const record = connectedRecord();
        const before = JSON.stringify(record);
        expect(await recordKeyRefusedHere(app, 'rtcs_refused')).toBe(true);
        expect(await recordKeyRefusedHere(app, 'rtcs_refused')).toBe(false); // said once
        expect(await checkCommunityConnectionHere(app, record)).toBe('key_refused_here');
        // Nothing goes into the vault's synced settings, and the key itself is not stored.
        expect(JSON.stringify(record)).toBe(before);
        expect(JSON.stringify([...local.values()])).not.toContain('rtcs_refused');
        // A new key from Reconnect is a different key.
        secrets['radial-timeline-community-connection'] = 'rtcs_new';
        expect(await checkCommunityConnectionHere(app, record)).toBe('connected_here');
        // Community accepting the old key again ends its refusal.
        secrets['radial-timeline-community-connection'] = 'rtcs_refused';
        await clearKeyRefusedHere(app, 'rtcs_refused');
        expect(await checkCommunityConnectionHere(app, record)).toBe('connected_here');
    });

    it('an Obsidian without secret storage says so instead', async () => {
        expect(await checkCommunityConnectionHere(appWithSecrets(null), connectedRecord())).toBe('secret_storage_unavailable');
    });

    it('a vault with no connection has nothing to warn about', async () => {
        expect(await checkCommunityConnectionHere(appWithSecrets({}), buildDefaultCommunityShareSettings())).toBe('no_connection');
    });
});
