/**
 * Book setup holds Narration and Home time zone only. Nothing it saves shows
 * on Community, so saving sends no book list (the public name and Description
 * are saved from Settings → Publish).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ schedule: vi.fn(() => Promise.resolve()) }));
vi.mock('../../communityShare/communityShareClient', () => ({ scheduleCommunityProjectSync: state.schedule }));

import type { BookProfile } from '../../types/settings';
import { saveBookSetup } from './BookSetupModal';

function harness(book: Partial<BookProfile>) {
    const profile = { id: 'book-1', title: 'Working Title', ...book } as BookProfile;
    const plugin = { settings: { books: [profile] }, persistBookSettings: vi.fn(() => Promise.resolve()) };
    return { plugin, profile };
}

describe('saveBookSetup', () => {
    beforeEach(() => state.schedule.mockClear());

    it('saves the narration and home time zone, and sends nothing to Community', async () => {
        const { plugin, profile } = harness({ publicDescription: 'A pilot crosses the sea.' });
        await saveBookSetup(plugin as never, profile, { narrationMode: 'first', homeTimeZone: ' America/Chicago ' });
        expect(profile.narrationMode).toBe('first');
        expect(profile.homeTimeZone).toBe('America/Chicago');
        expect(profile.publicDescription).toBe('A pilot crosses the sea.');
        expect(plugin.persistBookSettings).toHaveBeenCalledTimes(1);
        expect(state.schedule).not.toHaveBeenCalled();
    });

    it('Not set clears the narration', async () => {
        const { plugin, profile } = harness({ narrationMode: 'third' });
        await saveBookSetup(plugin as never, profile, { narrationMode: 'off' });
        expect(profile.narrationMode).toBeUndefined();
        expect(profile.homeTimeZone).toBeUndefined();
    });
});
