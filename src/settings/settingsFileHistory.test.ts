import { describe, expect, it } from 'vitest';
import { SettingsFileHistory, joinSavedBy, savedByOf } from './settingsFileHistory';

const file = (value: string, savedBy?: Record<string, number>) => ({ value, ...(savedBy ? { savedBy } : {}) });

describe('which data.json an arriving file grew from', () => {
    /** Loaded a file from before `savedBy`, then saved twice here. */
    function twoSaves() {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('first')), 0);
        history.holds(JSON.stringify(file('second', { here: 1 })), 1);
        history.holds(JSON.stringify(file('third', { here: 2 })), 2);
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
        history.holds(JSON.stringify(file('theirs', { here: 1, there: 1 })), 3);
        history.holds(JSON.stringify(file('both', { here: 3, there: 1 })), 4);
        expect(history.baseOf(file('x', { here: 1, there: 2 }))).toEqual(file('theirs', { here: 1, there: 1 }));
    });

    it('is not known when it is older than this launch', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('now', { here: 5 })), 0);
        expect(history.baseOf(file('x', { here: 4, there: 1 }))).toBeNull();
        expect(history.baseOf(file('x'))).toBeNull();
    });

    it('keeps the oldest file and those that lasted when it forgets some', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('launch')), 0);
        history.holds(JSON.stringify(file('lasted', { here: 1 })), 1_000);
        // Saves at every key, a minute later.
        for (let i = 2; i <= 60; i++) history.holds(JSON.stringify(file(`${i}`, { here: i })), 61_000 + i);
        expect(history.baseOf(file('x', { there: 1 }))).toEqual(file('launch'));
        expect(history.baseOf(file('x', { here: 1, there: 1 }))).toEqual(file('lasted', { here: 1 }));
        expect(history.baseOf(file('x', { here: 60, there: 1 }))).toEqual(file('60', { here: 60 }));
    });

    it('keeps the latest files when saves are about equally far apart', () => {
        const history = new SettingsFileHistory();
        history.holds(JSON.stringify(file('launch')), 0);
        // The running writing session saves about every 30 seconds; the latest ones a little sooner.
        for (let i = 1; i <= 60; i++) history.holds(JSON.stringify(file(`${i}`, { here: i })), i * (30_000 - i));
        for (const i of [45, 58, 59]) expect(history.baseOf(file('x', { here: i, there: 1 }))).toEqual(file(`${i}`, { here: i }));
        // Too old to know: an earlier one.
        expect(history.baseOf(file('x', { here: 5, there: 1 }))).toEqual(file('launch'));
    });

    it('reads only numbers, and joins two files’ saves', () => {
        expect(savedByOf({ savedBy: { a: 1, b: 'x', c: null } })).toEqual({ a: 1 });
        expect([savedByOf({}), savedByOf({ savedBy: [1] }), savedByOf({ savedBy: 'x' })]).toEqual([{}, {}, {}]);
        expect(joinSavedBy({ a: 2, b: 1 }, { a: 1, c: 4 })).toEqual({ a: 2, b: 1, c: 4 });
    });
});
