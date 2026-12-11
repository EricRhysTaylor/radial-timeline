/**
 * Book details: the public label and the Description show with the book on
 * Community (Eric, 2026-12-11), so saving a change to either sends the book
 * list. Saving anything else sends nothing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ schedule: vi.fn(() => Promise.resolve()) }));
vi.mock('../../communityShare/communityShareClient', () => ({ scheduleCommunityProjectSync: state.schedule }));

import type { BookProfile } from '../../types/settings';
import { saveBookDetails, type BookDetails } from './BookDetailsModal';

function harness(book: Partial<BookProfile>) {
    const profile = { id: 'book-1', title: 'Working Title', ...book } as BookProfile;
    const plugin = { settings: { books: [profile] }, persistBookSettings: vi.fn(() => Promise.resolve()) };
    return { plugin, profile };
}

const details = (overrides: Partial<BookDetails> = {}): BookDetails => ({
    narrationMode: 'off',
    genre: undefined,
    projectStage: undefined,
    publicLabel: 'Dune Sea',
    publicDescription: 'A pilot crosses the sea.',
    ...overrides,
});

describe('saveBookDetails', () => {
    beforeEach(() => state.schedule.mockClear());

    it('a new Description is saved and sends the book list', async () => {
        const { plugin, profile } = harness({ publicLabel: 'Dune Sea' });
        await saveBookDetails(plugin as never, profile, details({ publicDescription: '  A pilot crosses the sea. ' }));
        expect(profile.publicDescription).toBe('A pilot crosses the sea.');
        expect(plugin.persistBookSettings).toHaveBeenCalledTimes(1);
        expect(state.schedule).toHaveBeenCalledTimes(1);
    });

    it('a cleared Description sends the book list, so Community clears it too', async () => {
        const { plugin, profile } = harness({ publicLabel: 'Dune Sea', publicDescription: 'Old words.' });
        await saveBookDetails(plugin as never, profile, details({ publicDescription: '   ' }));
        expect(profile.publicDescription).toBeUndefined();
        expect(state.schedule).toHaveBeenCalledTimes(1);
    });

    it('a new public label sends the book list', async () => {
        const { plugin, profile } = harness({ publicLabel: 'Old Label', publicDescription: 'A pilot crosses the sea.' });
        await saveBookDetails(plugin as never, profile, details());
        expect(state.schedule).toHaveBeenCalledTimes(1);
    });

    it('a change to the genre or stage alone sends nothing', async () => {
        const { plugin, profile } = harness({ publicLabel: 'Dune Sea', publicDescription: 'A pilot crosses the sea.' });
        await saveBookDetails(plugin as never, profile, details({ genre: 'Sci-fi', projectStage: 'Querying' }));
        expect(profile.genre).toBe('Sci-fi');
        expect(plugin.persistBookSettings).toHaveBeenCalledTimes(1);
        expect(state.schedule).not.toHaveBeenCalled();
    });
});
