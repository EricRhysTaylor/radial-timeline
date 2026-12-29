import { describe, expect, it } from 'vitest';
import { isScoreInRange, parseRange } from './rangeValidation';

// Gossamer reads a beat note's Range field with parseRange; a value it cannot read shows no ideal range.
describe('parseRange', () => {
    it('reads a single score and a span, ignoring spaces', () => {
        expect(parseRange('50')).toEqual({ min: 50, max: 50 });
        expect(parseRange('0-20')).toEqual({ min: 0, max: 20 });
        expect(parseRange(' 71 - 90 ')).toEqual({ min: 71, max: 90 });
    });

    it('rejects empty, reversed, out-of-scale and malformed values', () => {
        expect(parseRange(undefined)).toBeNull();
        expect(parseRange('')).toBeNull();
        expect(parseRange('40-20')).toBeNull();
        expect(parseRange('101')).toBeNull();
        expect(parseRange('90-120')).toBeNull();
        expect(parseRange('-5')).toBeNull();
        expect(parseRange('ten')).toBeNull();
        expect(parseRange('10-20-30')).toBeNull();
    });
});

describe('isScoreInRange', () => {
    it('includes both ends of the range', () => {
        const range = { min: 20, max: 40 };
        expect(isScoreInRange(20, range)).toBe(true);
        expect(isScoreInRange(40, range)).toBe(true);
        expect(isScoreInRange(19, range)).toBe(false);
        expect(isScoreInRange(41, range)).toBe(false);
    });
});
