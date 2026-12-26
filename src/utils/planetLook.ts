/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * How a world looks, and the geometry of its map: the world's Looks like
 * setting, the surface shapes drawn from it, where each of its time zones
 * sits, and its sun at a moment. Pure: it returns SVG path text and numbers.
 */

import type { PlanetaryProfile } from '../types';
import { projectPoint } from './worldMap';
import { worldDayMs } from './worldClock';

/** The looks a world can have, in the order Planetary time lists them. */
export const PLANET_LOOKS = ['earth-like', 'desert', 'airless-moon', 'lava', 'water', 'ice', 'gas-giant'] as const;
export type PlanetLook = typeof PLANET_LOOKS[number];

export function isPlanetLook(value: unknown): value is PlanetLook {
    return typeof value === 'string' && (PLANET_LOOKS as readonly string[]).includes(value);
}

/** A world's look, or null when the author hasn't picked one: the world is drawn plain. */
export function planetLookOf(profile: Pick<PlanetaryProfile, 'looksLike'>): PlanetLook | null {
    return isPlanetLook(profile.looksLike) ? profile.looksLike : null;
}

/** What a map shape is: it decides the colour it takes from the world's look. */
export type WorldShapeKind = 'patch' | 'cap' | 'band' | 'crater' | 'crack' | 'ripple';
export interface WorldShape { kind: WorldShapeKind; d: string }

/** A small random-number source that gives the same numbers for the same world, so its map never changes. */
function seeded(seed: string): () => number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    let state = h >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let x = state;
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
}

const round = (value: number): string => value.toFixed(1);

function projected(points: Array<[number, number]>, close: boolean): string {
    return points.map(([lon, lat], i) => {
        const [x, y] = projectPoint(lon, lat);
        return `${i === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`;
    }).join('') + (close ? 'Z' : '');
}

/** An uneven blob around a point: a dark plain on Mars, a continent on an Earth-like world. */
function patch(random: () => number, size: number, latLimit: number): string {
    const lon = -150 + random() * 300;
    const lat = (random() * 2 - 1) * latLimit;
    const rLon = size * (0.7 + random() * 0.6);
    const rLat = size * (0.4 + random() * 0.4);
    const phase = random() * Math.PI * 2, phase2 = random() * Math.PI * 2;
    const points: Array<[number, number]> = [];
    for (let i = 0; i < 28; i++) {
        const angle = (i / 28) * Math.PI * 2;
        const wobble = 1 + 0.22 * Math.sin(3 * angle + phase) + 0.12 * Math.sin(5 * angle + phase2);
        points.push([lon + Math.cos(angle) * rLon * wobble, Math.max(-85, Math.min(85, lat + Math.sin(angle) * rLat * wobble))]);
    }
    return projected(points, true);
}

/** Ice over a pole, down to about `edge` degrees, with an uneven rim. */
function cap(random: () => number, pole: 1 | -1, edge: number): string {
    const phase = random() * Math.PI * 2;
    const points: Array<[number, number]> = [];
    for (let lon = -180; lon <= 180; lon += 6) points.push([lon, pole * (edge + 3 * Math.sin((lon / 180) * Math.PI * 4 + phase))]);
    for (let lon = 180; lon >= -180; lon -= 6) points.push([lon, pole * 90]);
    return projected(points, true);
}

/** A band of cloud between two latitudes, as on a gas giant. */
function band(random: () => number, from: number, to: number): string {
    const phase = random() * Math.PI * 2;
    const points: Array<[number, number]> = [];
    for (let lon = -180; lon <= 180; lon += 6) points.push([lon, from + 1.5 * Math.sin((lon / 180) * Math.PI * 3 + phase)]);
    for (let lon = 180; lon >= -180; lon -= 6) points.push([lon, to + 1.5 * Math.sin((lon / 180) * Math.PI * 5 + phase)]);
    return projected(points, true);
}

/** A round crater, in map units. */
function crater(random: () => number): string {
    const [x, y] = projectPoint(-160 + random() * 320, -60 + random() * 120);
    const r = 6 + random() * 20;
    return `M${round(x - r)} ${round(y)}a${round(r)} ${round(r)} 0 1 0 ${round(2 * r)} 0a${round(r)} ${round(r)} 0 1 0 ${round(-2 * r)} 0Z`;
}

