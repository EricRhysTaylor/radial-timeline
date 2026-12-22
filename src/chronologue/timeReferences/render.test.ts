import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimelineItem } from '../../types';
import { computeChronologueLayout } from '../../renderer/utils/SceneLayout';
import { referenceDirection, renderTimeReferenceMarkers } from './render';
import { referenceCountLift, referenceCountReach, referenceCountSize, referenceRingGeometry } from './layout';
import { readTimeReferences } from './model';
import { renderRings } from '../../renderer/renderers/RingRenderer';

vi.mock('../../renderer/utils/FontMetricsCache', () => ({ estimateBeatLabelWidth: (title: string) => title.length * 8 }));
vi.mock('../../renderer/utils/subplotColors', () => ({ readSubplotColor: () => '#996699' }));
afterEach(() => vi.unstubAllGlobals());

/** How far 19-unit scene titles reach in from a ring's outer edge: the 22-unit inset and their descenders. */
const TITLE_DEPTH = 22 + 19 * .2;
const start = -Math.PI / 2, end = 3 * Math.PI / 2;
const source = (subplot: string, dates = ['1952']): TimelineItem => ({ path: '12.md', title: '12 Source', date: '', when: new Date('2026-10-14T12:00:00'), subplot,
    rawFrontmatter: { When: '2026-10-14', 'Time References': dates.map((When, i) => ({ Label: `A <memory> ${i}`, When, Kind: 'recollection' })) } });
