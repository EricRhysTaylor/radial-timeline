/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Copies of data.json in the vault
 * --------------------------------
 * data.json holds an author's books, beat systems, worlds, export profiles and
 * PDF styles. It sits in the hidden .obsidian folder, so a backup of the notes
 * alone leaves it behind, and Obsidian's File recovery keeps copies of notes,
 * not of it. Another computer's Sync can also write an older file over it.
 *
 * The plugin keeps copies in Radial Timeline/Recover/Settings, where the
 * author can see them (plan: Command Center/Agent Runs/2026-12-16 Author vault
 * safety plan.md):
 * - a daily copy, taken before the first change to data.json each day, so it
 *   holds the settings as they were before that day's changes; skipped when the
 *   settings are the same as the last daily copy; the newest 7 are kept;
 * - a copy by hand (Back up settings) and a copy taken before each restore.
 *   The author made those, so they are never removed.
 *
 * Every copy is of the file on disk (or what this computer last wrote to it),
 * never of the settings in memory: while saving is held those are defaults, and
 * a copy of them would push good copies out of the seven.
 *
 * A restore keeps the current Community settings and writing sessions. Those
 * are records of what happened (the connection, what was sent, sessions
 * written), not choices to go back on: an old copy could point the vault at a
 * book or connection it no longer has.
 *
 * Two computers that both change settings on the same day, before Sync has
 * carried either's copy across, both write that day's file; Sync keeps one.
 * The other computer's copy of that day is lost, and its earlier days stay.
 */

import { normalizePath } from 'obsidian';
import { t } from '../i18n';
import { systemFolderPath } from '../utils/systemFolder';
import { sameAuthorSettings } from './externalSettingsChange';

export const SETTINGS_SNAPSHOT_FOLDER = systemFolderPath('Recover', 'Settings');

/** Daily copies kept; copies by hand and before a restore are never removed. */
export const DAILY_SNAPSHOTS_KEPT = 7;

/** Kept as they are now when a copy is restored. */
export const KEPT_ON_RESTORE = ['communityShare', 'writingSessions'] as const;

export type SettingsSnapshotKind = 'daily' | 'by-hand' | 'before-restore';

export interface SettingsSnapshot {
    path: string;
    kind: SettingsSnapshotKind;
    /** Local date the copy was taken, YYYY-MM-DD. */
    day: string;
    /** Local time for copies by hand and before a restore, HH:MM; null for a daily copy. */
    time: string | null;
}

/** The adapter calls the copies need. Settings load in onload, before the vault's file list is ready. */
export interface SnapshotFiles {
    exists(path: string): Promise<boolean>;
    list(path: string): Promise<{ files: string[]; folders: string[] }>;
    read(path: string): Promise<string>;
    write(path: string, data: string): Promise<void>;
    mkdir(path: string): Promise<void>;
    /** Moves a file to the trash the author chose in Obsidian's Deleted files setting. */
    trash(path: string): Promise<void>;
}

const SUFFIX: Record<Exclude<SettingsSnapshotKind, 'daily'>, string> = {
    'by-hand': 'by hand',
    'before-restore': 'before restore',
};

const NAME = /^settings (\d{4}-\d{2}-\d{2})(?: (\d{2})\.(\d{2})\.(\d{2}) (by hand|before restore))?\.json$/;

const pad = (value: number): string => String(value).padStart(2, '0');

