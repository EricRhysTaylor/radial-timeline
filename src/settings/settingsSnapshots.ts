/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Settings recovery in the vault
 * --------------------------------
 * data.json holds an author's books, beat systems, worlds, export profiles and
 * PDF styles. It sits in the hidden .obsidian folder, so a backup of the notes
 * alone leaves it behind, and Obsidian's File recovery keeps copies of notes,
 * not of it. Another computer's Sync can also write an older file over it.
 *
 * The plugin keeps current.json and History in Radial Timeline/Recover/Settings, where the
 * author can see them (plan: Command Center/Agent Runs/2026-12-16 Author vault
 * safety plan.md):
 * - a daily copy, taken before the first change to data.json each day, so it
 *   holds the settings as they were before that day's changes; skipped when the
 *   settings are the same as the last daily copy; the newest 7 are kept;
 * - a copy taken when another computer's settings arrive through Sync and
 *   change what the author set, holding this computer's settings from just
 *   before; kept for 7 days (at most 50);
 * - a copy by hand (Back up settings) and a copy taken before each restore.
 *   The author made those, so they are never removed.
 *
 * A daily copy is of the file on disk (or what this computer last wrote to it),
 * never of the settings in memory: while saving is held those are defaults, and
 * a copy of them would push good copies out of the seven. A copy from before
 * another computer's settings holds memory, with a change not saved yet, and is
 * never taken while saving is held.
 *
 * A restore keeps the current Community settings and writing sessions. Those
 * are records of what happened (the connection, what was sent, sessions
 * written), not choices to go back on: an old copy could point the vault at a
 * book or connection it no longer has. So a copy leaves them out: the folder is
 * in the vault, and whatever shares or syncs the vault carries the copies.
 *
 * Two computers that both change settings on the same day, before Sync has
 * carried either's copy across, both write that day's file; Sync keeps one.
 * The other computer's copy of that day is lost, and its earlier days stay.
 */

import { looksLikeRawApiKey } from '../ai/credentials/rawKeyShape';
import { normalizePath } from 'obsidian';
import { t } from '../i18n';
import { recoveryData as snapshotData, formatRecovery, isNewerRecovery, newerRecoveryHolds, parseRecovery, restoreRecoveryData } from './recoveryFormat';
import { LEGACY_KEY_FIELDS, LOCAL_KEY_SERVER_FIELD } from '../ai/settings/migrateAiSettings';
import { systemFolderPath } from '../utils/systemFolder';
import { sameAuthorSettings } from './externalSettingsChange';

// A whole data.json arriving over Sync and an internal rollback still have
// their original semantics. Never use this path to import a portable backup.
function legacyData(data: Record<string, unknown>): Record<string, unknown> {
    const copy = { ...data };
    for (const key of KEPT_ON_RESTORE) delete copy[key];
    const ai = copy.aiSettings;
    if (ai && typeof ai === 'object' && 'credentials' in ai) {
        const credentials: Record<string, string> = {};
        if (ai.credentials && typeof ai.credentials === 'object') {
            for (const [key, value] of Object.entries(ai.credentials)) {
                if (['openaiSecretId', 'anthropicSecretId', 'googleSecretId', 'ollamaSecretId'].includes(key)
                    && typeof value === 'string' && !looksLikeRawApiKey(value)) credentials[key] = value;
            }
        }
        copy.aiSettings = { ...ai, credentials };
    }
    return copy;
}

export function restoreLiveFile(snapshot: Record<string, unknown>, current: Record<string, unknown>): Record<string, unknown> {
    const restored = legacyData(snapshot);
    for (const key of KEPT_ON_RESTORE) {
        if (current[key] === undefined) delete restored[key];
        else restored[key] = current[key];
    }
    return restored;
}

export const SETTINGS_SNAPSHOT_FOLDER = systemFolderPath('Recover', 'Settings');

export const SETTINGS_HISTORY = normalizePath(`${SETTINGS_SNAPSHOT_FOLDER}/History`);
export const CURRENT_SETTINGS = normalizePath(`${SETTINGS_SNAPSHOT_FOLDER}/current.json`);

/** Daily copies kept; copies by hand and before a restore are never removed. */
export const DAILY_SNAPSHOTS_KEPT = 7;

/**
 * Copies from before another computer's settings arrived are kept for this many days. They are kept by age, not
 * count: the folder syncs, so while two computers are open each change on one makes a copy on the other, and a
 * count would soon push out the copy taken before a stale file arrived.
 */
export const SYNC_SNAPSHOT_DAYS = 7;

/** The most of those copies kept, however recent: about 3 MB at a typical settings file's 60 KB. */
export const SYNC_SNAPSHOTS_MAX = 50;

