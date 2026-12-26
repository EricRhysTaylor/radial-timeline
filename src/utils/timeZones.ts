/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * Story clocks and real moments.
 *
 * A scene's When says what a clock reads. Its zone says which clock. Together
 * they make one real moment, counted in milliseconds since 1970 UTC, and every
 * scene is ordered and measured by that moment.
 *
 * No scene time is read on the author's own computer clock. A book without a
 * home time zone reads every When on a "floating" clock: the time as written,
 * with no daylight saving, so a story never gains or loses an hour on the night
 * the author's computer changes its clocks. The computer's zone is read once,
 * by `thisComputerZoneName`, as the home a newly added book starts with.
 *
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md.
 * Phase 4 (other worlds) adds a world's own zones to `StoryZone`; a world's clock
 * maps to an Earth moment through its link to Earth.
 */

/** What a clock reads. `year` counts astronomically: 1 BCE is 0. `monthIndex` counts from 0. */
export interface WallClock {
    year: number;
    monthIndex: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}

/**
 * Which clock a When is read on.
 * - `floating`: no zone is known. The clock as written, with no daylight saving.
 * - `earth`: a standard zone name such as `Europe/London`. Daylight saving comes from the zone.
 *
 * Phase 4 adds `{ kind: 'world'; world: string; zone: string }` for a zone an
 * author makes in a world's Planetary time settings (`Mars / Jezero Base`).
 * Every switch on `kind` ends in `assertNever`, so the compiler names each place
 * that must learn the new kind.
 */
export type StoryZone =
    | { kind: 'floating' }
    | { kind: 'earth'; id: string };

export const FLOATING_ZONE: StoryZone = { kind: 'floating' };

function assertNever(value: never): never {
    throw new Error(`Unknown story zone: ${JSON.stringify(value)}`);
}

/** Two zones are the same clock. */
export function sameZone(a: StoryZone, b: StoryZone): boolean {
    switch (a.kind) {
        case 'floating': return b.kind === 'floating';
        case 'earth': return b.kind === 'earth' && b.id === a.id;
        default: return assertNever(a);
    }
}

/** The zone as an author writes it in a Time zone property: `Europe/London`. A floating zone has no name. */
export function zoneName(zone: StoryZone): string | null {
    switch (zone.kind) {
        case 'floating': return null;
        case 'earth': return zone.id;
        default: return assertNever(zone);
    }
}

/**
 * Zones renamed in the time zone database that Obsidian's Intl still reports by
 * their old name (`Europe/Kyiv` comes back as `Europe/Kiev`). An author always
 * sees, searches and saves the current name.
 */
const CURRENT_ZONE_NAMES: Readonly<Record<string, string>> = {
    'Asia/Calcutta': 'Asia/Kolkata',
    'Europe/Kiev': 'Europe/Kyiv',
    'Asia/Saigon': 'Asia/Ho_Chi_Minh',
    'Asia/Katmandu': 'Asia/Kathmandu',
    'Asia/Rangoon': 'Asia/Yangon',
    'America/Godthab': 'America/Nuuk',
    'Atlantic/Faeroe': 'Atlantic/Faroe',
    'Pacific/Truk': 'Pacific/Chuuk',
    'Pacific/Ponape': 'Pacific/Pohnpei',
    'Pacific/Enderbury': 'Pacific/Kanton',
    'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
    'America/Catamarca': 'America/Argentina/Catamarca',
    'America/Cordoba': 'America/Argentina/Cordoba',
    'America/Jujuy': 'America/Argentina/Jujuy',
    'America/Mendoza': 'America/Argentina/Mendoza',
    'America/Indianapolis': 'America/Indiana/Indianapolis',
    'America/Louisville': 'America/Kentucky/Louisville',
    'Asia/Choibalsan': 'Asia/Ulaanbaatar',
};

/** A zone's current name: `Europe/Kiev` becomes `Europe/Kyiv`. */
export function currentZoneName(id: string): string {
    return CURRENT_ZONE_NAMES[id] ?? id;
}

/**
 * This computer's time zone by its standard name, such as `America/Chicago`:
 * the Home time zone a new book starts with (Eric, 2026-12-11: declare it when
 * the book is added). Undefined when the computer names none we can read.
 */
export function thisComputerZoneName(): string | undefined {
    const zone = parseTimeZoneName(new Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''); // SAFE: an engine with no zone gives undefined, and the book starts with no home
    return zone ? zoneName(zone) ?? undefined : undefined; // SAFE: an Earth zone always has a name
}

