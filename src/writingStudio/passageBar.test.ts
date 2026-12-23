import { describe, expect, it } from 'vitest';
import { dockedBar, passageBar } from './passageBar';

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

// The tablet's own Copy menu is about 60 points tall and sits right above or below the selection.
describe('passage toolbar on a tablet', () => {
    const pane = { left: 200, right: 800, top: 180, bottom: 900 };
    const passage = { left: 300, right: 420, top: 320, bottom: 360 };
    it('docks at the foot of the pane, centered, clear of the system menu on either side', () => {
        expect(dockedBar(passage, pane, 300, 40)).toEqual({ x: 350, y: 852 });
    });
    it('moves to the head of the pane when the passage reaches the foot', () => {
        expect(dockedBar({ ...passage, top: 780, bottom: 830 }, pane, 300, 40).y).toBe(188);
    });
    it('stays on screen when the selection fills the pane', () => {
        expect(dockedBar({ ...passage, top: 100, bottom: 1200 }, pane, 300, 40).y).toBe(852);
    });
    it('keeps its left edge inside a pane narrower than the bar', () => {
        expect(dockedBar(passage, { ...pane, right: 440 }, 300, 40).x).toBe(208);
    });
});
