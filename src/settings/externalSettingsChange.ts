/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * data.json changed by another computer while this one is running
 * ---------------------------------------------------------------
 * With the vault open on two computers, Obsidian Sync carries each one's
 * data.json to the other. The plugin used to ignore the arriving file and keep
 * its own settings in memory, so its next save wrote over the other computer's
 * changes, and Sync carried that back. Now the plugin loads the arriving file.
 *
 * A change made here that is not in data.json yet is kept beside the other
 * computer's (settingsMerge.ts). A save that finds another computer's file on
 * disk does the same before it writes (main.ts, performSave).
 *
 * The settings are loaded into the same object the plugin already holds, so a
 * service that kept a reference to it (SceneDataService, ReleaseNotesService)
 * sees the new values without being told.
 *
 * data.json also holds each computer's view (the timeline's mode, the book it
 * shows) and records the plugin writes as it works (Community send stamps,
 * sync times). Those are not settings the author changed: this computer keeps
 * its own view, and an arriving file that differs only in them loads without
 * a Notice (code review 2026-11-30, item 7).
 */
import type { BookProfile } from '../types/settings';

/**
 * This computer's view: kept as this computer has it when another computer's
 * file loads, so a mode switch there never moves the timeline here.
 * `sourcePath` follows `activeBookId` (loadSettings sets it from the book).
 */
export const VIEW_STATE_KEYS = ['currentMode', 'activeBookId', 'timelineScope', 'sourcePath', 'lastSettingsTab'] as const;

/**
 * Records the plugin writes as it works, not choices the author made: they
 * load with the rest of the file, without a Notice. Dotted paths into the
 * settings; `*` stands for every key at that level (each book's record).
 */
export const BOOKKEEPING_PATHS: readonly string[] = [
    'communityShare.connection.lastSyncedAt',
    'communityShare.connection.lastSyncedPayloadHash',
    'communityShare.connection.bookListSyncedAt',
    'communityShare.connection.bookListSyncError',
    'communityShare.connection.bookListSyncFailedAt',
    'communityShare.preview',
    'communityShare.publishHistory',
    'communityShare.lastError',
    'communityShare.dailyBackfill',
    'communityShare.sharingNoticeOwed',
    'communityShare.timelineShares.*.lastSentHash',
    'communityShare.timelineShares.*.lastSentAt',
    'communityShare.timelineShares.*.documentRevision',
    'communityShare.timelineShares.*.lastError',
    'communityShare.timelineShares.*.droppedReveals',
    'communityShare.timelineShares.*.scenesWithoutStableId',
    'communityShare.timelineShares.*.sceneIdPaths',
    'communityShare.timelineShares.*.updatesNoticeOwed',
    // Which computers' saves the file includes (settingsFileHistory.ts).
    'savedBy',
    'pendingTrackedRestore',
    // The one-time Large text size notice (largeTextNotice.ts).
    'largeTextNoticeSettled',
    // Beside a key that waits for secret storage: the server it is for (ai/settings/migrateAiSettings.ts).
    'localApiKeyServer',
    // The running writing session saves about every 30 seconds: its times, word counts and current scene.
    'writingSessions.active',
];

/** The arriving file with this computer's view in place of the other computer's. */
export function withViewStateOf(here: object, arriving: Record<string, unknown>): Record<string, unknown> {
    const kept: Record<string, unknown> = { ...arriving };
    const view = here as Record<string, unknown>; // SAFE: settings are a plain object; only the view keys are read
    for (const key of VIEW_STATE_KEYS) {
        if (view[key] === undefined) delete kept[key];
        else kept[key] = view[key];
    }
    return kept;
}

function removePath(value: unknown, path: readonly string[]): void {
    if (!value || typeof value !== 'object' || path.length === 0) return;
    const record = value as Record<string, unknown>; // SAFE: checked to be an object above
    const [head, ...rest] = path;
    const keys = head === '*' ? Object.keys(record) : [head];
    for (const key of keys) {
        if (rest.length === 0) delete record[key];
        else removePath(record[key], rest);
    }
}

/** JSON with every object's keys sorted, so two computers' files compare by content, not key order. */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) // SAFE: checked to be a plain object
        : item);
}

function settingsPart(data: unknown): string {
    const copy: unknown = JSON.parse(JSON.stringify(data));
    if (copy && typeof copy === 'object') {
        for (const key of VIEW_STATE_KEYS) delete (copy as Record<string, unknown>)[key]; // SAFE: checked to be an object
        for (const path of BOOKKEEPING_PATHS) removePath(copy, path.split('.'));
    }
    return canonicalJson(copy);
}

/**
 * True when the arriving file changes a setting the author would notice:
 * anything besides the view and the bookkeeping. `lastPersisted` is the file
 * as this computer last wrote or loaded it; without one, every change counts.
 */
export function changesAuthorSettings(lastPersisted: string | null, arriving: unknown): boolean {
    if (lastPersisted === null) return true;
    return settingsPart(JSON.parse(lastPersisted)) !== settingsPart(arriving);
}

/** True when two settings files differ only in the view and the bookkeeping. */
export function sameAuthorSettings(a: unknown, b: unknown): boolean {
    return settingsPart(a) === settingsPart(b);
}

/** The text this computer last wrote to, or read from, data.json, for comparing. */
export function persistedJson(data: unknown): string {
    return JSON.stringify(data);
}

/** The file holds what this computer last wrote or loaded: Sync delivered our own file back, or nothing changed. */
export function isSameAsLastPersisted(lastPersisted: string | null, data: unknown): boolean {
    return lastPersisted !== null && lastPersisted === persistedJson(data);
}

/** Empty `live` and fill it from `fresh`, keeping its identity and that of every value that is the same in both. */
function fillInPlace<T extends object>(live: T, fresh: T): T {
    const target = live as Record<string, unknown>; // SAFE: settings are a plain object; keys are swapped wholesale
    const held = { ...target };
    for (const key of Object.keys(target)) delete target[key];
    for (const [key, value] of Object.entries(fresh)) {
        target[key] = JSON.stringify(held[key]) === JSON.stringify(value) ? held[key] : value;
    }
    return live;
}

/**
 * Empty `live` and fill it from `fresh`, keeping its identity. Returns `live`. A book keeps its identity too: an open
 * Settings card holds the book it shows, and an edit there has to reach the book that is saved.
 */
export function replaceSettingsInPlace<T extends object>(live: T, fresh: T): T {
    const booksOf = (settings: T): BookProfile[] => (settings as { books?: BookProfile[] }).books ?? []; // SAFE: settings hold their books here; a new vault has none
    const shown = booksOf(live);
    const held = new Map(shown.map(book => [book.id, book]));
    const books = booksOf(fresh).map(book => {
        const own = held.get(book.id);
        held.delete(book.id);
        return own && own !== book ? fillInPlace(own, book) : book;
    });
    fillInPlace(live, fresh);
    if (books.length && booksOf(live) !== shown) (live as { books?: BookProfile[] }).books = books; // SAFE: as above
    return live;
}

/**
 * The settings the Scene time strips draw from, as one string: everything but the view, the bookkeeping above and
 * writing sessions. A save that changes none of them (a running writing session saves every half minute) leaves
 * the strips as they are.
 */
export function sceneTimeSettingsKey(settings: object): string {
    const copy = JSON.parse(JSON.stringify(settings)) as Record<string, unknown>; // SAFE: settings are plain JSON
    delete copy.writingSessions;
    return settingsPart(copy);
}
