/* “Check this text” on Import a manuscript: a switch acts on what the author has typed since it was drawn. */
import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { readOneFile } from '../onboarding/adapters/oneFileReader';
import type { ImportEdits } from './importDraft';

const flips = vi.hoisted((): Array<() => void> => []);
vi.mock('../../tests/mocks/obsidian', async original => {
    const dom = await import('../../tests/mocks/fakeDom');
    class ToggleComponent {
        toggleEl = new dom.FakeElement();
        setValue() { return this; } setDisabled() { return this; }
        onChange(run: () => void) { flips.push(run); return this; }
    }
    return { ...await original<typeof import('obsidian')>(), ToggleComponent };
});
vi.mock('../utils/domTooltip', () => ({ setAccessibleLabel: (el: unknown) => el, setTooltip: vi.fn() }));
import { startingEdits } from './importDraft';
import { renderDoubts, type ReviewHost } from './reviewScreen';

describe('a switch on the review', () => {
    it('keeps the title typed after the switch was drawn', () => {
        const reading = readOneFile('md', 'Book.txt', '# Jo\n\nFirst Jo.\n\n# Ann\n\nAnn slept.\n\n# Jo\n\nSecond Jo.');
        let edits = startingEdits(reading.model, { title: 'Draft', mapping: {}, startingActs: 3 }, reading.doubts);
        const book = { scenes: [0, 1, 2].map(id => ({ id })) };
        const host = { reading, book, get edits() { return edits; }, openScene: null, commit: (next: ImportEdits) => { edits = next; } } as unknown as ReviewHost; // SAFE: the switches use only these
        renderDoubts(host, new FakeElement() as unknown as HTMLElement); // SAFE: the stand-in page
        edits = { ...edits, title: 'The Salt Road' };
        flips[0]();
        expect(edits).toMatchObject({ title: 'The Salt Road', leftOut: [0] });
    });
});
