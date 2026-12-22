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
 * - a running writing session belongs to the computer it runs on (mergeRunningSession);
 * - the same setting changed on both sides takes the arriving value. The
 *   caller keeps a copy of this computer's settings and tells the author
 *   (main.ts, loadSettingsFromAnotherComputer).
 */

import { canonicalJson } from './externalSettingsChange';
import { joinSavedBy, savedByOf } from './settingsFileHistory';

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

function mergeRecords(base: SettingsRecord, ours: SettingsRecord, theirs: SettingsRecord): SettingsRecord {
    const merged = new Map<string, unknown>();
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
        merged.set(key, mergeValue(own(base, key), own(ours, key), own(theirs, key)));
    }
    return Object.fromEntries([...merged].filter(([, value]) => value !== undefined));
}

function mergeLists(base: Map<string, SettingsRecord>, ours: Map<string, SettingsRecord>, theirs: Map<string, SettingsRecord>): unknown[] {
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
        .map(id => mergeValue(base.get(id), ours.get(id), theirs.get(id)))
        .filter(item => item !== undefined);
}

/** `undefined` is a value that isn't there: never set, or removed. */
function mergeValue(base: unknown, ours: unknown, theirs: unknown): unknown {
    if (same(base, ours) || same(ours, theirs)) return theirs;
    if (same(base, theirs)) return ours;
    if (ours === undefined) return theirs;
    if (theirs === undefined) return ours;
    if (isRecord(ours) && isRecord(theirs)) {
        const before = isRecord(base) ? base : {};
        const identity = IDENTITY_KEYS.find(key => ours[key] !== undefined && theirs[key] !== undefined && ours[key] !== theirs[key]);
        if (identity) return before[identity] === theirs[identity] ? ours : theirs;
        return mergeRecords(before, ours, theirs);
    }
    const [ourItems, theirItems] = [itemsById(ours), itemsById(theirs)];
    if (ourItems && theirItems) return mergeLists(itemsById(base) ?? new Map<string, SettingsRecord>(), ourItems, theirItems); // SAFE: no earlier list means every item is new
    return theirs;
}

const valueAt = (settings: SettingsRecord, path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => isRecord(value) ? own(value, key) : undefined, settings);

/** `settings` with another value at `path`. The settings it was made from stay as they are. */
function withValueAt(settings: SettingsRecord, [key, ...rest]: string[], value: unknown): SettingsRecord {
    const inner = own(settings, key);
    const next = rest.length ? withValueAt(isRecord(inner) ? inner : {}, rest, value) : value;
    const { [key]: _old, ...others } = settings;
    return next === undefined ? others : { ...settings, [key]: next };
}

/**
 * The writing session that is running. It belongs to the computer it runs on (`runsOn`): only there can it end, and
 * another one never takes its place. A session among the finished records never runs again.
 */
function mergeRunningSession(base: unknown, ours: unknown, theirs: unknown, finished: ReadonlySet<unknown>, computer: string): unknown {
    const before = isRecord(base) ? base : undefined;
    const running = (session: unknown) => isRecord(session) && !finished.has(session.id) ? session : undefined;
    const [here, there] = [running(ours), running(theirs)];
    if (here && there && here.id === there.id) {
        const from = before && before.id === here.id ? before : {};
        // Both computers show the session and note its time. What the one it runs on noted stands.
        return here.runsOn === computer ? mergeRecords(from, there, here) : mergeRecords(from, here, there);
    }
    if (here?.runsOn === computer) return here;
    if (before?.id === here?.id) return there;
    if (before?.id === there?.id) return here;
    return there ?? here;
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
 * (settingsFileHistory.ts); null when it isn't known, and then every arriving value wins. `computer` is this one's
 * name in `savedBy`.
 */
export function mergeSettings(base: SettingsRecord | null, ours: SettingsRecord, theirs: SettingsRecord, computer: string): SettingsRecord {
    const from = base ?? {};
    let merged = mergeRecords(from, ours, theirs);
    for (const together of KEPT_TOGETHER) {
        const changed = (side: SettingsRecord) => together.some(path => !same(valueAt(from, path), valueAt(side, path)));
        if (!changed(ours) || !changed(theirs) || together.every(path => valueAt(theirs, path) === undefined)) continue;
        for (const path of together) merged = withValueAt(merged, path.split('.'), valueAt(theirs, path));
    }
    if (ours.savedBy !== undefined || theirs.savedBy !== undefined) merged.savedBy = joinSavedBy(savedByOf(ours), savedByOf(theirs));
    const sessions = merged.writingSessions;
    if (isRecord(sessions)) {
        const finished = new Set(Array.isArray(sessions.records) ? sessions.records.map((record: unknown) => isRecord(record) ? record.id : undefined) : []);
        const active = mergeRunningSession(...[from, ours, theirs].map(side => valueAt(side, 'writingSessions.active')) as [unknown, unknown, unknown], finished, computer); // SAFE: three settings give three sessions
        merged = withValueAt(merged, ['writingSessions', 'active'], active);
    }
    return merged;
}
