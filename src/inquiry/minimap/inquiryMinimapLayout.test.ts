import { describe, expect, it } from 'vitest';
import { CC_RIGHT_MARGIN, VIEWBOX_SIZE } from '../constants/inquiryLayout';
import {
    buildMinimapTickLayout,
    MINIMAP_DEFAULT_LENGTH,
    MINIMAP_TICK_GAP,
    MINIMAP_TICK_SIZE
} from './inquiryMinimapLayout';

const REGION = { minLength: MINIMAP_DEFAULT_LENGTH, maxLength: VIEWBOX_SIZE - 2 * CC_RIGHT_MARGIN, maxRows: 6 };

describe('Inquiry desktop minimap layout', () => {
    it('keeps sparse books and empty corpora on the original width', () => {
        for (const count of [0, 1, 15]) {
            const layout = buildMinimapTickLayout(count, REGION, 0);
            expect(layout.length).toBe(MINIMAP_DEFAULT_LENGTH);
            expect(layout.rowCount).toBe(1);
            expect(layout.visibleCount).toBe(count);
        }
    });

    it('widens to fit a single row before wrapping and stops at the corpus margins', () => {
        const wider = buildMinimapTickLayout(40, REGION, 0);
        expect(wider.length).toBeGreaterThan(MINIMAP_DEFAULT_LENGTH);
        expect(wider.rowCount).toBe(1);
        const crowded = buildMinimapTickLayout(210, REGION, 0);
        expect(crowded.length).toBe(REGION.maxLength);
        expect(crowded.rowCount).toBe(5);
        expect(crowded.columnStep - MINIMAP_TICK_SIZE).toBeGreaterThanOrEqual(MINIMAP_TICK_GAP);
    });

    it('keeps six rows and the scene gaps when a large book needs another page', () => {
        const first = buildMinimapTickLayout(345, REGION, 0);
        const last = buildMinimapTickLayout(345, REGION, 999);
        expect(first.rowCount).toBe(REGION.maxRows);
        expect(first.columnStep - MINIMAP_TICK_SIZE).toBe(MINIMAP_TICK_GAP);
        expect(first.pageCount).toBe(2);
        expect(last.page).toBe(1);
        expect(last.firstIndex).toBe(first.visibleCount);
        expect(last.firstIndex + last.visibleCount).toBe(345);
        expect(last.length).toBe(first.length);
    });

    it('takes as many rows as a tall pane gives it before it turns to pages', () => {
        const tall = buildMinimapTickLayout(300, { minLength: MINIMAP_DEFAULT_LENGTH, maxLength: 900, maxRows: 11 }, 0);
        expect(tall.rowCount).toBe(11);
        expect(tall.pageCount).toBe(1);
    });
});
