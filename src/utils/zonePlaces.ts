/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * Places to search in the Scene time popover's Where field: the book's own
 * Place notes that have a Time zone, then every zone Obsidian knows, by its
 * main city. Everything is on this computer: what the author types is never
 * sent anywhere (Eric, 2026-12-11).
 */

import { getFormattingLocale, t } from '../i18n';
import { knownEarthZones, parseTimeZoneName, zoneName, zoneOffsetMs, type StoryZone } from './timeZones';
import { zoneCity } from './sceneClockLabel';

export interface ZonePlace {
    /** What the author sees: a Place note's name, or a zone's main city. */
    name: string;
    zone: StoryZone;
    /** A Place note in the book, or a zone Obsidian knows. */
    kind: 'place-note' | 'zone';
}

/** Every Earth zone as a place named by its main city ("Chicago", "Los Angeles"). */
export function zonePlaces(): ZonePlace[] {
    return knownEarthZones().map(id => ({ name: zoneCity({ kind: 'earth', id }), zone: { kind: 'earth', id }, kind: 'zone' as const }));
}

/** The book's Place notes as places, one per note with a Time zone that names a zone. */
export function placeNotePlaces(notes: ReadonlyArray<{ name: string; zoneText: string | null }>): ZonePlace[] {
    const seen = new Set<string>();
    const places: ZonePlace[] = [];
    for (const note of notes) {
        const zone = note.zoneText ? parseTimeZoneName(note.zoneText) : null;
        if (!zone || seen.has(note.name)) continue;
        seen.add(note.name);
        places.push({ name: note.name, zone, kind: 'place-note' });
    }
    return places;
}

/**
 * Places matching what the author typed: the book's Place notes first, then
 * names that start with the text, then names or zone names that contain it.
 */
export function searchZonePlaces(query: string, placeNotes: readonly ZonePlace[], limit = 30): ZonePlace[] {
    const q = query.trim().toLowerCase();
    const all = [...placeNotes, ...zonePlaces()];
    if (!q) return all.slice(0, limit);
    const rank = (place: ZonePlace): number => {
        const name = place.name.toLowerCase();
        const id = (zoneName(place.zone) ?? '').toLowerCase().replace(/_/g, ' ');
        const base = place.kind === 'place-note' ? 0 : 3;
        if (name.startsWith(q)) return base;
        if (name.includes(q)) return base + 1;
        if (id.includes(q)) return base + 2;
        return -1;
    };
    return all
        .map(place => ({ place, rank: rank(place) }))
        .filter(item => item.rank >= 0)
        .sort((a, b) => a.rank - b.rank || a.place.name.localeCompare(b.place.name))
        .slice(0, limit)
        .map(item => item.place);
}

/** A zone's offset from UTC at a moment: `UTC−6`, `UTC+5:30`, `UTC`. */
export function formatUtcOffset(zone: StoryZone, epochMs: number): string {
    const minutes = Math.round(zoneOffsetMs(zone, epochMs) / 60000);
    if (minutes === 0) return 'UTC';
    const sign = minutes < 0 ? '−' : '+';
    const hours = Math.floor(Math.abs(minutes) / 60);
    const rest = Math.abs(minutes) % 60;
    return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
}

/** A zone's everyday name: "Central Time", "Central European Time". Null when Intl has none. */
export function zoneGenericName(zone: StoryZone, epochMs: number): string | null {
    const id = zoneName(zone);
    if (!id) return null;
    for (const style of ['longGeneric', 'long'] as const) {
        try {
            const part = new Intl.DateTimeFormat(getFormattingLocale(), { timeZone: id, timeZoneName: style })
                .formatToParts(new Date(epochMs)).find(item => item.type === 'timeZoneName');
            if (part?.value && !/^GMT/.test(part.value)) return part.value;
        } catch {
            // SAFE: an older Intl without the longGeneric style tries the next one
        }
    }
    return null;
}

/** The line under Where: "Central Time · UTC−6 on this date". */
export function zoneSummary(zone: StoryZone, epochMs: number): string {
    const name = zoneGenericName(zone, epochMs);
    const offset = formatUtcOffset(zone, epochMs);
    return name ? t('ui.sceneWhen.zoneSummary', { name, offset }) : t('ui.sceneWhen.zoneOffsetOnly', { offset });
}
