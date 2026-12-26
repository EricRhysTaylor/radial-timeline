/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { sanitizeBeatFilenameSegment } from '../utils/beatsInputNormalize';
import { extractPrefixToken } from '../utils/prefixOrder';

/** A beat name without its "Act 2:" label or its leading number ("1.01 ", "3. "). */
function beatTitleWithoutNumbering(beatName: string): string {
    return beatName
        .trim()
        .replace(/^Act\s*\d+\s*:\s*/i, '')
        .replace(/^\d+(?:\.\d+)?(?:\s*(?:\.(?!\d)|[-:)])\s*|\s+)/, '')
        .trim();
}

/**
 * The file name a beat note takes to match its renamed beat. The note keeps its
 * own number, so its place in the manuscript stays the same; the title follows
 * the beat. "1.01 The Coded Warning" for the beat "The Cipher" → "1.01 The Cipher".
 */
export function renamedBeatNoteBasename(noteBasename: string, beatName: string): string {
    const prefix = extractPrefixToken(noteBasename);
    const title = sanitizeBeatFilenameSegment(beatTitleWithoutNumbering(beatName));
    return prefix ? `${prefix} ${title}` : title;
}
