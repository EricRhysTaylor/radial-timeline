/*
 * A vault connected to Community on one computer, opened on another through
 * Obsidian Sync: data.json carries the connection record, secret storage on
 * the new computer has no key. The record is kept as it is, and the check
 * names the state so the plugin can say "This computer isn't connected".
 */
import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { buildDefaultCommunityShareSettings, normalizeCommunityShareSettings } from './communityShareSettings';
import { checkCommunityConnectionHere } from './connectionHere';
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

function appWithSecrets(secrets: Record<string, string> | null): App {
    if (secrets === null) return {} as App;
    return {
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

    it('an Obsidian without secret storage says so instead', async () => {
        expect(await checkCommunityConnectionHere(appWithSecrets(null), connectedRecord())).toBe('secret_storage_unavailable');
    });

    it('a vault with no connection has nothing to warn about', async () => {
        expect(await checkCommunityConnectionHere(appWithSecrets({}), buildDefaultCommunityShareSettings())).toBe('no_connection');
    });
});
