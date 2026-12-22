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
 *   sessions) is merged item by item, and so are the lists in SETS;
 * - an item changed on one side and removed on the other stays;
 * - of the running writing session, the copy with the latest activity stands (mergeRunningSession);
 * - the same setting changed on both sides takes the arriving value. The
 *   caller keeps a copy of this computer's settings and tells the author
 *   (main.ts, loadSettingsFromAnotherComputer).
 */

import { LOCAL_KEY_SERVER_FIELD, localKeyOf } from '../ai/settings/migrateAiSettings';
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

/** Lists of plain names whose order says nothing: a name added or taken out on one side is a change of its own. */
const SETS = [
    'narrationDefaultsMigration.inheritedBookIds', 'dismissedAlerts', 'installedBonusVaults',
    'aiSettings.localLlm.hiddenDeveloperCountries',
] as const;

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
 * What a setting changed on both sides becomes: the arriving value; or UNKNOWN, when the merge is the file a third one
 * grew from (settingsFileHistory.ts), which can't tell which of the two values that file's computer took.
 */
type Disputed = 'arriving' | 'unknown';

/**
 * Marks such a value. At the end of a list, as an item's id, it stands for the order. No real setting equals it, so
 * whatever a later file holds there, and also that it holds nothing, counts as a change.
 */
const UNKNOWN = 'settings-merge:unknown';

/** One of these, and it isn't known which. */
const oneOf = (...values: unknown[]): SettingsRecord => ({ [UNKNOWN]: values });
const isOneOf = (value: unknown): value is SettingsRecord => isRecord(value) && Array.isArray(own(value, UNKNOWN));

/** `value` can be what the file with `base` held: also either of two values where it isn't known which. */
function canBe(base: unknown, value: unknown): boolean {
    if (isOneOf(base)) return (base[UNKNOWN] as unknown[]).some(option => canBe(option, value)); // SAFE: isOneOf saw a list there
    if (same(base, value)) return true;
    if (isRecord(base) && isRecord(value)) {
        return [...new Set([...Object.keys(base), ...Object.keys(value)])].every(key => canBe(own(base, key), own(value, key)));
    }
    const [before, items] = [itemsById(base), itemsById(value)];
    if (!before || !items) return false;
    const [ids, now] = [[...before.keys()].filter(id => id !== UNKNOWN), [...items.keys()]];
    const inOrder = before.has(UNKNOWN) ? ids.length === now.length : same(ids, now);
    return inOrder && ids.every(id => canBe(before.get(id), items.get(id)));
}

function mergeRecords(base: SettingsRecord, ours: SettingsRecord, theirs: SettingsRecord, disputed: Disputed): SettingsRecord {
    const merged = new Map<string, unknown>();
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
        merged.set(key, mergeValue(own(base, key), own(ours, key), own(theirs, key), disputed));
    }
    return Object.fromEntries([...merged].filter(([, value]) => value !== undefined));
}

type Items = Map<string, SettingsRecord>;

/** The ids of both lists in the order of `first`. An item it lacks follows the one before it in `second`. */
function orderOf(first: Items, second: Items): string[] {
    const order = [...first.keys()];
    [...second.keys()].forEach((id, i, ids) => {
        if (first.has(id)) return;
        let at = i ? order.indexOf(ids[i - 1]) + 1 : 0;
        while (at < order.length && !second.has(order[at])) at++;
        order.splice(at, 0, id);
    });
    return order;
}

/** An item changed on one side and removed on the other stays: a book is never lost to a removal that didn't know the change. */
function mergeItem(base: unknown, ours: unknown, theirs: unknown, disputed: Disputed): unknown {
    if (ours !== undefined && theirs !== undefined) return mergeValue(base, ours, theirs, disputed);
    const left = ours ?? theirs;
    return base !== undefined && canBe(base, left) ? undefined : left;
}

