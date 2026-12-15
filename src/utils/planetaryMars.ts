import type { PlanetaryProfile } from '../types';

export const MARS_TEMPLATE_ID = 'mars-template';

/**
 * The world settings schema. 1 added zones and the Earth link. 2 means a missing
 * Looks like is the author's Plain: before it, a world had no look to choose.
 */
export const WORLD_SCHEMA_VERSION = 2;

export const LEGACY_MARS_MONTH_NAMES = Array.from({ length: 24 }, (_, index) => String(index + 1));

export const DARIAN_MARS_MONTH_NAMES = [
    'Sagittarius', 'Dhanus', 'Capricornus', 'Makara', 'Aquarius', 'Kumbha',
    'Pisces', 'Mina', 'Aries', 'Mesha', 'Taurus', 'Rishabha',
    'Gemini', 'Mithuna', 'Cancer', 'Karka', 'Leo', 'Simha',
    'Virgo', 'Kanya', 'Libra', 'Tula', 'Scorpius', 'Vrishika',
];

export const DARIAN_MARS_WEEKDAY_NAMES = ['Solis', 'Lunae', 'Martis', 'Mercurii', 'Jovis', 'Veneris', 'Saturni'];

export function createMarsPlanetaryProfile(): PlanetaryProfile {
    return {
        id: MARS_TEMPLATE_ID,
        label: 'Mars',
        hoursPerDay: 25,
        daysPerWeek: 7,
        daysPerYear: 668,
        epochOffsetDays: 0,
        epochLabel: 'Sol',
        monthNames: [...DARIAN_MARS_MONTH_NAMES],
        weekdayNames: [...DARIAN_MARS_WEEKDAY_NAMES],
        looksLike: 'desert',
        worldSchemaVersion: WORLD_SCHEMA_VERSION,
    };
}

/** A world made from the Mars template: the template's id, or its Darian months. */
export function isMarsTemplateWorld(profile: Pick<PlanetaryProfile, 'id' | 'monthNames'>): boolean {
    const months = profile.monthNames;
    return profile.id === MARS_TEMPLATE_ID
        || (Array.isArray(months) && months.length === DARIAN_MARS_MONTH_NAMES.length && months.every((name, index) => name === DARIAN_MARS_MONTH_NAMES[index]));
}

/**
 * Bring a world saved before schema 2 up to it, once. Such a world never chose a
 * look, so a Mars template world with none is drawn as Desert (Eric, 2026-12-15).
 * Any other world keeps no look and is drawn plain. True when the world changed.
 */
export function upgradeWorldSchema(profile: PlanetaryProfile): boolean {
    if (typeof profile.worldSchemaVersion === 'number' && profile.worldSchemaVersion >= WORLD_SCHEMA_VERSION) return false;
    if (profile.looksLike === undefined && isMarsTemplateWorld(profile)) profile.looksLike = 'desert';
    profile.worldSchemaVersion = WORLD_SCHEMA_VERSION;
    return true;
}

export function matchesLegacyMarsMonthNames(monthNames: unknown): boolean {
    return Array.isArray(monthNames)
        && monthNames.length === LEGACY_MARS_MONTH_NAMES.length
        && monthNames.every((name, index) => name === LEGACY_MARS_MONTH_NAMES[index]);
}
