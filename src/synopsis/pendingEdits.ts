import { INQUIRY_BRIEF_TARGET, normalizeInquiryLinkLine } from '../inquiry/pendingEditsSafety';
import { getScenePrefixNumber } from '../utils/text';

/** One line of a scene's Pending Edits, as the scene details show it. */
export interface PendingEditLine {
    /** What to change, without the Inquiry brief link or the scene's own label. */
    text: string;
    /** The Inquiry brief the line came from; absent for a line the author wrote. */
    brief?: string;
}

// A line Inquiry wrote starts with its brief's link: [[Inquiry Brief — …|Briefing]]
// or [[IB-…|alias]]. Then the action, or in older lines "— S1 —" and the action.
const INQUIRY_LINE = new RegExp(String.raw`^\[\[(${INQUIRY_BRIEF_TARGET})(?:\|[^\]]*)?\]\]\s*(?:—\s+S\d+\s+—\s+|—\s+)?(.*)$`);
// Newer lines put the scene's own label before the action: "S12 Trim …".
const SCENE_LABEL = /^S(\d+)\s+(.*)$/;

/**
 * Pending Edits as lines to show: an Inquiry line keeps only its action and
 * the brief it came from, so the panel can show a short Inquiry tag instead of
 * the brief's link text. Lines the author wrote stay as written. A leading
 * scene label is dropped only when it is this scene's: Inquiry labels a scene
 * S and the whole number its file name starts with (InquiryCorpusResolver).
 */
export function pendingEditLines(raw: unknown, fileName?: string): PendingEditLine[] {
    const prefix = Number(getScenePrefixNumber(fileName ?? '', undefined) ?? NaN);
    const sceneNumber = Number.isFinite(prefix) ? Math.max(1, Math.floor(prefix)) : undefined;
    const values = Array.isArray(raw) ? raw : [raw];
    const lines: PendingEditLine[] = [];
    for (const value of values) {
        if (typeof value !== 'string' && typeof value !== 'number') continue;
        for (const rawLine of String(value).split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            const match = normalizeInquiryLinkLine(line).match(INQUIRY_LINE);
            if (!match) {
                lines.push({ text: line });
                continue;
            }
            let text = match[2].trim();
            const label = text.match(SCENE_LABEL);
            if (label && sceneNumber !== undefined && Number(label[1]) === sceneNumber) text = label[2].trim();
            lines.push({ text, brief: match[1].trim() });
        }
    }
    return lines;
}
