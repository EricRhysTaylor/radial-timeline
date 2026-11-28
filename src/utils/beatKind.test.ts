import { describe, expect, it } from 'vitest';
import { beatKindFor } from './beatsSystems';

describe('a beat is a moment or a run', () => {
    it('reads the Save the Cat placements: one point is a moment, a range is a run', () => {
        expect(beatKindFor('Save The Cat', '7.01 Catalyst')).toBe('moment');
        expect(beatKindFor('Save The Cat', '5.01 Theme Stated')).toBe('moment');
        expect(beatKindFor('Save The Cat', '18.01 Break into Two')).toBe('moment');
        expect(beatKindFor('Save The Cat', '17.01 Debate')).toBe('run');
        expect(beatKindFor('Save The Cat', '6.01 Setup')).toBe('run');
        expect(beatKindFor('Save The Cat', '30.01 Fun and Games')).toBe('run');
        expect(beatKindFor('Save The Cat', '1.01 Opening Image')).toBe('run');
    });
    it('matches the template name loosely, as beat notes write it', () => {
        expect(beatKindFor('save the cat', 'Break Into 2')).toBe('moment');
        expect(beatKindFor('Save the Cat', 'Bad Guys Close In')).toBe('run');
    });
    it('reads other built-in templates', () => {
        expect(beatKindFor("Hero's Journey", 'Return with the Elixir')).toBe('run');
        expect(beatKindFor('Story Grid', 'Complication')).toBe('run');
    });
    it('treats a beat with no placement as a moment', () => {
        expect(beatKindFor('My Own Beats', 'The Turn')).toBe('moment');
        expect(beatKindFor(undefined, 'Catalyst')).toBe('moment');
        expect(beatKindFor('Save The Cat', 'Not a Save the Cat beat')).toBe('moment');
    });
});
