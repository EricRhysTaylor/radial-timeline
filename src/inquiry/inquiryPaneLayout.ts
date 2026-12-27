/**
 * The shape of the Inquiry drawing for one pane.
 *
 * The drawing has the pane's own shape. Its scale is the largest at which the wheel, the
 * minimap and the corpus fit. The wheel stays centred on the origin. The corpus stands in
 * columns beside it in a wide pane and lies in rows under it in a tall one.
 */
import {
    CACHE_COUNTDOWN_SIZE,
    CC_BOTTOM_MARGIN,
    CC_PAGE_BASE_SIZE,
    CC_RIGHT_MARGIN,
    PREVIEW_FOOTER_HEIGHT,
    PREVIEW_HERO_LINE_HEIGHT,
    PREVIEW_HERO_SIZE,
    PREVIEW_HERO_MAX_LINES,
    PREVIEW_RESULTS_HERO_MAX_WIDTH,
    SCENE_DOSSIER_CANVAS_Y,
    SCENE_DOSSIER_FOCUS_RADIUS,
    SCENE_DOSSIER_WIDTH
} from './constants/inquiryLayout';
import { ZONE_LAYOUT } from './zoneLayout';
import { ZONE_SEGMENT_HALF_HEIGHT } from './components/InquiryGlyph';
import {
    CORPUS_COLUMN_STEP,
    packCorpusColumns,
    packCorpusRows,
    type CorpusPackingGroup
} from './corpus/inquiryCorpusPacking';
import {
    MINIMAP_DEFAULT_LENGTH,
    getMinimapColumns,
    getMinimapPagerY,
    getMinimapTopTickY,
    type InquiryMinimapRegion
} from './minimap/inquiryMinimapLayout';

export type InquiryCorpusRegion = {
    arrangement: 'columns';
    /** Top of the first icon. */
    top: number;
    rows: number;
    outerEdge: number;
    sideWidth: number;
    pagerY: number;
} | {
    arrangement: 'rows';
    top: number;
    rows: number;
    columns: number;
    headingY: number;
    pagerY: number;
};

export type InquiryPaneLayout = {
    /** Pixels per drawing unit. */
    scale: number;
    viewBox: { x: number; y: number; width: number; height: number };
    /** Smallest text size, in drawing units. */
    textFloor: number;
    answerWidth: number;
    /** How far the line that dismisses an answer drops, to pass under the cache countdown in a narrow pane. */
    footerDrop: number;
    minimapY: number;
    minimap: InquiryMinimapRegion;
    corpus: InquiryCorpusRegion;
};

type Candidate = InquiryPaneLayout & { minimapPages: number; corpusPages: number };

export type InquiryPaneContent = {
    scenes: number;
    corpus: CorpusPackingGroup[];
};

export const MINIMUM_TEXT_PX = 11;
/** The square Inquiry was first drawn in. No pane draws smaller than this square would. */
export const BASE_SIZE = 1600;
/** A pane can pass through a few pixels while a split is dragged. This drawing then shrinks to fit. */
const SMALLEST_PANE = 120;
const MAX_SCALE = 1.25;
const SCALE_STEP = 0.005;
/** A corpus is split into pages only to reach this scale, or this much more than the square's. */
const READABLE_SCALE = 0.5;
const READABLE_GAIN = 1.15;

const MINIMAP_Y = -520;
const WIDE_MINIMAP_ROWS = 6;
const TOP_MARGIN = 28;
const PAGER_TOP_MARGIN = 7;
const PAGER_WIDTH = 144;
const PAGER_HEIGHT = 44;
const PAGER_TEXT_SIZE = 17;
const PAGER_GAP = 3;
const WHEEL_BOTTOM = SCENE_DOSSIER_FOCUS_RADIUS + SCENE_DOSSIER_CANVAS_Y + 10;
const WHEEL_WIDTH = SCENE_DOSSIER_WIDTH + 20;
const ANSWER_MARGIN = 80;
const TALL_ANSWER_MARGIN = 50;
const HEADING_GAP = 20;
/** Leaves a gutter beyond the scene comment for its large braces. */
const COLUMNS_INNER_EDGE = SCENE_DOSSIER_WIDTH / 2 + 54;
/** Top of the two upper zone buttons. */
export const UPPER_ZONES_TOP = Math.round(Math.min(ZONE_LAYOUT.setup.y, ZONE_LAYOUT.pressure.y) - ZONE_SEGMENT_HALF_HEIGHT);
const COLUMNS_TOP = UPPER_ZONES_TOP;
/** Narrower panes, in pixels, have no room for the cache countdown and the dismiss line side by side. */
const ONE_LINE_FOOTER_WIDTH = 340;
const MIN_CORPUS_ROWS = 3;

export function floorText(size: number, textFloor: number): number {
    return Math.max(size, textFloor);
}

/** Line height for text whose size may have been raised to the floor. */
export function floorLineHeight(lineHeight: number, size: number, textFloor: number): number {
    return lineHeight * Math.max(1, textFloor / size);
}

