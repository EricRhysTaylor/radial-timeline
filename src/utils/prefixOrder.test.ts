import { describe, expect, it } from 'vitest';
import { compareNatural, compareNaturalCased, comparePrefixTokens, extractPrefixToken } from './prefixOrder';
import { compareManuscriptTitles } from './sceneHelpers';

/** Titles that exercise numbers, decimals, case, accents and ties. */
const TITLES = [
    '10 The Orchard', '2 the orchard', '2 The Orchard', '1.01 Beat', '1.1 Beat', '1.10 Beat',
    '01 Opening', '1 Opening', '0.01 Front', '200.01 Back', 'Épilogue', 'epilogue', 'Epilogue',
    'Interlude 2', 'Interlude 10', '', '  3 Spaced', '3 Spaced', '12a Draft', '12b draft',
];

/** The comparisons manuscript order made before the shared collator, one ICU collator per call. */
function oldComparePrefixTokens(a: string | null, b: string | null): number {
    if (a && b) {
        const cmp = a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return a.localeCompare(b);
    }
    if (a && !b) return -1;
    if (!a && b) return 1;
    return 0;
}

function oldCompareManuscriptTitles(a: string, b: string): number {
    const tokenCmp = oldComparePrefixTokens(extractPrefixToken(a), extractPrefixToken(b));
    if (tokenCmp !== 0) return tokenCmp;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

describe('manuscript order with a shared collator', () => {
    it('compares every pair of titles exactly as the per-call localeCompare did', () => {
        for (const a of TITLES) {
            for (const b of TITLES) {
                expect(Math.sign(compareNatural(a, b)), `${a} vs ${b}`)
                    .toBe(Math.sign(a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })));
                const [ta, tb] = [extractPrefixToken(a), extractPrefixToken(b)];
                expect(Math.sign(comparePrefixTokens(ta, tb)), `${ta} vs ${tb}`)
                    .toBe(Math.sign(oldComparePrefixTokens(ta, tb)));
                expect(Math.sign(compareManuscriptTitles(a, b)), `${a} vs ${b}`)
                    .toBe(Math.sign(oldCompareManuscriptTitles(a, b)));
            }
        }
    });

    it('keeps natural number order and ignores case', () => {
        expect([...TITLES].sort(compareManuscriptTitles).slice(0, 6))
            .toEqual(['0.01 Front', '01 Opening', '1 Opening', '1.01 Beat', '1.1 Beat', '1.10 Beat']);
        expect(compareNatural('2 the orchard', '2 The Orchard')).toBe(0);
        expect(compareNatural('2 Scene', '10 Scene')).toBeLessThan(0);
    });
});

describe('natural order with case and accents, from a shared collator', () => {
    it('compares every pair exactly as localeCompare with { numeric: true } did', () => {
        for (const a of TITLES) {
            for (const b of TITLES) {
                expect(Math.sign(compareNaturalCased(a, b)), `${a} vs ${b}`)
                    .toBe(Math.sign(a.localeCompare(b, undefined, { numeric: true })));
            }
        }
    });

    it('keeps numbers natural but tells case and accents apart', () => {
        expect(compareNaturalCased('Interlude 2', 'Interlude 10')).toBeLessThan(0);
        expect(compareNaturalCased('2 the orchard', '2 The Orchard')).not.toBe(0);
        expect(compareNaturalCased('epilogue', 'Épilogue')).not.toBe(0);
        expect([...TITLES].sort(compareNaturalCased)).toEqual(
            [...TITLES].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        );
    });
});
