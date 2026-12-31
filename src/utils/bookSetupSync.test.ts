/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Each book's own acts and ring colors on two computers, one of them still on 9.6.0 or older, in every order
 * (tests/helpers/bookSetupVault.ts). A vault with no book left: bookSetupEmpty.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { Vault, wrongOrders } from '../../tests/helpers/bookSetupVault';
import { changeBookSetup } from './bookSetup';

const SYNCS = ['sync to old', 'sync to new', 'both sync at once', 'old updates', 'new restarts'];
/** Every way the plugin changes the list of books (the list is in the pull request that added each book's own acts). */
const BOOKS = ['adds', 'drafts', 'imports', 'removes', 'readds'].flatMap(what => [`new ${what}`, `old ${what}`]);

const ONE = ['a'], SEVERAL = ['a', 'b'];
/** Where an order starts: just updated, or with acts of its own for book a that both computers have. */
const FRESH: string[] = [], OWN_ACTS = ['new acts', 'sync to old'], BOTH_UPDATED = ['old updates', ...OWN_ACTS];

describe('two computers, one on an older version: every order', () => {
    it.each<[string, string[], string[], string[], number]>([
        ['acts', SEVERAL, FRESH, ['new acts', 'old acts'], 4],
        ['ring colors', SEVERAL, FRESH, ['new 0', 'old 0', 'old 1'], 4],
        ...[ONE, SEVERAL].flatMap(books => [FRESH, OWN_ACTS, BOTH_UPDATED].map((first): [string, string[], string[], string[], number] =>
            [`books added and removed, ${books.length} at first${first.length ? `, after ${first.join(', ')}` : ''}`, books, first, ['new acts', 'old acts', ...BOOKS], 3])),
    ])('%s: loses nothing that 9.6.0 keeps', (_name, books, first, changes, steps) => {
        const wrong = wrongOrders([...changes, ...SYNCS], steps, books, first);
        expect(wrong.length, wrong.slice(0, 12).join('\n')).toBe(0);
    }, 120_000);

    it('sees a choice that is lost', () => {
        const vault = new Vault();
        vault.step('new acts');
        changeBookSetup(vault.new.settings, 'a', { actCount: 99 });
        vault.new.save();
        expect(vault.problems()).toEqual([{ what: 'a acts', how: 'a acts: 99, not 4' }]);
    });
});
