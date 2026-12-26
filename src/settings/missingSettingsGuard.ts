/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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
 * Two things in the vault itself show that it has used the plugin, and Sync
 * carries both like any note:
 * - the Radial Timeline folder at the vault root, the plugin's own folder
 *   (utils/systemFolder.ts);
 * - a scene note: properties with a Radial Timeline scene id (`ID: scn_…`) or
 *   `Class: Scene`. A vault that never made the folder has these, and Sync may
 *   bring them before the folder (code review 2026-11-30, item 8).
 * If either is there, the vault's settings exist somewhere: still on their
 * way, or on another computer. The plugin then runs on defaults, saves
 * nothing and says so, until the file arrives or the author chooses to start
 * with new settings.
 *
 * Other plugins' settings are not evidence: a vault that has never used
 * Radial Timeline has them too, and its first install must not be held.
 */

import { RT_SYSTEM_FOLDER } from '../utils/systemFolder';
import { SCENE_ID_PREFIX } from '../utils/sceneIds';

export type AbsentSettingsVerdict =
    /** A vault that has never used Radial Timeline: seed and save defaults. */
    | 'fresh_install'
    /** A vault that has used Radial Timeline: hold saving and tell the author. */
    | 'missing_from_used_vault'
    /**
     * A folder or note could not be read, or the vault has more folders than the check lists: it can't tell. Saving
     * is held, as for a used vault, and the author is told the check could not finish.
     */
    | 'not_checked';

/**
 * The adapter calls this check needs. It must be the adapter: settings load
 * in onload, before the vault's file list and metadata cache are ready, and
 * there the Vault API (getFolderByPath) does not see the folder yet. Checked
 * in Obsidian 1.15.1 on 2026-11-30: with the Vault API the plugin took a used
 * vault for a fresh one.
 */
export interface VaultFiles {
    exists(path: string): Promise<boolean>;
    list(path: string): Promise<{ files: string[]; folders: string[] }>;
    read(path: string): Promise<string>;
}

/**
 * The most notes the check reads. Numbered notes ("12 The Ball.md", how
 * scene notes are named) are read first, so a used vault's scenes are found
 * early; a large vault that never used Radial Timeline stops here. The check
 * runs only while data.json is missing, so once per vault on a new install.
 */
export const NOTE_READ_LIMIT = 400;

/**
 * The most folders the check lists, nearest the vault root first, so a very large vault does not slow loading. A
 * vault with more holds saving, as when a folder can't be read: the author chooses "Start with new settings".
 */
export const FOLDER_LIST_LIMIT = 2000;

/** What a missing data.json means in this vault. `configDir` is Obsidian's folder (.obsidian), never searched. */
export async function judgeAbsentSettings(adapter: VaultFiles, configDir: string): Promise<AbsentSettingsVerdict> {
    if (await adapter.exists(RT_SYSTEM_FOLDER)) return 'missing_from_used_vault';
    const found = await holdsSceneNote(adapter, configDir);
    return found === 'scene' ? 'missing_from_used_vault' : found === 'unchecked' ? 'not_checked' : 'fresh_install';
}

/** A note whose properties carry a Radial Timeline scene id or `Class: Scene`. */
export function isSceneNote(text: string): boolean {
    const properties = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
    if (properties === undefined) return false;
    return new RegExp(`^id:[ \\t]*["']?${SCENE_ID_PREFIX}`, 'im').test(properties)
        || /^class:[ \t]*["']?scene["']?[ \t]*$/im.test(properties);
}

async function holdsSceneNote(adapter: VaultFiles, configDir: string): Promise<'scene' | 'unchecked' | 'none'> {
    const numbered: string[] = [];
    const others: string[] = [];
    const folders = ['/'];
    // On a new computer Sync is still moving notes and folders while this runs. One that is gone, or can't
    // be opened, may be the very note that shows the vault was used, so the check can't tell: the
    // plugin then holds saving and says so, and never writes defaults over settings still on their way
    // (the 2026-11-26 loss). An error thrown from here would stop the plugin loading (loadSettings runs in
    // onload), so the rest are still read.
    let unreadable = false;
    for (let listed = 0; folders.length > 0 && listed < FOLDER_LIST_LIMIT; listed++) {
        const folder = folders.shift()!; // SAFE: the loop runs only while a folder is left
        const listing = await adapter.list(folder).catch(() => null);
        if (!listing) { unreadable = true; continue; }
        for (const path of listing.folders) {
            const name = path.slice(path.lastIndexOf('/') + 1);
            // Obsidian's own folder, the trash and other hidden folders hold no scenes.
            if (path !== configDir && !name.startsWith('.')) folders.push(path);
        }
        for (const path of listing.files) {
            if (!path.endsWith('.md')) continue;
            (/^\d/.test(path.slice(path.lastIndexOf('/') + 1)) ? numbered : others).push(path);
        }
    }
    // Folders left unlisted may hold the very note that shows the vault was used: like an unreadable folder, the
    // check can't tell, so defaults never replace settings still on their way.
    if (folders.length > 0) unreadable = true;
    for (const path of [...numbered.sort(), ...others.sort()].slice(0, NOTE_READ_LIMIT)) {
        const text = await adapter.read(path).catch(() => null);
        if (text === null) unreadable = true;
        else if (isSceneNote(text)) return 'scene';
    }
    return unreadable ? 'unchecked' : 'none';
}

/** Why saving is held this session; null while saving works. */
export type SettingsHold = 'unreadable' | 'missing_from_used_vault' | null;
