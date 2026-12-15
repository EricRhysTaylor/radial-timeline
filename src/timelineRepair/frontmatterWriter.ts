/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * When writer
 * The one place that writes a scene's `When` for the date tools and the
 * Chronologue drag. Each write is recorded in the When change log.
 */

import { getFrontMatterInfo, parseYaml, type App } from 'obsidian';
import { authorKeyFromMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import type {
    SessionDiffModel,
    FrontmatterUpdate,
    FrontmatterWriteResult
} from './types';
import { getEffectiveWhen, keepsDateOnly } from './types';
import { appendWhenChanges, type WhenChangeRecord } from './whenChangeLog';
import { dateClock, formatWhenClock, toRawWhenValue } from '../utils/date';
import { homeDateToSceneWhen, TIME_ZONE_KEY } from '../utils/sceneClock';
import { FLOATING_ZONE, wallClockToMoment } from '../utils/timeZones';
import { worldWhenTextAt } from '../utils/worldClock';
import { t } from '../i18n';
import type { PlanetaryProfile } from '../types';

/** The same raw property the scene reader maps to When, or the mapped When key for a new property. */
export function whenKeyOf(fm: Record<string, unknown>, mappings?: Record<string, string>): string {
    return authoredTimingKey(fm, 'When', mappings) ?? authorKeyFromMappings('When', mappings);
}

function authoredTimingKey(fm: Record<string, unknown>, canonicalKey: string, mappings?: Record<string, string>): string | undefined {
    const keys = Object.fromEntries(Object.keys(fm).map(key => [key, key]));
    const key = normalizeFrontmatterKeys(keys, mappings)[canonicalKey];
    return typeof key === 'string' ? key : undefined;
}

/**
 * Set a scene's Time zone. A scene that has the property (under any letter case
 * or spacing) keeps it where it is; one that has none gets it right after When,
 * where the scene template puts it. An empty value is written as the template
 * writes it, `Time zone:` with nothing after it.
 */
export function setTimeZoneAfterWhen(fm: Record<string, unknown>, text: string, mappings?: Record<string, string>): void {
    const value = text.trim() ? text.trim() : null;
    const existing = authoredTimingKey(fm, TIME_ZONE_KEY, mappings);
    if (existing) {
        fm[existing] = value;
        return;
    }
    const entries = Object.entries(fm);
    const whenKey = whenKeyOf(fm, mappings);
    const whenIndex = entries.findIndex(([key]) => key === whenKey);
    const zoneKey = authorKeyFromMappings(TIME_ZONE_KEY, mappings);
    entries.splice(whenIndex >= 0 ? whenIndex + 1 : entries.length, 0, [zoneKey, value]);
    for (const key of Object.keys(fm)) delete fm[key];
    for (const [key, entry] of entries) fm[key] = entry;
}

/** Thrown inside processFrontMatter to leave a note unwritten; never reaches the author. */
class WhenChangedSinceReview extends Error {}

// ============================================================================
// Update Preparation
// ============================================================================

/** The When text an update writes: the single form the writer, the change log and a snapshot all use. */
export function formatUpdateWhen(update: FrontmatterUpdate): string {
    if (update.whenRaw !== undefined) return update.whenRaw;
    const wall = update.when instanceof Date ? dateClock(update.when) : update.when;
    return formatWhenClock(wall, update.dateOnly ? 'day' : update.includeSeconds ? 'second' : 'minute');
}

/**
 * One update for each scene whose date the review changes. The review places
 * every scene on the book's home clock; each When is written on its scene's
 * own clock, the same moment (3:15 PM at home is 10:15 PM for a scene in Rome).
 * A When written on another world's calendar is written on that calendar.
 */
export function prepareUpdates(session: SessionDiffModel, worlds?: readonly PlanetaryProfile[]): FrontmatterUpdate[] {
    return session.entries
        .filter(entry => entry.isChanged)
        .map(entry => ({
            file: entry.file,
            when: homeDateToSceneWhen(getEffectiveWhen(entry), entry.scene.readsOn),
            ...worldWhenUpdate(entry, worlds),
            dateOnly: keepsDateOnly(entry),
            // A scene's own date is never written back. One that changed was
            // moved by Ripple, which the author turned on: their change.
            whenSource: entry.source === 'authored' ? 'manual' : entry.source,
            expectedWhenRaw: entry.originalWhenRaw ?? null, // SAFE: a scene with no When is expected to still have none
            ...(entry.scene.rawFrontmatter ? {
                expectedClock: {
                    timeZone: entry.scene.rawFrontmatter[TIME_ZONE_KEY],
                    place: entry.scene.rawFrontmatter.Place
                }
            } : {})
        }));
}

/** The When text for a scene whose When is on its world's calendar, at its new moment. */
function worldWhenUpdate(entry: SessionDiffModel['entries'][number], worlds: readonly PlanetaryProfile[] | undefined): { whenRaw?: string } {
    const clock = entry.scene.clock;
    if (!clock?.worldWhen || !clock.world) return {};
    const moment = wallClockToMoment(dateClock(getEffectiveWhen(entry)), entry.scene.readsOn?.home ?? FLOATING_ZONE); // SAFE: a scene with no reading is on the floating clock
    const text = worldWhenTextAt(moment, clock.world, worlds, !keepsDateOnly(entry));
    // Never an Earth date over a When the author wrote on another world's calendar.
    if (!text) throw new Error(t('ui.validatePlacement.cannotStore'));
    return { whenRaw: text };
}

// ============================================================================
// Batch Write
// ============================================================================

export interface WriteOptions {
    /** Tool attribution recorded in the When change log (default 'scaffold') */
    logTool?: WhenChangeRecord['tool'];
    /** Active frontmatter aliases used by the scene reader. */
    mappings?: Record<string, string>;
    /** Check the whole gesture before writing and stop at the first late failure. */
    preflight?: boolean;
}

function matchesReview(
    fm: Record<string, unknown>, update: FrontmatterUpdate, mappings?: Record<string, string>,
): boolean {
    if (update.expectedWhenRaw !== undefined) {
        const prior = fm[whenKeyOf(fm, mappings)];
        const raw = toRawWhenValue(prior);
        const blank = prior == null || (typeof prior === 'string' && !prior.trim())
            || (Array.isArray(prior) && prior.length === 0)
            || (typeof prior === 'object' && !(prior instanceof Date) && Object.keys(prior).length === 0);
        if (raw !== update.expectedWhenRaw || (raw === null && !blank)) return false;
    }
    if (update.expectedClock) {
        const normalized = normalizeFrontmatterKeys(fm, mappings);
        // The clock reader accepts scalar values and arrays of place references.
        const comparable = (value: unknown) => JSON.stringify(value ?? null);
        return comparable(normalized[TIME_ZONE_KEY]) === comparable(update.expectedClock.timeZone)
            && comparable(normalized.Place) === comparable(update.expectedClock.place);
    }
    return true;
}

/**
 * Write each update's `When` into its scene, one note at a time.
 * Uses Obsidian's processFrontMatter for atomic updates.
 *
 * `When` is the only property written, and `Time zone` when an update names one
 * (the Scene time popover's Save, a write Eric approved on 2026-12-11). Where the
 * date came from goes in the When change log, never in the author's YAML.
 */
export async function writeFrontmatterUpdates(
    app: App,
    updates: FrontmatterUpdate[],
    options: WriteOptions = {}
): Promise<FrontmatterWriteResult> {
    const result: FrontmatterWriteResult = {
        success: 0,
        failed: 0,
        errors: [],
        conflicts: []
    };

    if (options.preflight) {
        for (const update of updates) {
            try {
                const info = getFrontMatterInfo(await app.vault.read(update.file));
                const fm = info.exists ? parseYaml(info.frontmatter) as Record<string, unknown> | null : null;
                if (!matchesReview(fm ?? {}, update, options.mappings)) result.conflicts.push(update.file);
            } catch (error) {
                result.failed++;
                result.errors.push({ file: update.file, error: error instanceof Error ? error.message : String(error) });
            }
        }
        if (result.conflicts.length > 0 || result.failed > 0) return result;
    }

    const changeRecords: WhenChangeRecord[] = [];

    for (const update of updates) {
        try {
            let previousWhen: string | null = null;
            const nextWhen = formatUpdateWhen(update);
            await app.fileManager.processFrontMatter(update.file, (fm) => {
                const fmObj = fm as Record<string, unknown>;

                // The scene's own When key, in the letter case it was written (`when:` too):
                // read and written in place, never a second When beside it.
                const whenKey = whenKeyOf(fmObj, options.mappings);
                if (!matchesReview(fmObj, update, options.mappings)) throw new WhenChangedSinceReview();
                const prior = fmObj[whenKey];
                previousWhen = typeof prior === 'string'
                    ? prior
                    : (typeof prior === 'number' || typeof prior === 'boolean' ? String(prior) : null);

                fmObj[whenKey] = nextWhen;
                if (update.timeZone !== undefined) setTimeZoneAfterWhen(fmObj, update.timeZone, options.mappings);
            });
            
            result.success++;
            changeRecords.push({
                v: 1,
                ts: new Date().toISOString(),
                path: update.file.path,
                title: update.file.basename,
                prev: previousWhen,
                next: nextWhen,
                source: update.whenSource,
                tool: options.logTool ?? 'scaffold' // SAFE: the audit modal and Chronologue drag pass their own tool; every other caller is the scaffold path, so the change log records it accurately
            });
        } catch (error) {
            if (error instanceof WhenChangedSinceReview) {
                result.conflicts.push(update.file);
                if (options.preflight) break;
                continue;
            }
            result.failed++;
            result.errors.push({
                file: update.file,
                error: error instanceof Error ? error.message : String(error)
            });
            if (options.preflight) break;
        }
    }

    // Best-effort paper trail — a log failure never blocks or reverts the
    // writes it describes; snapshots are the safety net.
    try {
        await appendWhenChanges(app, changeRecords);
    } catch {
        // Swallowed by design (see above).
    }

    return result;
}
