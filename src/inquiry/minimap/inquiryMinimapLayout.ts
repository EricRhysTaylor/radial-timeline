import { CC_RIGHT_MARGIN } from '../constants/inquiryLayout';

export const MINIMAP_TICK_SIZE = 24;
export const MINIMAP_TICK_GAP = 6;
export const MINIMAP_MAX_ROWS = 6;
const MINIMAP_TICK_INSET = 42; // Distance from an endcap to the center of its first tick.

export function getDefaultMinimapWidth(viewboxSize: number): number {
    return viewboxSize / 2 + 200;
}

export function buildMinimapTickLayout(count: number, viewboxSize: number, requestedPage: number) {
    const baseLength = getDefaultMinimapWidth(viewboxSize);
    const maxLength = viewboxSize - 2 * CC_RIGHT_MARGIN;
    const minStep = MINIMAP_TICK_SIZE + MINIMAP_TICK_GAP;
    const maxColumns = Math.floor((maxLength - 2 * MINIMAP_TICK_INSET) / minStep) + 1;
    const pageSize = maxColumns * MINIMAP_MAX_ROWS;
    const pageCount = Math.max(1, Math.ceil(count / pageSize));
    const page = Math.max(0, Math.min(requestedPage, pageCount - 1));
    const firstIndex = page * pageSize;
    const visibleCount = Math.min(pageSize, count - firstIndex);
    const rowCount = Math.max(1, Math.ceil(visibleCount / maxColumns));
    const columnCount = Math.max(1, Math.ceil(visibleCount / rowCount));

    // Widen before starting another row. Keep the axis stable when advancing pages.
    const oneRowLength = 2 * MINIMAP_TICK_INSET + Math.max(0, count - 1) * minStep;
    const length = Math.min(maxLength, Math.max(baseLength, oneRowLength));
    const usableLength = length - 2 * MINIMAP_TICK_INSET;
    const columnStep = columnCount > 1 ? Math.floor(usableLength / (columnCount - 1)) : 0;
    const firstCenter = (length - columnStep * (columnCount - 1)) / 2;
    return { length, rowCount, columnCount, columnStep, firstCenter, firstIndex, visibleCount, page, pageCount };
}