/** A crack that wanders across the surface: lava showing through, or a split in the ice. */
function crack(random: () => number): string {
    let lon = -150 + random() * 300, lat = -55 + random() * 110;
    const heading = random() * Math.PI * 2;
    const points: Array<[number, number]> = [[lon, lat]];
    for (let i = 0; i < 5; i++) {
        const turn = heading + (random() - 0.5) * 1.4;
        lon = Math.max(-175, Math.min(175, lon + Math.cos(turn) * 9));
        lat = Math.max(-80, Math.min(80, lat + Math.sin(turn) * 6));
        points.push([lon, lat]);
    }
    return projected(points, false);
}

/** A little wave on the sea: trough, peak, trough, peak. */
function ripple(random: () => number): string {
    const [x, y] = projectPoint(-150 + random() * 300, -55 + random() * 110);
    const step = 7, height = 5;
    return `M${round(x)} ${round(y + height)}L${round(x + step)} ${round(y - height)}L${round(x + 2 * step)} ${round(y + height)}L${round(x + 3 * step)} ${round(y - height)}`;
}

/**
 * The shapes a world's map is drawn with, from its look. The same world always
 * gets the same shapes: they come from its id. A world with no look has none.
 */
export function worldMapShapes(look: PlanetLook | null, seed: string): WorldShape[] {
    const random = seeded(seed);
    const many = (count: number, kind: WorldShapeKind, make: () => string): WorldShape[] =>
        Array.from({ length: count }, () => ({ kind, d: make() }));
    switch (look) {
        case 'earth-like':
            return [...many(5, 'patch', () => patch(random, 30, 50)), { kind: 'cap', d: cap(random, 1, 72) }, { kind: 'cap', d: cap(random, -1, 70) }];
        case 'desert':
            return [...many(9, 'patch', () => patch(random, 15, 55)), { kind: 'cap', d: cap(random, 1, 78) }, { kind: 'cap', d: cap(random, -1, 82) }];
        case 'airless-moon':
            return [...many(3, 'patch', () => patch(random, 24, 45)), ...many(14, 'crater', () => crater(random))];
        case 'lava':
            return [...many(3, 'patch', () => patch(random, 22, 50)), ...many(9, 'crack', () => crack(random))];
        case 'water':
            return many(9, 'ripple', () => ripple(random));
        case 'ice':
            return [{ kind: 'cap', d: cap(random, 1, 55) }, { kind: 'cap', d: cap(random, -1, 55) }, ...many(7, 'crack', () => crack(random))];
        case 'gas-giant': {
            const edges = [-62, -44, -30, -14, 6, 20, 38, 56];
            const bands: WorldShape[] = [];
            for (let i = 0; i + 1 < edges.length; i += 2) bands.push({ kind: 'band', d: band(random, edges[i], edges[i + 1]) });
            return bands;
        }
        case null:
            return [];
    }
}

/**
 * Where a world zone sits on its map, in degrees east of the main clock: each
 * hour ahead moves it 360 ÷ (hours per day) degrees east. Tharsis Gate, 30
 * minutes behind on a 24.66-hour sol, is 7.3° west.
 */
export function worldZoneLongitude(offsetMinutes: number, profile: Pick<PlanetaryProfile, 'hoursPerDay'>): number {
    const degrees = (offsetMinutes / 60) * (360 / profile.hoursPerDay);
    return ((degrees % 360) + 540) % 360 - 180;
}

/**
 * Where the world's sun is straight overhead at a moment, in degrees: at 0°
 * when the main clock is halfway through its day. Worlds have no seasons in
 * settings, so the sun is always over the equator, and a place is in night for
 * the first and last quarter of its day, as Planet time shades it.
 */
export function worldSunAt(moment: number, profile: PlanetaryProfile): { lat: number; lon: number } {
    const dayMs = worldDayMs(profile);
    const shifted = moment + (profile.epochOffsetDays ?? 0) * 86_400_000; // SAFE: a calendar with no epoch offset starts at Earth's 1970
    const fraction = (((shifted % dayMs) + dayMs) % dayMs) / dayMs;
    const lon = (0.5 - fraction) * 360;
    return { lat: 0, lon: ((lon % 360) + 540) % 360 - 180 };
}

/** True when a place at a longitude on the world's equator is in its night at the moment. */
export function isWorldNightAt(lon: number, moment: number, profile: PlanetaryProfile): boolean {
    const sun = worldSunAt(moment, profile);
    return Math.cos(((lon - sun.lon) * Math.PI) / 180) < 0;
}
