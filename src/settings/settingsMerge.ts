/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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
 * - an item changed on one side and removed on the other stays, a book with its acts and ring colors;
 * - each book's acts and ring colors are merged part by part and ring by ring (mergeBookSetups);
 * - of the running writing session, the copy with the latest activity stands (mergeRunningSession);
 * - the same setting changed on both sides takes the arriving value. The
 *   caller keeps a copy of this computer's settings and tells the author
 *   (main.ts, loadSettingsFromAnotherComputer).
 */

import { LOCAL_KEY_SERVER_FIELD, localKeyOf } from '../ai/settings/migrateAiSettings';
import type { BookSetup } from '../types/settings';
import { chosenInAny, eachPart, setupsIn, setupsRecord, withSharedChanges, type NextBook, type Setups } from '../utils/bookSetup';
import { isPathInFolderScope } from '../utils/pathScope';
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
    'aiSettings.localLlm.hiddenDeveloperCountries', 'pulseStamps',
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
 * What each side held once it knew the same saves: a change is what differs from that. The two differ only after two
 * saves crossed, when each side took the other's value for a setting both had changed.
 *
 * What the other side held is worked out, and depends on which of this computer's files it read: `there` if it read
 * only the last of them, `thereToo` if it read each. Where the two differ, nothing tells whether an arriving value was
 * typed there since, so it counts as changed there: then the arriving value wins, with a copy, as for any setting
 * changed on both sides.
 */
interface Before<T> { here: T; there: T; thereToo: T }

/** The settings both files grew from (settingsFileHistory.ts). */
export type GrewFrom = Before<SettingsRecord>;

const part = <T, P>(before: Before<T>, pick: (side: T) => P): Before<P> => ({
    here: pick(before.here), there: pick(before.there), thereToo: pick(before.thereToo),
});

/** `is` is what the other side held, whichever files it read. */
const unchangedThere = (before: Before<unknown>, is: unknown): boolean => same(before.there, is) && same(before.thereToo, is);

function mergeRecords(before: GrewFrom, ours: SettingsRecord, theirs: SettingsRecord): SettingsRecord {
    const merged = new Map<string, unknown>();
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
        merged.set(key, mergeValue(part(before, side => own(side, key)), own(ours, key), own(theirs, key)));
    }
    return Object.fromEntries([...merged].filter(([, value]) => value !== undefined));
}

type Items = Map<string, SettingsRecord>;

function mergeLists(before: Before<Items>, ours: Items, theirs: Items): unknown[] {
    // The arriving order, unless only this computer moved items.
    const everywhere = (id: string) => [before.here, before.there, before.thereToo, ours, theirs].every(list => list.has(id));
    const moved = (was: Items, is: Items) => !same([...was.keys()].filter(everywhere), [...is.keys()].filter(everywhere));
    const [first, second] = moved(before.here, ours) && !moved(before.there, theirs) && !moved(before.thereToo, theirs) ? [ours, theirs] : [theirs, ours];
    const order = [...first.keys()];
    // An item the other list lacks follows the one before it.
    [...second.keys()].forEach((id, i, ids) => {
        if (first.has(id)) return;
        let at = i ? order.indexOf(ids[i - 1]) + 1 : 0;
        while (at < order.length && !second.has(order[at])) at++;
        order.splice(at, 0, id);
    });
    return order
        .map(id => mergeItem(part(before, side => side.get(id)), ours.get(id), theirs.get(id)))
        .filter(item => item !== undefined);
}

/** An item changed on one side and removed on the other stays: a book is never lost to a removal that didn't know the change. */
function mergeItem(before: Before<unknown>, ours: unknown, theirs: unknown): unknown {
    if (ours !== undefined && theirs !== undefined) return mergeValue(before, ours, theirs);
    if (ours === undefined) return before.here !== undefined && unchangedThere(before, theirs) ? undefined : theirs;
    return before.there !== undefined && before.thereToo !== undefined && same(before.here, ours) ? undefined : ours;
}

/** `undefined` is a value that isn't there: never set, or cleared. */
function mergeValue(before: Before<unknown>, ours: unknown, theirs: unknown): unknown {
    if (same(ours, theirs) || same(before.here, ours)) return theirs;
    const changedThere = !unchangedThere(before, theirs);
    if (!changedThere && same(before.here, before.there)) return ours;
    if (isRecord(ours) && isRecord(theirs)) {
        const was = part(before, side => isRecord(side) ? side : {});
        const identity = IDENTITY_KEYS.find(key => ours[key] !== undefined && theirs[key] !== undefined && ours[key] !== theirs[key]);
        if (identity) return ours[identity] !== was.here[identity] && theirs[identity] === was.there[identity] && theirs[identity] === was.thereToo[identity] ? ours : theirs;
        return mergeRecords(was, ours, theirs);
    }
    const [ourItems, theirItems] = [itemsById(ours), itemsById(theirs)];
    if (ourItems && theirItems) return mergeLists(part(before, side => itemsById(side) ?? new Map<string, SettingsRecord>()), ourItems, theirItems); // SAFE: no earlier list means every item is new
    return changedThere ? theirs : ours;
}

