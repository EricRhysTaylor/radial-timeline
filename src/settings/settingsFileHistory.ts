/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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
 * can be two such files, each without the other's save. Each computer merged
 * the other's file into its own then. What this one held after that is noted
 * here, and what the other held is worked out, once as if it read only the last
 * of this one's files and once as if it read each: they differ where both had
 * changed the same setting. No clock is involved, and it holds for a computer that
 * was offline, and for a file Sync itself put together.
 */

import { hashString } from '../inquiry/services/InquiryCorpusService';
import { ACTIVITY_TIMES, mergeSettings, savedByOf, type GrewFrom, type SavedBy } from './settingsMerge';

/** Files remembered. One that only moved the running writing session on doesn't count. */
const REMEMBERED_FILES = 500;
/** Saves of a running writing session remembered: about sixteen hours of writing. */
const REMEMBERED_SESSIONS = 2_000;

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
    /** Never a file: what this computer held after it took one in. */
    merged: boolean;
}

/** The running writing session in one file: which one, and when the author last did something in it. */
interface KnownSession {
    savedBy: SavedBy;
    active: Record<string, unknown> | null;
}

/** Of the running writing session, only which one it is: it changes about every 30 seconds (KnownSession). */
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

/** The settings in `json` are these, but for how far the running writing session is. */
export const sameHeld = (json: string, settings: Record<string, unknown>): boolean =>
    sameTexts(settingTexts(JSON.parse(json) as Record<string, unknown>, null), settingTexts(settings, null)); // SAFE: persistedJson wrote this text from a settings object

/** What stands for one exact file: its saves, length and hash. */
const markOf = (json: string, savedBy: SavedBy): string => `${JSON.stringify(Object.entries(savedBy).sort())} ${json.length} ${hashString(json)}`;

