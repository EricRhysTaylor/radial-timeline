import { describe, expect, it } from 'vitest';
import { parseDuration } from '../utils/date';
import { amountText } from './cueForm';
import { cuePopoverPosition } from './SceneTimePopover';

describe('time mark popover', () => {
    const viewport = { width: 1600, height: 900 };
    const size = { width: 480, height: 160 };

    it('opens under the mark, its right edge on the mark’s right edge', () => {
        expect(cuePopoverPosition({ left: 1300, top: 500, right: 1484, bottom: 524 }, size, viewport)).toEqual({ left: 1004, top: 530 });
    });
    it('opens above the mark when there is no room below', () => {
        expect(cuePopoverPosition({ left: 1300, top: 800, right: 1484, bottom: 824 }, size, viewport)).toEqual({ left: 1004, top: 634 });
    });
    it('stays inside the window on the left', () => {
        expect(cuePopoverPosition({ left: 0, top: 100, right: 120, bottom: 124 }, size, viewport).left).toBe(8);
    });
});

describe('amount text', () => {
    it('uses the singular for one', () => {
        expect([1 / 60, 30 / 60, 1, 40, 60, 120, 90].map(amountText))
            .toEqual(['1 second', '30 seconds', '1 minute', '40 minutes', '1 hour', '2 hours', '90 minutes']);
    });
    it('uses the largest unit that fits, as the prose would', () => {
        expect([3 * 10080, 2 * 1440, 36 * 60, 1.5 * 365.25 * 1440, 2 * 30.44 * 1440].map(amountText))
            .toEqual(['3 weeks', '2 days', '36 hours', '1.5 years', '2 months']);
    });
    it('reads back to the same amount when confirmed unchanged', () => {
        for (const minutes of [1 / 60, 1, 40, 90, 3 * 10080, 1.5 * 365.25 * 1440, 2 * 30.44 * 1440]) {
            expect(parseDuration(amountText(minutes))! / 60000).toBeCloseTo(minutes, 6);
        }
    });
});
