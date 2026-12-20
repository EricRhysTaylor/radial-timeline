import { describe, expect, it } from 'vitest';
import { passageBar } from './passageBar';

describe('passage toolbar', () => {
    const pane = { left: 200, right: 800, top: 180, bottom: 540 };
    const passage = { left: 300, right: 600, top: 320, bottom: 520 };
    it('centers above the first line of a multiline selection', () => {
        expect(passageBar(passage, pane, 300, 40)).toEqual({ x: 300, y: 272 });
    });
    it('clears the sticky heading and the last selected line', () => {
        expect(passageBar({ ...passage, top: 190, bottom: 280 }, pane, 300, 40).y).toBe(288);
    });
    it('respects both sides of a split pane', () => {
        expect(passageBar({ ...passage, right: 315 }, pane, 300, 40).x).toBe(208);
        expect(passageBar({ ...passage, left: 710, right: 755 }, pane, 300, 40).x).toBe(492);
    });
    it('keeps the controls reachable when a selection extends outside the pane', () => {
        expect(passageBar({ ...passage, top: -140, bottom: 800 }, pane, 300, 40).y).toBe(492);
    });
});
