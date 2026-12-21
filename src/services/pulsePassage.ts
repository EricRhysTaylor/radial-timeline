import { nodeCrypto } from '../platform/nodeModules';
import { stripEditorialistReviewBlocks } from '../utils/manuscriptSanitize';
import { stripFrontmatter } from '../utils/frontmatterDocument';
import type { OpenMatchHighlight } from '../utils/fileUtils';

export interface ProseSpan { text: string; start: number }

/** Keep offsets in UTF-16 units, as in the editor. Never join across a removed gap. */
export function pulseProse(content: string): ProseSpan[] {
    const body = stripFrontmatter(content);
    if (/^\uFEFF?---[ \t]*\r?\n/.test(content) && body === content) return [];
    const offset = content.length - body.length;
    const mask = (text: string) => '\0'.repeat(text.length);
    const visible = stripEditorialistReviewBlocks(body, true)
        .replace(/<!--[\s\S]*?(?:-->|$)/g, mask)
        .replace(/%%[\s\S]*?(?:%%|$)/g, mask);
    const spans: ProseSpan[] = [];
    for (const match of visible.matchAll(/[^\r\n\0]+/g)) {
        const text = match[0].trim();
        if (text) spans.push({ text, start: offset + match.index + match[0].indexOf(text) });
    }
    return spans;
}

export function quoteContext(text: string, index: number, length: number): string {
    return nodeCrypto().createHash('sha256').update(text.slice(Math.max(0, index - 24), index + length + 24)).digest('hex');
}

/** Resolve the quote again after edits. A repeated line with identical context is unsafe. */
export function pulseHighlight(content: string, quote: string, context?: string): OpenMatchHighlight | undefined {
    if (!quote.trim()) return;
    let target: [number, number] | undefined;
    for (const span of pulseProse(content)) {
        for (let i = span.text.indexOf(quote); i >= 0; i = span.text.indexOf(quote, i + 1)) {
            if (context && quoteContext(span.text, i, quote.length) !== context) continue;
            if (target) return;
            target = [span.start + i, span.start + i + quote.length];
        }
    }
    if (target) return { content, matches: [target], target };
}
