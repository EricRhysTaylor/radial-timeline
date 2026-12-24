import { describe, expect, it } from 'vitest';
import { mergeSettings } from './settingsMerge';
import { SettingsFileHistory } from './settingsFileHistory';

const file = (value: string, savedBy?: Record<string, number>) => ({ value, ...(savedBy ? { savedBy } : {}) });

/** The file both sides grew from. */
function baseOf(history: SettingsFileHistory, arriving: Record<string, unknown>) {
    const base = history.baseOf(arriving);
    expect(base?.there).toEqual(base?.here);
    expect(base?.thereToo).toEqual(base?.here);
    return base && base.here;
}

describe('which data.json an arriving file grew from', () => {
    /** Loaded a file from before `savedBy`, then saved twice here. */
    function twoSaves() {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('first')));
        history.holds(JSON.stringify(file('second', { here: 1 })));
        history.holds(JSON.stringify(file('third', { here: 2 })));
        return history;
    }

    it('is the newest file whose saves it includes, whatever its values are', () => {
        const history = twoSaves();
        // It chose the same value as the second save, but never saw that save.
        expect(baseOf(history, file('second', { there: 1 }))).toEqual(file('first'));
        expect(baseOf(history, file('x', { here: 1, there: 1 }))).toEqual(file('second', { here: 1 }));
        expect(baseOf(history, file('first', { here: 2, there: 1 }))).toEqual(file('third', { here: 2 }));
    });

    it('is a file from the other computer once that was loaded', () => {
        const history = twoSaves();
        history.holds(JSON.stringify(file('theirs', { here: 1, there: 1 })));
        history.holds(JSON.stringify(file('both', { here: 3, there: 1 })));
        expect(baseOf(history, file('x', { here: 1, there: 2 }))).toEqual(file('theirs', { here: 1, there: 1 }));
    });

    it('is not known when it is older than this launch', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('now', { here: 5 })));
        expect(baseOf(history, file('x', { here: 4, there: 1 }))).toBeNull();
        expect(baseOf(history, file('x'))).toBeNull();
    });

    it('is found among hundreds of quick saves, and never guessed once it is forgotten', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('launch')));
        // A field that saves at every key.
        for (let i = 1; i <= 600; i++) history.holds(JSON.stringify(file(`${i}`, { here: i })));
        for (const i of [150, 599]) expect(baseOf(history, file('x', { here: i, there: 1 }))).toEqual(file(`${i}`, { here: i }));
        for (const i of [0, 5]) expect(baseOf(history, file('x', { here: i, there: 1 }))).toBeNull();
    });

    it('is not pushed out by the saves of a running writing session', () => {
        const history = new SettingsFileHistory();
        const saved = (here: number, active: Record<string, unknown>) => ({ writingSessions: { records: [], active }, savedBy: { here } });
        history.holds(JSON.stringify(file('launch')));
        for (let i = 1; i <= 2_000; i++) history.holds(JSON.stringify(saved(i, { id: 's', typedWords: i })));
        expect(baseOf(history, { savedBy: { there: 1 } })).toEqual(file('launch'));
        // Of the running session, only which one it is.
        expect(baseOf(history, { savedBy: { here: 900 } })).toEqual(saved(1, { id: 's' }));
    });

    it('knows when the author last wrote in the running session, unless two saves crossed', () => {
        const history = new SettingsFileHistory();
        const wrote = (minute: number) => ({ id: 's', lastActivityAt: `2026-12-21T09:0${minute}:00.000Z` });
        const saved = (minute: number, savedBy: Record<string, number>) => ({ writingSessions: { records: [], active: wrote(minute) }, savedBy });
        for (let i = 1; i <= 4; i++) history.holds(JSON.stringify(saved(i, { here: i })));
        const session = (savedBy: Record<string, number>) => (history.baseOf({ savedBy })?.there.writingSessions as { active: unknown }).active; // SAFE: the files above hold one
        expect(session({ here: 3, there: 1 })).toEqual(wrote(3));
        history.holds(JSON.stringify(saved(5, { here: 2, there: 1 })), false);
        expect(session({ here: 2, there: 2 })).toEqual(wrote(5));
        expect(session({ here: 4, there: 2 })).toEqual({ id: 's' });
    });

    it('is both files, merged, when two saves crossed', () => {
        const crossed = () => {
            const history = new SettingsFileHistory();
            const f = (title: string, other: number, savedBy: Record<string, number>) => ({ title, other, savedBy });
            history.holds(JSON.stringify(f('', 0, { here: 1 })));
            for (const [i, title] of ['N', 'No'].entries()) history.holds(JSON.stringify(f(title, 0, { here: i + 2 })));
            // The other computer changed something else, before it saw "No".
            history.holds(JSON.stringify(f('', 1, { here: 1, there: 1 })), false);
            history.holds(JSON.stringify(f('Novel', 1, { here: 4, there: 1 })));
            return history;
        };
        // It saw "No" then, and saved again.
        expect(baseOf(crossed(), { savedBy: { here: 3, there: 2 } })).toEqual({ title: 'No', other: 1, savedBy: { here: 3, there: 1 } });
    });

    it('is what each computer took when two crossed saves both changed a setting', () => {
        for (const [here, there] of [['a', 'b'], ['b', 'a']]) {
            const history = new SettingsFileHistory();
            history.holds(JSON.stringify({ title: 'Draft', look: 1, savedBy: { [here]: 1 } }));
            history.holds(JSON.stringify({ title: 'Alpha', look: 2, savedBy: { [here]: 2 } }));
            history.holds(JSON.stringify({ title: 'Beta', look: 1, savedBy: { [here]: 1, [there]: 1 } }), false);
            history.holds(JSON.stringify({ title: 'Beta', look: 2, savedBy: { [here]: 3, [there]: 1 } }));
            // The other computer took "Alpha", as this one took "Beta".
            const savedBy = { [here]: 2, [there]: 2 };
            const alpha = { title: 'Alpha', look: 2, savedBy: { [here]: 2, [there]: 1 } };
            expect(history.baseOf({ savedBy })).toEqual({ here: { ...alpha, title: 'Beta' }, there: alpha, thereToo: alpha });
            // Changed on both since, then only here.
            for (const title of [{ title: 'Beta' }, {}]) {
                const arriving = { ...title, look: 3, savedBy };
                expect(mergeSettings(history.baseOf(arriving), { title: 'Gamma', look: 2 }, arriving)).toEqual(arriving);
            }
            expect(mergeSettings(history.baseOf({ savedBy }), { title: 'Gamma', look: 2 }, { title: 'Alpha', look: 3, savedBy })).toEqual({ title: 'Gamma', look: 3, savedBy });
            // Changed on neither since.
            expect(mergeSettings(history.baseOf({ savedBy }), { title: 'Beta', look: 3 }, { title: 'Alpha', look: 2, savedBy })).toEqual({ title: 'Alpha', look: 3, savedBy });
        }
    });

    it('is both titles the other computer may have had, where this one changed its own and changed it back', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('Draft', { here: 1, there: 1 })));
        history.holds(JSON.stringify(file('Alpha', { here: 2, there: 1 })));
        history.holds(JSON.stringify(file('Draft', { here: 3, there: 1 })));
        history.holds(JSON.stringify(file('Beta', { here: 1, there: 2 })), false);
        const base = history.baseOf(file('x', { here: 3, there: 3 }));
        // It read only "Draft", which it knew, or "Alpha" first.
        expect(base?.there).toEqual(file('Beta', { here: 3, there: 2 }));
        expect(base?.thereToo).toEqual(file('Draft', { here: 3, there: 2 }));
    });

    it('is what this computer held after it took files in, where that is known', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('Draft', { here: 1, there: 1 })));
        history.holds(JSON.stringify(file('Novel', { here: 2, there: 1 })));
        // The other one renamed it, and then took that back: only the first name reached this computer before the last.
        history.holds(JSON.stringify(file('Revised', { here: 1, there: 2 })));
        history.took(JSON.stringify(file('Revised', { here: 2, there: 2 })));
        history.holds(JSON.stringify(file('Draft', { here: 1, there: 3 })));
        history.took(JSON.stringify(file('Draft', { here: 2, there: 3 })));
        const base = history.baseOf(file('x', { here: 2, there: 4 }));
        expect(base?.here).toEqual(file('Draft', { here: 2, there: 3 }));
        // The other one never had "Revised" from this computer, so it took "Novel".
        expect(base?.there).toEqual(file('Novel', { here: 2, there: 3 }));
    });

    it('is worked out at once after hundreds of crossed saves', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('0', { a: 1, b: 1 })));
        for (let i = 2; i < 240; i++) {
            history.holds(JSON.stringify(file(`a${i}`, { a: i, b: i - 1 })));
            history.holds(JSON.stringify(file(`b${i}`, { a: i - 1, b: i })), false);
        }
        expect(history.baseOf(file('x', { a: 239, b: 240 }))).toMatchObject({ here: { value: 'b239' }, there: { value: 'a239' } });
    });

    it('leaves the arriving order of a list that two crossed saves both changed', () => {
        const list = (order: string, more = {}) => ({ nested: { books: [...order].map(id => ({ id })) }, ...more });
        for (const [here, there] of [['a', 'b'], ['b', 'a']]) {
            const history = new SettingsFileHistory();
            history.holds(JSON.stringify(list('ABC', { savedBy: { [here]: 1 } })));
            history.holds(JSON.stringify(list('BAC', { savedBy: { [here]: 2 } })));
            history.holds(JSON.stringify(list('ACB', { savedBy: { [here]: 1, [there]: 1 } })));
            // Each took the other's order. Then the other computer changed something else.
            for (const order of ['BAC', 'ACB', 'CBA']) {
                const arriving = list(order, { look: 1, savedBy: { [here]: 2, [there]: 2 } });
                expect(mergeSettings(history.baseOf(arriving), list('ACB'), arriving)).toEqual(arriving);
            }
            // A book added here since stays, and one removed there goes.
            const fewer = list('BC', { savedBy: { [here]: 2, [there]: 2 } });
            expect(mergeSettings(history.baseOf(fewer), list('ACBD'), fewer)).toEqual(list('BDC', { savedBy: { [here]: 2, [there]: 2 } }));
        }
    });

    it('leaves the arriving order of items that two crossed saves each added', () => {
        const list = (order: string, more = {}) => ({ books: [...order].map(id => ({ id })), ...more });
        for (const [here, there] of [['a', 'b'], ['b', 'a']]) {
            const history = new SettingsFileHistory();
            history.holds(JSON.stringify(list('A', { savedBy: { [here]: 1, [there]: 1 } })));
            history.holds(JSON.stringify(list('AX', { savedBy: { [here]: 2, [there]: 1 } })));
            history.holds(JSON.stringify(list('AY', { savedBy: { [here]: 1, [there]: 2 } })), false);
            history.holds(JSON.stringify(list('AYX', { savedBy: { [here]: 3, [there]: 2 } })));
            const arriving = list('AXY', { savedBy: { [here]: 2, [there]: 3 } });
            expect(mergeSettings(history.baseOf(arriving), list('AYX'), arriving)).toEqual(arriving);
        }
    });

    it('is each computer’s own when both saved the same settings', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('Draft')));
        history.holds(JSON.stringify(file('Novel', { here: 1 })));
        history.holds(JSON.stringify(file('Novel', { there: 1 })));
        history.holds(JSON.stringify(file('Revised', { here: 2, there: 1 })));
        expect(baseOf(history, file('Novel', { there: 2 }))).toEqual(file('Novel', { there: 1 }));
    });

    it('is the file that took a change back, though it is like the one before it', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('', { here: 1 })));
        history.holds(JSON.stringify(file('Novel', { here: 2 })));
        // Before this one saw "Novel", the other saved; then the title was cleared here.
        history.holds(JSON.stringify(file('', { here: 1, there: 1 })), false);
        history.holds(JSON.stringify(file('', { here: 3, there: 1 })));
        expect(baseOf(history, file('', { here: 3, there: 2 }))).toEqual(file('', { here: 3, there: 1 }));
    });

    it('is not known when one of the two files it grew from is forgotten', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('launch')));
        for (let i = 1; i <= 600; i++) history.holds(JSON.stringify(file(`${i}`, { here: i })));
        history.holds(JSON.stringify(file('theirs', { there: 1 })), false);
        expect(baseOf(history, file('x', { here: 5, there: 1 }))).toBeNull();
        expect(baseOf(history, file('x', { there: 1 }))).toEqual(file('theirs', { there: 1 }));
    });

    it('tells a file that was used here before, exactly, from one like it', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('first', { here: 1 })));
        history.holds(JSON.stringify(file('second', { here: 1, there: 1 })), false);
        history.holds(JSON.stringify(file('third', { here: 2, there: 1 })));
        expect(history.held(JSON.stringify(file('first', { here: 1 })))).toBe(true);
        expect(history.held(JSON.stringify(file('first', { here: 1, there: 1 })))).toBe(false);
        // That one lacked a change of this computer's.
        expect(history.held(JSON.stringify(file('second', { here: 1, there: 1 })))).toBe(false);
    });
});