function mergeLists(base: Items, ours: Items, theirs: Items, disputed: Disputed): unknown[] {
    // The arriving order, unless only this computer moved items.
    const both = [...base.keys()].filter(id => ours.has(id) && theirs.has(id));
    const moved = (list: Items) => base.has(UNKNOWN) || !same(both, [...list.keys()].filter(id => both.includes(id)));
    const [movedHere, movedThere] = [moved(ours), moved(theirs)];
    const merge = (order: string[]) => order
        .filter(id => id !== UNKNOWN)
        .map(id => mergeItem(base.get(id), ours.get(id), theirs.get(id), disputed))
        .filter(item => item !== undefined);
    const items = merge(movedHere && !movedThere ? orderOf(ours, theirs) : orderOf(theirs, ours));
    if (disputed === 'arriving') return items;
    // The other computer merged the same two lists the other way round: with another order, which one stands isn't known.
    const known = ![ours, theirs].some(list => list.has(UNKNOWN)) && (movedHere !== movedThere || same(items, merge(orderOf(ours, theirs))));
    return known ? items : [...items, { id: UNKNOWN }];
}

/** `undefined` is a value that isn't there: never set, or cleared. */
function mergeValue(base: unknown, ours: unknown, theirs: unknown, disputed: Disputed): unknown {
    const settled = disputed === 'arriving' ? theirs : oneOf(ours, theirs);
    if (same(base, ours) || same(ours, theirs)) return theirs;
    if (same(base, theirs)) return ours;
    if (isOneOf(ours) || isOneOf(theirs)) return settled;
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

/** Both sides' changes to a list of names. Null when one isn't such a list: then the usual rule stands. */
function mergeSets(base: unknown, ours: unknown, theirs: unknown): string[] | null {
    const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.every(name => typeof name === 'string');
    if (!isNames(base) || !isNames(ours) || !isNames(theirs)) return null;
    return [
        ...theirs.filter(name => ours.includes(name) || !base.includes(name)),
        ...ours.filter(name => !theirs.includes(name) && !base.includes(name)),
    ];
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
    session.startedAt, session.lastResumedAt, session.lastActivityAt, session.lastTypedAt,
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
        for (const path of together) merged = withValueAt(merged, path.split('.'), disputed === 'arriving' ? valueAt(theirs, path) : UNKNOWN);
    }
    for (const path of SETS) {
        const names = mergeSets(valueAt(from, path), valueAt(ours, path), valueAt(theirs, path));
        if (names) merged = withValueAt(merged, path.split('.'), names);
    }
    // A Local key still waiting in the old field, and the server it is for, are one setting.
    const keyThatStands = mergeValue(localKeyOf(from) ?? undefined, localKeyOf(ours) ?? undefined, localKeyOf(theirs) ?? undefined, disputed);
    const localKey = isOneOf(keyThatStands) ? [UNKNOWN, UNKNOWN] : keyThatStands as unknown[] | undefined; // SAFE: otherwise one of the three
    if (localKey || localKeyOf(merged)) merged = withValueAt(merged, ['localApiKey'], localKey?.[0]);
    if (localKey || merged[LOCAL_KEY_SERVER_FIELD] !== undefined) merged = withValueAt(merged, [LOCAL_KEY_SERVER_FIELD], localKey?.[1]);
    if (ours.savedBy !== undefined || theirs.savedBy !== undefined) merged.savedBy = joinSavedBy(savedByOf(ours), savedByOf(theirs));
    const sessions = merged.writingSessions;
    if (isRecord(sessions)) {
        const finished = new Set(Array.isArray(sessions.records) ? sessions.records.map((record: unknown) => isRecord(record) ? record.id : undefined) : []);
        const active = mergeRunningSession(...[from, ours, theirs].map(side => valueAt(side, 'writingSessions.active')) as [unknown, unknown, unknown], finished); // SAFE: three settings give three sessions
        merged = withValueAt(merged, ['writingSessions', 'active'], active);
    }
    return merged;
}
