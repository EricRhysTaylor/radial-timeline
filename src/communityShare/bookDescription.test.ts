import { describe, expect, it } from 'vitest';
import { finishDescriptionChange, pendingDescriptionChange, requestDescriptionChange } from './bookDescription';

function computer() {
    const storage = new Map<string, unknown>();
    const connection = { profileId: 'writer' };
    const plugin = {
        settings: { communityShare: { connection } },
        app: {
            loadLocalStorage: (key: string) => storage.get(key),
            saveLocalStorage: (key: string, value: unknown) => storage.set(key, value)
        }
    };
    return { plugin: plugin as never, connection };
}

describe('description edits', () => {
    it('scopes edits to the author, device and book, even with identical text', () => {
        const first = computer();
        const book = { id: 'one', publicDescription: 'The crossing' };
        requestDescriptionChange(first.plugin, book);
        expect(pendingDescriptionChange(computer().plugin, book)).toBeUndefined();
        expect(pendingDescriptionChange(first.plugin, { ...book, id: 'two' })).toBeUndefined();
        first.connection.profileId = 'other';
        expect(pendingDescriptionChange(first.plugin, book)).toBeUndefined();
        first.connection.profileId = 'writer';
        expect(pendingDescriptionChange(first.plugin, book)).toBeTruthy();
    });

    it('drops obsolete intent and never replays it after a settings restore', () => {
        const { plugin } = computer();
        const clear = { id: 'book' };
        requestDescriptionChange(plugin, clear);
        expect(pendingDescriptionChange(plugin, clear)).toBeTruthy();
        expect(pendingDescriptionChange(plugin, { ...clear, publicDescription: 'Newer' })).toBeUndefined();
        expect(pendingDescriptionChange(plugin, clear)).toBeUndefined();
    });

    it('a delayed receipt cannot consume a newer edit, even for the same value', () => {
        const { plugin } = computer();
        const book = { id: 'one', publicDescription: 'Once more' };
        requestDescriptionChange(plugin, book);
        const receipt = pendingDescriptionChange(plugin, book);
        requestDescriptionChange(plugin, book);
        finishDescriptionChange(plugin, book.id, receipt);
        expect(pendingDescriptionChange(plugin, book)).toBeTruthy();
    });
});
