/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Two computers' changes to one data.json
 * ---------------------------------------
 * Sync can bring another computer's data.json while this one holds a change
 * it has not written yet, or one it wrote and the other had not seen. Both
 * files grew from an earlier one (settingsFileHistory.ts), so each side's
 * changes can be told from that file, and both are kept:
 * - a setting changed on one side only takes that side's value;
 * - a list whose items have ids (books, worlds, saved beat systems, writing
 *   sessions) is merged item by item;
 * - an item changed on one side and removed on the other stays;
 * - of the running writing session, the copy with the latest activity stands (mergeRunningSession);
 * - the same setting changed on both sides takes the arriving value. The
 *   caller keeps a copy of this computer's settings and tells the author
 *   (main.ts, loadSettingsFromAnotherComputer).
 */

import { buildDefaultAiSettings } from '../ai/settings/aiSettings';
import { canonicalJson } from './externalSettingsChange';

/** Which saves a settings file includes: for each computer, the number of its last one (settingsFileHistory.ts). */
export type SavedBy = Record<string, number>;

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

type SettingsRecord = Record<string, unknown>;

/** Two records that name different things are never mixed field by field. */
const IDENTITY_KEYS = ['id', 'connectionId', 'profileId'] as const;

/**
 * Settings that only make sense as a set: changed on both sides, the whole set comes from the arriving file. A Local
 * server's key and the permission for an unencrypted connection were given for one address, never for another.
 */
const KEPT_TOGETHER: ReadonlyArray<readonly string[]> = [
    ['aiSettings.provider', 'aiSettings.modelPolicy'],
    [
        'aiSettings.localLlm.backend', 'aiSettings.localLlm.baseUrl', 'aiSettings.localLlm.defaultModelId',
        'aiSettings.localLlm.allowUnencryptedNetwork', 'aiSettings.credentials.ollamaSecretId',
    ],
];

const same = (a: unknown, b: unknown): boolean => a === b || canonicalJson(a) === canonicalJson(b);

const isRecord = (value: unknown): value is SettingsRecord => !!value && typeof value === 'object' && !Array.isArray(value);

/** A record's own value: a subplot or path named "constructor" is not Object's. */
const own = (record: SettingsRecord, key: string): unknown => Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

/** A list's items by id, or null when an item has no id or two share one. */
function itemsById(value: unknown): Map<string, SettingsRecord> | null {
    if (!Array.isArray(value)) return null;
    const items = new Map<string, SettingsRecord>();
    for (const item of value as unknown[]) {
        if (!isRecord(item) || typeof item.id !== 'string' || !item.id || items.has(item.id)) return null;
        items.set(item.id, item);
    }
    return items;
}

/**
 * What a setting changed on both sides becomes: the arriving value; or nothing, when the merge is the file a third
 * one grew from (settingsFileHistory.ts), which can't tell which of the two values that file's computer took.
 */
type Disputed = 'arriving' | 'unknown';

function mergeRecords(base: SettingsRecord, ours: SettingsRecord, theirs: SettingsRecord, disputed: Disputed): SettingsRecord {
    const merged = new Map<string, unknown>();
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
        merged.set(key, mergeValue(own(base, key), own(ours, key), own(theirs, key), disputed));
    }
    return Object.fromEntries([...merged].filter(([, value]) => value !== undefined));
}

function mergeLists(base: Map<string, SettingsRecord>, ours: Map<string, SettingsRecord>, theirs: Map<string, SettingsRecord>, disputed: Disputed): unknown[] {
    // The arriving order, unless only this computer moved items. An item the other list lacks follows the one before it.
    const both = [...base.keys()].filter(id => ours.has(id) && theirs.has(id));
    const movedThere = !same(both, [...theirs.keys()].filter(id => both.includes(id)));
    const movedHere = !same(both, [...ours.keys()].filter(id => both.includes(id)));
    const [first, second] = movedHere && !movedThere ? [ours, theirs] : [theirs, ours];
    const order = [...first.keys()];
    [...second.keys()].forEach((id, i, ids) => {
        if (first.has(id)) return;
        let at = i ? order.indexOf(ids[i - 1]) + 1 : 0;
        while (at < order.length && !second.has(order[at])) at++;
        order.splice(at, 0, id);
    });
    return order
        .map(id => mergeValue(base.get(id), ours.get(id), theirs.get(id), disputed))
        .filter(item => item !== undefined);
}

