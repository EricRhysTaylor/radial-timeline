/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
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
 */

import { Notice, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { isSecretStorageAvailable } from '../ai/credentials/secretStorage';
import { openSettingsTab } from '../utils/obsidianInternals';
import { noticeFragment } from '../utils/noticeFragment';
import type { CommunityShareSettings } from '../types/settings';
import { hasCommunityConnection, normalizeCommunityShareSettings } from './communityShareSettings';
import { readCommunityConnectionKey } from './devicePairing';

export type CommunityConnectionHere =
    /** The vault holds no Community connection. */
    | 'no_connection'
    /** The vault is connected and this computer holds the key. */
    | 'connected_here'
    /** The vault is connected, but this computer has no key for it. */
    | 'key_missing_here'
    /** The vault is connected, and this Obsidian has no secret storage to hold a key. */
    | 'secret_storage_unavailable';

export async function checkCommunityConnectionHere(app: App, share: CommunityShareSettings): Promise<CommunityConnectionHere> {
    if (!hasCommunityConnection(share)) return 'no_connection';
    if (!isSecretStorageAvailable(app)) return 'secret_storage_unavailable';
    return await readCommunityConnectionKey(app, share.connection) ? 'connected_here' : 'key_missing_here';
}

/** Open Settings on the Community tab (the tab is set again once the pane has opened). */
export function openCommunitySettings(plugin: RadialTimelinePlugin): void {
    plugin.settingsTab?.setActiveTab('community');
    if (openSettingsTab(plugin.app)) window.setTimeout(() => plugin.settingsTab?.setActiveTab('community'), 80);
}

/**
 * At launch: a vault connected to Community on another computer says so here,
 * with a link to the Community tab, where Reconnect is. Stays until closed.
 */
export async function warnIfCommunityNotConnectedHere(plugin: RadialTimelinePlugin): Promise<CommunityConnectionHere> {
    const share = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const here = await checkCommunityConnectionHere(plugin.app, share);
    if (here !== 'key_missing_here' && here !== 'secret_storage_unavailable') return here;
    const fragment = noticeFragment();
    fragment.createDiv({ text: t('ui.communityShareSection.notConnectedHereNotice') });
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
