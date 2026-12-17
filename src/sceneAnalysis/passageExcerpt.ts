/// <reference lib="es2022.intl" />
import { pulseHighlight, quoteContext, type ProseSpan } from '../services/pulsePassage';

const limit = 160;
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

export function validPhrase(value: unknown): value is string {
    return typeof value === 'string' && value.length >= 8 && value.length <= limit && value.trim() === value && /\p{L}/u.test(value);
}

// Short honorifics often fool the sentence iterator into splitting a name.
function sentenceSpans(text: string) {
    return sentences.segment(text.replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr)\./giu, part => part.slice(0, -1) + '·'));
}

function terms(text: string) {
    return [...words.segment(text)].filter(part => part.isWordLike)
        .map(part => part.segment.toLowerCase().replace(/[’']s$/u, ''));
}

// A rare pronoun or conjunction is poor evidence even in a short scene.
const functionWords = new Set('about after again also before both from have into more only other over than that their them then there these they this those through what when where which while with would your'.split(' '));

/** Prefer words that distinguish a few passages, especially literal language cited in a finding. */
export function evidenceIndex(paragraphs: { id: string; text: string }[]) {
    const occurrences = new Map<string, string[]>();
    for (const { id, text } of paragraphs) {
        for (const key of new Set(terms(text))) {
            const ids = occurrences.get(key) ?? [];
            ids.push(id);
            occurrences.set(key, ids);
        }
    }
    return (finding: string) => {
        const hits = new Map<string, number>();
        for (const key of new Set(terms(finding))) {
            const ids = occurrences.get(key);
            if (!ids || functionWords.has(key)) continue;
            if (key.length >= 4 && ids.length <= 3) {
                for (const id of ids) hits.set(id, (hits.get(id) ?? 0) + 1);
            }
        }
        // One isolated word can point to the wrong speaker or action. Only suggest
        // a unique paragraph with several distinct uncommon terms in common.
        const candidates = [...hits].filter(([, count]) => count >= 2);
        return { clue: candidates.length === 1 ? candidates[0][0] : undefined };
    };
}

/** Split only oversized sentences. Prefer a natural pause near the desired
 * length, otherwise use a word boundary. Keep source indices in UTF-16. */
function splitSentence(text: string, start: number): ProseSpan[] {
    if (text.length <= limit) return [{ text, start }];
    const parts: ProseSpan[] = [];
    const boundaries = [...words.segment(text)].filter(w => w.isWordLike).map(w => {
        // Keep the opening quotation mark with the speaker's words.
        const at = w.index;
        return at && /[“‘«「『"]/u.test(text[at - 1]) ? at - 1 : at;
    });
    let from = 0;
    let cursor = 0;
    while (text.length - from > limit) {
        const ideal = Math.min(120, (text.length - from) / 2);
        let best = -1;
        let score = Infinity;
        for (let i = cursor; i < boundaries.length && boundaries[i] <= from + limit; i++) {
            const at = boundaries[i];
            if (at <= from || text.length - at < 8) continue;
            const pause = /[,;:!?—–，；：、]\s*$/u.test(text.slice(from, at));
            const distance = Math.abs(at - from - ideal) - (pause ? 35 : 0);
            if (distance < score) {
                score = distance;
                best = i;
            }
        }
        // Skip an indivisible oversized word instead of cutting it in half.
        if (best < 0) {
            while (cursor < boundaries.length && boundaries[cursor] <= from) cursor++;
            from = boundaries[cursor] ?? text.length;
            continue;
        }
        parts.push({ text: text.slice(from, boundaries[best]).trimEnd(), start: start + from });
        from = boundaries[best];
        cursor = best + 1;
    }
    if (from < text.length) parts.push({ text: text.slice(from), start: start + from });
    return parts;
}

/** Preserve short paragraphs and give each longer passage a temporary address.
 * Offsets are relative to the original paragraph, never the masked text. */
export function passageChoices(text: string, id: string) {
    if (text.length <= limit) return [{ id, text, start: 0 }];
    const spans: ProseSpan[] = [];
    for (const { index, segment } of sentenceSpans(text)) {
        const sentence = text.slice(index, index + segment.length).trimEnd();
        for (const part of splitSentence(sentence, index)) {
            const last = spans[spans.length - 1];
            const end = part.start + part.text.length;
            if (last && (last.text.length < 8 || part.text.length < 8) && end - last.start <= limit) {
                last.text = text.slice(last.start, end);
            } else spans.push(part);
        }
    }
    return spans.filter(part => validPhrase(part.text)).map((part, i) => ({ ...part, id: id + '.' + (i + 1) }));
}

export function extractPassage(raw: string, span: ProseSpan, choice: ProseSpan) {
    const { text: quote, start } = choice;
    const context = quoteContext(span.text, start, quote.length);
    if (pulseHighlight(raw, quote, context)?.target?.[0] === span.start + start) return { quote, context };
}
