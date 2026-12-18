/*! stemmer
(The MIT License)

Copyright (c) 2014 Titus Wormer <tituswormer@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
import { stemmer } from 'stemmer';
import { extractPassage } from './passageExcerpt';
import type { passageInput, PassageLinks } from './passageLookup';

type Input = ReturnType<typeof passageInput>;
const stop = new Set(('a an the and or for about also after at than that of on as by so if their those these who when where may ' +
    'before both from have into more only other over them then there they this through what which while with would your ' +
    'very has had been are his her him she its he was you your not but our out all how too does did will can any some must ' +
    'without one two being each new way upon mr mrs ms miss sir dr').split(' '));

function words(text: string): string[] {
    return text.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function root(word: string): string {
    return /^[a-z]{3,64}$/.test(word) ? stemmer(word) : word;
}

// Phrases boost adjacent matches, but cannot count as additional independent words.
function terms(tokens: string[], query = false) {
    const seen = new Set<string>();
    const result: string[] = [];
    let previous = '';
    for (const word of tokens) {
        if (word.length < 3 || stop.has(word) || !/\p{L}/u.test(word)) {
            previous = '';
            continue;
        }
        const term = root(word);
        // Each distinct spelling in the finding contributes to relevance.
        // Variants still count as a single root for the acceptance threshold.
        if (!query || !seen.has(word)) result.push(term);
        if (query) seen.add(word);
        if (previous) result.push(previous + ' ' + term);
        previous = term;
    }
    return result;
}

function counts(terms: string[]) {
    const result = new Map<string, number>();
    for (const term of terms) result.set(term, (result.get(term) ?? 0) + 1);
    return result;
}

/** BM25 with the same parameters as the offline SQLite FTS5 experiment.
 * Index each scene separately. Resolve ties in manuscript order. */
function ranker<T extends { text: string }>(items: T[]) {
    const frequency = new Map<string, number>();
    const docs = items.map(item => {
        const tokens = words(item.text);
        const hits = counts(terms(tokens));
        for (const term of hits.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
        return { item, hits, length: tokens.length };
    });
    const average = docs.reduce((n, doc) => n + doc.length, 0) / docs.length;
    return (query: Map<string, number>, include?: (item: T) => boolean) => {
        let best: (typeof docs)[number] | undefined;
        let high = 0;
        let roots: string[] = [];
        for (const doc of docs) {
            if (include && !include(doc.item)) continue;
            const norm = 1.2 * (0.25 + 0.75 * doc.length / average);
            let score = 0;
            const shared: string[] = [];
            for (const [term, count] of query) {
                const hits = doc.hits.get(term);
                if (!hits) continue;
                shared.push(term);
                const df = frequency.get(term)!;
                const weight = Math.max(1e-6, Math.log((docs.length - df + 0.5) / (df + 0.5)));
                score += count * weight * hits * 2.2 / (hits + norm);
            }
            if (score > high) {
                high = score;
                best = doc;
                roots = shared;
            }
        }
        // Another paragraph with every root and phrase the winner shares is as good a match: Anna and Ben named in
        // two paragraphs say nothing about which one the finding is about. A shared phrase ("silver lantern") that
        // only the winner has settles it.
        const ambiguous = !!best && docs.some(doc => doc !== best
            && (!include || include(doc.item))
            && roots.every(term => doc.hits.has(term)));
        return { best: best?.item, roots: roots.filter(term => !term.includes(' ')).length, ambiguous };
    };
}

/** Require two distinct shared roots in the winning paragraph. Omit weak or
 * ambiguous findings so a refresh never clears a previously verified link. */
export function localPassages(input: Input): PassageLinks {
    const links: PassageLinks = {};
    for (const scene of input.scenes) {
        const findings = input.findings.filter(f => f.scene === scene.scene);
        if (!findings.length) continue;
        const paragraph = ranker(scene.paragraphs);
        const excerpt = ranker(scene.paragraphs.flatMap(p => p.choices.map(c => ({ ...c, parent: p }))));
        for (const finding of findings) {
            const query = counts(terms(words(finding.text.replace(/['’]s\b/giu, '')), true));
            const { best, roots, ambiguous } = paragraph(query);
            if (!best || roots < 2 || ambiguous) continue;
            const choice = excerpt(query, c => c.parent === best).best;
            if (!choice) continue;
            const verified = extractPassage(scene.raw, best, choice);
            if (verified) links[finding.key] = [{ scene: scene.scene, ...verified }];
        }
    }
    return links;
}