/** The local date, YYYY-MM-DD. */
export function snapshotDay(now: Date): string {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The file name for a copy taken at `now`. */
export function snapshotFileName(kind: SettingsSnapshotKind, now: Date): string {
    const day = snapshotDay(now);
    if (kind === 'daily') return `settings ${day}.json`;
    return `settings ${day} ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())} ${SUFFIX[kind]}.json`;
}

/** A copy's kind and time, from its file name; null for any other file in the folder. */
export function parseSnapshotPath(path: string): SettingsSnapshot | null {
    const name = path.slice(path.lastIndexOf('/') + 1);
    const match = NAME.exec(name);
    if (!match) return null;
    const [, day, hours, minutes, , suffix] = match;
    if (!suffix) return { path, kind: 'daily', day, time: null };
    return { path, kind: suffix === 'by hand' ? 'by-hand' : 'before-restore', day, time: `${hours}:${minutes}` };
}

/** Every copy in the folder, newest first. */
export async function listSnapshots(files: SnapshotFiles): Promise<SettingsSnapshot[]> {
    if (!(await files.exists(SETTINGS_SNAPSHOT_FOLDER))) return [];
    const listing = await files.list(SETTINGS_SNAPSHOT_FOLDER);
    const snapshots: SettingsSnapshot[] = [];
    for (const path of listing.files) {
        const snapshot = parseSnapshotPath(path);
        if (snapshot) snapshots.push(snapshot);
    }
    // By day, then time to the second (from the file name); a daily copy is taken before the day's first change, so
    // it sorts first in its day.
    const order = (snapshot: SettingsSnapshot): string => {
        const match = NAME.exec(snapshot.path.slice(snapshot.path.lastIndexOf('/') + 1));
        const seconds = match?.[2] ? `${match[2]}.${match[3]}.${match[4]}` : '00.00.00';
        return `${snapshot.day} ${seconds} ${snapshot.kind === 'daily' ? 0 : 1}`;
    };
    return snapshots.sort((a, b) => (order(a) < order(b) ? 1 : order(a) > order(b) ? -1 : 0));
}

async function writeSnapshot(files: SnapshotFiles, kind: SettingsSnapshotKind, data: Record<string, unknown>, now: Date): Promise<string> {
    if (!(await files.exists(SETTINGS_SNAPSHOT_FOLDER))) await files.mkdir(SETTINGS_SNAPSHOT_FOLDER);
    const path = normalizePath(`${SETTINGS_SNAPSHOT_FOLDER}/${snapshotFileName(kind, now)}`);
    // The same text Obsidian writes to data.json, so a copy can be put back by hand.
    await files.write(path, JSON.stringify(data, null, 2));
    return path;
}

/**
 * Today's daily copy of `data`, the settings file as it is before today's first change. Returns its path, or null
 * when today already has one or the settings are the same as the last daily copy. Then removes the oldest daily
 * copies past seven.
 */
export async function takeDailySnapshot(files: SnapshotFiles, data: Record<string, unknown>, now: Date): Promise<string | null> {
    const dailies = (await listSnapshots(files)).filter(snapshot => snapshot.kind === 'daily');
    const day = snapshotDay(now);
    if (dailies.some(snapshot => snapshot.day === day)) return null;
    const newest = dailies[0];
    if (newest) {
        const previous = await readSnapshot(files, newest.path).catch(() => null);
        if (previous && sameAuthorSettings(previous, data)) return null;
    }
    const path = await writeSnapshot(files, 'daily', data, now);
    for (const old of dailies.slice(DAILY_SNAPSHOTS_KEPT - 1)) await files.trash(old.path);
    return path;
}

/** A copy by hand, or before a restore. Returns its path. */
export async function takeSnapshot(files: SnapshotFiles, kind: Exclude<SettingsSnapshotKind, 'daily'>, data: Record<string, unknown>, now: Date): Promise<string> {
    return writeSnapshot(files, kind, data, now);
}

/** A copy's settings. Throws when the file is not a Radial Timeline settings file: every one has its books list. */
export async function readSnapshot(files: SnapshotFiles, path: string): Promise<Record<string, unknown>> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(await files.read(path));
    } catch {
        throw new Error(t('ui.main.settingsCopyNotSettings'));
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray((parsed as { books?: unknown }).books)) {
        throw new Error(t('ui.main.settingsCopyNotSettings'));
    }
    return parsed as Record<string, unknown>;
}

/** The copy's settings, with this vault's current Community settings and writing sessions in place. */
export function restoredSettings(snapshot: Record<string, unknown>, current: Record<string, unknown>): Record<string, unknown> {
    const restored: Record<string, unknown> = { ...snapshot };
    for (const key of KEPT_ON_RESTORE) {
        if (current[key] === undefined) delete restored[key];
        else restored[key] = current[key];
    }
    return restored;
}
