import { describe, expect, it } from 'vitest';
import { timelineTextSizes } from '../../utils/readability';
import { BEAT_TEXT_RADIUS, CHAPTER_LANE_INSET, NARRATIVE_BEAT_LABEL_FONT_SIZE_PX } from '../layout/LayoutConstants';
import { renderNarrativeChapterMarkers } from './ChapterMarkers';

/** `count` chapters spread evenly round the wheel, with a part at the top if asked. */
function badges(count: number, parts: number[] = []) {
    const scenes = Array.from({ length: count }, (_, i) => `Book/${i + 1}.md`);
    const svg = renderNarrativeChapterMarkers({
        markers: scenes.map((path, i) => ({ title: `Chapter ${i + 1}`, resolvedScenePath: path })) as never, // SAFE: only these fields are read
        boundaryGeometryByScenePath: new Map(scenes.map((path, i) => [path, { startAngle: i * 2 * Math.PI / count, outerR: 750 }])),
        partMarkers: parts.map(startAngle => ({ startAngle, tooltip: 'Part One' })),
    });
    const places = Array.from(svg.matchAll(/ert-chapter-marker rt[^>]*translate\(([-\d.]+), ([-\d.]+)\)/g), m => [Number(m[1]), Number(m[2])]);
    return { svg, places };
}

describe('chapter badges on a crowded wheel', () => {
    it('clears large beat names even at the inside corner of a combined badge', () => {
        const { places } = badges(72, [0]);
        const innerEdge = Math.hypot(...places[0]) - Math.hypot(17, 9);
        const baseline = BEAT_TEXT_RADIUS - CHAPTER_LANE_INSET + 3;
        const size = NARRATIVE_BEAT_LABEL_FONT_SIZE_PX * timelineTextSizes('follow', 32).labelScale;
        expect(innerEdge - baseline - size).toBeGreaterThan(2);
    });

    it.each([72, 1000])('keeps %i chapter and part markers on one arc at all four edges', count => {
        const { places } = badges(count, [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]);
        const radius = Math.hypot(...places[0]);
        expect(radius).toBeGreaterThan(770);
        for (const [x, y] of places) {
            expect(Math.abs(Math.hypot(x, y) - radius)).toBeLessThan(0.01);
            expect(Math.abs(x) + 17).toBeLessThan(800);
            expect(Math.abs(y) + 9).toBeLessThan(800);
        }
        for (const side of [-1, 1]) {
            expect(places.filter(([, y]) => y === side * radius)).toHaveLength(1);
            expect(places.filter(([x]) => x === side * radius)).toHaveLength(1);
        }
    });

    it('keeps every badge when they have room', () => {
        const { svg, places } = badges(72, [0]);
        expect(places).toHaveLength(72);
        expect(svg).toContain('width="18" height="18"');
        expect(svg).toContain('width="34" height="18"');
        expect(svg).toContain('>P•C<');
        expect(places[0][0] + 17).toBeLessThan(800);
        for (const [x, y] of places) expect(Math.max(Math.abs(x), Math.abs(y)) + 9).toBeLessThan(800);
    });

    it('keeps badges from overlapping, and every chapter name in a tooltip', () => {
        const { svg, places } = badges(1000);
        expect(places.length).toBeGreaterThan(200);
        expect(places.length).toBeLessThan(330);
        // The badges are upright 18px squares.
        places.forEach(([x, y], i) => places.slice(i + 1).forEach(([nx, ny]) => {
            expect(Math.max(Math.abs(nx - x), Math.abs(ny - y))).toBeGreaterThan(17.9);
        }));
        for (let i = 1; i <= 1000; i++) expect(svg).toMatch(new RegExp(`Chapter: Chapter ${i}(?!\\d)`));
    });

    it('never drops a part for a chapter beside it', () => {
        const { svg } = badges(1000, [0.001]);
        expect(svg).toContain('>P<');
        expect(svg).toContain('width="18" height="18"');
        expect(svg).toContain('Part One');
    });
});