/**
 * Both sides' changes to a list of names. An earlier file without the list had no names in it. Null when one isn't
 * such a list: then the usual rule stands.
 */
function mergeSets(before: Before<unknown>, ours: unknown, theirs: unknown): string[] | null {
    const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.every(name => typeof name === 'string');
    const { here, there, thereToo } = part(before, list => list === undefined ? [] : list);
    if (!isNames(here) || !isNames(there) || !isNames(thereToo) || !isNames(ours) || !isNames(theirs)) return null;
    return [
        ...theirs.filter(name => ours.includes(name) || !here.includes(name)),
        ...ours.filter(name => !theirs.includes(name) && !(there.includes(name) && thereToo.includes(name))),
    ];
}

/**
 * Each computer can give a different book the same folder, or one inside the other. Each choice is allowed alone;
 * together, two books would own the same scenes. As for a setting changed on both sides, the arriving one stands: a
 * book whose folder is this computer's goes back to its folder in the arriving file, or to none when that file lacks
 * the book. Two books that already shared a folder in one of the files are left as they are.
 */
function oneBookPerFolder(books: unknown, ours: unknown, theirs: unknown): unknown {
    const [merged, here, there] = [itemsById(books), itemsById(ours), itemsById(theirs)];
    if (!merged || !here || !there) return books;
    const folderOf = (book: SettingsRecord | undefined): string => typeof book?.sourceFolder === 'string' ? book.sourceFolder : '';
    const meet = (a: string, b: string) => isPathInFolderScope(a, b) || isPathInFolderScope(b, a);
    const metIn = (side: Items, a: string, b: string) => side.has(a) && side.has(b) && meet(folderOf(side.get(a)), folderOf(side.get(b)));
    // Each turn gives one book its arriving folder for good, so this ends.
    for (;;) {
        const undone = [...merged].find(([id, book]) => folderOf(book) !== folderOf(there.get(id))
            && [...merged].some(([other, its]) => other !== id && meet(folderOf(book), folderOf(its)) && !metIn(here, id, other) && !metIn(there, id, other)));
        if (!undone) return [...merged.values()];
        merged.set(undone[0], { ...undone[1], sourceFolder: folderOf(there.get(undone[0])) });
    }
}

/**
 * Each book's acts and ring colors (utils/bookSetup.ts). An older version changes only the shared ones, and leaves
 * the books' own as it found them. So what each file says about its books is worked out first, the earlier files too:
 * a change carried over from the shared ones is then never taken for the author's choice for a book.
 *
 * Where the author chose something for a book on this computer while the arriving file only has the shared value, the
 * choice stands. Anything else changed on both sides takes the arriving value, as everywhere.
 *
 * What the author changed on one computer while it had no book is for the next one: also when that book, or another
 * way to become empty, comes from the other computer.
 */