/** Every Earth zone this computer's Obsidian knows, by its current standard name. Read once. */
let knownZones: readonly string[] | null = null;
export function knownEarthZones(): readonly string[] {
    if (knownZones) return knownZones;
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf; // SAFE: supportedValuesOf is missing from older TypeScript lib typings
    knownZones = typeof supported === 'function' ? [...new Set(supported('timeZone').map(currentZoneName))] : [];
    return knownZones;
}

const canonicalNames = new Map<string, string | null>();

/**
 * Read a Time zone property. Only standard zone names count: `Europe/London`,
 * `America/Chicago`, `UTC`. A short code (`CST`, `EST`) never does: CST is also
 * China Standard Time, and the US one is CDT in summer. Letter case is the
 * author's to choose; the name comes back as the standard writes it.
 *
 * Returns null for text that names no zone. A blank value is not a zone either;
 * callers tell blank from wrong before calling.
 */
export function parseTimeZoneName(text: string): StoryZone | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (canonicalNames.has(trimmed)) {
        const id = canonicalNames.get(trimmed);
        return id ? { kind: 'earth', id } : null;
    }
    let id: string | null = null;
    if (/^utc$/i.test(trimmed) || /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/.test(trimmed)) {
        try {
            id = currentZoneName(new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).resolvedOptions().timeZone);
        } catch {
            id = null; // SAFE: Intl throws RangeError for a name it does not know; that is the answer "no zone"
        }
    }
    canonicalNames.set(trimmed, id);
    return id ? { kind: 'earth', id } : null;
}

/**
 * A Time zone on another world: `Mars / Tharsis Gate`, the world's name, a slash,
 * then a zone the author made in that world's Planetary time settings. The
 * property alone says which world a place is on; its folder never does (Eric,
 * 2026-12-11). Phase 4 turns this into a `world` StoryZone; until then a scene
 * on another world is not placed in time, and says why.
 */
export interface WorldZoneName {
    world: string;
    zone: string;
}

/** The first part of every standard Earth zone name: `Europe/Londn` is a typo on Earth, never a world called Europe. */
const EARTH_ZONE_REGIONS = new Set(['africa', 'america', 'antarctica', 'arctic', 'asia', 'atlantic', 'australia', 'europe', 'indian', 'pacific', 'etc', 'earth']);

/** Read `World / Zone`. Null for a standard Earth zone name, a typo of one, or text with no slash. */
export function parseWorldZoneName(text: string): WorldZoneName | null {
    const trimmed = text.trim();
    if (!trimmed || parseTimeZoneName(trimmed)) return null;
    const match = /^([^/]+?)\s*\/\s*(.+)$/.exec(trimmed);
    if (!match) return null;
    const world = match[1].trim();
    const zone = match[2].trim();
    if (!world || !zone || EARTH_ZONE_REGIONS.has(world.toLowerCase())) return null;
    return { world, zone };
}

/** A wall clock's fields read as if the clock were UTC. Years 0–99 and BCE years stay as written. */
export function wallClockAsUtc(wall: WallClock): number {
    const date = new Date(0);
    date.setUTCFullYear(wall.year, wall.monthIndex, wall.day);
    date.setUTCHours(wall.hour, wall.minute, wall.second, 0);
    return date.getTime();
}

/** The fields of a UTC moment, read as a wall clock. */
export function utcWallClock(epochMs: number): WallClock {
    const date = new Date(epochMs);
    return {
        year: date.getUTCFullYear(),
        monthIndex: date.getUTCMonth(),
        day: date.getUTCDate(),
        hour: date.getUTCHours(),
        minute: date.getUTCMinutes(),
        second: date.getUTCSeconds(),
    };
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(id: string): Intl.DateTimeFormat {
    let formatter = zoneFormatters.get(id);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: id,
            calendar: 'gregory',
            numberingSystem: 'latn',
            era: 'short',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
            hourCycle: 'h23',
        });
        zoneFormatters.set(id, formatter);
    }
    return formatter;
}

/** What a zone's clock reads at a moment. Seconds are whole; the moment's milliseconds are dropped. */
export function momentToWallClock(epochMs: number, zone: StoryZone): WallClock {
    switch (zone.kind) {
        case 'floating': return utcWallClock(epochMs);
        case 'earth': {
            const parts = zoneFormatter(zone.id).formatToParts(new Date(epochMs));
            const read = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find(part => part.type === type)?.value ?? NaN);
            const era = parts.find(part => part.type === 'era')?.value ?? 'AD';
            const yearInEra = read('year');
            return {
                year: /^B/i.test(era) ? 1 - yearInEra : yearInEra,
                monthIndex: read('month') - 1,
                day: read('day'),
                hour: read('hour') % 24,
                minute: read('minute'),
                second: read('second'),
            };
        }
        default: return assertNever(zone);
    }
}

