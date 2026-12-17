import { isInquiryLine, normalizeInquiryLinkLine } from '../inquiry/pendingEditsSafety';

/** One line of a scene's Pending Edits, as the scene details show it. */
export interface PendingEditLine {
    /** What to change, without the Inquiry brief link or the scene's own label. */
    text: string;
    /** The Inquiry brief the line came from; absent for a line the author wrote. */
    brief?: string;
}

// [[Inquiry Brief — …|Briefing]] then, as Inquiry writes it, the scene's label
// (S1, with an em dash in older lines) and the action.
const INQUIRY_LINE = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*(?:—\s*)?(?:S\d+\s+(?:—\s+)?)?(.*)$/;

/**
 * Pending Edits as lines to show: an Inquiry line keeps only its action and
 * the brief it came from, so the panel can show a short Inquiry tag instead of
 * the brief's link text. Lines the author wrote stay as written.
 */
export function pendingEditLines(raw: unknown): PendingEditLine[] {
    const values = Array.isArray(raw) ? raw : [raw];
    const lines: PendingEditLine[] = [];
    for (const value of values) {
        if (typeof value !== 'string' && typeof value !== 'number') continue;
        for (const rawLine of String(value).split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            const match = isInquiryLine(line) ? normalizeInquiryLinkLine(line).match(INQUIRY_LINE) : null;
            if (match) {
                lines.push({ text: match[2].trim(), brief: match[1].trim() });
            } else {
                lines.push({ text: line });
            }
        }
    }
    return lines;
}