/** Lines that a full answer or question takes once it wraps to a narrower pane. */
export function answerLines(answerWidth: number, textFloor: number): number {
    const enlarged = Math.max(1, textFloor / PREVIEW_HERO_SIZE);
    return Math.ceil(PREVIEW_HERO_MAX_LINES * PREVIEW_RESULTS_HERO_MAX_WIDTH * enlarged / answerWidth);
}

/** How far the line that dismisses an answer, enlarged for a small pane, pushes the answer down. */
export function footerGrowth(textFloor: number): number {
    return floorLineHeight(PREVIEW_FOOTER_HEIGHT, 14, textFloor) - PREVIEW_FOOTER_HEIGHT;
}

function footerDropFor(width: number, textFloor: number): number {
    return width < ONE_LINE_FOOTER_WIDTH ? 1.3 * floorText(CACHE_COUNTDOWN_SIZE, textFloor) : 0;
}

/** Extra height the answer needs, with the line above it. */
function answerGrowth(answerWidth: number, textFloor: number, footerDrop: number): number {
    const enlarged = Math.max(1, textFloor / PREVIEW_HERO_SIZE);
    const lines = answerLines(answerWidth, textFloor);
    return Math.ceil(lines * PREVIEW_HERO_LINE_HEIGHT * enlarged - PREVIEW_HERO_MAX_LINES * PREVIEW_HERO_LINE_HEIGHT + footerGrowth(textFloor) + footerDrop);
}

/** Keeps the cache countdown, at the minimap's left end, clear of the line that dismisses an answer. */
function minimapMinLength(textFloor: number): number {
    return MINIMAP_DEFAULT_LENGTH * Math.max(1, textFloor / CACHE_COUNTDOWN_SIZE);
}

/** The page arrows and their counter grow with the text in a small pane. */
export function pagerSize(textFloor: number): { width: number; height: number } {
    return {
        width: PAGER_WIDTH * Math.max(1, textFloor / PAGER_TEXT_SIZE),
        height: Math.max(PAGER_HEIGHT, 1.5 * textFloor)
    };
}

function minimapTop(rows: number, paged: boolean, textFloor: number): number {
    return paged ? getMinimapPagerY(rows, pagerSize(textFloor).height) - PAGER_TOP_MARGIN : getMinimapTopTickY(rows) - TOP_MARGIN;
}

function wideCandidate(
    width: number,
    height: number,
    scale: number,
    content: InquiryPaneContent,
    answerRoom: number
): Candidate | null {
    const viewWidth = width / scale;
    const viewHeight = height / scale;
    const outerEdge = viewWidth / 2 - CC_RIGHT_MARGIN;
    const sideWidth = outerEdge - COLUMNS_INNER_EDGE;
    if (sideWidth < CC_PAGE_BASE_SIZE) return null;

    const textFloor = MINIMUM_TEXT_PX / scale;
    const footerDrop = footerDropFor(width, textFloor);
    const answerWidth = Math.min(PREVIEW_RESULTS_HERO_MAX_WIDTH, viewWidth - 2 * ANSWER_MARGIN);
    const minimapY = MINIMAP_Y - answerRoom * answerGrowth(answerWidth, textFloor, footerDrop);
    const maxLength = viewWidth - 2 * CC_RIGHT_MARGIN;
    const rowsNeeded = Math.max(1, Math.ceil(content.scenes / getMinimapColumns(maxLength)));
    const minimapPages = Math.ceil(rowsNeeded / WIDE_MINIMAP_ROWS);
    const y = minimapY + minimapTop(Math.min(rowsNeeded, WIDE_MINIMAP_ROWS), minimapPages > 1, textFloor);
    const bottom = y + viewHeight;
    if (bottom < WHEEL_BOTTOM) return null;

    const rowsAbove = (edge: number): number =>
        Math.floor((edge - COLUMNS_TOP + CORPUS_COLUMN_STEP - CC_PAGE_BASE_SIZE) / CORPUS_COLUMN_STEP);
    const pagerHeight = pagerSize(textFloor).height;
    let rows = rowsAbove(bottom - CC_BOTTOM_MARGIN);
    let corpusPages = packCorpusColumns(content.corpus, rows, sideWidth, textFloor).length;
    if (corpusPages > 1) {
        rows = rowsAbove(bottom - pagerHeight - 2 * PAGER_GAP);
        corpusPages = packCorpusColumns(content.corpus, rows, sideWidth, textFloor).length;
    }
    return {
        scale,
        viewBox: { x: -viewWidth / 2, y, width: viewWidth, height: viewHeight },
        textFloor,
        answerWidth,
        footerDrop,
        minimapY,
        minimap: { minLength: minimapMinLength(textFloor), maxLength, maxRows: WIDE_MINIMAP_ROWS },
        corpus: { arrangement: 'columns', top: COLUMNS_TOP, rows, outerEdge, sideWidth, pagerY: bottom - pagerHeight - PAGER_GAP },
        minimapPages,
        corpusPages
    };
}

