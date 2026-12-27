/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { TimelineItem } from '../../types';
import { splitWhenEra } from '../../utils/date';

/**
 * Schema version stamped on the Community timeline share payload
 * (`buildTimelineSharePayload`). Bump on breaking changes. The name dates from
 * the retired manual JSON export, whose document shape this version began on.
 * 1.1.0 (additive): adds `exportId`, a per-export provenance UUID that also
 * appears in the SVG image export's <metadata> block.
 * Still 1.1.0 (additive, November 2026): each scene may carry `chapter`, its
 * resolved chapter title. Not bumped: the server accepts only versions it
 * lists and drops item fields it does not read, and a missing `chapter` means
 * "no chapter" from an older plugin and a newer one alike.
 */
export const TIMELINE_DATA_EXPORT_SCHEMA_VERSION = '1.1.0';

/** `YYYY-MM-DD`, or `YYYY-M-D` as an author may reasonably have typed it. */
const FRONTMATTER_DATE_ONLY = /^\s*\d{4}-\d{1,2}-\d{1,2}\s*$/;

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

/**
 * An astronomical year as ISO 8601 and JavaScript read it: `2085`, `0000`
 * (1 BCE), and the signed six-digit form outside 0–9999 (`-001183` for
 * 1184 BCE), which `new Date()` parses.
 */
const isoYear = (year: number): string => year >= 0 && year <= 9999
    ? pad(year, 4)
    : `${year < 0 ? '-' : '+'}${pad(Math.abs(year), 6)}`;

/**
 * A scene's `when` as the string the share payload carries.
 *
 * **A scene's time is a wall clock in the story, not an instant on Earth.**
 * `parseWhenField` turns the author's `When` frontmatter into a `Date` built
 * from LOCAL components, which is right for the plugin's own rendering — it
 * reads the same local getters back. But `JSON.stringify` serialises a `Date`
 * through `toISOString()`, which converts to UTC, and every consumer
 * downstream then reads the author's fiction shifted by whatever offset the
 * exporting machine happened to be in. A scene the author wrote at 7 PM
 * reached the website as 2 AM the next day (Eric, 2026-08-21: "why is every
 * date in the AM? not matching the actual scene! scene 1 is at 7pm").
 *
 * So the components are written out LOCAL and unzoned — the same digits the
 * author typed, which is exactly how the reading end treats them.
 *
 * The second half of the same defect: a `When` with no time in it at all is
 * parsed to local noon, and noon-in-UTC is a precise-looking hour the author
 * never wrote. A date-only source therefore stays date-only here, and the
 * reader is shown a day rather than an invented clock time.
 *
 * A BCE year is written as its signed astronomical year (1184 BCE is
 * `-001183`), the form ISO 8601 and `new Date()` read.
 */
export function wallClockWhen(item: Pick<TimelineItem, 'when' | 'rawFrontmatter'>): string | undefined {
    const when = item.when;
    if (!(when instanceof Date) || Number.isNaN(when.getTime())) return undefined;

    const date = `${isoYear(when.getFullYear())}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;

    const raw = item.rawFrontmatter?.['When'];
    if (typeof raw === 'string' && FRONTMATTER_DATE_ONLY.test(splitWhenEra(raw).body)) return date;

    return `${date}T${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;
}
