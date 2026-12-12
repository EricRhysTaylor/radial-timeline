/*
 * A book declares its Home time zone when it is added (Eric, 2026-12-11: "why
 * not just have them declare it at the beginning"). A book added from a
 * folder starts on this computer's zone, which the author changes on its card.
 * Fails on the code from before, which added books with no home.
 */
import { describe, expect, it } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { addBookToManager } from './addBook';

function pluginStub(): RadialTimelinePlugin {
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, books: [] },
        persistBookSettings: async () => undefined,
        setActiveBookId: async (id: string) => { plugin.settings.activeBookId = id; },
    };
    return plugin as unknown as RadialTimelinePlugin; // SAFE: addBookToManager uses only these members
}

describe('adding a book', () => {
    it('starts the book on this computer\'s time zone', async () => {
        const computerZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const book = await addBookToManager(pluginStub(), { title: 'Winter Letters', sourceFolder: 'Winter Letters' });
        expect(book.homeTimeZone).toBeTruthy();
        expect(new Intl.DateTimeFormat('en-US', { timeZone: book.homeTimeZone }).resolvedOptions().timeZone).toBe(computerZone);
    });

    it('leaves a book made from Community with no home, so its times sync as they went up', async () => {
        const book = await addBookToManager(pluginStub(), { id: 'from-community', title: 'Winter Letters', sourceFolder: 'Winter Letters' });
        expect(book.homeTimeZone).toBeUndefined();
    });
});