function tallCandidate(width: number, height: number, scale: number, content: InquiryPaneContent): Candidate | null {
    const viewWidth = width / scale;
    const viewHeight = height / scale;
    if (viewWidth < WHEEL_WIDTH) return null;

    const textFloor = MINIMUM_TEXT_PX / scale;
    const footerDrop = footerDropFor(width, textFloor);
    const answerWidth = Math.min(PREVIEW_RESULTS_HERO_MAX_WIDTH, viewWidth - 2 * TALL_ANSWER_MARGIN);
    const minimapY = MINIMAP_Y - answerGrowth(answerWidth, textFloor, footerDrop);
    const maxLength = viewWidth - 2 * CC_RIGHT_MARGIN;
    const minimapColumns = getMinimapColumns(maxLength);
    const minimapRowsNeeded = Math.max(1, Math.ceil(content.scenes / minimapColumns));
    const columns = Math.floor((maxLength + CORPUS_COLUMN_STEP - CC_PAGE_BASE_SIZE) / CORPUS_COLUMN_STEP);
    const headingY = WHEEL_BOTTOM + HEADING_GAP + floorText(15, textFloor) / 2;
    const top = headingY + floorText(15, textFloor) / 2 + HEADING_GAP;

    const pagerHeight = pagerSize(textFloor).height;

    // Share the height between the two, giving the minimap no more pages than it needs.
    let best: Candidate | null = null;
    for (let minimapPages = 1; minimapPages <= minimapRowsNeeded; minimapPages++) {
        if (best && minimapPages >= best.minimapPages + best.corpusPages) break;
        const minimapRows = Math.ceil(minimapRowsNeeded / minimapPages);
        const y = minimapY + minimapTop(minimapRows, minimapPages > 1, textFloor);
        const bottom = y + viewHeight;
        const rowsAbove = (edge: number): number =>
            Math.floor((edge - top + CORPUS_COLUMN_STEP - CC_PAGE_BASE_SIZE) / CORPUS_COLUMN_STEP);
        const rowsWithoutPager = rowsAbove(bottom - CC_BOTTOM_MARGIN / 2);
        if (rowsWithoutPager < 1) continue;
        let rows = rowsWithoutPager;
        let corpusPages = packCorpusRows(content.corpus, columns, rows, textFloor).length;
        if (corpusPages > 1) {
            rows = rowsAbove(bottom - pagerHeight - 2 * PAGER_GAP);
            if (rows < MIN_CORPUS_ROWS) continue;
            corpusPages = packCorpusRows(content.corpus, columns, rows, textFloor).length;
        }
        if (best && best.minimapPages + best.corpusPages <= minimapPages + corpusPages) continue;
        best = {
            scale,
            viewBox: { x: -viewWidth / 2, y, width: viewWidth, height: viewHeight },
            textFloor,
            answerWidth,
            footerDrop,
            minimapY,
            minimap: { minLength: minimapMinLength(textFloor), maxLength, maxRows: minimapRows },
            corpus: {
                arrangement: 'rows', top, rows, columns, headingY,
                pagerY: bottom - pagerHeight - PAGER_GAP
            },
            minimapPages,
            corpusPages
        };
    }
    return best;
}

/** At the smallest scale, as much room for an answer as the pane has without more corpus pages. */
function withMostAnswerRoom(width: number, height: number, content: InquiryPaneContent, base: Candidate): Candidate {
    for (let percent = 100; percent > 0; percent -= 5) {
        const candidate = wideCandidate(width, height, base.scale, content, percent / 100);
        if (candidate && candidate.corpusPages <= base.corpusPages) return candidate;
    }
    return base;
}

export function buildInquiryPaneLayout(paneWidth: number, paneHeight: number, content: InquiryPaneContent): InquiryPaneLayout {
    const width = Math.max(paneWidth, SMALLEST_PANE);
    const height = Math.max(paneHeight, SMALLEST_PANE);
    const baseScale = Math.min(width, height) / BASE_SIZE;
    const base = wideCandidate(width, height, baseScale, content, 0);
    if (!base) throw new Error(`Inquiry has no layout for a pane of ${width} by ${height}.`);
    const square = wideCandidate(BASE_SIZE, BASE_SIZE, 1, content, 0) ?? base;
    const largest = (from: number, downTo: number, maxCorpusPages: number): Candidate | null => {
        for (let scale = from; scale > downTo; scale -= SCALE_STEP) {
            const candidates = [
                wideCandidate(width, height, scale, content, 1),
                tallCandidate(width, height, scale, content)
            ].filter((candidate): candidate is Candidate => candidate !== null
                && candidate.minimapPages <= square.minimapPages
                && candidate.corpusPages <= maxCorpusPages);
            candidates.sort((a, b) => (a.minimapPages + a.corpusPages) - (b.minimapPages + b.corpusPages));
            if (candidates.length) return candidates[0];
        }
        return null;
    };
    // The whole corpus on one page, unless that makes a large book too small to read.
    return largest(MAX_SCALE, Math.max(baseScale, READABLE_SCALE), 1)
        ?? largest(Math.max(baseScale * READABLE_GAIN, READABLE_SCALE), baseScale, square.corpusPages)
        ?? withMostAnswerRoom(width, height, content, base);
}
