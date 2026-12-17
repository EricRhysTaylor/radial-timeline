import { describe, expect, it } from 'vitest';
import { pendingEditLines } from './pendingEdits';

describe('pendingEditLines', () => {
    it('keeps only the action of an Inquiry line and remembers its brief', () => {
        const raw = '[[Inquiry Brief — Set6: World Logic Preconditions May 26 2026 @ 10.22am|Briefing]] — S1 — Hybrid taxonomy and the Contest of Standards need a single canonical primer';
        expect(pendingEditLines(raw, '1 Opening')).toEqual([{
            text: 'Hybrid taxonomy and the Contest of Standards need a single canonical primer',
            brief: 'Inquiry Brief — Set6: World Logic Preconditions May 26 2026 @ 10.22am',
        }]);
    });

    it("drops the newer form's scene label only when it is this scene's", () => {
        expect(pendingEditLines('[[IB-261216-0930|Dec 16]] S12 Trim the station exposition.', '12 The Station')).toEqual([
            { text: 'Trim the station exposition.', brief: 'IB-261216-0930' },
        ]);
        // No label: an action that starts like one keeps it.
        expect(pendingEditLines('[[IB-261216-0930|Dec 16]] S4 contradicts this scene', '12 The Station')).toEqual([
            { text: 'S4 contradicts this scene', brief: 'IB-261216-0930' },
        ]);
    });

    it('keeps lines the author wrote as they are, one per line', () => {
        const raw = 'Cut the second paragraph\n[[Inquiry Brief — Pacing|Briefing]] S3 Move the reveal earlier';
        expect(pendingEditLines(raw, '3 Reveal')).toEqual([
            { text: 'Cut the second paragraph' },
            { text: 'Move the reveal earlier', brief: 'Inquiry Brief — Pacing' },
        ]);
    });

    it('treats a line as Inquiry only when it starts with a brief link', () => {
        expect(pendingEditLines('[[Chapter 3]] compare [[IB-261216-0930]]', '3 Reveal')).toEqual([
            { text: '[[Chapter 3]] compare [[IB-261216-0930]]' },
        ]);
        expect(pendingEditLines('See [[Inquiry Brief — Pacing|Briefing]] first')).toEqual([
            { text: 'See [[Inquiry Brief — Pacing|Briefing]] first' },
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
