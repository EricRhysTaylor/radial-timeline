/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * A missing data.json in a vault that has used Radial Timeline before
 * ------------------------------------------------------------------
 * "No data.json" used to mean "brand-new vault": the plugin seeded defaults and
 * wrote them at once. On 2026-11-26 that wiped an author's settings. A new Mac
 * opened the vault through Obsidian Sync; a local build put the plugin's code
 * in the vault before Sync brought the plugin folder; Obsidian loaded the
 * plugin with no data.json and it wrote a default one. When Sync delivered the
 * real file the next morning, the local file was newer and won. Books, export
 * profiles, writing sessions and the Community connection were gone, with no
 * notice. (Command Center/Agent Runs/2026-11-30 Lost Community connection on
 * a new Mac.md)
 *
 * The Radial Timeline folder at the vault root is the plugin's own folder
 * (utils/systemFolder.ts) and Sync carries it like any note. If it is there,
 * the vault has used the plugin, so its settings exist somewhere: still on
 * their way, or on another computer. The plugin then runs on defaults, saves
 * nothing and says so, until the file arrives or the author chooses to start
 * with new settings.
 */

import { RT_SYSTEM_FOLDER } from '../utils/systemFolder';

export type AbsentSettingsVerdict =
    /** A vault that has never used Radial Timeline: seed and save defaults. */
    | 'fresh_install'
    /** A vault that has used Radial Timeline: hold saving and tell the author. */
    | 'missing_from_used_vault';

/**
 * The one adapter call this check needs. It must be the adapter: settings load
 * in onload, before the vault's file list is ready, and there the Vault API
 * (getFolderByPath) does not see the folder yet. Checked in Obsidian 1.15.1 on
 * 2026-11-30: with the Vault API the plugin took a used vault for a fresh one.
 */
export interface FolderExists {
    exists(path: string): Promise<boolean>;
}

/** What a missing data.json means in this vault. */
export async function judgeAbsentSettings(adapter: FolderExists): Promise<AbsentSettingsVerdict> {
    return await adapter.exists(RT_SYSTEM_FOLDER) ? 'missing_from_used_vault' : 'fresh_install';
}

/** Why saving is held this session; null while saving works. */
export type SettingsHold = 'unreadable' | 'missing_from_used_vault' | null;
