import {
    CC_BOTTOM_MARGIN,
    CC_COLUMN_GAP_EXTRA,
    CC_PAGE_BASE_SIZE,
    CC_RIGHT_MARGIN,
    SCENE_DOSSIER_WIDTH,
    VIEWBOX_MAX
} from '../constants/inquiryLayout';
import { ZONE_LAYOUT } from '../zoneLayout';
import { ZONE_SEGMENT_HALF_HEIGHT } from '../components/InquiryGlyph';
import type { CorpusCcEntry, CorpusCcGroup } from '../types/inquiryViewTypes';
import { CORPUS_PAGE_ASPECT } from './inquiryCorpusPageGlyph';

type CorpusSide = 'left' | 'right';

type CorpusColumn = {
    group: CorpusCcGroup;
    entries: CorpusCcEntry[];
};

type CorpusClassLayout = {
    group: CorpusCcGroup;
    side: CorpusSide;
    centerX: number;
    x: number;
};

export function buildCorpusStripLayout(classGroups: CorpusCcGroup[], requestedPage: number) {
    const pageWidth = CC_PAGE_BASE_SIZE;
    const pageHeight = Math.round(pageWidth * CORPUS_PAGE_ASPECT);
    const gap = pageWidth;
    const columnGap = pageWidth + CC_COLUMN_GAP_EXTRA;
    const columnStep = pageWidth + columnGap;
    const titleY = gap;
    const docStartY = titleY + gap;
    const zoneTop = Math.round(Math.min(ZONE_LAYOUT.setup.y, ZONE_LAYOUT.pressure.y) - ZONE_SEGMENT_HALF_HEIGHT);
    const top = zoneTop - docStartY;
    const bottom = VIEWBOX_MAX - CC_BOTTOM_MARGIN;
    const rowStep = pageHeight + gap;
    const rowsPerColumn = Math.floor((bottom - zoneTop + gap) / rowStep);

    // Leave a gutter beyond the dossier panel for the large braces and their font metrics.
    const innerEdge = SCENE_DOSSIER_WIDTH / 2 + 54;
    const rightBlockRight = VIEWBOX_MAX - CC_RIGHT_MARGIN;
    const anchorRightX = rightBlockRight - pageWidth;
    const columnsPerSide = Math.floor((anchorRightX - innerEdge) / columnStep) + 1;
    const columnsPerPage = columnsPerSide * 2;
    const columns: CorpusColumn[] = [];
    for (const group of classGroups) {
        // An empty class can still carry the existing class-level control.
        const count = Math.max(1, Math.ceil(group.items.length / rowsPerColumn));
        for (let index = 0; index < count; index++) {
            const start = index * rowsPerColumn;
            columns.push({ group, entries: group.items.slice(start, start + rowsPerColumn) });
        }
    }

    const pageCount = Math.max(1, Math.ceil(columns.length / columnsPerPage));
    const page = Math.max(0, Math.min(requestedPage, pageCount - 1));
    const columnStart = page * columnsPerPage;
    const placements: Array<{ entry: CorpusCcEntry; x: number; y: number }> = [];
    const classLayouts: CorpusClassLayout[] = [];
    let rightBlockLeft = anchorRightX;

    columns.slice(columnStart, columnStart + columnsPerPage).forEach(({ group, entries }, index) => {
        const side: CorpusSide = index < columnsPerSide ? 'right' : 'left';
        const column = index % columnsPerSide;
        const distance = column * columnStep;
        const x = side === 'right' ? anchorRightX - distance : -rightBlockRight + distance;
        if (side === 'right') rightBlockLeft = x;

        const lastClass = classLayouts[classLayouts.length - 1];
        if (lastClass?.group === group && lastClass.side === side) {
            lastClass.centerX = (lastClass.x + x + pageWidth) / 2;
        } else {
            classLayouts.push({ group, side, x, centerX: x + pageWidth / 2 });
        }

        entries.forEach((entry, row) => {
            placements.push({ entry, x, y: docStartY + row * rowStep });
        });
    });

    return {
        page, pageCount, pageWidth, pageHeight, top, titleY, anchorRightX,
        placements, classLayouts, rightBlockLeft, rightBlockRight
    };
}
