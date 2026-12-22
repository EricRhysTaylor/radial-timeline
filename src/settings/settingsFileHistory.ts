/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Which data.json an arriving file grew from
 * ------------------------------------------
 * Another computer can save its settings before it has seen this one's latest
 * save. Compared with that save, its file seems to undo it. Compared with the
 * file from before, only its own change shows. Sync keeps the date a file had
 * on the computer that wrote it, so the date tells which saves it may not have
 * seen. Of the files from before those saves, and the latest one, it grew from
 * the one it differs least from.
 */

import { countChanges } from './settingsMerge';

/** How long Sync needs, at the least, to carry a save to another computer and that one's answer to be written. */
const SEEN_ELSEWHERE_AFTER_MS = 5_000;

/** Files remembered while no other computer's arrives. */
const REMEMBERED_FILES = 10;

export class SettingsFileHistory {
    /**
     * What each recent save replaced, oldest first, and how long data.json held it. Another computer can have
     * started from it until `until`, when the save that replaced it had time to arrive there.
     */
    private replaced: Array<{ json: string; until: number; lasted: number }> = [];
    private latestFrom = -Infinity;

    /** This computer wrote data.json at `now`, over a file that held `before`. */
    wrote(before: string | null, after: string, now: number): void {
        if (before === after) return;
        if (before !== null) this.replaced.push({ json: before, until: now + SEEN_ELSEWHERE_AFTER_MS, lasted: now - this.latestFrom });
        this.latestFrom = now;
        if (this.replaced.length <= REMEMBERED_FILES) return;
        // The file that lasted the shortest goes: another computer hardly started from it. Saves made while typing in
        // a field go this way, and the file from before them stays.
        const lasted = this.replaced.slice(0, -1).map(file => file.lasted);
        const shortest = lasted.lastIndexOf(Math.min(...lasted));
        this.replaced.splice(shortest, 1);
    }

    /** Another file was loaded: what comes next is compared with that one. */
    clear(): void {
        this.replaced = [];
        this.latestFrom = -Infinity;
    }

    /**
     * The file that `arriving`, dated `mtime`, grew from; `latest` is data.json as this computer last wrote or loaded
     * it. A file dated later than `until` may still have been made without the save, by a computer that was offline.
     * It can't be told from one that changed the setting back, so it is compared with the latest file: the arriving
     * settings win, and this computer's are in the copy made before sync.
     */
    baseOf(arriving: Record<string, unknown>, mtime: number, latest: string | null): Record<string, unknown> | null {
        const possible = this.replaced.filter(file => mtime < file.until).map(file => file.json);
        // Always possible, whatever the date: the other computer's clock can be behind.
        if (latest !== null) possible.push(latest);
        let closest: { file: Record<string, unknown>; changes: number } | null = null;
        // Equally close: the older one, which keeps more of what was changed here.
        for (const json of possible) {
            const file = JSON.parse(json) as Record<string, unknown>; // SAFE: persistedJson wrote this text from a settings object
            const changes = countChanges(file, arriving);
            if (!closest || changes < closest.changes) closest = { file, changes };
        }
        return closest?.file ?? null;
    }
}