/** `undefined` is a value that isn't there: never set, or removed. */
function mergeValue(base: unknown, ours: unknown, theirs: unknown, disputed: Disputed): unknown {
    const settled = disputed === 'arriving' ? theirs : undefined;
    if (same(base, ours) || same(ours, theirs)) return theirs;
    if (same(base, theirs)) return ours;
    if (ours === undefined) return theirs;
    if (theirs === undefined) return ours;
    if (isRecord(ours) && isRecord(theirs)) {
        const before = isRecord(base) ? base : {};
        const identity = IDENTITY_KEYS.find(key => ours[key] !== undefined && theirs[key] !== undefined && ours[key] !== theirs[key]);
        if (identity) return before[identity] === theirs[identity] ? ours : settled;
        return mergeRecords(before, ours, theirs, disputed);
    }
    const [ourItems, theirItems] = [itemsById(ours), itemsById(theirs)];
    if (ourItems && theirItems) return mergeLists(itemsById(base) ?? new Map<string, SettingsRecord>(), ourItems, theirItems, disputed); // SAFE: no earlier list means every item is new
    return settled;
}

const valueAt = (settings: SettingsRecord, path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => isRecord(value) ? own(value, key) : undefined, settings);

/** `settings` with another value at `path`. The settings it was made from stay as they are. */
function withValueAt(settings: SettingsRecord, [key, ...rest]: string[], value: unknown): SettingsRecord {
    const inner = own(settings, key);
    if (value === undefined && (rest.length ? !isRecord(inner) : inner === undefined)) return settings;
    const next = rest.length ? withValueAt(isRecord(inner) ? inner : {}, rest, value) : value;
    const { [key]: _old, ...others } = settings;
    return next === undefined ? others : { ...settings, [key]: next };
}

/** When the author last did something in a session: started it, wrote, resumed it, or paused it by hand. */
const lastActivity = (session: SettingsRecord): number => Math.max(0, ...[
    session.startedAt, session.lastResumedAt, session.lastActivityAt,
].map(time => (typeof time === 'string' && Date.parse(time)) || 0));

/**
 * The writing session that is running. Every computer shows it and keeps noting its time, and one that heard nothing
 * for a while pauses its copy, so the copy with the latest activity stands, whole. A session among the finished
 * records never runs again.
 */
function mergeRunningSession(base: unknown, ours: unknown, theirs: unknown, finished: ReadonlySet<unknown>): unknown {
    const before = isRecord(base) ? base.id : undefined;
    const running = (session: unknown) => isRecord(session) && !finished.has(session.id) ? session : undefined;
    const [here, there] = [running(ours), running(theirs)];
    if (here?.id !== there?.id) {
        // Started, ended or discarded on one side only.
        if (here?.id === before) return there;
        if (there?.id === before) return here;
    }
    if (!here || !there) return here ?? there;
    const later = lastActivity(here) - lastActivity(there);
    // The same activity, and one copy has been paused since.
    return later > 0 || (later === 0 && here.pausedAt !== undefined && there.pausedAt === undefined) ? here : there;
}

/** Both settings hold the same copy of the running session, or none. */
export const sameRunningSession = (a: SettingsRecord, b: SettingsRecord): boolean =>
    same(valueAt(a, 'writingSessions.active'), valueAt(b, 'writingSessions.active'));