/** Kept as they are now when a copy is restored, and left out of every copy. */
export const KEPT_ON_RESTORE = ['communityShare', 'writingSessions', 'savedBy', 'largeTextNoticeSettled', ...LEGACY_KEY_FIELDS, LOCAL_KEY_SERVER_FIELD] as const;

export type SettingsSnapshotKind = 'current' | 'before-replace' | 'daily' | 'by-hand' | 'before-restore' | 'before-sync';

export interface SettingsSnapshot {
    path: string;
    kind: SettingsSnapshotKind;
    /** Local date the copy was taken, YYYY-MM-DD. */
    day: string;
    /** Local time for every copy but a daily one, HH:MM; null for a daily copy. */
    time: string | null;
}

/** The adapter calls the copies need. Settings load in onload, before the vault's file list is ready. */
export interface SnapshotFiles {
    exists(path: string): Promise<boolean>;
    list(path: string): Promise<{ files: string[]; folders: string[] }>;
    read(path: string): Promise<string>;
    write(path: string, data: string): Promise<void>;
    // Obsidian serializes the read, comparison and replacement for this path.
    process?(path: string, change: (text: string) => string): Promise<string>;
    create(path: string, text: string): Promise<void>;
    mkdir(path: string): Promise<void>;
    /** Moves a file to the trash the author chose in Obsidian's Deleted files setting. */
    trash(path: string): Promise<void>;
}

const SUFFIX: Record<Exclude<SettingsSnapshotKind, 'daily' | 'current'>, string> = {
    'before-replace': 'before replace',
    'by-hand': 'by hand',
    'before-restore': 'before restore',
    'before-sync': 'before sync',
};

const KIND_OF: Record<string, Exclude<SettingsSnapshotKind, 'daily' | 'current'>> = {
    'before replace': 'before-replace',
    'by hand': 'by-hand',
    'before restore': 'before-restore',
    'before sync': 'before-sync',
};

const NAME = /^settings (\d{4}-\d{2}-\d{2})(?: (\d{2})\.(\d{2})\.(\d{2}) (by hand|before restore|before sync|before replace))?\.json$/;

const pad = (value: number): string => String(value).padStart(2, '0');

/** The local date, YYYY-MM-DD. */
export function snapshotDay(now: Date): string {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The file name for a copy taken at `now`. */
export function snapshotFileName(kind: Exclude<SettingsSnapshotKind, 'current'>, now: Date): string {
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
    return { path, kind: KIND_OF[suffix], day, time: `${hours}:${minutes}` };
}

/** Every copy in the folder, newest first. */
export async function listSnapshots(files: SnapshotFiles): Promise<SettingsSnapshot[]> {
    if (!(await files.exists(SETTINGS_SNAPSHOT_FOLDER))) return [];
    const listing = await files.list(SETTINGS_SNAPSHOT_FOLDER);
    const snapshots: SettingsSnapshot[] = [];
    const history = await files.exists(SETTINGS_HISTORY) ? (await files.list(SETTINGS_HISTORY)).files : [];
    for (const path of [...listing.files, ...history]) {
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

// Damaged input is for manual repair only. Use a separate retention budget so
// repeated launches neither create identical files nor displace a usable copy.
async function preserveRepairInput(files: SnapshotFiles, path: string, kind: 'daily' | 'before-sync' | 'before-restore' | 'before-replace',
    data: Record<string, unknown>, now: Date): Promise<string> {
    const project = snapshotData(data);
    for (const field of ['sourcePath', 'bookTitle']) {
        if (data[field] !== undefined) project[field] = data[field];
    }
    const text = JSON.stringify({ needsRepair: true, project }, null, 2);
    const existing: { path: string; original: string; sequence: number; day: string; body: string }[] = [];
    if (kind === 'daily' || kind === 'before-sync') {
        for (const file of (await files.list(SETTINGS_HISTORY)).files) {
            const original = file.replace(/ \(needs repair\)(?:-\d+)?\.json$/, '.json');
            const entry = parseSnapshotPath(original);
            if (file === original || entry?.kind !== kind) continue;
            const body = await files.read(file).catch(() => null);
            if (!body?.startsWith('{\n  "needsRepair": true,\n  "project": {')) continue;
            const numbered = /-(\d+)\.json$/.exec(file);
            existing.push({ path: file, original, sequence: numbered ? Number(numbered[1]) : 0, day: entry.day, body });
        }
    }
    const firstKept = snapshotDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SYNC_SNAPSHOT_DAYS - 1)));
    existing.sort((a, b) => b.original.localeCompare(a.original) || b.sequence - a.sequence);
    const same = existing.find(copy => copy.body === text && (kind !== 'before-sync' || copy.day >= firstKept));
    if (same) return same.path;
    const base = path.slice(0, -5) + ' (needs repair)';
    // Do not reuse a lower suffix after the first copy has aged out.
    const last = existing.find(copy => copy.original === path);
    let sequence = last ? last.sequence + 1 : 0;
    let target = base + (sequence ? '-' + sequence : '') + '.json';
    while (await files.exists(target)) target = base + '-' + (++sequence) + '.json';
    await files.create(target, text);
    if (await files.read(target) !== text) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
    const limit = kind === 'daily' ? DAILY_SNAPSHOTS_KEPT : SYNC_SNAPSHOTS_MAX;
    for (const [index, copy] of existing.entries()) {
        if ((index >= limit - 1 || (kind === 'before-sync' && copy.day < firstKept)) &&
            await files.read(copy.path).catch(() => null) === copy.body) await files.trash(copy.path);
    }
    return target;
}

