import type { BeatDefinition, BookProfile, RadialTimelineSettings, SavedBeatSystem } from '../types/settings';
import { normalizeBeatNameInput, normalizeBeatSetNameInput, toBeatMatchKey } from './beatsInputNormalize';
import { getActiveBook } from './books';

export const DEFAULT_CUSTOM_BEAT_SYSTEM_ID = 'default';
export const DEFAULT_CUSTOM_BEAT_SYSTEM_NAME = 'Custom';
const DEFAULT_CUSTOM_CREATED_AT = '1970-01-01T00:00:00.000Z';

function normalizeBeatDefinition(beat: BeatDefinition): BeatDefinition {
    const name = normalizeBeatNameInput(beat.name, '');
    return {
        ...beat,
        name,
        purpose: typeof beat.purpose === 'string' ? beat.purpose.trim() || undefined : undefined,
        range: typeof beat.range === 'string' ? beat.range.trim() || undefined : undefined,
        id: typeof beat.id === 'string' && beat.id.trim().length > 0 ? beat.id.trim() : undefined,
    };
}

export function buildDefaultCustomBeatSystem(): SavedBeatSystem {
    return {
        id: DEFAULT_CUSTOM_BEAT_SYSTEM_ID,
        name: DEFAULT_CUSTOM_BEAT_SYSTEM_NAME,
        description: '',
        beats: [],
        createdAt: DEFAULT_CUSTOM_CREATED_AT,
    };
}

export function getCustomBeatConfigKey(customBeatSystemId: string | undefined): string {
    const normalizedId = (customBeatSystemId ?? '').trim() || DEFAULT_CUSTOM_BEAT_SYSTEM_ID;
    return `custom:${normalizedId}`;
}

export function getSavedBeatSystems(settings: Pick<RadialTimelineSettings, 'savedBeatSystems'>): SavedBeatSystem[] {
    return Array.isArray(settings.savedBeatSystems) ? settings.savedBeatSystems : [];
}

export function findSavedBeatSystem(
    settings: Pick<RadialTimelineSettings, 'savedBeatSystems'>,
    customBeatSystemId: string | undefined
): SavedBeatSystem | undefined {
    const targetId = (customBeatSystemId ?? '').trim();
    if (!targetId) return undefined;
    return getSavedBeatSystems(settings).find((system) => system.id === targetId);
}

export function replaceSavedBeatSystem(
    settings: Pick<RadialTimelineSettings, 'savedBeatSystems'>,
    system: SavedBeatSystem
): void {
    if (!Array.isArray(settings.savedBeatSystems)) {
        settings.savedBeatSystems = [];
    }
    const normalized: SavedBeatSystem = {
        ...system,
        name: normalizeBeatSetNameInput(system.name, DEFAULT_CUSTOM_BEAT_SYSTEM_NAME),
        description: typeof system.description === 'string' ? system.description : '',
        beats: (system.beats ?? []).map(normalizeBeatDefinition).filter((beat) => beat.name.length > 0),
        createdAt: typeof system.createdAt === 'string' && system.createdAt.trim().length > 0
            ? system.createdAt
            : new Date().toISOString(),
    };
    const existingIndex = settings.savedBeatSystems.findIndex((entry) => entry.id === normalized.id);
    if (existingIndex >= 0) {
        settings.savedBeatSystems[existingIndex] = normalized;
        return;
    }
    settings.savedBeatSystems.unshift(normalized);
}

/** The active book's beat system. */
export function resolveSelectedBeatModelFromSettings(
    settings: Pick<RadialTimelineSettings, 'books' | 'activeBookId'>
): string | undefined {
    return resolveBeatModelForBook(getActiveBook(settings));
}

/**
 * Match keys of the beats in the active book's open beat set, the list the
 * Design tab shows. Undefined when no set is open, or the set has no beats yet
 * (an empty set adopts the book's beat notes when Settings opens it).
 */
export function resolveActiveBeatKeys(
    settings: Pick<RadialTimelineSettings, 'books' | 'activeBookId'>
): Set<string> | undefined {
    const workspace = getActiveBook(settings)?.beatWorkspace;
    const activeTabId = workspace?.activeTabId;
    const beats = activeTabId ? workspace?.tabsById?.[activeTabId]?.beats ?? [] : [];
    if (beats.length === 0) return undefined;
    return new Set(beats.map((beat) => toBeatMatchKey(beat.name)).filter(Boolean));
}

/**
 * Drop beat notes whose beat is no longer in the open beat set, so Gossamer
 * stops scoring a beat the author deleted. The note and its stored scores stay.
 * A note matches a beat by its file name, as the Design tab matches them.
 */
export function keepBeatsInActiveSet<T extends { itemType?: string; title?: string; path?: string }>(
    items: T[],
    settings: Pick<RadialTimelineSettings, 'books' | 'activeBookId'>
): T[] {
    const keys = resolveActiveBeatKeys(settings);
    if (!keys) return items;
    return items.filter((item) => {
        if (item.itemType !== 'Beat' && item.itemType !== 'Plot') return true;
        const fileName = item.path ? (item.path.split('/').pop() ?? '').replace(/\.md$/i, '') : (item.title ?? '');
        return keys.has(toBeatMatchKey(fileName));
    });
}

/** A book's beat system: the beat set open in its Story beats settings. Undefined when none is. */
export function resolveBeatModelForBook(book: Pick<BookProfile, 'beatWorkspace'> | null | undefined): string | undefined {
    const workspace = book?.beatWorkspace;
    const activeTabId = workspace?.activeTabId;
    if (activeTabId && workspace?.tabsById?.[activeTabId]) {
        const activeTabName = normalizeBeatSetNameInput(workspace.tabsById[activeTabId].name, '');
        if (activeTabName) return activeTabName;
    }
    return undefined;
}
