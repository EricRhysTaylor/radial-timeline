import { wheelScale, wheelDetail } from '../../renderer/utils/wheelPixels';
import { sceneArcPath } from '../../renderer/components/SceneArcs';
import { syncUndatedSlice, wheelIndex } from '../../renderer/dom/SceneDOMIndex';
import { sceneTitleInset, TEXTPATH_START_NUDGE_PX, TEXTPATH_START_OFFSET_PX } from '../../renderer/layout/LayoutConstants';
import { createSceneTitleInk } from '../../renderer/utils/sceneTitleInk';
import { NORMAL_TITLE_SIZE, windowZoom } from '../../utils/readability';
import { getSegmentBoundaries } from './SceneTitleExpansion';

export { wheelScale } from '../../renderer/utils/wheelPixels';

type Detail = 'normal' | 'compact' | 'overview';
interface Section {
    act: number;
    ring: number;
    inner: number;
    outer: number;
    groups: SVGGElement[];
    length: number;
    sample: string;
}

function titleLetters(arc: number, character: number): number {
    return (arc - TEXTPATH_START_NUDGE_PX - TEXTPATH_START_OFFSET_PX) / character;
}

/** A scene must have room for both its own lettering and a legible target.
 * The first two limits are the same one- and four-letter cutoffs as before. */
export function titleCapacity(arc: number, character: number, scale: number): number {
    const letters = titleLetters(arc, character);
    const pixels = arc * scale;
    // Keep the seven-pixel overview floor. Four real glyphs can fit in
    // 22 CSS pixels on a tablet, including the scaled start offset.
    return Math.min(letters, 1 + (pixels - 7) / 5);
}

export function titleDetail(arc: number, character: number, scale = 1): Detail {
    return detail(titleCapacity(arc, character, scale));
}

function detail(capacity: number): Detail {
    return capacity < 1 ? 'overview' : capacity < 4 ? 'compact' : 'normal';
}

/** Fade the borders between overview and full detail. Quantize to avoid
 * restyling every wedge for fractional changes during a resize. */
export function dividerOpacity(capacity: number): number {
    return Math.round(24 * wheelDetail(capacity, 1, 4)) / 24;
}

/** The room a title has, measured where a normal title sits. Larger ones sit slightly deeper. */
function titleArc(g: SVGGElement): number {
    const d = g.dataset;
    const inset = Math.min(Number(d.titleInset), sceneTitleInset(NORMAL_TITLE_SIZE));
    return (Number(d.endAngleRaw) - Number(d.startAngleRaw)) *
        Math.max(Number(d.innerR), Number(d.outerR) - inset);
}

/** Use the book's own lettering, at its normal size: larger text never decides which titles
 * show. One text measurement per section, never per mouse move. */
function measureSections(svg: SVGSVGElement, sections: Section[]): Map<Section, number> {
    const title = svg.querySelector('.rt-scene-title');
    const style = title && svg.ownerDocument.defaultView?.getComputedStyle(title);
    const context = svg.ownerDocument.win.createEl('canvas').getContext('2d');
    if (context && style) context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const fallback = (parseFloat(style?.fontSize ?? '') || NORMAL_TITLE_SIZE) * 0.52;
    const enlarged = (parseFloat(style?.getPropertyValue('--ert-scene-title-size') ?? '') || NORMAL_TITLE_SIZE) / NORMAL_TITLE_SIZE;
    return new Map(sections.map(section => {
        const text = section.sample || 'Scene title';
        const width = (context?.measureText(text).width ?? 0) / Array.from(text).length || fallback;
        return [section, width / enlarged];
    }));
}

/** Larger titles take only the room a ring has. The tightest section that shows its titles
 * keeps the four letters that let them show, so growing never hides one. */
function sizeRingTitles(characters: Map<Section, number>, levels: Map<Section, Detail>, largest: number): void {
    const sizes = new Map<number, number>();
    for (const [section, character] of characters) {
        if (levels.get(section) !== 'normal') continue;
        const room = NORMAL_TITLE_SIZE * titleLetters(section.length / section.groups.length, character) / 4;
        sizes.set(section.ring, Math.min(sizes.get(section.ring) ?? largest, room));
    }
    for (const section of characters.keys()) {
        const size = sizes.get(section.ring) ?? largest;
        for (const group of section.groups) {
            group.querySelector<SVGElement>('.rt-scene-title')?.style.setProperty('--ert-scene-title-size', size.toFixed(2) + 'px');
        }
    }
}

/** Thin, continuous runs replace the barcode of individual appearances. Keep
 * each original character mark for hit testing, ring key inspection and hover. */
