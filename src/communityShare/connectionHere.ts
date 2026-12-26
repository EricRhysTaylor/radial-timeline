/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Is THIS computer connected to Community?
 * ----------------------------------------
 * The vault's Community record (data.json) travels with the vault through
 * Obsidian Sync. The connection key does not: it lives in Obsidian's secret
 * storage on the computer that connected. So a vault opened on a second
 * computer carries a "connected" record and no key, and every sync from that
 * computer stops before it starts. The record is kept as it is (the
 * connection still stands on Community, and on the first computer); this
 * computer says so once per launch and points to Reconnect.
 *
 * A key Community no longer accepts (invalid or expired) stops this computer
 * the same way. Which key was refused is kept in this computer's local
 * storage, never in data.json: each computer has its own key, and Sync would
 * carry a refusal to computers whose keys still work.
 */

import { Notice, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { getSecret, isSecretStorageAvailable } from '../ai/credentials/secretStorage';
import { openSettingsTab } from '../utils/obsidianInternals';
import { noticeFragment } from '../utils/noticeFragment';
import type { CommunityShareSettings } from '../types/settings';
import { hasCommunityConnection, normalizeCommunityShareSettings } from './communityShareSettings';

export type CommunityConnectionHere =
    /** The vault holds no Community connection. */
    | 'no_connection'
    /** The vault is connected and this computer holds the key. */
    | 'connected_here'
    /** The vault is connected, but this computer has no key for it. */
    | 'key_missing_here'
    /** The vault is connected, but Community no longer accepts this computer's key. */
    | 'key_refused_here'
    /** The vault is connected, and this Obsidian has no secret storage to hold a key. */
    | 'secret_storage_unavailable';

export async function checkCommunityConnectionHere(app: App, share: CommunityShareSettings): Promise<CommunityConnectionHere> {
    if (!hasCommunityConnection(share)) return 'no_connection';
    if (!isSecretStorageAvailable(app)) return 'secret_storage_unavailable';
    const secret = await getSecret(app, share.connection.secretId);
    if (!secret) return 'key_missing_here';
    return await isKeyRefusedHere(app, secret) ? 'key_refused_here' : 'connected_here';
}

/** This computer's local storage (per vault, never synced): the fingerprint of the key Community refused. */
const KEY_REFUSED_STORAGE = 'rt-community-key-refused';

async function keyFingerprint(secret: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
    return [...new Uint8Array(digest)].slice(0, 8).map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function isKeyRefusedHere(app: App, secret: string): Promise<boolean> {
    const refused: unknown = app.loadLocalStorage(KEY_REFUSED_STORAGE);
    return typeof refused === 'string' && refused === await keyFingerprint(secret);
}

/**
 * Community answered that this key is invalid or expired. True the first
 * time for this key, so the caller says so once rather than on every sync.
 */
export async function recordKeyRefusedHere(app: App, secret: string): Promise<boolean> {
    // Fingerprint first, then check and record with no await between them, so
    // two refusals arriving together still say so only once.
    const fingerprint = await keyFingerprint(secret);
    if (app.loadLocalStorage(KEY_REFUSED_STORAGE) === fingerprint) return false;
    app.saveLocalStorage(KEY_REFUSED_STORAGE, fingerprint);
    return true;
}

/** Community accepted this key: a refusal recorded for it is over. */
export async function clearKeyRefusedHere(app: App, secret: string): Promise<void> {
    if (await isKeyRefusedHere(app, secret)) app.saveLocalStorage(KEY_REFUSED_STORAGE, null);
}

/** Open Settings on the Community tab (the tab is set again once the pane has opened). */
export function openCommunitySettings(plugin: RadialTimelinePlugin): void {
    plugin.settingsTab?.setActiveTab('community');
    if (openSettingsTab(plugin.app)) window.setTimeout(() => plugin.settingsTab?.setActiveTab('community'), 80);
}

/**
 * At launch: a vault connected to Community on another computer, or one whose
 * key Community no longer accepts, says so here, with a link to the Community
 * tab, where Reconnect is. Stays until closed.
 */
export async function warnIfCommunityNotConnectedHere(plugin: RadialTimelinePlugin): Promise<CommunityConnectionHere> {
    const share = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const here = await checkCommunityConnectionHere(plugin.app, share);
    if (here !== 'key_missing_here' && here !== 'key_refused_here' && here !== 'secret_storage_unavailable') return here;
    const fragment = noticeFragment();
    fragment.createDiv({ text: t(here === 'key_refused_here' ? 'ui.communityShareSection.keyRefusedHereNotice' : 'ui.communityShareSection.notConnectedHereNotice') });
    if (here === 'secret_storage_unavailable') {
        fragment.createDiv({ text: t('ui.communityShareClient.secretStorageUnavailable') });
    }
    const link = fragment.createEl('a', { text: t('ui.communityShareSection.notConnectedHereOpen'), href: '#' });
    const notice = new Notice(fragment, 0);
    link.onClickEvent(event => {
        event.preventDefault();
        notice.hide();
        openCommunitySettings(plugin);
    });
    return here;
}
