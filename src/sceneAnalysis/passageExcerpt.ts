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
    return [...words.segment(text)].filter(part => part.isWordLike).map(part => ({
        key: part.segment.toLowerCase().replace(/[’']s$/u, ''), start: part.index, end: part.index + part.segment.length
    }));
}

// A rare pronoun or conjunction is poor evidence even in a short scene.
const functionWords = new Set('about after again also before both from have into more only other over than that their them then there these they this those through what when where which while with would your'.split(' '));

/** Prefer words that distinguish a few passages, especially literal language cited in a finding. */
export function evidenceIndex(paragraphs: { id: string; text: string }[]) {
    const occurrences = new Map<string, string[]>();
    for (const { id, text } of paragraphs) {
        for (const key of new Set(terms(text).map(token => token.key))) {
            const ids = occurrences.get(key) ?? [];
            ids.push(id);
            occurrences.set(key, ids);
        }
    }
    return (finding: string) => {
        const weights = new Map<string, number>();
        const hits = new Map<string, number>();
        for (const { key } of terms(finding)) {
            const ids = occurrences.get(key);
            if (!ids || key.length < 3 || weights.has(key) || functionWords.has(key)) continue;
            weights.set(key, Math.log(1 + paragraphs.length / ids.length));
            if (key.length >= 4 && ids.length <= 3) {
                for (const id of ids) hits.set(id, (hits.get(id) ?? 0) + 1);
            }
        }
        // One isolated word can point to the wrong speaker or action. Only suggest
        // a unique paragraph with several distinct uncommon terms in common.
        const candidates = [...hits].filter(([, count]) => count >= 2);
        return { weights, clue: candidates.length === 1 ? candidates[0][0] : undefined };
    };
}

/** Slide word boundaries once through a long sentence. Don't split a word or surrogate pair. */
function addWindows(text: string, weights: Map<string, number>, candidates: Set<string>) {
    const tokens = terms(text);
    let left = 0, right = 0;
    for (const token of tokens) {
        if (token !== tokens[0] && !weights.has(token.key)) continue;
        if (token.end - token.start > limit) continue;
        const ideal = Math.min(token.start - limit / 2, text.length - limit);
        while (tokens[left].start < ideal || tokens[left].start < token.end - limit) left++;
        const start = left === 0 && token.end <= limit ? 0 : tokens[left].start;
        while (right + 1 < tokens.length && tokens[right + 1].end <= start + limit) right++;
        const end = text.length <= start + limit ? text.length : tokens[right].end;
        candidates.add(text.slice(start, end).trim());
    }
}

/** The model chooses a paragraph. Every character of the excerpt comes from the source. */
export function extractPassage(raw: string, span: ProseSpan, weights: Map<string, number>) {
    const { text } = span;
    const candidates = new Set<string>();
    if (text.length <= limit) candidates.add(text);
    else {
        for (const { segment, index } of sentenceSpans(text)) {
            const sentence = text.slice(index, index + segment.length).trim();
            if (sentence.length <= limit) candidates.add(sentence);
            else addWindows(sentence, weights, candidates);
        }
    }
    const score = (quote: string) => {
        const distinct = new Set(terms(quote).map(token => token.key));
        const relevance = [...distinct].reduce((sum, key) => sum + (weights.get(key) ?? 0), 0);
        return relevance + Math.min(quote.length, 100) / 200 + (/[.?!。？！][”’"']?$/u.test(quote) ? 0.25 : 0);
    };
    const ranked = [...candidates].filter(validPhrase).map(quote => ({ quote, score: score(quote) }));
    for (const { quote } of ranked.sort((a, b) => b.score - a.score)) {
        const index = text.indexOf(quote);
        if (index < 0 || text.indexOf(quote, index + 1) >= 0) continue;
        const context = quoteContext(text, index, quote.length);
        if (pulseHighlight(raw, quote, context)?.target?.[0] === span.start + index) return { quote, context };
    }
}
