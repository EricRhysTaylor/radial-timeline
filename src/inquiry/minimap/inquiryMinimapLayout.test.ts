import { describe, expect, it } from 'vitest';
import { CC_RIGHT_MARGIN, VIEWBOX_SIZE } from '../constants/inquiryLayout';
import {
    buildMinimapTickLayout,
    getDefaultMinimapWidth,
    MINIMAP_MAX_ROWS,
    MINIMAP_TICK_GAP,
    MINIMAP_TICK_SIZE
} from './inquiryMinimapLayout';

describe('Inquiry desktop minimap layout', () => {
    it('keeps sparse books and empty corpora on the original width', () => {
        for (const count of [0, 1, 15]) {
            const layout = buildMinimapTickLayout(count, VIEWBOX_SIZE, 0);
            expect(layout.length).toBe(getDefaultMinimapWidth(VIEWBOX_SIZE));
            expect(layout.rowCount).toBe(1);
            expect(layout.visibleCount).toBe(count);
        }
    });

    it('widens to fit a single row before wrapping and stops at the corpus margins', () => {
        const wider = buildMinimapTickLayout(40, VIEWBOX_SIZE, 0);
        expect(wider.length).toBeGreaterThan(getDefaultMinimapWidth(VIEWBOX_SIZE));
        expect(wider.rowCount).toBe(1);
        const crowded = buildMinimapTickLayout(210, VIEWBOX_SIZE, 0);
        expect(crowded.length).toBe(VIEWBOX_SIZE - 2 * CC_RIGHT_MARGIN);
        expect(crowded.rowCount).toBe(5);
        expect(crowded.columnStep - MINIMAP_TICK_SIZE).toBeGreaterThanOrEqual(MINIMAP_TICK_GAP);
    });

    it('keeps six rows and the scene gaps when a large book needs another page', () => {
        const first = buildMinimapTickLayout(345, VIEWBOX_SIZE, 0);
        const last = buildMinimapTickLayout(345, VIEWBOX_SIZE, 999);
        expect(first.rowCount).toBe(MINIMAP_MAX_ROWS);
        expect(first.columnStep - MINIMAP_TICK_SIZE).toBe(MINIMAP_TICK_GAP);
        expect(first.pageCount).toBe(2);
        expect(last.page).toBe(1);
        expect(last.firstIndex).toBe(first.visibleCount);
        expect(last.firstIndex + last.visibleCount).toBe(345);
        expect(last.length).toBe(first.length);
    });
});
