/*
 * Prefix ordering helpers
 *
 * Scene/beat/matter filenames commonly start with a numeric token:
 *   "1 Scene", "1.01 Beat", "0.01 Front", "200.01 Back"
 *
 * These helpers intentionally compare prefix tokens using natural string
 * ordering (localeCompare numeric) so behavior matches Obsidian file sorting.
 */

const PREFIX_TOKEN_REGEX = /^\s*(\d+(?:\.\d+)?)\s+/;

/*
 * `a.localeCompare(b, locale, options)` builds a new ICU collator on every
 * call. Manuscript order is the comparator behind every timeline sort and
 * Chronologue placement, so that cost dominated them. A collator made once
 * compares exactly as those calls did. The default locale is fixed for the
 * life of the app, so capturing it at load changes nothing.
 */
const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const naturalCasedCollator = new Intl.Collator(undefined, { numeric: true });
const exactCollator = new Intl.Collator();

/** Natural order, case and accents ignored: "2 Scene" before "10 scene". */
export function compareNatural(a: string, b: string): number {
    return naturalCollator.compare(a, b);
}

/** Natural order where case and accents still count: "scene" and "Scene" differ. */
export function compareNaturalCased(a: string, b: string): number {
    return naturalCasedCollator.compare(a, b);
}

export function extractPrefixToken(value: string | undefined | null): string | null {
    if (!value) return null;
    const match = value.match(PREFIX_TOKEN_REGEX);
    return match?.[1] ?? null;
}

export function comparePrefixTokens(a: string | null, b: string | null): number {
    if (a && b) {
        const cmp = compareNatural(a, b);
        if (cmp !== 0) return cmp;
        // Deterministic fallback for rare ties.
        return exactCollator.compare(a, b);
    }
    if (a && !b) return -1;
    if (!a && b) return 1;
    return 0;
}

export function formatIntegerPrefix(index: number, _width: number = 0): string {
    const normalized = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
    return String(normalized);
}

export function formatBeatDecimalPrefix(majorPrefix: string, minorIndex: number, minorWidth: number = 2): string {
    const safeMajor = majorPrefix && majorPrefix.trim().length > 0 ? majorPrefix.trim() : '0';
    const safeMinor = Math.max(1, Math.floor(minorIndex));
    return `${safeMajor}.${String(safeMinor).padStart(minorWidth, '0')}`;
}
