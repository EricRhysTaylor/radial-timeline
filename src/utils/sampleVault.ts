import type { BookProfile, PlanetaryProfile } from '../types/settings';
import { createBookId, normalizeBookProfile } from './books';
import { findWorld } from './worldClock';
import { isNarrationMode } from './pov';
import { parseTimeZoneName, zoneName } from './timeZones';

export interface SampleBookDefinition {
    title: string;
    sourceFolder: string;
    /** How the sample book is narrated; its profile starts with this default. */
    narrationMode?: BookProfile['narrationMode'];
    /** The sample book's home clock, a standard zone name such as `Europe/London`. */
    homeTimeZone?: string;
}

export interface SampleVaultConfig {
    displayName?: string;
    bookFolder?: string;
    books?: SampleBookDefinition[];
}

/** Fill narration and home time zone for a recognized sample without replacing its titles or order. */
export function withSampleNarrationDefaults(definitions: SampleBookDefinition[], catalog: readonly SampleBookDefinition[]): SampleBookDefinition[] {
    return definitions.map(book => {
        const match = catalog.find(entry => entry.sourceFolder === book.sourceFolder);
        if (!match) return book;
        return {
            ...book,
            ...(!book.narrationMode && match.narrationMode ? { narrationMode: match.narrationMode } : {}),
            ...(!book.homeTimeZone && match.homeTimeZone ? { homeTimeZone: match.homeTimeZone } : {}),
        };
    });
}

/** Explicit collection manifests use version 1; older single-book notes stay readable. */
export function readSampleVaultManifest(fm: Record<string, unknown>): SampleVaultConfig | null {
    if (fm.rt_sample_vault !== true) return null;
    const config: SampleVaultConfig = {
        displayName: typeof fm.display_name === 'string' ? fm.display_name.trim() : undefined,
        bookFolder: typeof fm.book_folder === 'string' ? fm.book_folder.trim() : undefined
    };
    if (!('books' in fm)) return config;
    if (fm.schema_version !== 1 || !Array.isArray(fm.books) || !fm.books.length) {
        throw new Error('The sample collection needs schema_version: 1 and a nonempty books list.');
    }
    config.books = fm.books.map((entry: unknown) => {
        if (!entry || typeof entry !== 'object') throw new Error('Invalid book in the sample collection.');
        const book = entry as Record<string, unknown>;
        const title = typeof book.title === 'string' ? book.title.trim() : '';
        const sourceFolder = typeof book.source_folder === 'string' ? book.source_folder.trim() : '';
        if (!title || !sourceFolder || sourceFolder.includes('\\')
            || sourceFolder.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.'))) {
            throw new Error('Each sample book needs a title and a vault-relative manuscript folder.');
        }
        const narration = book.narration_mode;
        if (narration !== undefined && (!isNarrationMode(narration) || narration === 'off')) {
            throw new Error('A sample book has an invalid narration mode.');
        }
        const zone = book.home_time_zone;
        const parsedZone = typeof zone === 'string' ? parseTimeZoneName(zone) : null;
        const homeZone = parsedZone?.kind === 'earth' ? zoneName(parsedZone) : null;
        if (zone !== undefined && !homeZone) {
            throw new Error('A sample book has an invalid Setting time zone (home_time_zone).');
        }
        return {
            title, sourceFolder,
            ...(narration ? { narrationMode: narration } : {}),
            ...(homeZone ? { homeTimeZone: homeZone } : {}),
        };
    });
    const folders = config.books.map(book => book.sourceFolder);
    if (folders.some((folder, index) => folders.some((other, otherIndex) =>
        index !== otherIndex && (folder === other || folder.startsWith(`${other}/`))))) {
        throw new Error('Sample manuscript folders must be distinct and must not overlap.');
    }
    config.bookFolder = config.bookFolder || folders[0];
    if (!folders.includes(config.bookFolder)) {
        throw new Error('The sample opening book must be listed in the collection.');
    }
    return config;
}

/**
 * Add a sample's invented worlds to Planetary time once, after the author's own.
 * A world the author already has, by name or by id, stays as it is: their
 * settings win, and a renamed copy is never added a second time.
 * Adds to the settings' own list, so an open Settings window, which holds that
 * list, shows the world and saves it with its next edit. Returns how many it added.
 */
export function addSampleWorlds(
    settings: { planetaryProfiles?: PlanetaryProfile[] },
    worlds: readonly PlanetaryProfile[] | undefined
): number {
    const current = (settings.planetaryProfiles ??= []);
    const added = (worlds ?? []) // SAFE: a sample with no worlds adds none
        .filter(world => !findWorld(current, world.label) && !current.some(profile => profile.id === world.id))
        .map(world => structuredClone(world));
    current.push(...added);
    return added.length;
}

/** Add missing books once, retaining the author's existing profiles and order. */
export function registerSampleBookProfiles(
    existing: BookProfile[],
    definitions: SampleBookDefinition[],
    openingFolder: string,
    nextId: () => string = createBookId
): { books: BookProfile[]; targetId: string } {
    const books = [...existing];
    for (const definition of definitions) {
        if (books.some(book => book.sourceFolder.trim().replace(/\/+$/, '') === definition.sourceFolder)) continue;
        books.push(normalizeBookProfile({ id: nextId(), ...definition }));
    }
    const target = books.find(book => book.sourceFolder.trim().replace(/\/+$/, '') === openingFolder);
    if (!target) throw new Error('The sample opening book is missing.');
    return { books, targetId: target.id };
}
