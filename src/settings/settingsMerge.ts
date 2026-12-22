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
 * - the same setting changed on both sides takes the arriving value. The
 *   caller keeps a copy of this computer's settings and tells the author
 *   (main.ts, loadSettingsFromAnotherComputer).
 */

import { canonicalJson } from './externalSettingsChange';
import { joinSavedBy, savedByOf } from './settingsFileHistory';

type SettingsRecord = Record<string, unknown>;

/** Two records that name different things are never mixed field by field. */
const IDENTITY_KEYS = ['id', 'connectionId', 'profileId'] as const;

/** Settings that only make sense as a set: changed on both sides, the whole set comes from one of them. */
const KEPT_TOGETHER: Readonly<Record<string, readonly string[]>> = {
    aiSettings: ['provider', 'modelPolicy'],
};

/** The writing session running here is this computer's own, and no settings copy holds it. */
const THIS_COMPUTERS = 'writingSessions.active';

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

function mergeRecords(base: SettingsRecord, ours: SettingsRecord, theirs: SettingsRecord, path: string): SettingsRecord {
    const merged = new Map<string, unknown>();
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
        merged.set(key, mergeValue(own(base, key), own(ours, key), own(theirs, key), path ? `${path}.${key}` : key));
    }
    const together = KEPT_TOGETHER[path];
    if (together?.some(key => !same(base[key], ours[key])) && together.some(key => !same(base[key], theirs[key]))) {
        for (const key of together) merged.set(key, theirs[key]);
    }
    return Object.fromEntries([...merged].filter(([, value]) => value !== undefined));
}

function mergeLists(base: Map<string, SettingsRecord>, ours: Map<string, SettingsRecord>, theirs: Map<string, SettingsRecord>, path: string): unknown[] {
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
        .map(id => mergeValue(base.get(id), ours.get(id), theirs.get(id), `${path}[]`))
        .filter(item => item !== undefined);
}

/** `undefined` is a value that isn't there: never set, or removed. */
function mergeValue(base: unknown, ours: unknown, theirs: unknown, path: string): unknown {
    if (same(base, ours) || same(ours, theirs)) return theirs;
    if (same(base, theirs) || path === THIS_COMPUTERS) return ours;
    if (ours === undefined) return theirs;
    if (theirs === undefined) return ours;
    if (isRecord(ours) && isRecord(theirs)) {
        const before = isRecord(base) ? base : {};
        const identity = IDENTITY_KEYS.find(key => ours[key] !== undefined && theirs[key] !== undefined && ours[key] !== theirs[key]);
        if (identity) return before[identity] === theirs[identity] ? ours : theirs;
        return mergeRecords(before, ours, theirs, path);
    }
    const [ourItems, theirItems] = [itemsById(ours), itemsById(theirs)];
    if (ourItems && theirItems) return mergeLists(itemsById(base) ?? new Map<string, SettingsRecord>(), ourItems, theirItems, path); // SAFE: no earlier list means every item is new
    return theirs;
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
export function mergeSettings(base: SettingsRecord | null, ours: SettingsRecord, theirs: SettingsRecord): SettingsRecord {
    const merged = mergeRecords(base ?? {}, ours, theirs, '');
    if (ours.savedBy !== undefined || theirs.savedBy !== undefined) merged.savedBy = joinSavedBy(savedByOf(ours), savedByOf(theirs));
    // Another session running there never takes the place of the one running here.
    const [here, now] = [ours.writingSessions, merged.writingSessions];
    if (isRecord(here) && isRecord(now) && isRecord(here.active) && isRecord(now.active) && here.active.id !== now.active.id) {
        merged.writingSessions = { ...now, active: here.active };
    }
    return merged;
}
