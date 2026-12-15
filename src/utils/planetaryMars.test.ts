import { describe, expect, it } from 'vitest';
import type { PlanetaryProfile } from '../types';
import { createMarsPlanetaryProfile, upgradeWorldSchema, WORLD_SCHEMA_VERSION } from './planetaryMars';

/** A Mars template world as a vault saved it before Looks like: no look, schema 1 or none. */
function oldMars(changes: Partial<PlanetaryProfile> = {}): PlanetaryProfile {
    const mars = { ...createMarsPlanetaryProfile(), ...changes };
    delete mars.looksLike;
    delete mars.worldSchemaVersion;
    return { ...mars, ...changes };
}

describe('an old Mars world gets a look', () => {
    it('draws a Mars template world saved before Looks like as Desert, once', () => {
        const mars = oldMars({ worldSchemaVersion: 1 });
        expect(upgradeWorldSchema(mars)).toBe(true);
        expect(mars.looksLike).toBe('desert');
        expect(mars.worldSchemaVersion).toBe(WORLD_SCHEMA_VERSION);
        expect(upgradeWorldSchema(mars)).toBe(false);
    });

    it('knows a Mars made from the template by its months, under another id', () => {
        const mars = oldMars({ id: 'mars' });
        upgradeWorldSchema(mars);
        expect(mars.looksLike).toBe('desert');
    });

    it('leaves a Mars that chose Plain grey', () => {
        const plain = oldMars({ worldSchemaVersion: WORLD_SCHEMA_VERSION });
        expect(upgradeWorldSchema(plain)).toBe(false);
        expect(plain.looksLike).toBeUndefined();
    });

    it('keeps a look already chosen, and gives no look to another world', () => {
        const icy = oldMars({ looksLike: 'ice' });
        upgradeWorldSchema(icy);
        expect(icy.looksLike).toBe('ice');
        const kepler: PlanetaryProfile = { id: 'kepler', label: 'Kepler-22b', hoursPerDay: 30, daysPerWeek: 7, daysPerYear: 290, epochOffsetDays: 0 };
        expect(upgradeWorldSchema(kepler)).toBe(true);
        expect(kepler.looksLike).toBeUndefined();
        expect(kepler.worldSchemaVersion).toBe(WORLD_SCHEMA_VERSION);
    });

    it('starts a new Mars at the current schema, as Desert', () => {
        const mars = createMarsPlanetaryProfile();
        expect(upgradeWorldSchema(mars)).toBe(false);
        expect(mars.looksLike).toBe('desert');
    });
});