async function writeSnapshot(files: SnapshotFiles, kind: Exclude<SettingsSnapshotKind, 'current'>, data: Record<string, unknown>, now: Date): Promise<string> {
    if (!(await files.exists(SETTINGS_SNAPSHOT_FOLDER))) await files.mkdir(SETTINGS_SNAPSHOT_FOLDER);
    if (!(await files.exists(SETTINGS_HISTORY))) await files.mkdir(SETTINGS_HISTORY);
    let path = normalizePath(`${SETTINGS_HISTORY}/${snapshotFileName(kind, now)}`);
    // Two copies with a time, taken in the same second, would share a name. The later one moves on a second rather
    // than write over the first: a copy before a restore must never replace the settings it kept.
    if (kind !== 'daily') {
        let at = now;
        while (await files.exists(path)) {
            at = new Date(at.getTime() + 1000);
            path = normalizePath(`${SETTINGS_HISTORY}/${snapshotFileName(kind, at)}`);
        }
    }
    let text: string;
    try {
        text = formatRecovery(data);
    } catch (error) {
        if (kind === 'by-hand') throw error;
        // Preserve pre-books and damaged input before migration or repair. Never
        // offer it to Restore, or let it displace a usable daily copy.
        return preserveRepairInput(files, path, kind, data, now);
    }
    await files.write(path, text);
    if (await files.read(path) !== text) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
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
        if (previous && sameAuthorSettings(previous, snapshotData(data))) return null;
    }
    const path = await writeSnapshot(files, 'daily', data, now);
    if (!parseSnapshotPath(path)) return path;
    for (const old of dailies.slice(DAILY_SNAPSHOTS_KEPT - 1)) await files.trash(old.path);
    return path;
}

/**
 * A copy of this computer's settings from just before another computer's arrived through Sync. Returns its path, or
 * null when they are the same as the newest such copy. Then removes these copies from before the last seven days,
 * and the oldest past fifty.
 */
export async function takeSyncSnapshot(files: SnapshotFiles, data: Record<string, unknown>, now: Date): Promise<string | null> {
    const copies = (await listSnapshots(files)).filter(snapshot => snapshot.kind === 'before-sync');
    const newest = copies[0];
    if (newest) {
        const previous = await readSnapshot(files, newest.path).catch(() => null);
        if (previous && sameAuthorSettings(previous, snapshotData(data))) return null;
    }
    const path = await writeSnapshot(files, 'before-sync', data, now);
    if (!parseSnapshotPath(path)) return path;
    const firstKept = snapshotDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SYNC_SNAPSHOT_DAYS - 1)));
    for (const [i, old] of copies.entries()) {
        if (old.day < firstKept || i >= SYNC_SNAPSHOTS_MAX - 1) await files.trash(old.path);
    }
    return path;
}

/**
 * Copies written before 9.2.0 still hold the Community connection and writing sessions. Rewrites each such copy
 * once without them, under the same name; a file that is not a settings copy, or holds neither, is left as it is.
 * Returns how many copies were rewritten, and whether the pass is complete: false when there is no folder yet
 * (Sync may still be bringing it) or a copy could not be read or written, so the caller tries again later.
 */
export async function cleanOldSnapshots(files: SnapshotFiles): Promise<{ cleaned: number; complete: boolean }> {
    if (!(await files.exists(SETTINGS_SNAPSHOT_FOLDER))) return { cleaned: 0, complete: false };
    let cleaned = 0;
    let complete = true;
    for (const snapshot of await listSnapshots(files)) {
        let parsed: unknown;
        try { parsed = JSON.parse(await files.read(snapshot.path)); }
        catch { complete = false; continue; } // SAFE: unreadable now (Sync may be writing it); tried again next launch
        // Only a settings copy: every one has its books list.
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray((parsed as { books?: unknown }).books)) continue;
        const data = parsed as Record<string, unknown>; // SAFE: a settings object, checked above
        if ('rtSettingsSnapshot' in data || !KEPT_ON_RESTORE.some(key => key in data)) continue;
        try {
            // Another computer or the daily trim may have removed it since the read.
            if (!(await files.exists(snapshot.path))) continue;
            await files.write(snapshot.path, JSON.stringify(legacyData(data), null, 2));
            cleaned++;
        } catch { complete = false; } // SAFE: one copy that cannot be written does not stop the others
    }
    return { cleaned, complete };
}

