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

/** Saves remembered while no other computer's file arrives. Beyond this the oldest is dropped. */
const REMEMBERED_SAVES = 20;

export class SettingsFileHistory {
    /** What each recent save replaced, oldest first. A file dated before `seenFrom` may have been made without that save. */
    private replaced: Array<{ json: string; seenFrom: number }> = [];

    /** This computer wrote data.json at `now`, over a file that held `before`. */
    wrote(before: string | null, after: string, now: number): void {
        if (before === null || before === after) return;
        this.replaced.push({ json: before, seenFrom: now + SEEN_ELSEWHERE_AFTER_MS });
        if (this.replaced.length > REMEMBERED_SAVES) this.replaced.shift();
    }

    /** Another file was loaded: what comes next is compared with that one. */
    clear(): void {
        this.replaced = [];
    }

    /** The file that `arriving`, dated `mtime`, grew from; `latest` is data.json as this computer last wrote or loaded it. */
    baseOf(arriving: Record<string, unknown>, mtime: number, latest: string | null): Record<string, unknown> | null {
        const earlier = this.replaced.filter(save => mtime < save.seenFrom).map(save => save.json);
        let closest: { file: Record<string, unknown>; changes: number } | null = null;
        // Equally close: the older one, which keeps more of what was changed here.
        for (const json of latest === null ? earlier : [...earlier, latest]) {
            const file = JSON.parse(json) as Record<string, unknown>; // SAFE: persistedJson wrote this text from a settings object
            const changes = countChanges(file, arriving);
            if (!closest || changes < closest.changes) closest = { file, changes };
        }
        return closest?.file ?? null;
    }
}
