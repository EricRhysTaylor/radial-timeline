import { describe, expect, it } from 'vitest';
import { normalizeReadability, timelineTextSizes, windowZoom } from './readability';
import { SVG_SIZE } from '../renderer/layout/LayoutConstants';
import { renderNarrativeChapterMarkers } from '../renderer/components/ChapterMarkers';

describe('timeline readability', () => {
    it('keeps Normal as the default and moves existing Large users to Follow Obsidian', () => {
        expect(normalizeReadability(undefined)).toBe('normal');
        expect(normalizeReadability('unknown')).toBe('normal');
        expect(normalizeReadability('normal')).toBe('normal');
        expect(normalizeReadability('large')).toBe('follow');
        expect(normalizeReadability('follow')).toBe('follow');
    });

    it('keeps Normal fixed and never shrinks below it', () => {
        const normal = { title: 19, labelScale: 1 };
        expect(timelineTextSizes('normal', 32)).toEqual(normal);
        for (const px of [12, 16, NaN, Infinity]) {
            expect(timelineTextSizes('follow', px)).toEqual(normal);
        }
    });

    it('tracks the native font before capping titles and smaller labels separately', () => {
        expect(timelineTextSizes('follow', 18)).toEqual({ title: 21.375, labelScale: 1.125 });
        const at19 = timelineTextSizes('follow', 19);
        expect(at19.labelScale).toBe(1.15);
        expect(at19.title).toBeLessThan(22.8);
        expect(timelineTextSizes('follow', 20)).toEqual({ title: 22.8, labelScale: 1.15 });
        expect(timelineTextSizes('follow', 36)).toEqual(timelineTextSizes('follow', 20));
    });

    it('reads each window\'s own zoom, and nothing below normal or on iPad', () => {
        const zoomed = (factor: number) => ({ electronWindow: { webContents: { getZoomFactor: () => factor } } }) as unknown as Window; // SAFE: only the zoom is read
        expect(windowZoom(zoomed(1.728))).toBe(1.728);
        expect(windowZoom(zoomed(0.8))).toBe(1);
        expect(windowZoom({} as Window)).toBe(1); // SAFE: an iPad window has no Electron window
        // Font size and zoom multiply under one limit.
        expect(timelineTextSizes('follow', 17 * windowZoom(zoomed(1.095))).title).toBeCloseTo(22.1, 1);
        expect(timelineTextSizes('follow', 18 * windowZoom(zoomed(1.728))).title).toBe(22.8);
    });

    it('limits the title band on a crowded wheel without shrinking the dates', () => {
        expect(timelineTextSizes('follow', 26, 85)).toEqual({ title: 20.4, labelScale: 1.15 });
        expect(timelineTextSizes('follow', 26, 60).title).toBe(19);
    });

    it('keeps combined chapter badges inside both sides of the wheel', () => {
        for (const angle of [0, Math.PI]) {
            const svg = renderNarrativeChapterMarkers({
                markers: [{ sourceType: 'Scene', title: 'One', resolvedScenePath: '1.md', resolvedTimelinePosition: 0 }],
                partMarkers: [{ startAngle: angle, tooltip: 'Part I' }],
                boundaryGeometryByScenePath: new Map([['1.md', { startAngle: angle, outerR: 758 }]])
            });
            expect(svg).toContain('P•C');
            const x = Number(/translate\(([-\d.]+),/.exec(svg)?.[1]);
            const width = Number(/<rect [^>]*\bwidth="([\d.]+)"/.exec(svg)?.[1]);
            expect(Math.sign(x)).toBe(angle ? -1 : 1);
            expect(Math.abs(x) + width / 2).toBe(SVG_SIZE / 2 - 1);
        }
    });
});