function simplifyLanes(svg: SVGSVGElement, scenes: Map<string, SVGGElement>): void {
    for (const lane of svg.querySelectorAll<SVGGElement>('.ert-character-lane')) {
        const radius = Number(lane.dataset.radius);
        let start = 0, end = 0, thickness = 0, d = '';
        const finish = () => {
            if (end > start) d += sceneArcPath(radius - thickness, radius + thickness, start, end);
        };
        for (const mark of lane.querySelectorAll<SVGPathElement>('.ert-character-lane-mark')) {
            const scene = scenes.get(mark.dataset.path ?? '');
            if (!scene) continue;
            const from = Number(scene.dataset.startAngleRaw);
            const half = mark.classList.contains('ert-character-lane-mark-pov') ? 1.75 : 1;
            if (Math.abs(from - end) > 1e-5 || half !== thickness) {
                finish();
                start = from;
                thickness = half;
            }
            end = Number(scene.dataset.endAngleRaw);
            mark.classList.add('ert-lane-detail');
        }
        finish();
        if (d) lane.appendChild(svg.ownerDocument.win.createSvg('path', { cls: 'ert-lane-runs', attr: { d } }));
    }
}

/** Draw only the quiet part of a dense act. The entire wedge underneath stays clickable. */
function numberRail(svg: SVGSVGElement, section: Section, segments: number): void {
    const squares = svg.querySelector('.rt-number-squares');
    if (!squares?.parentNode) return;
    const { inner, outer, act } = section;
    const { start, end } = getSegmentBoundaries(act, segments);
    const edge = inner + (outer - inner) * 0.68;
    const rail = svg.ownerDocument.win.createSvg('path', {
        cls: 'ert-density-rail', attr: { d: sceneArcPath(inner, edge, start, end) },
    });
    // The rail masks scene paint, never the editor outline, pin or numbers.
    const anchor = svg.querySelector('.ert-reference-markers') ?? squares;
    anchor.parentNode?.insertBefore(rail, anchor);
    const offset = (edge - outer) / 2;
    for (const square of squares.querySelectorAll<SVGGElement>(`.number-square-group[data-outer-ring="true"][data-act="${act}"]`)) {
        const angle = Number(square.dataset.startAngle);
        square.style.setProperty('--ert-rail-x', offset * Math.cos(angle) + 'px');
        square.style.setProperty('--ert-rail-y', offset * Math.sin(angle) + 'px');
    }
}

/** Keep one actual gap per crowded interval, including across the closing seam.
 * Only the Shift display changes. All original gap positions remain available. */
export function spaceShiftGaps(svg: SVGSVGElement, inner: number, outer: number, scale = 1): void {
    const gaps = svg.querySelectorAll<SVGTextElement>('.rt-discontinuity-marker');
    if (!gaps.length) return;
    // Leave room for four-digit badges at mid-ring and duration arcs outside.
    const middle = (inner + outer) / 2;
    const radius = outer - middle >= 44 ? outer - 14 : inner - 20;
    if (radius <= 0) return;
    const spacing = Math.max(36, 16 / scale) / radius;
    const ordered = Array.from(gaps, marker => {
        const x = Number(marker.getAttribute('x')), y = Number(marker.getAttribute('y'));
        return { marker, angle: Math.atan2(y, x) };
    }).sort((a, b) => a.angle - b.angle);
    const end = ordered[0].angle + 2 * Math.PI - spacing;
    let last = -Infinity;
    for (const { marker, angle } of ordered) {
        marker.classList.remove('ert-shift-gap-hidden', 'ert-shift-gap');
        if (angle - last < spacing || angle > end) {
            marker.classList.add('ert-shift-gap-hidden');
            continue;
        }
        marker.classList.add('ert-shift-gap');
        marker.style.setProperty('--ert-shift-gap-scale', String(radius / middle));
        last = angle;
    }
}

/** Only remove density-owned additions. Keep the original paths, scene
 * index, selection, search highlights and chronology intact. */
function clearDensity(svg: SVGSVGElement): void {
    delete svg.dataset.ertDensity;
    for (const node of svg.querySelectorAll('.ert-density-rail, .ert-runtime-ring-edge, .ert-lane-runs')) node.remove();
    for (const group of svg.querySelectorAll<SVGGElement>('[data-ert-detail]')) {
        delete group.dataset.ertDetail;
        group.style.removeProperty('--ert-compact-edge');
    }
    for (const square of svg.querySelectorAll<SVGGElement>('.ert-quiet-number')) {
        square.style.removeProperty('--ert-rail-x');
        square.style.removeProperty('--ert-rail-y');
        square.classList.remove('ert-quiet-number', 'ert-inner-number');
    }
    for (const name of ['ert-quiet-mark', 'ert-undated-slice', 'ert-readable-ring', 'ert-quiet-title',
        'ert-lane-detail', 'ert-shift-gap-hidden', 'ert-shift-gap']) {
        for (const el of svg.querySelectorAll('.' + name)) el.classList.remove(name);
    }
}

