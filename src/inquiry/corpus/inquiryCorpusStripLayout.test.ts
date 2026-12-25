import { describe, expect, it } from 'vitest';
import { BASE_SIZE, buildInquiryPaneLayout } from '../inquiryPaneLayout';
import { SCENE_DOSSIER_WIDTH } from '../constants/inquiryLayout';
import type { CorpusCcGroup } from '../types/inquiryViewTypes';
import { buildCorpusStripLayout, findCorpusStripPage } from './inquiryCorpusStripLayout';

function corpusGroup(className: string, count: number): CorpusCcGroup {
    return {
        key: className,
        className,
        count,
        mode: 'full',
        items: Array.from({ length: count }, (_, index) => {
            const id = className + '-' + (index + 1);
            return { id, entryKey: id, filePath: id + '.md', label: id, className, classKey: className, mode: 'full', isTarget: false };
        })
    };
}

const getLabel = (group: CorpusCcGroup): string => `${group.className.charAt(0).toUpperCase()}${group.count}`;

function stripArgs(classGroups: CorpusCcGroup[], [width, height]: [number, number], requestedPage = 0) {
    const pane = buildInquiryPaneLayout(width, height, {
        scenes: classGroups.reduce((total, group) => total + group.count, 0),
        corpus: classGroups.map(group => ({ count: group.count, label: getLabel(group) }))
    });
    return { classGroups, region: pane.corpus, textFloor: pane.textFloor, getLabel, requestedPage };
}

const SQUARE: [number, number] = [BASE_SIZE, BASE_SIZE];
const TALL: [number, number] = [532, 1177];

describe('Inquiry corpus columns', () => {
    it('wraps a single large class across both sides and mirrors the inward column order', () => {
        const group = corpusGroup('scene', 180);
        const args = stripArgs([group], SQUARE);
        const layout = buildCorpusStripLayout({ ...args, region: { ...args.region, rows: 24 } });
        const right = [...new Set(layout.placements.filter(item => item.x > 0).map(item => item.x))];
        const left = [...new Set(layout.placements.filter(item => item.x < 0).map(item => item.x))];

        expect(left.length).toBeGreaterThan(1);
        expect(left).toEqual(right.slice(0, left.length).map(x => -x - layout.pageWidth));
        expect(layout.placements.map(({ entry }) => entry)).toEqual(group.items);
        expect(layout.classLayouts.map(item => Math.sign(item.x))).toEqual([1, -1]);
        for (const item of layout.placements) {
            const innerEdge = item.x < 0 ? -(item.x + layout.pageWidth) : item.x;
            expect(innerEdge).toBeGreaterThan(SCENE_DOSSIER_WIDTH / 2);
        }
    });

    it('slices overcrowded columns into pages without dropping entries or changing their order', () => {
        const groups = [corpusGroup('outline', 24), corpusGroup('scene', 900)];
        const first = buildCorpusStripLayout(stripArgs(groups, SQUARE));
        expect(first.pageCount).toBeGreaterThan(1);
        const pages = Array.from({ length: first.pageCount }, (_, page) => buildCorpusStripLayout(stripArgs(groups, SQUARE, page)));
        expect(pages.flatMap(page => page.placements).map(({ entry }) => entry.entryKey))
            .toEqual(groups.flatMap(group => group.items.map(entry => entry.entryKey)));
        expect(buildCorpusStripLayout(stripArgs(groups, SQUARE, 999)).page).toBe(first.pageCount - 1);
    });

    it('keeps a small corpus in a single right column with no pager', () => {
        const layout = buildCorpusStripLayout(stripArgs([corpusGroup('scene', 15)], SQUARE));
        expect(layout.pageCount).toBe(1);
        expect(new Set(layout.placements.map(item => item.x)).size).toBe(1);
        expect(layout.placements[0].x).toBeGreaterThan(0);
    });
});

describe('Inquiry corpus rows', () => {
    it('names a single class in the heading and centers the rows under the wheel', () => {
        const group = corpusGroup('scene', 89);
        const layout = buildCorpusStripLayout(stripArgs([group], TALL));
        expect(layout.heading).toMatchObject({ arrangement: 'line', group });
        expect(layout.classLayouts).toEqual([]);
        const xs = layout.placements.map(item => item.x);
        expect(Math.min(...xs) + Math.max(...xs) + layout.pageWidth).toBeCloseTo(0, 6);
    });

    it('puts each class label on the row of its first icon when there are several', () => {
        const groups = [corpusGroup('outline', 2), corpusGroup('scene', 40), corpusGroup('character', 12)];
        const layout = buildCorpusStripLayout(stripArgs(groups, TALL));
        expect(layout.classLayouts.map(item => item.group.className)).toEqual(['outline', 'scene', 'character']);
        for (const label of layout.classLayouts) {
            const first = layout.placements.find(item => item.entry === label.group.items[0]);
            expect(first && first.y + layout.pageHeight / 2).toBe(label.y);
            expect(first && first.x).toBeGreaterThan(label.x);
        }
    });

    it('finds the page an entry moved to after a resize', () => {
        const groups = [corpusGroup('scene', 1000)];
        const args = stripArgs(groups, TALL);
        const page = findCorpusStripPage(args, 'scene-900');
        expect(page).toBeGreaterThan(0);
        expect(buildCorpusStripLayout({ ...args, requestedPage: page }).placements.map(({ entry }) => entry.entryKey)).toContain('scene-900');
    });
});
