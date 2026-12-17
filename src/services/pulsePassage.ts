import { cleanEvidenceBody } from '../inquiry/utils/evidenceCleaning';
import { stripFrontmatter } from '../utils/frontmatterDocument';
import type { OpenMatchHighlight } from '../utils/fileUtils';

/** A hand-picked quote must still identify exactly one contiguous span in the prose. */
export function pulseHighlight(content: string, quote: string): OpenMatchHighlight | undefined {
    if (!quote.trim()) return;
    const body = stripFrontmatter(content);
    const index = body.indexOf(quote);
    if (index < 0 || body.indexOf(quote, index + 1) >= 0) return;

    // Check this exact occurrence, not a lookalike created by stripping an inline comment.
    // A marker inside a comment or review block disappears with it.
    const marked = body.slice(0, index) + '\u0000' + body.slice(index);
    if (!cleanEvidenceBody(marked).includes('\u0000' + quote)) return;
    const start = content.length - body.length + index;
    const target: [number, number] = [start, start + quote.length];
    return { content, matches: [target], target };
}