function mergeBookSetups(grewFrom: GrewFrom | null, ours: SettingsRecord, theirs: SettingsRecord, merged: SettingsRecord): SettingsRecord {
    if (ours.bookSetups === undefined && theirs.bookSetups === undefined) return merged;
    const [here, there, both] = [setupsIn(ours), setupsIn(theirs), setupsIn(merged)];
    // A newer Radial Timeline's record stays as it is.
    if (!here || !there || !both) return merged;
    const was = grewFrom && part(grewFrom, setupsIn);
    const mergeOne = <T extends string | number>(pick: (setup: BookSetup) => T | undefined, before: Before<BookSetup | undefined>, own: BookSetup, arriving: BookSetup): T | undefined => {
        const old = part(before, setup => setup && pick(setup));
        const chosenHere = !!was && pick(own) !== old.here && pick(own) !== pick(here.shared);
        if (chosenHere && pick(arriving) === pick(there.shared)) return pick(own);
        return mergeValue(old, pick(own), pick(arriving)) as T | undefined; // SAFE: one of the two
    };
    const mergeSetup = (before: Before<BookSetup | undefined>, own: BookSetup, arriving: BookSetup): BookSetup => ({
        actCount: mergeOne(setup => setup.actCount, before, own, arriving) ?? arriving.actCount,
        actLabelsRaw: mergeOne(setup => setup.actLabelsRaw, before, own, arriving) ?? arriving.actLabelsRaw,
        subplotColors: Array.from({ length: Math.max(own.subplotColors.length, arriving.subplotColors.length) }, (_, i) => mergeOne(setup => setup.subplotColors[i], before, own, arriving))
            .filter(color => color !== undefined),
    });
    const beforeOf = (pick: (file: Setups) => BookSetup | undefined): Before<BookSetup | undefined> =>
        was ? part(was, file => file ? pick(file) : undefined) : { here: undefined, there: undefined, thereToo: undefined };
    const shared = { ...both.shared, subplotColors: mergeSetup(beforeOf(file => file.shared), here.shared, there.shared).subplotColors };
    // From before the update, and nothing tells what it grew from: it says nothing about a book that has its own here.
    if (!was && theirs.bookSetups === undefined) for (const id of here.own.keys()) there.own.delete(id);
    const own = new Map([...both.own.keys()].map(id => {
        const [ourOwn, arriving] = [here.own.get(id), there.own.get(id)];
        if (ourOwn && arriving) return [id, mergeSetup(beforeOf(file => file.own.get(id)), ourOwn, arriving)] as const;
        // New on one side: the other changed the shared setup without knowing this book. With no book there, `next` has that change.
        if (ourOwn) return [id, there.next ? ourOwn : withSharedChanges(ourOwn, here.shared, shared)] as const;
        if (arriving) return [id, here.next ? arriving : withSharedChanges(arriving, there.shared, shared)] as const;
        return [id, both.own.get(id)!] as const; // SAFE: one of its keys
    }));
    for (const [id, setup] of [...here.own, ...there.own]) if (!own.has(id)) own.set(id, setup);
    // What the author changed on a side without a book: since both had none, or since its last book went.
    const typed = ({ next }: Setups, before: Setups | null | undefined): NextBook | undefined =>
        next && { setup: next.setup, was: before?.next && same(before.next.was, next.was) ? before.next.setup : next.was };
    const [typedHere, typedThere] = [typed(here, was?.here), typed(there, was?.there)];
    const added = (side: Setups, other: Setups, change: NextBook | undefined, before: Setups | null | undefined): void => {
        if (!change) return;
        const isNew = (id: string) => side.listed.has(id) && !(before ? before.listed : other.own).has(id);
        // A part this book started with, not one it brought.
        const starts = [...side.own].filter(([id]) => !isNew(id)).map(([, setup]) => setup).concat(side.shared, change.was);
        for (const id of both.listed) if (isNew(id)) {
            const its = own.get(id)!; // SAFE: every listed book has one
            own.set(id, eachPart([its, change.was, change.setup, ...starts], pick =>
                pick(change.was) !== pick(change.setup) && starts.some(setup => pick(setup) === pick(its)) ? pick(change.setup) : pick(its)));
        }
    };
    added(here, there, typedThere, was?.here);
    added(there, here, typedHere, was?.there);
    const start = (side: Setups): BookSetup => side.next?.setup ?? chosenInAny([...side.listed].map(id => side.own.get(id)!), side.shared); // SAFE: every listed book has one
    const startOf = (side: Setups | null): BookSetup | undefined => side ? start(side) : undefined;
    // One side still had books, and the other removed the last one: its entry, with what changed in those books since.
    const besideEmpty = (side: Setups, other: Setups, before: Setups | null | undefined): BookSetup => {
        const changes = [...side.listed].flatMap(id => before?.own.has(id) ? [[before.own.get(id)!, side.own.get(id)!] as const] : []); // SAFE: every listed book has one
        return !before || side.next || !other.next ? start(side) : eachPart([other.next.setup, ...changes.flat()], pick => {
            const change = changes.filter(([old, now]) => pick(old) !== pick(now)).pop();
            return pick(change ? change[1] : other.next!.setup); // SAFE: checked above
        });
    };
    const nextBook = (): NextBook => {
        const [ours, arriving, before] = [besideEmpty(here, there, was?.here), besideEmpty(there, here, was?.there), was ? part(was, startOf) : { here: undefined, there: undefined, thereToo: undefined }];
        const changed = (change: NextBook | undefined, pick: (setup: BookSetup) => unknown) => !!change && pick(change.setup) !== pick(change.was);
        const all = [ours, arriving];
        const setup = eachPart(all, pick => changed(typedHere, pick) !== changed(typedThere, pick)
            ? pick(changed(typedHere, pick) ? ours : arriving)
            : was && !here.next !== !there.next ? pick(here.next ? arriving : ours)
                : mergeValue(part(before, side => side && pick(side)), pick(ours), pick(arriving)) as ReturnType<typeof pick>); // SAFE: one of the two
        // Still a change by the author, for a book that another computer adds.
        return { setup, was: eachPart(all, pick => pick(changed(typedHere, pick) ? here.next!.was : changed(typedThere, pick) ? there.next!.was : setup)) }; // SAFE: changed there, so it has one
    };
    return {
        ...merged,
        ...(Array.isArray(ours.subplotColors) && Array.isArray(theirs.subplotColors) ? { subplotColors: [...shared.subplotColors] } : {}),
        ...(own.size ? { bookSetups: setupsRecord({ shared, own, listed: both.listed, started: new Map([...here.started, ...there.started]), ...(both.listed.size ? {} : { next: nextBook() }) }) } : {}),
    };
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

/** The times the author did something in a session: started it, resumed it, wrote, or paused it by hand. */
export const ACTIVITY_TIMES = ['startedAt', 'lastResumedAt', 'lastActivityAt', 'lastTypedAt'] as const;
const activityTimes = (session: unknown): unknown[] => ACTIVITY_TIMES.map(key => isRecord(session) ? session[key] : undefined);

const lastActivity = (session: SettingsRecord): number =>
    Math.max(0, ...activityTimes(session).map(time => (typeof time === 'string' && Date.parse(time)) || 0));

/**
 * The writing session that is running. Every computer shows it and keeps noting its time, and one that heard nothing
 * for a while pauses its copy, so the copy the author wrote in stands, whole. If the author wrote in both, it is the
 * one with the latest activity: only then do the two computers' clocks count. A session among the finished records
 * never runs again.
 */
function mergeRunningSession(before: Before<unknown>, ours: unknown, theirs: unknown, finished: ReadonlySet<unknown>): unknown {
    const was = part(before, session => isRecord(session) ? session.id : undefined);
    const running = (session: unknown) => isRecord(session) && !finished.has(session.id) ? session : undefined;
    const [here, there] = [running(ours), running(theirs)];
    if (here?.id !== there?.id) {
        // Started, ended or discarded on one side only.
        if (here?.id === was.here) return there;
        if (there?.id === was.there && there?.id === was.thereToo) return here;
    }
    if (!here || !there) return here ?? there;
    const wroteSince = (was: unknown, is: unknown) => !same(activityTimes(was), activityTimes(is));
    const wroteHere = wroteSince(before.here, here);
    const wroteThere = wroteSince(before.there, there) || wroteSince(before.thereToo, there);
    if (wroteHere !== wroteThere) return wroteHere ? here : there;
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
 * This computer's settings and the arriving file's, as one. `grewFrom` is the data.json both grew from
 * (settingsFileHistory.ts); null when it isn't known, and then every arriving value wins.
 */
export function mergeSettings(grewFrom: GrewFrom | null, ours: SettingsRecord, theirs: SettingsRecord): SettingsRecord {
    const before = grewFrom ?? { here: {}, there: {}, thereToo: {} };
    let merged = mergeRecords(before, ours, theirs);
    if (merged.books !== undefined) merged.books = oneBookPerFolder(merged.books, ours.books, theirs.books);
    merged = mergeBookSetups(grewFrom, ours, theirs, merged);
    for (const together of KEPT_TOGETHER) {
        if (together.every(path => valueAt(theirs, path) === undefined)) continue;
        const changed = (was: SettingsRecord, is: SettingsRecord) => together.some(path => !same(valueAt(was, path), valueAt(is, path)));
        const whole = changed(before.here, ours) && !changed(before.there, theirs) && !changed(before.thereToo, theirs) ? ours : theirs;
        for (const path of together) merged = withValueAt(merged, path.split('.'), valueAt(whole, path));
    }
    // With no earlier file known, nothing tells what was added here, and the arriving list stands.
    if (grewFrom) for (const path of SETS) {
        const names = mergeSets(part(before, side => valueAt(side, path)), valueAt(ours, path), valueAt(theirs, path));
        if (names) merged = withValueAt(merged, path.split('.'), names);
    }
    // A Local key still waiting in the old field, and the server it is for, are one setting.
    const localKey = mergeValue(part(before, side => localKeyOf(side) ?? undefined), localKeyOf(ours) ?? undefined, localKeyOf(theirs) ?? undefined) as unknown[] | undefined; // SAFE: one of the two
    if (localKey || localKeyOf(merged)) merged = withValueAt(merged, ['localApiKey'], localKey?.[0]);
    if (localKey || merged[LOCAL_KEY_SERVER_FIELD] !== undefined) merged = withValueAt(merged, [LOCAL_KEY_SERVER_FIELD], localKey?.[1]);
    if (ours.savedBy !== undefined || theirs.savedBy !== undefined) merged.savedBy = joinSavedBy(savedByOf(ours), savedByOf(theirs));
    const sessions = merged.writingSessions;
    if (isRecord(sessions)) {
        const finished = new Set(Array.isArray(sessions.records) ? sessions.records.map((record: unknown) => isRecord(record) ? record.id : undefined) : []);
        const active = (side: SettingsRecord) => valueAt(side, 'writingSessions.active');
        merged = withValueAt(merged, ['writingSessions', 'active'], mergeRunningSession(part(before, active), active(ours), active(theirs), finished));
    }
    return merged;
}
