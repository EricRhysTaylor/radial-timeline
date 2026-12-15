/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * Clocks on other worlds. Each world in Planetary time has a main clock, linked
 * to Earth by its epoch offset, and time zones ahead of or behind it (Tharsis Gate
 * 30 minutes behind Jezero Base). Every conversion goes through the real moment:
 * a world zone's clock reading to a moment and back, with nothing lost.
 *
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md,
 * "Other worlds". Eric, 2026-12-14: "then everything becomes a conversion."
 */

import type { PlanetaryProfile, WorldZoneSetting } from '../types';
import { t } from '../i18n';
import {
    convertFromEarth, convertToEarth, planetaryWeekdayToken, type PlanetaryConversionResult, type PlanetaryDateTimeInput,
} from './planetaryTime';
import type { WorldZoneName } from './timeZones';

const MINUTE_MS = 60_000;

/** A scene's clock on another world: which world, which of its zones, and that zone's offset. */
export interface WorldClock {
    worldId: string;
    /** The world's name, as Planetary time spells it. */
    world: string;
    /** The zone's name, as the world's settings spell it. */
    zone: string;
    offsetMinutes: number;
}

/**
 * Why a world zone can't be read:
 * - `unknown-world`: no world by that name in Planetary time;
 * - `unlinked-world`: the world has no link to Earth;
 * - `unknown-world-zone`: the world has no zone by that name.
 */
export type WorldProblem = 'unknown-world' | 'unlinked-world' | 'unknown-world-zone';

