/**
 * Where each corpus class goes, counted in cells. The pane layout uses these to learn
 * how many pages a size needs, and the corpus strip uses them to place its icons.
 */
import { CC_COLUMN_GAP_EXTRA, CC_HEADER_ICON_GAP, CC_HEADER_ICON_SIZE, CC_PAGE_BASE_SIZE } from '../constants/inquiryLayout';

export const CORPUS_COLUMN_STEP = CC_PAGE_BASE_SIZE * 2 + CC_COLUMN_GAP_EXTRA;
export const CORPUS_CLASS_LABEL_SIZE = 12;
const CLASS_LABEL_CHARACTER_WIDTH = 0.72; // Of the text size, for the bold uppercase label.
const CLASS_LABEL_GAP = 6;

export type CorpusPackingGroup = {
    count: number;
    label: string;
};

export type CorpusColumnSlot = {
    group: number;
    start: number;
    count: number;
    side: 'left' | 'right';
    /** Distance from the side's outer edge. */
    distance: number;
};

export type CorpusRowSlot = {
    group: number;
    /** Index in the group, or null for the class label. */
    entry: number | null;
    row: number;
    column: number;
};

function classLabelWidth(label: string, textFloor: number): number {
    const size = Math.max(CORPUS_CLASS_LABEL_SIZE, textFloor);
    return CC_HEADER_ICON_SIZE + CC_HEADER_ICON_GAP + Array.from(label).length * size * CLASS_LABEL_CHARACTER_WIDTH;
}

/** Columns beside the wheel: the right side fills from the edge inward, then the left. */
export function packCorpusColumns(
    groups: CorpusPackingGroup[],
    rowsPerColumn: number,
    sideWidth: number,
    textFloor: number
): CorpusColumnSlot[][] {
    const pages: CorpusColumnSlot[][] = [[]];
    let side: 'left' | 'right' = 'right';
    let distance = 0;
    groups.forEach((group, groupIndex) => {
        const labelWidth = classLabelWidth(group.label, textFloor) + CLASS_LABEL_GAP;
        // An empty class can still carry the existing class-level control.
        const columns = Math.max(1, Math.ceil(group.count / rowsPerColumn));
        let blockStart = distance;
        for (let index = 0; index < columns; index++) {
            if (distance > 0 && distance + CC_PAGE_BASE_SIZE > sideWidth) {
                if (side === 'left') pages.push([]);
                side = side === 'right' ? 'left' : 'right';
                distance = 0;
                blockStart = 0;
            }
            const start = index * rowsPerColumn;
            pages[pages.length - 1].push({
                group: groupIndex,
                start,
                count: Math.min(rowsPerColumn, group.count - start),
                side,
                distance
            });
            distance += CORPUS_COLUMN_STEP;
        }
        // The next class starts clear of this one's label.
        distance = Math.max(distance, blockStart + labelWidth);
    });
    return pages;
}

/**
 * Rows under the wheel. One class has its label in the strip's heading; with several,
 * each label sits in line before its own icons and repeats at the top of a page.
 */
export function packCorpusRows(
    groups: CorpusPackingGroup[],
    columns: number,
    rowsPerPage: number,
    textFloor: number
): CorpusRowSlot[][] {
    const pages: CorpusRowSlot[][] = [[]];
    let row = 0;
    let column = 0;
    const startRow = (): void => {
        column = 0;
        row += 1;
        if (row < rowsPerPage) return;
        row = 0;
        pages.push([]);
    };
    groups.forEach((group, groupIndex) => {
        const labelCells = groups.length > 1
            ? Math.ceil((classLabelWidth(group.label, textFloor) + CLASS_LABEL_GAP) / CORPUS_COLUMN_STEP)
            : 0;
        const placeLabel = (): void => {
            if (!labelCells) return;
            // Keep a label on the same row as its first icon.
            if (column > 0 && column + labelCells + 1 > columns) startRow();
            pages[pages.length - 1].push({ group: groupIndex, entry: null, row, column });
            column += labelCells;
        };
        if (column >= columns) startRow();
        placeLabel();
        for (let entry = 0; entry < group.count; entry++) {
            if (column >= columns) {
                startRow();
                if (row === 0) placeLabel();
            }
            pages[pages.length - 1].push({ group: groupIndex, entry, row, column });
            column += 1;
        }
    });
    return pages;
}