/** Keep the renderer’s original number choices on roomy wheels. On small
 * wheels thin that existing set further, starting at the top seam so the
 * final number survives. Open notes, search hits and lens badges still show. */
function numberSpacing(svg: SVGSVGElement, radius: number) {
    const index = wheelIndex(svg);
    const badges = Array.from(svg.querySelectorAll<SVGGElement>('.number-square-group[data-outer-ring="true"]'))
        .filter(b => !b.firstElementChild?.classList.contains('ert-number-thinned'))
        .map(badge => {
            // The rounded badge angle can put equal intervals on opposite
            // sides of a cutoff. Use the original, unrounded scene position.
            const id = badge.firstElementChild?.getAttribute('data-scene-id');
            const raw = id ? index.byId.get(id)?.group.getAttribute('data-start-angle-raw') : null;
            return { badge, angle: Number(raw ?? badge.dataset.startAngle) };
        })
        .sort((a, b) => b.angle - a.angle);
    return (scale: number) => {
        let last = Infinity;
        const gap = 28 / (radius * scale);
        const seam = badges.length ? badges[0].angle - Math.PI * 2 : 0;
        for (const { badge, angle } of badges) {
            const hide = badge.classList.contains('ert-quiet-number') && last !== Infinity &&
                (last - angle < gap || angle - seam < gap);
            badge.classList.toggle('ert-spaced-number', hide);
            if (!hide) last = angle;
        }
    };
}

/** Measure once from resting geometry. Subsequent resizes reuse the same
 * sections and glyph metrics, even when a hover has displaced five scenes. */
export function setWheelDensity(svg: SVGSVGElement, segments: number, initialScale = wheelScale(svg)): ((scale: number) => boolean) | undefined {
    const mode = svg.getAttribute('data-mode');
    if (!mode || !['narrative', 'progress', 'chronologue', 'gossamer'].includes(mode) || svg.hasAttribute('data-ert-density')) return;
    const runtime = svg.hasAttribute('data-runtime-view');
    const chronological = mode === 'chronologue';
    const runs = new Map<string, Section>();
    let outer = -1;
    for (const group of svg.querySelectorAll<SVGGElement>('.rt-scene-group[data-item-type="Scene"]')) {
        const { act, ring, innerR, outerR } = group.dataset;
        const key = act + '|' + ring;
        let section = runs.get(key);
        if (!section) {
            section = { act: Number(act), ring: Number(ring), inner: Number(innerR), outer: Number(outerR),
                groups: [], length: 0, sample: '' };
            runs.set(key, section);
            outer = Math.max(outer, section.ring);
        }
        section.groups.push(group);
        section.length += titleArc(group);
        if (section.sample.length < 200) section.sample += group.querySelector('.rt-scene-title')?.textContent?.trim() ?? '';
    }
    if (!runs.size) return;
    const hasOuterBand = mode === 'narrative' || chronological || mode === 'gossamer';
    const characters = measureSections(svg, [...runs.values()]);
    const rail = [...runs.values()].find(section => section.ring === outer);
    const spaceNumbers = rail && hasOuterBand && mode !== 'gossamer' ? numberSpacing(svg, (rail.inner + rail.outer) / 2) : undefined;
    let lastLevels: Map<Section, Detail> | undefined;
    const edges = new Map<Section, number>();
    const largestTitle = parseFloat(svg.style.getPropertyValue('--ert-scene-title-size')) || NORMAL_TITLE_SIZE;
    const resize = (cssScale: number) => {
        // Zoom shrinks the wheel in CSS pixels, not on the screen. Judge room by the screen.
        const scale = cssScale * windowZoom(svg.ownerDocument.win);
        const levels = new Map<Section, Detail>();
        const capacities = new Map<Section, number>();
        const limits = new Map<number, number>();
        for (const [section, width] of characters) {
            const capacity = titleCapacity(section.length / section.groups.length, width, scale);
            capacities.set(section, capacity);
            if (hasOuterBand && section.ring === outer && (capacity < 1 || mode === 'gossamer')) {
                limits.set(section.act, capacity);
            }
        }
        // Only a true overview needs the whole act to read as one band.
        // Compact outer labels must not suppress roomy subplot titles.
        // Gossamer keeps its existing coordinated score display.
        let changed = false;
        for (const [section, capacity] of capacities) {
            const local = Math.min(capacity, limits.get(section.act) ?? Infinity);
            capacities.set(section, local);
            const level = detail(local);
            levels.set(section, level);
            if (lastLevels?.get(section) !== level) changed = true;
        }
        if (changed) {
            if (lastLevels) clearDensity(svg);
            paintDensity(svg, segments, levels, outer, chronological, runtime, hasOuterBand);
            if (largestTitle > NORMAL_TITLE_SIZE) sizeRingTitles(characters, levels, largestTitle);
            lastLevels = levels;
            edges.clear();
        }
        if (chronological && rail && levels.get(rail) === 'overview') spaceShiftGaps(svg, rail.inner, rail.outer, scale);
        for (const [section, capacity] of capacities) {
            if (levels.get(section) !== 'compact') continue;
            const opacity = dividerOpacity(capacity);
            if (edges.get(section) === opacity) continue;
            edges.set(section, opacity);
            for (const group of section.groups) group.style.setProperty('--ert-compact-edge', String(opacity));
        }
        spaceNumbers?.(scale);
        return changed;
    };
    resize(initialScale);
    return resize;
}

