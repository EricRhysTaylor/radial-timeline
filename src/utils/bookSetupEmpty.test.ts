/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * A vault with no book left: every way it can become empty, then every order of typing acts, adding the next book,
 * syncing with Obsidian open or closed, restarting and updating (tests/helpers/bookSetupVault.ts). An act count typed
 * while there is no book always wins.
 */
import { describe, expect, it } from 'vitest';
import { Vault, wrongOrders } from '../../tests/helpers/bookSetupVault';

/** Book a gets acts of its own, and both computers have them. */
const OWN = ['new acts', 'sync to old'];
/** The books at first, and how they go. */
const EMPTIED: Array<[string, string[], string[]]> = [
    ['this version removes the last book', ['a'], [...OWN, 'new removes', 'sync to old']],
    ['an older version removes it', ['a'], [...OWN, 'old removes', 'sync to new']],
    ['an older version removes it while Obsidian is closed here', ['a'], [...OWN, 'old removes', 'sync to closed new']],
    ['an older version changes its acts, then removes it', ['a'], [...OWN, 'old acts', 'old removes', 'sync to new']],
    ['both remove it', ['a'], [...OWN, 'new removes', 'old removes', 'both sync at once']],
    ['it goes while its acts change on the other computer', ['a'], [...OWN, 'old removes', 'new acts', 'both sync at once']],
    ['one book after the other, the last by an older version', ['b', 'a'], [...OWN, 'new removes', 'sync to old', 'old removes', 'sync to closed new']],
    ['an older version removes several', ['b', 'a'], [...OWN, 'old removes', 'old removes', 'sync to new']],
    ['each computer removes another one', ['a', 'b'], [...OWN, 'new removes', 'old removes', 'both sync at once']],
    ['only one computer knows yet', ['a'], [...OWN, 'new removes']],
    ['only the older one knows yet', ['a'], [...OWN, 'old removes']],
];
const STEPS = [
    'new acts', 'old acts', 'new adds', 'old adds', 'new imports', 'new readds', 'new removes', 'old removes',
    'sync to old', 'sync to new', 'both sync at once', 'sync to closed new', 'sync to closed old', 'new restarts', 'old updates',
];

describe('a vault with no book left', () => {
    it.each(EMPTIED.flatMap(([name, books, order]): Array<[string, string[], string[]]> => [
        [name, books, order],
        [`${name}, both updated`, books, ['old updates', ...order]],
    ]))('%s: the next book starts as the author left it', (name, books, first) => {
        // Three steps deep for the common ways, two for the rest. All were run four deep when this was written.
        const wrong = wrongOrders(STEPS, EMPTIED.findIndex(entry => name.startsWith(entry[0])) < 3 ? 3 : 2, books, first);
        expect(wrong.length, wrong.slice(0, 12).join('\n')).toBe(0);
    }, 120_000);
});

/** The acts of every listed book on both computers, once each has all that the other sent and both are updated. */
const actsAfter = (books: string[], order: string[]): Array<string | number> => {
    const vault = new Vault(false, books);
    for (const step of order) vault.step(step);
    vault.settle();
    vault.step('old updates');
    vault.settle();
    return [vault.new, vault.old].flatMap(on => on.settings.books!.map(({ id }) => on.valueOf(id, 'acts')));
};
/** The number typed is the step's place in the vault's list of choices, so read it from the vault. */
const typed = (books: string[], order: string[]): string | number => {
    const vault = new Vault(false, books);
    for (const step of order) vault.step(step);
    return vault.choices.filter(({ what }) => what === 'acts').pop()!.value;
};
const BOTH_KNOW = ['sync to old', 'sync to new', 'sync to old'];

describe('an act count typed while there is no book', () => {
    const ROUTES = [[], ['new restarts'], ['sync to old'], ['sync to new'], ['both sync at once'], ['sync to closed new'], ['sync to closed old'], ['old updates']];
    const cases = EMPTIED.flatMap(([name, books, first]) => ['new', 'old'].flatMap(typist => ['new', 'old'].flatMap(adder =>
        [[], ['old updates']].map((updated): [string, string[], string[], string, string] =>
            [`${name}${updated.length ? ', both updated' : ''}; typed on the ${typist} one, added on the ${adder}`, books, [...updated, ...first, ...BOTH_KNOW], typist, adder]))));
    it.each(cases)('%s: always wins', (_name, books, first, typist, adder) => {
        for (const route of ROUTES) {
            const order = [...first, `${typist} acts`, ...route];
            const value = typed(books, order);
            expect(actsAfter(books, [...order, `${adder} adds`]), [...order, `${adder} adds`].join(', ')).toEqual([value, value]);
        }
    });
});

