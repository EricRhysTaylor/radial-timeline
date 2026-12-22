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

import { hashString } from '../inquiry/services/InquiryCorpusService';

export type SavedBy = Record<string, number>;

/** Files remembered. One that only moved the running writing session on doesn't count. */
const REMEMBERED_FILES = 500;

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

/** One settings file, as the text of each setting. A text it shares with the file before is held once. */
interface KnownFile {
    savedBy: SavedBy;
    settings: Map<string, string>;
    /** The running writing session in full. `settings` has only which one it is, and whether it is paused. */
    active: unknown;
}

function knownFile(data: Record<string, unknown>, before: Map<string, string> | undefined): KnownFile {
    const { savedBy: _savedBy, ...rest } = data;
    const sessions = rest.writingSessions as { active?: { id?: unknown; pausedAt?: unknown } } | undefined; // SAFE: read only below, each step checked
    const active = sessions?.active;
    if (active) rest.writingSessions = { ...sessions, active: { id: active.id, pausedAt: active.pausedAt } };
    const settings = new Map<string, string>();
    for (const [key, value] of Object.entries(rest)) {
        const text = JSON.stringify(value);
        const same = before?.get(key);
        settings.set(key, same === text ? same : text);
    }
    return { savedBy: savedByOf(data), settings, active };
}

const sameSettings = (a: Map<string, string>, b: Map<string, string>): boolean =>
    a.size === b.size && [...a].every(([key, text]) => b.get(key) === text);

/** What stands for one exact file: its saves, length and hash. */
const markOf = (json: string, savedBy: SavedBy): string => `${JSON.stringify(Object.entries(savedBy).sort())} ${json.length} ${hashString(json)}`;

export class SettingsFileHistory {
    /** What data.json has held since launch, oldest first. */
    private known: KnownFile[] = [];
    private readonly marks = new Set<string>();

    /**
     * data.json holds `json` now: this computer wrote it, or loaded it. `whole` is false for a file that lacked a
     * change of this computer's: only a merge was in use here, never that file.
     */
    holds(json: string, whole = true): void {
        const data = JSON.parse(json) as Record<string, unknown>; // SAFE: persistedJson wrote this text from a settings object
        const mark = markOf(json, savedByOf(data));
        if (this.marks.has(mark)) return;
        if (whole) this.marks.add(mark);
        const last = this.known[this.known.length - 1];
        const file = knownFile(data, last?.settings);
        if (last && sameSettings(last.settings, file.settings)) return;
        this.known.push(file);
        // Only the oldest goes. A file that grew from it then has no known base, and never a wrong one.
        if (this.known.length > REMEMBERED_FILES) this.known.shift();
    }

    /** These were the settings here before, exactly: someone put an earlier version of it back. */
    held(json: string): boolean {
        return this.marks.has(markOf(json, savedByOf(JSON.parse(json) as Record<string, unknown>))); // SAFE: persistedJson wrote this text from a settings object
    }

    /**
     * The file `arriving` grew from. Null when it is older than this launch: then nothing tells whose change is the
     * later one, so the arriving values win and what only this computer has stays (mergeSettings).
     */
    baseOf(arriving: Record<string, unknown>): Record<string, unknown> | null {
        const saved = savedByOf(arriving);
        const file = [...this.known].reverse().find(known => includes(saved, known.savedBy));
        if (!file) return null;
        const base: Record<string, unknown> = Object.fromEntries([...file.settings].map(([key, text]) => [key, JSON.parse(text) as unknown]));
        if (file.active) base.writingSessions = { ...(base.writingSessions as object), active: file.active }; // SAFE: a file with a running session has the object it is in
        return Object.keys(file.savedBy).length ? { ...base, savedBy: file.savedBy } : base;
    }
}
