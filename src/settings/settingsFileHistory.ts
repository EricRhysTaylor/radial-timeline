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
 * saves. The file an arriving one grew from is then the one known here that
 * has the most of its saves and none it lacks. When two saves crossed, there
 * can be two such files, each without the other's save: the arriving one grew
 * from both, merged. No clock is involved, and it holds for a computer that
 * was offline, and for a file Sync itself put together.
 */

import { hashString } from '../inquiry/services/InquiryCorpusService';
import { mergeSettings, savedByOf, type SavedBy } from './settingsMerge';

/** Files remembered. One that only moved the running writing session on doesn't count. */
const REMEMBERED_FILES = 500;

const includes = (all: SavedBy, some: SavedBy): boolean =>
    Object.entries(some).every(([computer, count]) => (Object.prototype.hasOwnProperty.call(all, computer) ? all[computer] : 0) >= count);

/** The saves that both include. */
const sharedSaves = (a: SavedBy, b: SavedBy): SavedBy =>
    Object.fromEntries(Object.entries(a).filter(([computer]) => Object.prototype.hasOwnProperty.call(b, computer)).map(([computer, count]) => [computer, Math.min(count, b[computer])]));

/** One settings file, as the text of each setting. A text it shares with the file before is held once. */
interface KnownFile {
    savedBy: SavedBy;
    /** Null once forgotten. */
    settings: Map<string, string> | null;
}

/** Of the running writing session, only which one it is: it changes about every 30 seconds. */
function settingTexts(data: Record<string, unknown>, before: Map<string, string> | null | undefined): Map<string, string> {
    const { savedBy: _savedBy, ...rest } = data;
    const sessions = rest.writingSessions as { active?: { id?: unknown } } | undefined; // SAFE: read only below, each step checked
    if (sessions?.active) rest.writingSessions = { ...sessions, active: { id: sessions.active.id } };
    const settings = new Map<string, string>();
    for (const [key, value] of Object.entries(rest)) {
        const text = JSON.stringify(value);
        const same = before?.get(key);
        settings.set(key, same === text ? same : text);
    }
    return settings;
}

const sameTexts = (a: Map<string, string>, b: Map<string, string>): boolean =>
    a.size === b.size && [...a].every(([key, text]) => b.get(key) === text);

/** What stands for one exact file: its saves, length and hash. */
const markOf = (json: string, savedBy: SavedBy): string => `${JSON.stringify(Object.entries(savedBy).sort())} ${json.length} ${hashString(json)}`;

export class SettingsFileHistory {
    /** What data.json has held since launch, oldest first. */
    private known: KnownFile[] = [];
    private forgotten = 0;
    private readonly marks = new Set<string>();

    /**
     * data.json holds `json` now: this computer wrote it, or loaded it. `whole` is false for a file that lacked a
     * change of this computer's: only a merge was in use here, never that file.
     */
    holds(json: string, whole = true): void {
        const data = JSON.parse(json) as Record<string, unknown>; // SAFE: persistedJson wrote this text from a settings object
        const savedBy = savedByOf(data);
        const mark = markOf(json, savedBy);
        if (this.marks.has(mark)) return;
        if (whole) this.marks.add(mark);
        const last = this.known[this.known.length - 1];
        const settings = settingTexts(data, last?.settings);
        // The same settings saved on two computers are two files: each can be the one a later file grew from.
        if (last?.settings && sameTexts(last.settings, settings) && includes(savedBy, last.savedBy)) return;
        this.known.push({ savedBy, settings });
        // Its saves are still known, so a file that grew from it has no known base, and never a wrong one.
        if (this.known.length - this.forgotten > REMEMBERED_FILES) this.known[this.forgotten++].settings = null;
    }

    /** These were the settings here before, exactly: someone put an earlier version of data.json back. */
    held(json: string): boolean {
        return this.marks.has(markOf(json, savedByOf(JSON.parse(json) as Record<string, unknown>))); // SAFE: persistedJson wrote this text from a settings object
    }

    /**
     * The file `arriving` grew from. Null when it is older than this launch, or forgotten: then nothing tells whose
     * change is the later one, so the arriving values win and what only this computer has stays (mergeSettings).
     */
    baseOf(arriving: Record<string, unknown>): Record<string, unknown> | null {
        return this.fileWith(savedByOf(arriving));
    }

    private fileWith(saves: SavedBy): Record<string, unknown> | null {
        let grewFrom: KnownFile[] = [];
        for (const file of [...this.known].reverse()) {
            if (!includes(saves, file.savedBy) || grewFrom.some(later => includes(later.savedBy, file.savedBy))) continue;
            grewFrom = [...grewFrom.filter(later => !includes(file.savedBy, later.savedBy)), file];
        }
        // In the same order on every computer, so each makes the same one of them.
        const order = (file: KnownFile) => JSON.stringify(Object.entries(file.savedBy).sort());
        grewFrom.sort((a, b) => (order(a) < order(b) ? -1 : 1));
        let merged: Record<string, unknown> | null = null;
        for (const { savedBy, settings } of grewFrom) {
            if (!settings) return null;
            const file: Record<string, unknown> = Object.fromEntries([...settings].map(([key, text]) => [key, JSON.parse(text) as unknown]));
            if (Object.keys(savedBy).length) file.savedBy = savedBy;
            if (!merged) {
                merged = file;
                continue;
            }
            const base = this.fileWith(sharedSaves(savedByOf(merged), savedBy));
            if (!base) return null;
            merged = mergeSettings(base, merged, file);
        }
        return merged;
    }
}
