import { describe, expect, it } from 'vitest';
import {
    CC_PAGE_BASE_SIZE,
    PREVIEW_HERO_LINE_HEIGHT,
    PREVIEW_HERO_SIZE,
    SCENE_DOSSIER_CANVAS_Y,
    SCENE_DOSSIER_FOCUS_RADIUS,
    SCENE_DOSSIER_WIDTH
} from './constants/inquiryLayout';
import {
    CORPUS_COLUMN_STEP,
    packCorpusColumns,
    packCorpusRows,
    type CorpusPackingGroup
} from './corpus/inquiryCorpusPacking';
import { BASE_SIZE, buildInquiryPaneLayout, footerGrowth, MINIMUM_TEXT_PX, type InquiryPaneLayout } from './inquiryPaneLayout';
import { ZONE_SEGMENT_HALF_HEIGHT } from './components/InquiryGlyph';
import { ZONE_LAYOUT } from './zoneLayout';
import { buildMinimapTickLayout, getMinimapTopTickY } from './minimap/inquiryMinimapLayout';

/** The drawing area Inquiry gets in windows from a 3440 by 1440 display to a sidebar. */
const PANES: Record<string, [number, number]> = {
    ultrawide: [3372, 1317], qhd: [2492, 1317], hd: [1852, 958], laptop: [1372, 778],
    small: [1212, 598], short: [1532, 479], square: [932, 878], halfHd: [892, 958],
    halfLaptop: [652, 778], tall: [532, 1177], sidebar: [352, 778]
};

/** Top of the upper zone buttons. */
const ZONE_TOP = Math.min(ZONE_LAYOUT.setup.y, ZONE_LAYOUT.pressure.y) - ZONE_SEGMENT_HALF_HEIGHT;

const scenes = (count: number): CorpusPackingGroup[] => [{ count, label: `S${count}` }];
const BOOKS: Record<string, { scenes: number; corpus: CorpusPackingGroup[] }> = {
    empty: { scenes: 0, corpus: [] },
    oneScene: { scenes: 1, corpus: scenes(1) },
    short: { scenes: 61, corpus: scenes(61) },
    medium: { scenes: 89, corpus: scenes(89) },
    long: { scenes: 300, corpus: scenes(300) },
    huge: { scenes: 1000, corpus: scenes(1000) },
    severalClasses: {
        scenes: 120,
        corpus: [{ count: 1, label: 'OUTLINE1' }, ...scenes(120), { count: 24, label: 'CHARACTER24' }, { count: 9, label: 'PLACE9' }]
    }
};

const cases = Object.entries(PANES).flatMap(([pane, [width, height]]) =>
    Object.entries(BOOKS).map(([book, content]) => ({ pane, book, width, height, content })));

function corpusPages(layout: InquiryPaneLayout, corpus: CorpusPackingGroup[]): number {
    return layout.corpus.arrangement === 'columns'
        ? packCorpusColumns(corpus, layout.corpus.rows, layout.corpus.sideWidth, layout.textFloor).length
        : packCorpusRows(corpus, layout.corpus.columns, layout.corpus.rows, layout.textFloor).length;
}