/** The Local server the settings name, in the old fields or the new ones, and where its key is kept. */
function localServer(settings: SettingsRecord): unknown[] {
    const [old, current, backend, secret] = ['localBaseUrl', 'aiSettings.localLlm.baseUrl', 'aiSettings.localLlm.backend', 'aiSettings.credentials.ollamaSecretId'].map(path => valueAt(settings, path));
    const defaults = buildDefaultAiSettings();
    return [old || current || defaults.localLlm.baseUrl, backend ?? defaults.localLlm.backend, secret || defaults.credentials?.ollamaSecretId];
}

/**
 * `settings` with the old key field of the first of `sides` that names the same Local server, or without one: a key
 * still waiting there for secret storage was given for one server, and never goes to another.
 */
export function withLocalKeyOf(settings: SettingsRecord, ...sides: SettingsRecord[]): SettingsRecord {
    const holders = sides.filter(side => same(localServer(side), localServer(settings)));
    if (holders.some(side => side.localApiKey === settings.localApiKey)) return settings;
    return withValueAt(settings, ['localApiKey'], holders[0]?.localApiKey);
}

/**
 * `current` as data.json would hold it, had loading changed nothing. Loading tidies some settings (an older format,
 * a value this version doesn't know), and that is not a change made here. `loaded` is the settings just after
 * loading, `stored` what was loaded: a setting still as it loaded takes its stored value.
 */
export function asStored(loaded: unknown, current: unknown, stored: unknown): unknown {
    if (same(loaded, current)) return stored;
    if (same(loaded, stored) || current === undefined || stored === undefined) return current;
    if (isRecord(current) && isRecord(stored)) {
        const before = isRecord(loaded) ? loaded : {};
        return Object.fromEntries([...new Set([...Object.keys(stored), ...Object.keys(current)])]
            .map(key => [key, asStored(own(before, key), own(current, key), own(stored, key))])
            .filter(([, value]) => value !== undefined));
    }
    const [loadedItems, currentItems, storedItems] = [itemsById(loaded), itemsById(current), itemsById(stored)];
    if (!loadedItems || !currentItems || !storedItems) return current;
    // An item that loading left out stays, after the ones that are here.
    return [...new Set([...currentItems.keys(), ...storedItems.keys()])]
        .map(id => asStored(loadedItems.get(id), currentItems.get(id), storedItems.get(id)))
        .filter(item => item !== undefined);
}

/**
 * This computer's settings and the arriving file's, as one. `base` is the data.json both grew from
 * (settingsFileHistory.ts); null when it isn't known, and then every arriving value wins.
 */
export function mergeSettings(base: SettingsRecord | null, ours: SettingsRecord, theirs: SettingsRecord, disputed: Disputed = 'arriving'): SettingsRecord {
    const from = base ?? {};
    let merged = mergeRecords(from, ours, theirs, disputed);
    for (const together of KEPT_TOGETHER) {
        const changed = (side: SettingsRecord) => together.some(path => !same(valueAt(from, path), valueAt(side, path)));
        if (!changed(ours) || !changed(theirs) || together.every(path => valueAt(theirs, path) === undefined)) continue;
        for (const path of together) merged = withValueAt(merged, path.split('.'), disputed === 'arriving' ? valueAt(theirs, path) : undefined);
    }
    merged = withLocalKeyOf(merged, theirs, ours);
    if (ours.savedBy !== undefined || theirs.savedBy !== undefined) merged.savedBy = joinSavedBy(savedByOf(ours), savedByOf(theirs));
    const sessions = merged.writingSessions;
    if (isRecord(sessions)) {
        const finished = new Set(Array.isArray(sessions.records) ? sessions.records.map((record: unknown) => isRecord(record) ? record.id : undefined) : []);
        const active = mergeRunningSession(...[from, ours, theirs].map(side => valueAt(side, 'writingSessions.active')) as [unknown, unknown, unknown], finished); // SAFE: three settings give three sessions
        merged = withValueAt(merged, ['writingSessions', 'active'], active);
    }
    return merged;
}
