import { CC_PAGE_BASE_SIZE } from '../constants/inquiryLayout';
import type { InquiryCorpusRegion } from '../inquiryPaneLayout';
import type { CorpusCcEntry, CorpusCcGroup } from '../types/inquiryViewTypes';
import { CORPUS_PAGE_ASPECT } from './inquiryCorpusPageGlyph';
import {
    CORPUS_COLUMN_STEP,
    packCorpusColumns,
    packCorpusRows
} from './inquiryCorpusPacking';

const LABEL_LINE = 20;

type CorpusClassLayout = {
    group: CorpusCcGroup;
    x: number;
    y: number;
    align: 'center' | 'start';
};

type CorpusPlacement = { entry: CorpusCcEntry; x: number; y: number };

export type CorpusStripLayout = {
    page: number;
    pageCount: number;
    pageWidth: number;
    pageHeight: number;
    placements: CorpusPlacement[];
    classLayouts: CorpusClassLayout[];
    heading: {
        arrangement: 'stacked';
        centerX: number;
        titleY: number;
        scopeY: number;
        legendX: number;
        legendY: number;
    } | {
        arrangement: 'line';
        y: number;
        /** The only class, when its label belongs in the heading. */
        group?: CorpusCcGroup;
    };
    pagerX: number;
    pagerY: number;
};

/** Positions of the corpus icons and labels, in drawing units. */
export function buildCorpusStripLayout(args: {
    classGroups: CorpusCcGroup[];
    region: InquiryCorpusRegion;
    textFloor: number;
    getLabel: (group: CorpusCcGroup) => string;
    requestedPage: number;
}): CorpusStripLayout {
    const { classGroups, region, textFloor } = args;
    const pageWidth = CC_PAGE_BASE_SIZE;
    const pageHeight = Math.round(pageWidth * CORPUS_PAGE_ASPECT);
    const packing = classGroups.map(group => ({ count: group.items.length, label: args.getLabel(group) }));
    const base = { pageWidth, pageHeight, pagerY: region.pagerY };
    const clampPage = (pageCount: number): number => Math.max(0, Math.min(args.requestedPage, pageCount - 1));

    if (region.arrangement === 'rows') {
        const pages = packCorpusRows(packing, region.columns, region.rows, textFloor);
        const page = clampPage(pages.length);
        const left = -(region.columns * CORPUS_COLUMN_STEP - (CORPUS_COLUMN_STEP - pageWidth)) / 2;
        const placements: CorpusPlacement[] = [];
        const classLayouts: CorpusClassLayout[] = [];
        for (const slot of pages[page]) {
            const group = classGroups[slot.group];
            const x = left + slot.column * CORPUS_COLUMN_STEP;
            const y = region.top + slot.row * CORPUS_COLUMN_STEP;
            if (slot.entry === null) classLayouts.push({ group, x, y: y + pageHeight / 2, align: 'start' });
            else placements.push({ entry: group.items[slot.entry], x, y });
        }
        return {
            ...base,
            page,
            pageCount: pages.length,
            placements,
            classLayouts,
            heading: { arrangement: 'line', y: region.headingY, group: classGroups.length === 1 ? classGroups[0] : undefined },
            pagerX: 0
        };
    }

    const pages = packCorpusColumns(packing, region.rows, region.sideWidth, textFloor);
    const page = clampPage(pages.length);
    const line = Math.max(LABEL_LINE, textFloor * 1.4);
    const classY = region.top - Math.max(pageWidth, textFloor * 1.1);
    const scopeY = classY - line;
    const titleY = scopeY - line;
    const placements: CorpusPlacement[] = [];
    const classLayouts: CorpusClassLayout[] = [];
    const rightmostX = region.outerEdge - pageWidth;
    let rightBlockLeft = rightmostX;
    let runGroup = -1;
    let runSide = '';
    let runX = 0;
    for (const slot of pages[page]) {
        const group = classGroups[slot.group];
        const x = slot.side === 'right' ? rightmostX - slot.distance : -region.outerEdge + slot.distance;
        if (slot.side === 'right') rightBlockLeft = x;
        if (runGroup === slot.group && runSide === slot.side) {
            classLayouts[classLayouts.length - 1].x = (runX + x + pageWidth) / 2;
        } else {
            runGroup = slot.group;
            runSide = slot.side;
            runX = x;
            classLayouts.push({ group, x: x + pageWidth / 2, y: classY, align: 'center' });
        }
        for (let row = 0; row < slot.count; row++) {
            placements.push({ entry: group.items[slot.start + row], x, y: region.top + row * CORPUS_COLUMN_STEP });
        }
    }
    const centerX = (rightBlockLeft + region.outerEdge) / 2;
    return {
        ...base,
        page,
        pageCount: pages.length,
        placements,
        classLayouts,
        heading: {
            arrangement: 'stacked', centerX, titleY, scopeY,
            legendX: rightmostX + pageWidth / 2, legendY: titleY - line * 2
        },
        pagerX: centerX
    };
}

/** The page that shows an entry, so a resize keeps the author's place. */
export function findCorpusStripPage(
    args: Parameters<typeof buildCorpusStripLayout>[0],
    entryKey: string
): number {
    let page = 0;
    for (;;) {
        const layout = buildCorpusStripLayout({ ...args, requestedPage: page });
        if (layout.placements.some(({ entry }) => entry.entryKey === entryKey)) return page;
        page += 1;
        if (page >= layout.pageCount) return args.requestedPage;
    }
}