describe('the acts of the next book, by how the vault became empty', () => {
    // `new acts` first gives book a 4 acts. Each step after it that types acts gives a higher number.
    it.each<[string, string[], string[], number]>([
        ['this version removes the last book', ['a'], [...OWN, 'new removes'], 4],
        ['an older version removes it, with Obsidian open here', ['a'], [...OWN, 'old removes', 'sync to new'], 4],
        ['an older version removes it, with Obsidian closed here', ['a'], [...OWN, 'old removes', 'sync to closed new'], 4],
        ['an older version changes the acts, then removes it', ['a'], [...OWN, 'old acts', 'old removes', 'sync to new'], 5],
        ['the same with Obsidian closed here', ['a'], [...OWN, 'old acts', 'old removes', 'sync to closed new'], 5],
        ['an older version removes both books', ['b', 'a'], [...OWN, 'old removes', 'old removes', 'sync to new'], 4],
        ['both computers remove it', ['a'], [...OWN, 'new removes', 'old removes', 'both sync at once'], 4],
        ['it is removed while its acts change on the other computer', ['a'], [...OWN, 'old removes', 'new acts', 'both sync at once'], 6],
        ['book a went first, then an older version removes the other, open here', ['b', 'a'], [...OWN, 'new removes', 'sync to old', 'old removes', 'sync to new'], 3],
        ['book a went first, then an older version removes the other, closed here', ['b', 'a'], [...OWN, 'new removes', 'sync to old', 'old removes', 'sync to closed new'], 3],
        ['the same, with 4 shared acts and 5 for book a, open here', ['b', 'a'], ['old acts', 'sync to new', 'new acts', 'sync to old', 'new removes', 'sync to old', 'old removes', 'sync to new'], 4],
        ['the same, with 4 shared acts and 5 for book a, closed here', ['b', 'a'], ['old acts', 'sync to new', 'new acts', 'sync to old', 'new removes', 'sync to old', 'old removes', 'sync to closed new'], 4],
        ['each computer removes another book, after an older version changed the shared acts: book a’s own', ['a', 'b'], [...OWN, 'old removes', 'old acts', 'new removes', 'sync to new'], 4],
        ['no book has acts of its own', ['a'], ['new removes'], 3],
    ])('%s', (_name, books, order, acts) => {
        for (const adder of ['new', 'old']) for (const restart of [[], ['new restarts']]) {
            expect(actsAfter(books, [...order, ...BOTH_KNOW, ...restart, `${adder} adds`]), `added on the ${adder} one`).toEqual([acts, acts]);
        }
        // Added in the older version before this one saw that the vault was empty.
        if (order.includes('old removes') && order[order.length - 1] === 'sync to closed new') expect(actsAfter(books, [...order.slice(0, -1), 'old adds'])).toEqual([acts, acts]);
    });
});

describe('the last number typed, where the two computers met later', () => {
    it.each<[string, string[], string[]]>([
        ['typed here after an older version changed the shared acts', ['a'], [...OWN, 'new removes', 'old acts', 'both sync at once', 'new acts', 'sync to new']],
        ['typed in the older version just before it updated', ['a'], ['old removes', 'both sync at once', 'old acts', 'old updates', 'sync to old']],
        ['the same, and the other computer’s file doesn’t arrive first', ['a'], ['old removes', 'sync to new', 'old acts', 'old updates', 'sync to new']],
        ['typed right after the update, in a vault with nothing recorded yet', ['a'], ['new removes', 'old removes', 'old updates', 'old acts', 'sync to old']],
        ['the same, and the other computer’s file arrives first', ['a'], ['new removes', 'old removes', 'old updates', 'old acts', 'sync to new']],
    ])('%s', (_name, books, order) => {
        const acts = typed(books, order);
        for (const adder of ['new', 'old']) expect(new Set(actsAfter(books, [...order, ...BOTH_KNOW, `${adder} adds`])), `added on the ${adder} one`).toEqual(new Set([acts]));
    });
    it('acts typed in the older version, which then updates and adds the book before anything arrives', () => {
        const order = [...OWN, 'old removes', 'old acts', 'old updates', 'old adds'];
        const acts = typed(['a'], order);
        for (const first of ['sync to old', 'sync to new']) expect(actsAfter(['a'], [...order, first]), first).toContain(acts);
    });
    it('acts typed for the book an older version added, before that computer’s file arrives again', () => {
        const order = [...OWN, 'new removes', 'old adds', 'both sync at once', 'new acts', 'sync to new'];
        const acts = typed(['a'], order);
        expect(actsAfter(['a'], order)).toEqual([acts, acts]);
    });
});