const render = (dates: string[], inner = 400, outer = 460) => {
    const items = [source('History', dates)], layout = computeChronologueLayout(inner, outer, start, end, items);
    return renderTimeReferenceMarkers(items, layout.positions, layout.slots, inner, outer, 0, TITLE_DEPTH);
};
/** The one mark's center, its count's center and the count's size. Its baseline is dropped .35 of its size to center it. */
const countOf = (markup: string) => {
    const size = Number(markup.match(/--ert-reference-count-size: ([^p]+)px/)![1]);
    const mark = markup.match(/<g class="ert-time-reference"[^>]*data-reference-x="([^"]+)" data-reference-y="([^"]+)"/)!.slice(1).map(Number);
    const text = markup.match(/<text class="ert-time-reference-count" x="([^"]+)" y="([^"]+)" text-anchor="middle">2<\/text>/)!.slice(1).map(Number);
    return { mark, count: [text[0], text[1] - size * .35], size };
};
describe('reference occurrences across actual ring layouts', () => {
    it.each(['fill', 'sequence'])('renders references once on All Scenes while preserving subplot scenes: %s', subplotAlignment => {
        vi.stubGlobal('activeDocument', {});
        const scenes = [source('Family', ['1952', '2040']), source('History', ['1952', '2040'])].map(item => ({ ...item, actNumber: 1 }));
        const plugin = { settings: { currentMode: 'chronologue', subplotAlignment, actCount: 1 }, openScenePaths: new Set() };
        const foregroundElements: string[] = [], referenceElements: string[] = [];
        const scenesMarkup = renderRings({ plugin: plugin as never, scenes, actsToRender: 1, sortByWhen: true,
            isChronologueMode: true, forceChronological: true, masterSubplotOrder: ['Main Plot', 'Family', 'History'],
            subplotColorFor: () => '#996699',
            ringStartRadii: [200, 400, 600], ringWidths: [200, 200, 200],
            scenesByActAndSubplot: { 0: { Family: [scenes[0]], History: [scenes[1]] } },
            PUBLISH_STAGE_COLORS: { Zero: '#996699' }, beatLabelFontSize: 13, foregroundElements, referenceElements });
        const foreground = foregroundElements.join('');
        const markup = scenesMarkup + foreground + referenceElements.join('');
        expect(scenesMarkup).not.toContain('class="ert-time-reference"');
        // References paint in their own layer, above the Chronologue overlays; the foreground keeps the titles.
        expect(foreground).not.toContain('ert-time-reference');
        expect(foreground.match(/<use href="#scene-title-/g)).toHaveLength(3);
        expect(scenesMarkup.match(/<defs><text id="scene-title-/g)).toHaveLength(3);
        // Clip the painted instance outside its shadow tree so Chromium resolves
        // the scene path. The source remains in its scene group for live updates.
        const paintedTitles = [...foreground.matchAll(/<use href="#scene-title-([^"]+)" clip-path="url\(#clip-([^)]+)\)"/g)];
        expect(paintedTitles).toHaveLength(3);
        // Each painted title carries its scene id so Shift can light it with the scene.
        expect(foreground.match(/class="rt-scene-title-use" data-scene-id="/g)).toHaveLength(3);
        for (const match of paintedTitles) {
            expect(match[1]).toBe(match[2]);
            expect(scenesMarkup).toContain(`<clipPath id="clip-${match[1]}">`);
        }
        expect(markup.match(/class="ert-time-reference"/g)).toHaveLength(2);
        expect(markup.match(/class="ert-time-reference-origin"/g)).toHaveLength(1);
        expect(markup.match(/class="rt-scene-group/g)).toHaveLength(3);
        // Every scene group carries the color its subplot paints with, for hover, drag and synopsis readers.
        expect(scenesMarkup.match(/data-subplot-color="#996699"/g)).toHaveLength(3);
        const occurrences = [...markup.matchAll(/<g class="ert-time-reference"[^>]*data-ring="(\d+)"/g)];
        expect(occurrences.map(match => match[1])).toEqual(['2', '2']);
        expect(markup).toContain('12 · Source');
        expect(markup).toContain('A &lt;memory&gt;');
        expect(markup).not.toContain('aria-label=');
    });
    it('runs each route along its date mark\'s own radius, with separate explicit seam terminals', () => {
        const markup = render(['1952', '2040']);
        // Earlier at the marks' base radius, Later at its small lift; neither climbs to another track and back.
        expect(markup).toContain(' A 414.4 414.4 ');
        expect(markup).not.toContain(' A 420.4 420.4 ');
        expect(markup).not.toContain(' A 440.8 440.8 ');
        expect(markup.match(/class="ert-time-reference-connector ert-time-reference-break"/g)).toHaveLength(2);
        expect(markup.match(/class="ert-time-reference-connector ert-time-reference-break ert-time-reference-casing"/g)).toHaveLength(2);
        expect(markup).toContain('Earlier · 1952');
        expect(markup).toContain('Later · 2040');
        expect(markup).not.toMatch(/NaN|Infinity/);
    });
    it('makes one source circle per scene a button holding every reference it declares, in declared order', () => {
        const markup = render(['2040', '1952', '1952']);
        const origins = [...markup.matchAll(/<g class="ert-time-reference-origin" data-reference-keys="([^"]+)"[^>]*>/g)];
        expect(origins).toHaveLength(1);
        expect(origins[0][0]).toContain('role="button" tabindex="0"');
        const unescape = (text: string) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
        const keys = JSON.parse(unescape(origins[0][1])) as string[];
        // Its dates span two slots (Later, then Earlier); the circle still lists all three, as declared.
        expect(keys.map(key => (JSON.parse(key) as unknown[])[1])).toEqual([0, 1, 2]);
        expect(markup).toMatch(/<g class="ert-time-reference-origin"[^>]*>[^]*?<circle class="ert-time-reference-hit"/);
    });
    it('groups same-date references into one actionable marker', () => {
        const markup = render(Array(5).fill('1952'), 400, 520);
        expect(markup.match(/class="ert-time-reference-mark"/g)).toHaveLength(1);
        expect(markup.match(/class="ert-time-reference"/g)).toHaveLength(1);
        // One shared source/date route, plus its seam break, rather than five coincident paths.
        expect(markup.match(/class="ert-time-reference-connector"/g)).toHaveLength(1);
        for (let i = 0; i < 5; i++) expect(markup).toContain(`A &lt;memory&gt; ${i}`);
    });
    it('aligns earlier and later markers on the same baseline', () => {
        const markup = render(['1952', '2040']);
        const ends = Array.from(markup.matchAll(/<g class="ert-time-reference"[^>]*data-reference-x="([^"]+)" data-reference-y="([^"]+)"/g), m => m.slice(1).map(Number));
        expect(ends).toHaveLength(2);
        const radii = ends.map(([x, y]) => Math.hypot(x, y));
        // A size and a half off the ring's inner edge (size 9.6 in a 60-unit ring), clear of the backdrop ring.
        expect(radii[0]).toBeCloseTo(414.4);
        expect(radii[1]).toBeCloseTo(radii[0]);
        expect(markup).not.toContain('ert-time-reference-halo');
        expect(markup).toContain('d="M22 12h-2.48');
        // Each Earlier and Later label runs through its mark's radius, its letters centered on it.
        // Centered by dy, not dominant-baseline, which WebKit (iPad) ignores on text that follows a path.
        const labels = Array.from(markup.matchAll(/<text class="ert-time-reference-range"[^>]*dy="0\.39em"[^>]*><textPath href="#([^"]+)"/g), m => m[1]);
        expect(labels).toHaveLength(2);
        expect(markup).not.toContain('dominant-baseline');
        const labelRadii = labels.map(id => Number(markup.match(new RegExp(`<path id="${id}" d="M [^A]+ A ([0-9.]+) `))![1]));
        expect(labelRadii[0]).toBeCloseTo(radii[0]);
        expect(labelRadii[1]).toBeCloseTo(radii[1]);
    });
    it('ends in a hollow source circle and hollow arrowheads over casings, with upright lower-half source text', () => {
        const markup = render(['1952', '2040']);
        expect(markup.match(/<textPath /g)).toHaveLength(3);
        // The source circle is one size in radius, so its core stays open on the scene.
        const sourceMark = markup.match(/<circle class="ert-time-reference-source-mark" (cx="[^"]+" cy="[^"]+" r="([^"]+)")/);
        expect(Number(sourceMark![2])).toBeCloseTo(9.6);
        expect(markup).toContain(`<circle class="ert-time-reference-casing" ${sourceMark![1]}/><circle class="ert-time-reference-source-mark"`);
        // Every arrowhead lies on a casing of the same shape, all casings painted before the strokes.
        for (const mark of markup.matchAll(/<g class="ert-time-reference-mark"[^>]*>(.*?)<\/g>/g)) {
            const casings = Array.from(mark[1].matchAll(/<polygon class="ert-time-reference-casing" (points="[^"]+")/g), m => m[1]);
            const strokes = Array.from(mark[1].matchAll(/<polygon class="ert-time-reference-slice" (points="[^"]+")/g), m => m[1]);
            expect(strokes.length).toBeGreaterThan(0);
            expect(casings).toEqual(strokes);
            expect(mark[1].lastIndexOf('ert-time-reference-casing')).toBeLessThan(mark[1].indexOf('ert-time-reference-slice'));
        }
        expect(markup).not.toContain('<circle class="ert-time-reference-slice"');
        const label = markup.match(/class="ert-time-reference-origin-label"[^>]*><textPath href="#([^"]+)"/);
        const sourcePath = markup.match(new RegExp(`<path id="${label![1]}" d="([^"]+)"`));
        expect(sourcePath![1]).toContain(' A 424 424 0 0 0 ');
    });
    it('points each mark along the ring the way its date lies, doubled past the timeline and a diamond around the scene', () => {
        // Off the timeline: Earlier is a double arrowhead pointing back, Later a double pointing forward.
        const offRange = render(['1952', '2040']);
        const marks = Array.from(offRange.matchAll(/<g class="ert-time-reference-mark" data-direction="([^"]+)"( data-beyond="true")?>(.*?)<\/g>/g),
            m => ({ direction: m[1], beyond: Boolean(m[2]), shapes: m[3].match(/class="ert-time-reference-slice"/g)!.length }));
        expect(marks).toEqual([{ direction: 'back', beyond: true, shapes: 2 }, { direction: 'forward', beyond: true, shapes: 2 }]);
        // Within the timeline: before the scene, after it, and on its own day.
        const scene = (path: string, when: string, dates: string[] = []): TimelineItem => ({ path, title: path, date: when, when: new Date(`${when}T12:00:00`),
            whenHasClock: false, subplot: 'History', rawFrontmatter: { When: when, 'Time References': dates.map((When, i) => ({ Label: `Ref ${i}`, When, Kind: 'mention' })) } });
        const items = [scene('first.md', '2026-06-01'), scene('source.md', '2026-06-04', ['2026-06-02', '2026-06-04', '2026-06-06']), scene('last.md', '2026-06-07')];
        const layout = computeChronologueLayout(400, 460, start, end, items);
        const within = renderTimeReferenceMarkers(items, layout.positions, layout.slots, 400, 460, 0, TITLE_DEPTH);
        expect(Array.from(within.matchAll(/<g class="ert-time-reference-mark" data-direction="([^"]+)"(?: data-beyond="true")?>/g), m => m[1]))
            .toEqual(['back', 'both', 'forward']);
        expect(within).not.toContain('data-beyond');
        // A back arrowhead's tip leads counter-clockwise: at 3 o'clock it points up, a forward one down.
        const tipAt3 = (direction: 'back' | 'forward') => {
            const source = scene('s.md', '2026-06-04');
            const ref = readTimeReferences([{ Label: 'x', When: direction === 'back' ? '2026-06-01' : '2026-06-07', Kind: 'mention' }], 's.md').references[0];
            expect(referenceDirection(ref, source)).toBe(direction);
            const slot = { angle: 0, extent: 'within' as const, seam: start, clipped: false, references: [ref] };
            const markup = renderTimeReferenceMarkers([source], new Map([[0, layout.positions.get(1)!]]), [slot], 400, 460, 0, TITLE_DEPTH);
            const points = markup.match(/class="ert-time-reference-slice" points="([^"]+)"/)![1].split(' ').map(p => p.split(',').map(Number));
            return points[1][1] - points[0][1];
        };
        expect(tipAt3('back')).toBeLessThan(0);
        expect(tipAt3('forward')).toBeGreaterThan(0);
    });
    it('paints the reference layer after the Chronologue overlays and before the synopses', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/renderer/TimelineRenderer.ts'), 'utf8');
        const layer = source.indexOf('<g class="ert-time-reference-layer">');
        expect(layer).toBeGreaterThan(source.indexOf('svg += chronologueOverlaysHtml'));
        expect(layer).toBeGreaterThan(source.indexOf('svg += boundaryLabelsHtml'));
        expect(layer).toBeLessThan(source.indexOf('// Close static root container'));
    });
    it('draws every route in theme colors on a matching casing, never in the subplot color', () => {
        const markup = render(['1952', '1990-06-01', '2040'], 400, 520);
        // The stylesheet colors the line and its casing; nothing inline can bring back a fill-matched hue.
        expect(markup).not.toMatch(/stroke="|color-mix|rt-subplot-colors/);
        const lines = Array.from(markup.matchAll(/<path class="ert-time-reference-connector" ([^>]*)\/>/g), m => m[1]);
        const casings = Array.from(markup.matchAll(/<path class="ert-time-reference-connector ert-time-reference-casing" ([^>]*)\/>/g), m => m[1]);
        expect(lines.length).toBeGreaterThan(0);
        // Each casing shares its line's keys and route, and is painted first.
        expect(casings).toEqual(lines);
        expect(markup.indexOf('ert-time-reference-casing')).toBeLessThan(markup.indexOf('class="ert-time-reference-connector"'));
    });
    it('sets a count across the ring from its mark, out of the lane the next mark sits in', () => {
        const markup = render(['2026-10-14', '2026-10-14'], 400, 520);
        const { mark, count, size } = countOf(markup);
        // Size 10 in a 120-unit ring: clear of a selected mark's growth by 2 units, then half the number's own height.
        expect(size).toBeCloseTo(22);
        expect(Math.hypot(...count)).toBeCloseTo(Math.hypot(...mark) + 13.5 + size / 2 + 2, 1);
        expect(Math.atan2(count[1], count[0])).toBeCloseTo(Math.atan2(mark[1], mark[0]), 3);
    });
    it.each([72, 75, 80, 90, 120, 200])('keeps a count under the scene titles on a ring %i units thick', thickness => {
        const { count, size } = countOf(render(['2026-10-14', '2026-10-14'], 400, 400 + thickness));
        expect(size).toBeGreaterThan(13);
        // The digits reach .36 of their size out from their center, and their outline 2 units more.
        expect(Math.hypot(...count) + size * .36 + 2).toBeLessThanOrEqual(400 + thickness - TITLE_DEPTH + .01);
    });
    it('names each reference\'s own direction on a mark they share', () => {
        const markup = render(['2026-10-14', '2026-10-14']);
        expect(markup).toContain('data-directions="both both"');
        expect(render(['1952', '1986'])).toContain('data-directions="back back" data-extent="earlier"');
    });
    it.each([0, Math.PI])('keeps an upright two-digit count under the scene titles and off its mark at the sides of the ring: %f', angle => {
        for (const thickness of [75, 90, 120, 200]) {
            const { size: mark, base } = referenceRingGeometry(400, 400 + thickness);
            const reach = referenceCountReach(12, angle);
            const size = referenceCountSize(mark, thickness - TITLE_DEPTH, reach);
            // Upright digits lie across the ring here: two of them, .64 of the size each, and a 2-unit outline.
            const center = base + referenceCountLift(mark, size, reach), half = size * .64 + 2;
            expect(center + half).toBeLessThanOrEqual(400 + thickness - TITLE_DEPTH + .01);
            expect(center - half).toBeGreaterThanOrEqual(base + mark * 1.35 - .01);
        }
    });
    it('never draws a count smaller than 13 units, however thin the ring', () => {
        for (const thickness of [40, 60, 66]) expect(countOf(render(['2026-10-14', '2026-10-14'], 400, 400 + thickness)).size).toBe(13);
    });
    it('leaves out an Earlier label where a date mark sits in its stretch, and shows the group\'s count instead', () => {
        const scene = (path: string, when: string, dates: string[] = []): TimelineItem => ({ path, title: path, date: when, when: new Date(`${when}T12:00:00`),
            whenHasClock: false, subplot: 'History', rawFrontmatter: { When: when, 'Time References': dates.map((When, i) => ({ Label: `Ref ${i}`, When, Kind: 'mention' })) } });
        const book = (dates: string[]) => {
            const items = [scene('first.md', '2026-06-01'), scene('source.md', '2026-06-04', dates), scene('last.md', '2026-06-07')];
            const layout = computeChronologueLayout(400, 460, start, end, items);
            return renderTimeReferenceMarkers(items, layout.positions, layout.slots, 400, 460, 0, TITLE_DEPTH);
        };
        // Nothing beside the Earlier group: its label shows, and takes the place of a count.
        const clear = book(['1952', '1986']);
        expect(clear.match(/class="ert-time-reference-range"/g)).toHaveLength(1);
        expect(clear).not.toContain('class="ert-time-reference-count"');
        // The story's last day sits beside the group, where the label would run.
        const crowded = book(['1952', '1986', '2026-06-07']);
        expect(crowded).not.toContain('class="ert-time-reference-range"');
        expect(crowded).toContain('<desc>Earlier · 2 dates.');
        expect(crowded).toMatch(/data-extent="earlier"[^]*?<text class="ert-time-reference-count"[^>]*>2<\/text>/);
    });
    it('distinguishes multiple off-range dates from a same-date stack', () => {
        const markup = render(['1952', '1986', '1990']);
        expect(markup.match(/class="ert-time-reference-mark"/g)).toHaveLength(1);
        expect(markup).toContain('3 dates');
        for (const date of ['1952', '1986', '1990']) expect(markup).toContain(date);
    });
});
