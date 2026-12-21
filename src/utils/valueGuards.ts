/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * Small guards for reading untyped data (parsed JSON, frontmatter, saved settings).
 * Two record readers on purpose: some callers walk provider responses where a list
 * may stand in for an object; others read saved data where a list is never valid.
 */

/** The value as a key/value record when it is any non-null object, lists included; otherwise null. */
export function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

/** True for a non-null object that is not a list. */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value as a key/value record when it is a non-null object that is not a list; otherwise null. */
export function asPlainRecord(value: unknown): Record<string, unknown> | null {
    return isPlainRecord(value) ? value : null;
}

/** True for a whole number of zero or more. */
export function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}
