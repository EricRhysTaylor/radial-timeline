import { describe, expect, it } from 'vitest';
import { SettingsFileHistory } from './settingsFileHistory';

const AT = 1_000_000;
const file = (data: Record<string, unknown>) => JSON.stringify(data);

describe('which data.json an arriving file grew from', () => {
    const [first, second, third] = [{ a: 1, b: 1, c: 1 }, { a: 2, b: 1, c: 1 }, { a: 2, b: 2, c: 1 }];
    function twoSaves(apart: number) {
        const history = new SettingsFileHistory();
        history.wrote(file(first), file(second), AT);
        history.wrote(file(second), file(third), AT + apart);
        return history;
    }

    it('is the one from before the saves the other computer had not seen', () => {
        const history = twoSaves(1_000);
        expect(history.baseOf({ ...first, c: 9 }, AT + 1_500, file(third))).toEqual(first);
        // A clock that is behind: it saw the last save, whatever its date says.
        expect(history.baseOf({ ...third, c: 9 }, AT - 60_000, file(third))).toEqual(third);
        expect(history.baseOf({ ...second, c: 9 }, AT + 1_500, file(third))).toEqual(second);
        expect(history.baseOf({ ...third, c: 9 }, AT + 1_500, file(third))).toEqual(third);
    });
    it('is a later one when the date shows the save had time to arrive there', () => {
        const history = twoSaves(60_000);
        expect(history.baseOf(first, AT + 30_000, file(third))).toEqual(second);
        expect(history.baseOf(first, AT + 90_000, file(third))).toEqual(third);
    });
    it('is the last loaded file once another one was loaded', () => {
        const history = twoSaves(1_000);
        history.clear();
        expect(history.baseOf(first, AT, file(third))).toEqual(third);
        expect(history.baseOf(first, AT, null)).toBeNull();
    });
    it('ignores a save that changed nothing, and keeps the files that lasted when it forgets some', () => {
        const history = new SettingsFileHistory();
        history.wrote(null, file(first), AT);
        history.wrote(file(first), file(first), AT);
        expect(history.baseOf(first, 0, file(third))).toEqual(third);
        history.clear();
        const at = (i: number) => ({ a: i, b: i, c: i });
        // One file from launch, one that lasted a minute, then 25 saves while typing.
        history.wrote(file(at(0)), file(at(1)), AT - 60_000);
        for (let i = 1; i <= 25; i++) history.wrote(file(at(i)), file(at(i + 1)), AT + i);
        expect(history.baseOf({ ...at(1), c: 99 }, AT + 100, file(at(26)))).toEqual(at(1));
        expect(history.baseOf({ ...at(25), c: 99 }, AT + 100, file(at(26)))).toEqual(at(25));
        expect(history.baseOf({ ...at(0), c: 99 }, AT - 60_100, file(at(26)))).toEqual(at(0));
    });
});
