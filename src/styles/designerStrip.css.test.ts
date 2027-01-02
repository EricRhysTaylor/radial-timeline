import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';

// The Book Designer sits in a Timetable, which is not an .ert-ui surface.
const designer = [cascadeNode('div', 'ert-timetable'), cascadeNode('div', 'ert-designer')];

describe('the row of books in the Book Designer', () => {
    it('keeps each ring inside its column when many books share the row', () => {
        const ring = cascade([...designer, cascadeNode('div', 'ert-designer-strip'), cascadeNode('button'),
            cascadeNode('div', 'ert-designer-ring')], ['max-width']).won;
        expect(ring['max-width']).toBe('100%');
    });

    it('pads Begin your book with sizes this view has', () => {
        const begin = cascade([...designer, cascadeNode('div', 'ert-designer-begin')], ['padding', 'gap']).won;
        expect(begin).toMatchObject({ padding: 'var(--size-4-3)', gap: 'var(--size-4-2)' });
    });
});