describe('Inquiry pane layout', () => {
    it.each(cases)('$book in the $pane pane is never smaller or on more pages than the old square', ({ width, height, content }) => {
        const layout = buildInquiryPaneLayout(width, height, content);
        const square = buildInquiryPaneLayout(BASE_SIZE, BASE_SIZE, content);
        expect(layout.scale).toBeGreaterThanOrEqual(Math.min(width, height) / BASE_SIZE);
        expect(corpusPages(layout, content.corpus)).toBeLessThanOrEqual(corpusPages(square, content.corpus));
        expect(buildMinimapTickLayout(content.scenes, layout.minimap, 0).pageCount)
            .toBeLessThanOrEqual(buildMinimapTickLayout(content.scenes, square.minimap, 0).pageCount);
    });

    it.each(cases)('$book in the $pane pane stays inside the pane without overlaps', ({ width, height, content }) => {
        const layout = buildInquiryPaneLayout(width, height, content);
        const { viewBox, corpus } = layout;
        const right = viewBox.x + viewBox.width;
        const bottom = viewBox.y + viewBox.height;
        expect(viewBox.width * layout.scale).toBeCloseTo(width, 6);
        expect(viewBox.height * layout.scale).toBeCloseTo(height, 6);
        expect(viewBox.x + right).toBeCloseTo(0, 6);
        expect(layout.textFloor * layout.scale).toBeCloseTo(MINIMUM_TEXT_PX, 6);
        expect(layout.answerWidth).toBeLessThan(viewBox.width);

        const minimap = buildMinimapTickLayout(content.scenes, layout.minimap, 0);
        expect(minimap.length).toBeLessThan(viewBox.width);
        expect(layout.minimapY + getMinimapTopTickY(minimap.rowCount)).toBeGreaterThanOrEqual(viewBox.y);

        const wheelBottom = SCENE_DOSSIER_CANVAS_Y + SCENE_DOSSIER_FOCUS_RADIUS;
        if (corpus.arrangement === 'columns') {
            expect(corpus.top + (corpus.rows - 1) * CORPUS_COLUMN_STEP + CC_PAGE_BASE_SIZE).toBeLessThan(bottom);
            expect(corpus.outerEdge).toBeLessThan(right);
            for (const slot of packCorpusColumns(content.corpus, corpus.rows, corpus.sideWidth, layout.textFloor).flat()) {
                expect(corpus.outerEdge - slot.distance - CC_PAGE_BASE_SIZE).toBeGreaterThan(SCENE_DOSSIER_WIDTH / 2);
            }
        } else {
            expect(corpus.headingY - layout.textFloor / 2).toBeGreaterThanOrEqual(wheelBottom);
            expect(corpus.top + (corpus.rows - 1) * CORPUS_COLUMN_STEP + CC_PAGE_BASE_SIZE).toBeLessThan(bottom);
            expect(corpus.columns * CORPUS_COLUMN_STEP).toBeLessThan(viewBox.width);
        }
        expect(wheelBottom).toBeLessThan(bottom);
    });

    it.each([[352, 352], [400, 400], [1532, 479]])('keeps room for a long answer above the wheel at %i by %i', (width, height) => {
        const { minimapY, textFloor } = buildInquiryPaneLayout(width, height, BOOKS.medium);
        const heroSize = Math.max(PREVIEW_HERO_SIZE, textFloor);
        const answerTop = minimapY + 60 + footerGrowth(textFloor);
        const sixLines = 6 * PREVIEW_HERO_LINE_HEIGHT * heroSize / PREVIEW_HERO_SIZE;
        expect(answerTop + sixLines).toBeLessThan(ZONE_TOP);
    });

    it.each([[1, 1], [20, 160], [60, 60], [60, 900], [100, 60], [900, 20], [120, 120]])('draws every book in a pane that a dragged split leaves at %i by %i', (width, height) => {
        for (const content of Object.values(BOOKS)) {
            const layout = buildInquiryPaneLayout(width, height, content);
            expect(layout.corpus.rows).toBeGreaterThan(0);
            expect(Number.isFinite(corpusPages(layout, content.corpus))).toBe(true);
        }
    });

    it('puts the corpus beside the wheel in a wide pane and under it in a tall one', () => {
        const arrangement = (pane: string, book: string): string =>
            buildInquiryPaneLayout(...PANES[pane], BOOKS[book]).corpus.arrangement;
        for (const pane of ['ultrawide', 'hd', 'laptop', 'short']) expect(arrangement(pane, 'medium')).toBe('columns');
        for (const pane of ['tall', 'sidebar', 'halfLaptop']) expect(arrangement(pane, 'medium')).toBe('rows');
    });

    it('draws an ordinary book at least 40% larger on a laptop, an ultrawide and a tall pane', () => {
        for (const pane of ['laptop', 'ultrawide', 'tall']) {
            const [width, height] = PANES[pane];
            const { scale } = buildInquiryPaneLayout(width, height, BOOKS.medium);
            expect(scale / (Math.min(width, height) / BASE_SIZE)).toBeGreaterThan(1.4);
        }
    });

    it('turns fewer pages of a 1,000 scene book when the pane has room', () => {
        const layout = buildInquiryPaneLayout(...PANES.ultrawide, BOOKS.huge);
        expect(buildMinimapTickLayout(1000, layout.minimap, 0).pageCount).toBe(2);
        expect(corpusPages(layout, BOOKS.huge.corpus)).toBe(1);
    });
});

describe('Inquiry corpus packing', () => {
    const groups = BOOKS.severalClasses.corpus;
    const everyEntry = groups.flatMap((group, index) => Array.from({ length: group.count }, (_, entry) => `${index}:${entry}`));

    it('keeps every entry once and in order in columns', () => {
        const slots = packCorpusColumns(groups, 12, 200, 12).flat();
        expect(slots.flatMap(slot => Array.from({ length: slot.count }, (_, i) => `${slot.group}:${slot.start + i}`))).toEqual(everyEntry);
    });

    it('keeps every entry once and in order in rows, with no two cells sharing a place', () => {
        const pages = packCorpusRows(groups, 14, 4, 20);
        expect(pages.length).toBeGreaterThan(1);
        const entries = pages.flat().filter(slot => slot.entry !== null);
        expect(entries.map(slot => `${slot.group}:${slot.entry}`)).toEqual(everyEntry);
        for (const page of pages) {
            expect(new Set(page.map(slot => `${slot.row}:${slot.column}`)).size).toBe(page.length);
            expect(page.every(slot => slot.row < 4 && slot.column < 14)).toBe(true);
            // Each page names the class it opens with.
            expect(page[0].entry).toBeNull();
        }
    });

    it('leaves a single class unlabelled in rows, because the heading names it', () => {
        expect(packCorpusRows(scenes(30), 10, 4, 12).flat().every(slot => slot.entry !== null)).toBe(true);
    });
});
