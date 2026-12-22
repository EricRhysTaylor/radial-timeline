import { describe, expect, it } from 'vitest';
import { SettingsFileHistory } from './settingsFileHistory';

const AT = 1_000_000;

describe('which data.json an arriving file grew from', () => {
    it('is the one before a save the other computer can not have seen', () => {
        const history = new SettingsFileHistory();
        history.wrote('first', 'second', AT);
        history.wrote('second', 'third', AT + 60_000);
        expect(history.baseOf(AT - 1, 'third')).toBe('first');
        expect(history.baseOf(AT + 2_000, 'third')).toBe('first');
        expect(history.baseOf(AT + 30_000, 'third')).toBe('second');
        expect(history.baseOf(AT + 90_000, 'third')).toBe('third');
    });
    it('is the last loaded file once another one was loaded', () => {
        const history = new SettingsFileHistory();
        history.wrote('first', 'second', AT);
        history.clear();
        expect(history.baseOf(AT - 1, 'loaded')).toBe('loaded');
    });
    it('ignores a save that changed nothing, and remembers only recent ones', () => {
        const history = new SettingsFileHistory();
        history.wrote(null, 'new', AT);
        history.wrote('same', 'same', AT);
        expect(history.baseOf(0, 'latest')).toBe('latest');
        for (let i = 0; i < 25; i++) history.wrote(`file ${i}`, `file ${i + 1}`, AT + i * 60_000);
        expect(history.baseOf(0, 'latest')).toBe('file 5');
    });
});