/** A copy by hand, or before a restore. Returns its path. */
export async function takeSnapshot(files: SnapshotFiles, kind: 'by-hand' | 'before-restore', data: Record<string, unknown>, now: Date): Promise<string> {
    return writeSnapshot(files, kind, data, now);
}

/** A copy's settings. Throws when the file is not a Radial Timeline settings file: every one has its books list. */
export async function readSnapshot(files: SnapshotFiles, path: string): Promise<Record<string, unknown>> {
    const parent = path.slice(0, path.lastIndexOf('/'));
    if (path !== CURRENT_SETTINGS && (!parseSnapshotPath(path) || (parent !== SETTINGS_SNAPSHOT_FOLDER && parent !== SETTINGS_HISTORY))) {
        throw new Error(t('ui.main.settingsCopyNotSettings'));
    }
    return parseRecovery(await files.read(path), path === CURRENT_SETTINGS || parent === SETTINGS_HISTORY);
}

export const restoredSettings = restoreRecoveryData;

async function trashDisplaced(files: SnapshotFiles, path: string): Promise<void> {
    try { await files.trash(path); }
    catch (error) {
        // Another device may already have removed this duplicate.
        if (await files.exists(path)) throw error;
    }
}

// Two devices may sync current.json without syncing data.json. Keep one verified
// copy per distinct displaced version, with an independent seven-day, 50-file limit.
async function preserveDisplacedSettings(files: SnapshotFiles, data: Record<string, unknown>, now: Date) {
    const copies = (await listSnapshots(files)).filter(s => s.kind === 'before-replace' && s.path.startsWith(SETTINGS_HISTORY + '/'));
    const firstKept = snapshotDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SYNC_SNAPSHOT_DAYS - 1)));
    const expected = formatRecovery(data);
    const today = snapshotDay(now);
    const matches = new Set<string>();
    let keptPath: string | undefined;
    for (const copy of copies.slice(0, SYNC_SNAPSHOTS_MAX)) {
        if (copy.day < firstKept) break;
        if (await files.read(copy.path).catch(() => null) !== expected) continue;
        matches.add(copy.path);
        if (copy.day === today) keptPath ??= copy.path;
    }
    // Refresh the date before removing duplicates. Reserve one slot for this
    // version even when it is today's oldest file and the folder is full.
    if (!keptPath) await writeSnapshot(files, 'before-replace', data, now);
    let slots = SYNC_SNAPSHOTS_MAX - 1;
    for (const copy of copies) {
        if (copy.path === keptPath) continue;
        if (matches.has(copy.path)) {
            if (await files.read(copy.path).catch(() => null) === expected) await trashDisplaced(files, copy.path);
            continue;
        }
        if (copy.day < firstKept || slots === 0) await trashDisplaced(files, copy.path);
        else slots--;
    }
}

/** Never apply current.json automatically. Protect a different copy arriving through Git
 * or Sync before replacing it. A newer version's copy stays as it is. That is
 * reported only when a setting here is not in it. An unrecognized file stays untouched too, and is reported. */
export async function refreshCurrentSettings(files: SnapshotFiles, data: Record<string, unknown>, prior: string | null): Promise<void> {
    const text = formatRecovery(data);
    const exists = await files.exists(CURRENT_SETTINGS);
    const old = exists ? await files.read(CURRENT_SETTINGS) : '';
    const normalized = old.replace(/\r\n/g, '\n');
    if (normalized === text) return;
    if (exists) {
        if (!files.process) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
        if (isNewerRecovery(normalized)) {
            if (newerRecoveryHolds(normalized, data)) return;
            throw new Error(t('ui.main.settingsCopyNotSettings'));
        }
        const other = parseRecovery(old, true);
        if (normalized !== formatRecovery(other)) throw new Error(t('ui.main.settingsCopyNotSettings'));
        let priorCopy: string | undefined;
        try { if (prior) priorCopy = formatRecovery(JSON.parse(prior) as Record<string, unknown>); }
        catch { /* Preserve the existing version if the previous settings needed repair. */ }
        if (normalized !== priorCopy) {
            await preserveDisplacedSettings(files, other, new Date());
        }
        await files.process(CURRENT_SETTINGS, value => {
            if (value !== old) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
            return text;
        });
    } else {
        if (!(await files.exists(SETTINGS_SNAPSHOT_FOLDER))) await files.mkdir(SETTINGS_SNAPSHOT_FOLDER);
        await files.create(CURRENT_SETTINGS, text);
    }
    if (await files.read(CURRENT_SETTINGS) !== text) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
}