function sameName(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The world a `World / Zone` name is on: the Planetary time profile with that name. */
export function findWorld(profiles: readonly PlanetaryProfile[] | undefined, world: string): PlanetaryProfile | undefined {
    return (profiles ?? []).find(profile => !!profile.label && sameName(profile.label, world)); // SAFE: a vault with no profiles has no worlds
}

/** A world zone's clock, or why it can't be read. */
export function resolveWorldZone(name: WorldZoneName, profiles: readonly PlanetaryProfile[] | undefined): WorldClock | { problem: WorldProblem } {
    const profile = findWorld(profiles, name.world);
    if (!profile) return { problem: 'unknown-world' };
    if (profile.linkedToEarth === false) return { problem: 'unlinked-world' };
    const zone = profile.zones?.find(item => sameName(item.name, name.zone));
    if (!zone) return { problem: 'unknown-world-zone' };
    return { worldId: profile.id, world: profile.label.trim(), zone: zone.name.trim(), offsetMinutes: zone.offsetMinutes };
}

/** The profile a world clock belongs to, as the settings hold it now. */
export function worldProfile(profiles: readonly PlanetaryProfile[] | undefined, clock: Pick<WorldClock, 'worldId'>): PlanetaryProfile | undefined {
    return (profiles ?? []).find(profile => profile.id === clock.worldId); // SAFE: a vault with no profiles has no worlds
}

/** What a world zone's clock reads at a real moment. */
export function worldClockAt(moment: number, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): PlanetaryConversionResult | null {
    return convertFromEarth(new Date(moment + clock.offsetMinutes * MINUTE_MS), profile);
}

/** The real moment a world zone's clock reads `input`. Null for a reading the calendar doesn't have. */
export function worldClockMoment(input: PlanetaryDateTimeInput, clock: Pick<WorldClock, 'offsetMinutes'>, profile: PlanetaryProfile): number | null {
    const earth = convertToEarth(input, profile);
    return earth ? earth.earthDate.getTime() - clock.offsetMinutes * MINUTE_MS : null;
}

/**
 * A moment on a world's clock as words anyone can read: the world's name (with
 * the zone, for a world clock), and the date. A calendar without month names
 * spells out month and day. Null when the calendar can't read the moment.
 */
export function worldDateParts(moment: number, profile: PlanetaryProfile, world?: Pick<WorldClock, 'zone' | 'offsetMinutes'>): { label: string; date: string } | null {
    const c = world ? worldClockAt(moment, world, profile) : convertFromEarth(new Date(moment), profile);
    if (!c) return null;
    const pad = (n: number) => String(n).padStart(2, '0');
    const month = profile.monthNames?.[c.localMonthIndex]?.trim();
    const weekday = planetaryWeekdayToken(profile, c.localWeekdayIndex);
    const day = month ? `${month} ${c.localDayOfMonth}`
        : t('ui.sceneDetails.planetMonthDay', { month: c.localMonthIndex + 1, day: c.localDayOfMonth });
    const year = [profile.epochLabel?.trim(), t('ui.sceneDetails.planetYear', { year: c.localYear })].filter(Boolean).join(' ');
    const name = profile.label?.trim() || t('ui.sceneDetails.planet');
    return {
        label: world ? `${name} · ${world.zone}` : name,
        date: t('ui.sceneDetails.planetDate', { year, date: weekday ? `${weekday} ${day}` : day, time: `${pad(c.localHours)}:${pad(c.localMinutes)}` }),
    };
}

/** A world clock at a moment in one line: `Mars · Tharsis Gate · Sol Year 61, Mithuna 2, 14:00`. */
export function worldClockLine(moment: number, world: WorldClock, profiles: readonly PlanetaryProfile[] | undefined): string | null {
    const profile = worldProfile(profiles, world);
    const parts = profile ? worldDateParts(moment, profile, world) : null;
    return parts ? `${parts.label} · ${parts.date}` : null;
}

/** An offset as the settings write it: `+4:10`, `-0:30`. The main clock has none. */
function offsetText(minutes: number): string {
    const sign = minutes < 0 ? '-' : '+';
    const whole = Math.abs(minutes);
    return `${sign}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A world's zones as the settings field shows them, one per line. */
export function formatWorldZones(zones: readonly WorldZoneSetting[] | undefined): string {
    return (zones ?? []).map(zone => zone.offsetMinutes ? `${zone.name} ${offsetText(zone.offsetMinutes)}` : zone.name).join('\n'); // SAFE: a world with no zones shows an empty field
}

export type WorldZonesReading =
    | { zones: WorldZoneSetting[] }
    | { error: 'format' | 'duplicate' | 'offset'; line: string };

/**
 * Read the settings field: one zone per line, a name, then how far it is ahead
 * of (+) or behind (−) the main clock in hours and minutes. A line with no
 * offset is on the main clock. `Tharsis Gate -0:30`, `Olympus Station +4:10`.
 */
export function parseWorldZones(text: string, hoursPerDay: number): WorldZonesReading {
    const zones: WorldZoneSetting[] = [];
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const match = /^(.*?)(?:\s+([+\-−])(\d{1,3})(?::(\d{2}))?)?$/.exec(line);
        const name = match?.[1]?.trim();
        if (!match || !name || name.includes('/')) return { error: 'format', line };
        const minutes = match[2] ? (Number(match[3]) * 60 + Number(match[4] ?? 0)) * (match[2] === '+' ? 1 : -1) : 0; // SAFE: no minutes written means whole hours
        if (match[4] !== undefined && Number(match[4]) > 59) return { error: 'format', line };
        if (Math.abs(minutes) >= hoursPerDay * 60) return { error: 'offset', line };
        if (zones.some(zone => sameName(zone.name, name))) return { error: 'duplicate', line };
        zones.push({ name, offsetMinutes: minutes });
    }
    return { zones };
}

/** Zones as saved settings hold them, keeping only well-formed ones. */
export function cleanWorldZones(value: unknown): WorldZoneSetting[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const zones = value.filter((zone): zone is WorldZoneSetting =>
        !!zone && typeof zone === 'object'
        && typeof (zone as WorldZoneSetting).name === 'string' && !!(zone as WorldZoneSetting).name.trim()
        && Number.isFinite((zone as WorldZoneSetting).offsetMinutes));
    return zones.length ? zones.map(zone => ({ name: zone.name.trim(), offsetMinutes: Math.round(zone.offsetMinutes) })) : undefined;
}
