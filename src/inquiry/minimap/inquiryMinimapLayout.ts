export const MINIMAP_TICK_SIZE = 24;
export const MINIMAP_TICK_GAP = 6;
export const MINIMAP_ROW_GAP = 9;
export const MINIMAP_BASELINE_GAP = 13; // From the bottom row to the backbone.
export const MINIMAP_DEFAULT_LENGTH = 1000;
const MINIMAP_TICK_INSET = 42; // Distance from an endcap to the center of its first tick.
const MINIMAP_PAGER_GAP = 6; // The pager sits on top of a full page of rows.
const MINIMAP_ROW_STEP = MINIMAP_TICK_SIZE + MINIMAP_ROW_GAP;

export type InquiryMinimapRegion = {
    /** Length for a short book. It grows with the text beneath it in a small pane. */
    minLength: number;
    maxLength: number;
    maxRows: number;
};

export function getMinimapColumns(maxLength: number): number {
    return Math.floor((maxLength - 2 * MINIMAP_TICK_INSET) / (MINIMAP_TICK_SIZE + MINIMAP_TICK_GAP)) + 1;
}

export function getMinimapPageSize(region: InquiryMinimapRegion): number {
    return getMinimapColumns(region.maxLength) * region.maxRows;
}

/** Y of the pager, above a full page of rows, so it stays put when the last page is shorter. */
export function getMinimapPagerY(maxRows: number, pagerHeight: number): number {
    return -(MINIMAP_BASELINE_GAP + MINIMAP_ROW_STEP * maxRows + MINIMAP_PAGER_GAP + pagerHeight);
}

export function getMinimapTopTickY(rowCount: number): number {
    return -(MINIMAP_BASELINE_GAP + MINIMAP_ROW_STEP * rowCount - MINIMAP_ROW_GAP);
}

export function buildMinimapTickLayout(count: number, region: InquiryMinimapRegion, requestedPage: number) {
    const { maxLength } = region;
    const minStep = MINIMAP_TICK_SIZE + MINIMAP_TICK_GAP;
    const maxColumns = getMinimapColumns(maxLength);
    const pageSize = getMinimapPageSize(region);
    const pageCount = Math.max(1, Math.ceil(count / pageSize));
    const page = Math.max(0, Math.min(requestedPage, pageCount - 1));
    const firstIndex = page * pageSize;
    const visibleCount = Math.min(pageSize, count - firstIndex);
    const rowCount = Math.max(1, Math.ceil(visibleCount / maxColumns));
    const columnCount = Math.max(1, Math.ceil(visibleCount / rowCount));

    // Widen before starting another row. Keep the axis stable when advancing pages.
    const oneRowLength = 2 * MINIMAP_TICK_INSET + Math.max(0, count - 1) * minStep;
    const length = Math.min(maxLength, Math.max(region.minLength, oneRowLength));
    const usableLength = length - 2 * MINIMAP_TICK_INSET;
    const columnStep = columnCount > 1 ? Math.floor(usableLength / (columnCount - 1)) : 0;
    const firstCenter = (length - columnStep * (columnCount - 1)) / 2;
    return { length, rowCount, columnCount, columnStep, firstCenter, firstIndex, visibleCount, page, pageCount };
}
