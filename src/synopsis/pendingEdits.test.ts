import { describe, expect, it } from 'vitest';
import { pendingEditLines } from './pendingEdits';

describe('pendingEditLines', () => {
    it('keeps only the action of an Inquiry line and remembers its brief', () => {
        const raw = '[[Inquiry Brief — Set6: World Logic Preconditions May 26 2026 @ 10.22am|Briefing]] — S1 — Hybrid taxonomy and the Contest of Standards need a single canonical primer';
        expect(pendingEditLines(raw)).toEqual([{
            text: 'Hybrid taxonomy and the Contest of Standards need a single canonical primer',
            brief: 'Inquiry Brief — Set6: World Logic Preconditions May 26 2026 @ 10.22am',
        }]);
    });

    it('reads the newer form, with no dashes, and a brief id link', () => {
        expect(pendingEditLines('[[IB-261216-0930|Dec 16]] S12 Trim the station exposition.')).toEqual([
            { text: 'Trim the station exposition.', brief: 'IB-261216-0930' },
        ]);
    });

    it('keeps lines the author wrote as they are, one per line', () => {
        const raw = 'Cut the second paragraph\n[[Inquiry Brief — Pacing|Briefing]] S3 Move the reveal earlier';
        expect(pendingEditLines(raw)).toEqual([
            { text: 'Cut the second paragraph' },
            { text: 'Move the reveal earlier', brief: 'Inquiry Brief — Pacing' },
        ]);
    });

    it('reads a list, a quoted link and an empty value', () => {
        expect(pendingEditLines(['"[[Inquiry Brief — A|Briefing]]" — Tighten', 'Check names'])).toEqual([
            { text: 'Tighten', brief: 'Inquiry Brief — A' },
            { text: 'Check names' },
        ]);
        expect(pendingEditLines('')).toEqual([]);
        expect(pendingEditLines(undefined)).toEqual([]);
    });
});
