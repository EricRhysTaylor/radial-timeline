import { describe, expect, it } from 'vitest';
import { briefingNeighborLabel, locateBriefInSequence, type InquiryBriefingNeighbor } from './briefingNavigation';

const briefs: InquiryBriefingNeighbor[] = [
    { path: 'Briefs/setup-a.md', sessionKey: 'setup-a', label: 'Missing Foundations', zone: 'setup' },
    { path: 'Briefs/pressure-a.md', sessionKey: 'pressure-a', label: 'Stakes Escalation', zone: 'pressure' },
    { path: 'Briefs/payoff-a.md', sessionKey: 'payoff-a', label: 'Promises Kept', zone: 'payoff' }
];

describe('locateBriefInSequence', () => {
    it('gives the briefs on either side of one in the middle', () => {
        expect(locateBriefInSequence(briefs, 'Briefs/pressure-a.md')).toEqual({
            position: 2,
            total: 3,
            previous: briefs[0],
            next: briefs[2]
        });
    });

    it('has no Previous on the first brief and no Next on the last', () => {
        expect(locateBriefInSequence(briefs, 'Briefs/setup-a.md')).toMatchObject({ position: 1, previous: null, next: briefs[1] });
        expect(locateBriefInSequence(briefs, 'Briefs/payoff-a.md')).toMatchObject({ position: 3, previous: briefs[1], next: null });
    });

    it('gives nothing for a brief that is not current', () => {
        expect(locateBriefInSequence(briefs, 'Briefs/old-setup-a.md')).toBeNull();
    });

    it('gives nothing when the brief is the only current one', () => {
        expect(locateBriefInSequence([briefs[0]], 'Briefs/setup-a.md')).toBeNull();
    });
});

describe('briefingNeighborLabel', () => {
    const words = 'What must already be true for the story to move smoothly?';

    it('keeps a question name of its own', () => {
        expect(briefingNeighborLabel('Missing Foundations', 'setup', 'Setup', words)).toBe('Missing Foundations');
    });

    it('shows the question words when the name is only the zone', () => {
        expect(briefingNeighborLabel('Setup', 'setup', 'Setup', words)).toBe(words);
        expect(briefingNeighborLabel('setup', 'setup', 'Setup', words)).toBe(words);
        expect(briefingNeighborLabel('Einrichtung', 'setup', 'Einrichtung', words)).toBe(words);
        expect(briefingNeighborLabel('einrichtung', 'setup', 'Einrichtung', words)).toBe(words);
        expect(briefingNeighborLabel('  ', 'setup', 'Setup', words)).toBe(words);
    });
});
