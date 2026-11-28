import { describe, expect, it } from 'vitest';
import { findSceneNumberingIssues } from './sceneNumbering';

describe('findSceneNumberingIssues', () => {
    it('finds nothing when scenes run 1, 2, 3', () => {
        expect(findSceneNumberingIssues(['1 Arrival', '2 Storm', '3 Return'])).toEqual([]);
        expect(findSceneNumberingIssues([])).toEqual([]);
    });

    it('finds a skipped number', () => {
        expect(findSceneNumberingIssues(['60 A', '61 B', '63 C'])).toEqual([
            { kind: 'start', number: 60 },
            { kind: 'gap', from: 61, to: 63 },
        ]);
    });

    it('finds a repeated number once', () => {
        expect(findSceneNumberingIssues(['1 A', '2 B', '2 C', '2 D', '3 E'])).toEqual([{ kind: 'duplicate', number: 2 }]);
    });

    it('finds a decimal number without reporting a gap around it', () => {
        expect(findSceneNumberingIssues(['4 A', '4.5 B', '5 C'])).toEqual([
            { kind: 'start', number: 4 },
            { kind: 'decimal', number: '4.5' },
        ]);
    });

    it('counts scenes with no number, such as a Prologue file', () => {
        expect(findSceneNumberingIssues(['1 A', 'Prologue', 'Untitled', '2 B'])).toEqual([{ kind: 'missing', count: 2 }]);
    });

    it('finds a number lower than the one before it, as across acts', () => {
        expect(findSceneNumberingIssues(['1 A', '2 B', '12 C', '3 D'])).toEqual([
            { kind: 'gap', from: 2, to: 12 },
            { kind: 'order', before: 12, after: 3 },
        ]);
    });

    it('reads only a number followed by a space, as Book renumber does', () => {
        expect(findSceneNumberingIssues(['1 A', '2B Draft'])).toEqual([{ kind: 'missing', count: 1 }]);
    });
});