/** How far a zone's clock is ahead of UTC at a moment, in milliseconds (Chicago in winter: −6 hours). */
export function zoneOffsetMs(zone: StoryZone, epochMs: number): number {
    switch (zone.kind) {
        case 'floating': return 0;
        case 'earth': {
            const whole = Math.floor(epochMs / 1000) * 1000;
            return wallClockAsUtc(momentToWallClock(whole, zone)) - whole;
        }
        default: return assertNever(zone);
    }
}

const MINUTE_MS = 60 * 1000;

/**
 * The moment a zone's clock last turned a whole minute, at or before a moment.
 * Two zones turn their minutes together only when they are whole minutes apart.
 * Before standard time a town kept its own mean time: in 1875 New York ran
 * 4 h 56 min 2 s behind Greenwich, so its minutes turn 2 seconds after London's.
 */
export function minuteStart(epochMs: number, zone: StoryZone): number {
    const past = (epochMs + zoneOffsetMs(zone, epochMs)) % MINUTE_MS;
    return epochMs - (past < 0 ? past + MINUTE_MS : past);
}

/**
 * The real moment a zone's clock reads `wall`.
 *
 * A clock time that never happens (2:30 AM on a spring-forward night) is read
 * the way a clock that missed the change would show it: one hour on, 3:30 AM.
 * A clock time that happens twice (1:30 AM on a fall-back night) is the first
 * of the two. Both rules match how the zone's own clocks behave.
 */
export function wallClockToMoment(wall: WallClock, zone: StoryZone): number {
    const asUtc = wallClockAsUtc(wall);
    switch (zone.kind) {
        case 'floating': return asUtc;
        case 'earth': {
            // Guess with the offset at the wall time, then correct once with the
            // offset at the guess; a remaining disagreement is a gap or an overlap.
            const first = zoneOffsetMs(zone, asUtc);
            const guess = asUtc - first;
            const second = zoneOffsetMs(zone, guess);
            if (first === second) return earliestReading(asUtc, guess, zone);
            const corrected = asUtc - second;
            const third = zoneOffsetMs(zone, corrected);
            if (second === third) return earliestReading(asUtc, corrected, zone);
            // A gap: the clock jumps past this time. Read it on the offset before the jump.
            return asUtc - Math.min(second, third);
        }
        default: return assertNever(zone);
    }
}

/**
 * The real moments a year, month or day on a zone's clock starts and ends
 * (`end` is the start of the next one). A When of `2026` in Auckland starts at
 * 11:00 UTC on 31 December 2025.
 */
export function periodMoments(wall: WallClock, zone: StoryZone, precision: 'year' | 'month' | 'day'): { start: number; end: number } {
    const first: WallClock = {
        year: wall.year,
        monthIndex: precision === 'year' ? 0 : wall.monthIndex,
        day: precision === 'day' ? wall.day : 1,
        hour: 0, minute: 0, second: 0,
    };
    // wallClockAsUtc rolls an overflowing month or day into the next year or month.
    const next = utcWallClock(wallClockAsUtc({
        ...first,
        year: first.year + (precision === 'year' ? 1 : 0),
        monthIndex: first.monthIndex + (precision === 'month' ? 1 : 0),
        day: first.day + (precision === 'day' ? 1 : 0),
    }));
    return { start: wallClockToMoment(first, zone), end: wallClockToMoment(next, zone) };
}

/** On a fall-back night the same clock time comes twice; the first of the two wins. */
function earliestReading(asUtc: number, moment: number, zone: StoryZone): number {
    for (const shift of [3600000, 1800000]) {
        const earlier = moment - shift;
        if (wallClockAsUtc(momentToWallClock(earlier, zone)) === asUtc) return earlier;
    }
    return moment;
}

/**
 * The real moment of a scene: its `moment`, or for an item read without zones
 * (a test, an import, a backdrop from an older reader) its `when` read on the
 * floating clock. Null for an item with no date.
 */
export function sceneMoment(item: { moment?: number; when?: Date | string | null }): number | null {
    if (typeof item.moment === 'number' && Number.isFinite(item.moment)) return item.moment;
    const when = item.when;
    if (!(when instanceof Date) || !Number.isFinite(when.getTime())) return null;
    return wallClockAsUtc({
        year: when.getFullYear(), monthIndex: when.getMonth(), day: when.getDate(),
        hour: when.getHours(), minute: when.getMinutes(), second: when.getSeconds(),
    });
}