export class SettingsFileHistory {
    /** What data.json has held since launch, oldest first. */
    private known: KnownFile[] = [];
    private forgotten = 0;
    private readonly marks = new Set<string>();
    private sessions: KnownSession[] = [];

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
        this.add(data, savedBy, false);
        const active = (data.writingSessions as { active?: Record<string, unknown> } | undefined)?.active; // SAFE: only these keys are read, each may be missing
        const session = active ? Object.fromEntries(['id', ...ACTIVITY_TIMES].filter(key => active[key] !== undefined).map(key => [key, active[key]])) : null;
        this.sessions.push({ savedBy, active: session });
        if (this.sessions.length > REMEMBERED_SESSIONS) this.sessions.shift();
    }

    /** The running session in the newest file that these saves include. Null when there was none, or two saves crossed. */
    private sessionWith(saves: SavedBy): Record<string, unknown> | null {
        const read = this.sessions.filter(({ savedBy }) => includes(saves, savedBy));
        const newest = read[read.length - 1];
        return newest && read.every(({ savedBy }) => includes(newest.savedBy, savedBy)) ? newest.active : null;
    }

    /** This computer took a file in, and holds these settings now, with no change of its own that isn't saved. */
    took(json: string): void {
        const data = JSON.parse(json) as Record<string, unknown>; // SAFE: persistedJson wrote this text from a settings object
        this.add(data, savedByOf(data), true);
    }

    private add(data: Record<string, unknown>, savedBy: SavedBy, merged: boolean): void {
        const last = this.known[this.known.length - 1];
        const settings = settingTexts(data, last?.settings);
        // The same settings again need no second place, unless this file also stands for one the last lacks: the same
        // settings saved on two computers, or a change that this file takes back.
        const standsFor = (file: KnownFile) => includes(savedBy, file.savedBy);
        if (last?.settings && (merged || !last.merged) && sameTexts(last.settings, settings) && standsFor(last)
            && this.known.every(file => !standsFor(file) || includes(last.savedBy, file.savedBy))) return;
        this.known.push({ savedBy, settings, merged });
        // Its saves are still known, so a file that grew from it has no known base, and never a wrong one.
        if (this.known.length - this.forgotten > REMEMBERED_FILES) this.known[this.forgotten++].settings = null;
    }

    /** These were the settings here before, exactly: someone put an earlier version of data.json back. */
    held(json: string): boolean {
        return this.marks.has(markOf(json, savedByOf(JSON.parse(json) as Record<string, unknown>))); // SAFE: persistedJson wrote this text from a settings object
    }

    /**
     * `arriving` lacks an older save of this computer's that differs from the settings `now`. That save may still reach
     * the other computer, and nothing would tell it that a later one took the change back.
     */
    lacksOlderSave(arriving: Record<string, unknown>, now: Record<string, unknown>, computer: string): boolean {
        const [seen, last] = [arriving, now].map(settings => savedByOf(settings)[computer] ?? 0);
        const texts = settingTexts(now, null);
        return this.known.some(({ savedBy, settings }) => {
            const count = savedBy[computer] ?? 0;
            return count > seen && count < last && (!settings || !sameTexts(settings, texts));
        });
    }

    /**
     * The file `arriving` grew from. Null when it is older than this launch, or forgotten: then nothing tells whose
     * change is the later one, so the arriving values win and what only this computer has stays (mergeSettings).
     */
    baseOf(arriving: Record<string, unknown>): GrewFrom | null {
        const saves = savedByOf(arriving);
        // The computer that saved it last: its newest save is the one no file here has.
        const author = Object.keys(saves).find(computer => !this.known.some(file => includes(file.savedBy, { [computer]: saves[computer] })));
        const before = this.before(saves, author, new Map());
        const active = this.sessionWith(saves);
        if (!before || !active) return before;
        const withTimes = (settings: Record<string, unknown>) => {
            const sessions = settings.writingSessions as { active?: { id?: unknown } } | undefined; // SAFE: read only here, each step checked
            return sessions?.active && sessions.active.id === active.id ? { ...settings, writingSessions: { ...sessions, active } } : settings;
        };
        return { here: withTimes(before.here), there: withTimes(before.there), thereToo: withTimes(before.thereToo) };
    }

    /** `found` holds what was worked out for this arriving file: each earlier crossing is needed again and again. */
    private before(saves: SavedBy, author: string | undefined, found: Map<string, GrewFrom | null>): GrewFrom | null {
        const key = JSON.stringify(Object.entries(saves).sort());
        const known = found.get(key);
        if (known !== undefined) return known;
        const here = this.heldWith(saves, author, 'here', found);
        const there = here && this.heldWith(saves, author, 'there', found);
        const thereToo = there && this.heldWith(saves, author, 'thereToo', found);
        const before = here && there && thereToo && { here, there, thereToo };
        found.set(key, before);
        return before;
    }

    /** What a computer held once it knew exactly these saves. */
    private heldWith(saves: SavedBy, author: string | undefined, side: keyof GrewFrom, found: Map<string, GrewFrom | null>): Record<string, unknown> | null {
        let files: KnownFile[] = [];
        for (const file of [...this.known].reverse()) {
            if ((file.merged && side !== 'here') || !includes(saves, file.savedBy) || files.some(later => includes(later.savedBy, file.savedBy))) continue;
            files = [file, ...files.filter(later => !includes(file.savedBy, later.savedBy))];
        }
        // When saves crossed, each computer had its own file first, and took the other's in after it.
        const ownOf = (file: KnownFile) => (author && file.savedBy[author]) || 0;
        if (side !== 'here') files.reverse().sort((a, b) => ownOf(b) - ownOf(a));
        // Then the ones that led to each, in the order they were made.
        if (side === 'thereToo') files = files.flatMap((file, i) => i === 0 ? [file] : this.known.filter(earlier =>
            earlier === file || (!earlier.merged && includes(file.savedBy, earlier.savedBy) && !includes(files[0].savedBy, earlier.savedBy))));
        let held: Record<string, unknown> | null = null;
        for (const { savedBy, settings } of files) {
            if (!settings) return null;
            const file: Record<string, unknown> = Object.fromEntries([...settings].map(([key, text]) => [key, JSON.parse(text) as unknown]));
            if (Object.keys(savedBy).length) file.savedBy = savedBy;
            if (!held) {
                held = file;
                continue;
            }
            const before = this.before(sharedSaves(savedByOf(held), savedBy), author, found);
            if (!before) return null;
            held = mergeSettings(side === 'here' ? before : { here: before[side], there: before.here, thereToo: before.here }, held, file);
        }
        return held;
    }
}
