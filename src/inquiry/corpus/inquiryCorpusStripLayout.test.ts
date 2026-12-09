import { describe, expect, it } from 'vitest';
import { CC_BOTTOM_MARGIN, CC_PAGE_BASE_SIZE, SCENE_DOSSIER_WIDTH, VIEWBOX_MAX } from '../constants/inquiryLayout';
import type { CorpusCcGroup } from '../types/inquiryViewTypes';
import { buildCorpusStripLayout } from './inquiryCorpusStripLayout';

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

describe('Inquiry corpus columns', () => {
    it('wraps a single large class across both sides and mirrors the inward column order', () => {
        const group = corpusGroup('scene', 205);
        const layout = buildCorpusStripLayout([group], 0);
        const right = [...new Set(layout.placements.filter(item => item.x > 0).map(item => item.x))];
        const left = [...new Set(layout.placements.filter(item => item.x < 0).map(item => item.x))];

        expect(layout.pageWidth).toBe(CC_PAGE_BASE_SIZE);
        expect(left.length).toBeGreaterThan(1);
        expect(left).toEqual(right.slice(0, left.length).map(x => -x - layout.pageWidth));
        expect(layout.placements.map(({ entry }) => entry)).toEqual(group.items);
        expect(layout.classLayouts.map(item => item.side)).toEqual(['right', 'left']);

        for (const item of layout.placements) {
            const innerEdge = item.x < 0 ? -(item.x + layout.pageWidth) : item.x;
            expect(innerEdge).toBeGreaterThan(SCENE_DOSSIER_WIDTH / 2);
            expect(layout.top + item.y + layout.pageHeight).toBeLessThanOrEqual(VIEWBOX_MAX - CC_BOTTOM_MARGIN);
        }
    });

    it('slices overcrowded columns into pages without dropping entries or changing their order', () => {
        const groups = [corpusGroup('outline', 24), corpusGroup('scene', 450)];
        const first = buildCorpusStripLayout(groups, 0);
        const last = buildCorpusStripLayout(groups, 999);
        expect(first.pageCount).toBe(2);
        expect(last.page).toBe(1);
        expect(last.pageWidth).toBe(first.pageWidth);
        expect([...first.placements, ...last.placements].map(({ entry }) => entry.entryKey))
            .toEqual(groups.flatMap(group => group.items.map(entry => entry.entryKey)));
    });

    it('keeps a small corpus in a single right column with no pager', () => {
        const layout = buildCorpusStripLayout([corpusGroup('scene', 15)], 0);
        expect(layout.pageCount).toBe(1);
        expect(new Set(layout.placements.map(item => item.x))).toEqual(new Set([layout.anchorRightX]));
    });
});
