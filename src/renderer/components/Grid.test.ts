import { describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import type { TimelineItem } from '../../types';
import { STAGES_FOR_GRID, STATUSES_FOR_GRID } from '../../utils/constants';
import { computeGridData } from '../utils/GridData';
import { renderCenterGrid } from './Grid';
import { SHIPPED_STATUS_LOOKS, statusLooks } from '../utils/statusLook';
import { GRID_CELL_BASE, GRID_CELL_WIDTH_EXTRA, GRID_CELL_GAP_X, GRID_CELL_GAP_Y } from '../layout/LayoutConstants';

const COLORS = {
    Zero: '#8b5cf6',
    Author: '#5b8def',
    House: '#f97316',
    Press: '#22c55e',
};

function scene(path: string, stage: string, status: string): TimelineItem {
    return {
        path,
        itemType: 'Scene',
        date: '',
        'Publish Stage': stage,
        status,
    };
}

function renderGrid(scenes: TimelineItem[], hours = 0, count?: number, looks = SHIPPED_STATUS_LOOKS): string {
    const data = computeGridData(scenes);
    return renderCenterGrid({
        statusesForGrid: [...STATUSES_FOR_GRID],
        stagesForGrid: [...STAGES_FOR_GRID],
        gridCounts: data.gridCounts,
        gridSceneNames: data.gridSceneNames,
        gridStageStates: data.gridStageStates,
        isBookComplete: data.isBookComplete,
        PUBLISH_STAGE_COLORS: COLORS,
        looks,
        currentYearLabel: '2026',
        estimatedTotalScenes: count ?? data.estimatedTotalScenes,
        totalRuntimeSeconds: hours * 3600,
        startXGrid: 0,
        startYGrid: 0,
        cellWidth: Math.round(GRID_CELL_BASE * 1.5) + GRID_CELL_WIDTH_EXTRA,
        cellHeight: GRID_CELL_BASE,
        cellGapX: GRID_CELL_GAP_X,
        cellGapY: GRID_CELL_GAP_Y,
        headerY: -10,
        stageTooltips: {},
        statusTooltips: {},
    });
}

describe('renderCenterGrid', () => {
    it('paints each status as its scenes are, with a count that reads on it', () => {
        const scenes = [scene('1.md', 'Author', 'Complete'), scene('2.md', 'Author', 'Todo'), { ...scene('3.md', 'Author', 'Todo'), due: '2001-01-01' }];
        const shipped = renderGrid(scenes);
        expect(shipped).toContain('fill="#5b8def" fill-opacity="1"');
        expect(shipped).toContain('fill="var(--rt-color-due, #d05e5e)" fill-opacity="1"');
        const chosen = renderGrid(scenes, 0, undefined, statusLooks({ statusPatterns: { Completed: 'signal' }, statusColors: { Due: '#101010' } }));
        expect(chosen).toContain('fill="url(#plaidCompletedAuthor)" fill-opacity="1"');
        expect(chosen).toMatch(/fill="#101010" fill-opacity="1"[^]*?class="grid-cell-count" color="var\(--ert-color-white\)">1</);
    });

    it('keeps the footer on one row when the labels fit', () => {
        const grid = renderGrid([scene('1.md', 'Zero', 'Todo')], 6, 61);
        expect(grid).toMatch(/<text x="0" y="120" text-anchor="start"[^>]+>6:00:00</);
        expect(grid).toMatch(/<text x="174" y="120" text-anchor="end"[^>]+>2026\/\/61</);
    });

    it.each([[100, 1000], [1089, 12345]])('separates %i hours from the %i scene count', (hours, count) => {
        const grid = renderGrid([scene('1.md', 'Zero', 'Todo')], hours, count);
        expect(grid).toContain('<text x="87" y="120" text-anchor="middle"');
        expect(grid).toContain(`>${hours}:00:00</text>`);
        expect(grid).toContain(`<text x="87" y="148" text-anchor="middle" dominant-baseline="alphabetic" class="center-key-text">2026//${count}</text>`);
    });

    it('keeps the estimator hit area on the runtime row of a crowded footer', () => {
        const grid = renderGrid([scene('1.md', 'Zero', 'Todo')], 0, 1000);
        expect(grid).toContain('rt-runtime-missing');
        expect(grid).toContain('<rect x="0" y="100" width="174" height="26"');
        expect(grid).toContain('>Runtime</text>');
        expect(grid).toContain('y="148" text-anchor="middle"');
    });

    it('reserves full width for the Japanese estimator label on a long book', () => {
        const language = vi.spyOn(obsidian, 'getLanguage').mockReturnValue('ja');
        try {
            const grid = renderGrid([scene('1.md', 'Zero', 'Todo')], 0, 1000);
            expect(grid).toContain('>ランタイム</text>');
            expect(grid).toContain('y="148" text-anchor="middle"');
        } finally {
            language.mockRestore();
        }
    });

    it('offers the Runtime Estimator when the book has no runtimes, instead of "No Data"', () => {
        const svg = renderGrid([scene('1.md', 'Zero', 'Todo')]);
        expect(svg).toContain('rt-runtime-missing');
        expect(svg).toContain('>Runtime</text>');
        expect(svg).toContain('Click to estimate them for this book.');
        expect(svg).not.toContain('No Data');
    });

    it('does not show stage-complete or book-complete icons when one Press scene skips ahead', () => {
        const svg = renderGrid([
            scene('1.md', 'Zero', 'Todo'),
            scene('2.md', 'Author', 'Complete'),
            scene('3.md', 'Press', 'Complete'),
        ]);

        expect(svg).not.toContain('Book Complete');
        expect(svg).not.toContain('icon-smile');
        expect(svg).not.toContain('rt-grid-cell-complete');
    });

    it('fills a completed row with that row color before final book completion', () => {
        const svg = renderGrid([
            scene('1.md', 'Zero', 'Complete'),
            scene('2.md', 'Author', 'Todo'),
        ]);

        expect(svg).toContain('Zero stage complete');
        expect(svg).toContain('icon-bookmark-check');
        expect(svg).toContain(`fill="${COLORS.Zero}"`);
        expect(svg).not.toContain('Book Complete');
        expect(svg).not.toContain('icon-smile');
    });

    it('uses Press smile completion only when every scene is Press complete', () => {
        const svg = renderGrid([
            scene('1.md', 'Press', 'Complete'),
            scene('2.md', 'Press', 'Complete'),
        ]);

        expect(svg).toContain('Book Complete');
        expect(svg).toContain('icon-smile');
        expect(svg).toContain(`fill="${COLORS.Press}"`);
    });
});
