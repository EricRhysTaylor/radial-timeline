/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * data.json changed by another computer while this one is running
 * ---------------------------------------------------------------
 * With the vault open on two computers, Obsidian Sync carries each one's
 * data.json to the other. The plugin used to ignore the arriving file and keep
 * its own settings in memory, so its next save wrote over the other computer's
 * changes, and Sync carried that back. Now the plugin loads the arriving file.
 *
 * Nothing on this computer is lost by that: every change here is saved the
 * moment it is made, so what is in memory is what this computer last wrote.
 * (A change made on both computers at the same moment is Sync's to settle.)
 *
 * The settings are loaded into the same object the plugin already holds, so a
 * service that kept a reference to it (SceneDataService, ReleaseNotesService)
 * sees the new values without being told.
 */

/** The text this computer last wrote to, or read from, data.json, for comparing. */
export function persistedJson(data: unknown): string {
    return JSON.stringify(data);
}

/** The file holds what this computer last wrote or loaded: Sync delivered our own file back, or nothing changed. */
export function isSameAsLastPersisted(lastPersisted: string | null, data: unknown): boolean {
    return lastPersisted !== null && lastPersisted === persistedJson(data);
}

/** Empty `live` and fill it from `fresh`, keeping its identity. Returns `live`. */
export function replaceSettingsInPlace<T extends object>(live: T, fresh: T): T {
    const target = live as Record<string, unknown>; // SAFE: settings are a plain object; keys are swapped wholesale
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, fresh);
    return live;
}