function paintDensity(svg: SVGSVGElement, segments: number, levels: Map<Section, Detail>, outer: number,
    chronological: boolean, runtime: boolean, hasOuterBand: boolean): void {
    const gossamer = svg.dataset.mode === 'gossamer';
    const lanes = new Map<string, SVGGElement>();
    let overview = false;
    const ink = createSceneTitleInk(svg.ownerDocument);
    const index = wheelIndex(svg);
    const quiet = new Set<number>();
    const runtimeEdges = new Set<number>();
    for (const [section, level] of levels) {
        const allScenes = hasOuterBand && section.ring === outer;
        if (level === 'normal') continue;
        const band = level === 'overview';
        if (allScenes && band) overview = true;
        // With the slice borders gone, keep a thin divider between Runtime's blue rings.
        if (runtime && band && !allScenes && !runtimeEdges.has(section.ring)) {
            runtimeEdges.add(section.ring);
            svg.querySelector('.rt-runtime-overlay')?.prepend(svg.ownerDocument.win.createSvg('circle', {
                cls: 'ert-runtime-ring-edge', attr: { r: section.outer },
            }));
        }
        quiet.add(section.ring);
        // Chronologue has one continuous turn, even when the book declares several acts.
        if (!runtime && !gossamer && allScenes && band && section.outer - section.inner > 46) {
            numberRail(svg, section, chronological ? 1 : segments);
        }
        for (const group of section.groups) {
            group.dataset.ertDetail = band ? 'overview' : 'compact';
            const id = group.querySelector('.rt-scene-path')?.id;
            const copy = id && index.byId.get(id);
            if (!copy) continue;
            if (!runtime && !gossamer && allScenes && group.dataset.path) lanes.set(group.dataset.path, group);
            const number = copy.numbers[0]?.closest('.number-square-group');
            number?.classList.add('ert-quiet-number');
            if (!allScenes && number) number.classList.add('ert-inner-number');
            if (band || !allScenes) copy.mark?.classList.add('ert-quiet-mark');
            if (chronological && copy.mark?.classList.contains('ert-mark-missing-when')) {
                syncUndatedSlice(copy, true, String(outer));
            }
        }
    }
    if (!quiet.size) return;
    svg.dataset.ertDensity = overview ? 'overview' : 'compact';
    // A rail or high-contrast subplot name would cover the beat outlines and scores.
    if (gossamer) return;
    for (const label of svg.querySelectorAll<SVGTextElement>('.rt-subplot-ring-label-text')) {
        const ring = Number(label.dataset.ring);
        if (!quiet.has(ring) || (hasOuterBand && ring === outer)) continue;
        label.style.setProperty('--ert-ring-ink', ink(label.dataset.subplotColor ?? ''));
        label.classList.add('ert-readable-ring');
    }
    if (chronological) {
        // Chronologue paints titles in a separate foreground layer above its time arcs.
        for (const title of svg.querySelectorAll<SVGUseElement>('.rt-scene-title-use')) {
            if (index.byId.get(title.dataset.sceneId ?? '')?.group.hasAttribute('data-ert-detail')) {
                title.classList.add('ert-quiet-title');
            }
        }
    }
    if (lanes.size) simplifyLanes(svg, lanes);
}
