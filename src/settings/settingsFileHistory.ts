/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Which data.json an arriving file grew from
 * ------------------------------------------
 * Another computer can save its settings before it has seen this one's latest
 * save. Compared with that save, its file seems to undo it. Compared with the
 * file it grew from, only its own change shows.
 *
 * So data.json says which saves it includes: `savedBy` holds, for each
 * computer, the number of its last save that went into the file. A computer
 * that loads the file carries the numbers on, and raises its own when it
 * saves. The file an arriving one grew from is then the newest file known here
 * that has no save the arriving one lacks. No clock is involved, and it holds
 * for a computer that was offline, and for a file Sync itself put together.
 */

export type SavedBy = Record<string, number>;

/** Files remembered: enough for a burst of saves. */
const REMEMBERED_FILES = 20;

/** Sync hardly carries a file that lasted less than this to another computer. */
const BRIEF_MS = 5_000;

/** The saves a settings file includes. A file from before `savedBy` includes none. */
export function savedByOf(data: Record<string, unknown>): SavedBy {
    const saved = data.savedBy;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, number] => Number.isSafeInteger(entry[1])));
}

/** Both files' saves together. */
export function joinSavedBy(a: SavedBy, b: SavedBy): SavedBy {
    const joined = new Map(Object.entries(a));
    for (const [computer, count] of Object.entries(b)) joined.set(computer, Math.max(count, joined.get(computer) ?? 0));
    return Object.fromEntries(joined);
}

const includes = (all: SavedBy, some: SavedBy): boolean =>
    Object.entries(some).every(([computer, count]) => (Object.prototype.hasOwnProperty.call(all, computer) ? all[computer] : 0) >= count);

export class SettingsFileHistory {
    /** What data.json has held since launch, oldest first, and from when. */
    private known: Array<{ json: string; savedBy: SavedBy; from: number }> = [];

    /** data.json holds `json` from `now` on: this computer wrote it, or loaded it. */
    holds(json: string, now: number): void {
        const last = this.known.length - 1;
        if (last >= 0 && this.known[last].json === json) return;
        const data = JSON.parse(json) as Record<string, unknown>; // SAFE: persistedJson wrote this text from a settings object
        this.known.push({ json, savedBy: savedByOf(data), from: now });
        if (this.known.length <= REMEMBERED_FILES) return;
        // An old file goes, first one that lasted too short for another computer to start from it: saves made while
        // typing in a field go this way. Never the oldest: an earlier file than the right one still shows both sides'
        // changes.
        const brief = this.known.findIndex((file, i) => i > 0 && i < this.known.length - 1 && this.known[i + 1].from - file.from < BRIEF_MS);
        this.known.splice(brief > 0 ? brief : 1, 1);
    }

    /**
     * The file `arriving` grew from. Null when it is older than this launch: then nothing tells whose change is the
     * later one, so the arriving values win and what only this computer has stays (mergeSettings).
     */
    baseOf(arriving: Record<string, unknown>): Record<string, unknown> | null {
        const saved = savedByOf(arriving);
        const base = [...this.known].reverse().find(file => includes(saved, file.savedBy));
        return base ? JSON.parse(base.json) as Record<string, unknown> : null; // SAFE: persistedJson wrote this text from a settings object
    }
}
