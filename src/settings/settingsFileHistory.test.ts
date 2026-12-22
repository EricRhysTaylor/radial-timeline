import { describe, expect, it } from 'vitest';
import { SettingsFileHistory, joinSavedBy, savedByOf } from './settingsFileHistory';

const file = (value: string, savedBy?: Record<string, number>) => ({ value, ...(savedBy ? { savedBy } : {}) });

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
        expect(history.baseOf(file('second', { there: 1 }))).toEqual(file('first'));
        expect(history.baseOf(file('x', { here: 1, there: 1 }))).toEqual(file('second', { here: 1 }));
        expect(history.baseOf(file('first', { here: 2, there: 1 }))).toEqual(file('third', { here: 2 }));
    });

    it('is a file from the other computer once that was loaded', () => {
        const history = twoSaves();
        history.holds(JSON.stringify(file('theirs', { here: 1, there: 1 })));
        history.holds(JSON.stringify(file('both', { here: 3, there: 1 })));
        expect(history.baseOf(file('x', { here: 1, there: 2 }))).toEqual(file('theirs', { here: 1, there: 1 }));
    });

    it('is not known when it is older than this launch', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('now', { here: 5 })));
        expect(history.baseOf(file('x', { here: 4, there: 1 }))).toBeNull();
        expect(history.baseOf(file('x'))).toBeNull();
    });

    it('is found among hundreds of quick saves, and never guessed once it is forgotten', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('launch')));
        // A field that saves at every key.
        for (let i = 1; i <= 600; i++) history.holds(JSON.stringify(file(`${i}`, { here: i })));
        for (const i of [150, 599]) expect(history.baseOf(file('x', { here: i, there: 1 }))).toEqual(file(`${i}`, { here: i }));
        for (const i of [0, 5]) expect(history.baseOf(file('x', { here: i, there: 1 }))).toBeNull();
    });

    it('is not pushed out by the saves of a running writing session', () => {
        const history = new SettingsFileHistory();
        const saved = (here: number, active: Record<string, unknown>) => ({ writingSessions: { records: [], active }, savedBy: { here } });
        history.holds(JSON.stringify(file('launch')));
        for (let i = 1; i <= 2_000; i++) history.holds(JSON.stringify(saved(i, { id: 's', typedWords: i })));
        expect(history.baseOf({ savedBy: { there: 1 } })).toEqual(file('launch'));
        expect(history.baseOf({ savedBy: { here: 900 } })).toEqual(saved(1, { id: 's', typedWords: 1 }));
        // A pause is a file of its own.
        history.holds(JSON.stringify(saved(2_001, { id: 's', typedWords: 9, pausedAt: 'noon' })));
        expect(history.baseOf({ savedBy: { here: 2_001 } })).toEqual(saved(2_001, { id: 's', typedWords: 9, pausedAt: 'noon' }));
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

    it('reads only numbers, and joins two files’ saves', () => {
        expect(savedByOf({ savedBy: { a: 1, b: 'x', c: null } })).toEqual({ a: 1 });
        expect([savedByOf({}), savedByOf({ savedBy: [1] }), savedByOf({ savedBy: 'x' })]).toEqual([{}, {}, {}]);
        expect(joinSavedBy({ a: 2, b: 1 }, { a: 1, c: 4 })).toEqual({ a: 2, b: 1, c: 4 });
    });
});
