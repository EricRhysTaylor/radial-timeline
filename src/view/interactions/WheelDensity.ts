import { sceneArcPath } from '../../renderer/components/SceneArcs';
import { wheelIndex } from '../../renderer/dom/SceneDOMIndex';
import { TEXTPATH_START_NUDGE_PX, TEXTPATH_START_OFFSET_PX } from '../../renderer/layout/LayoutConstants';
import { createSceneTitleInk } from '../../renderer/utils/sceneTitleInk';
import { getSegmentBoundaries } from './SceneTitleExpansion';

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

/** Capacity of the mean title path in one act on one ring, after its leading inset. */
export function titleDetail(arc: number, character: number): Detail {
    const capacity = (arc - TEXTPATH_START_NUDGE_PX - TEXTPATH_START_OFFSET_PX) / character;
    return capacity < 1 ? 'overview' : capacity < 4 ? 'compact' : 'normal';
}

function titleArc(g: SVGGElement): number {
    const d = g.dataset;
    return (Number(d.endAngleRaw) - Number(d.startAngleRaw)) *
        Math.max(Number(d.innerR), Number(d.outerR) - Number(d.titleInset));
}

/** Use the book's own lettering. One text measurement per section, never per mouse move. */
function measureSections(svg: SVGSVGElement, sections: Section[]): Map<Section, Detail> {
    const title = svg.querySelector('.rt-scene-title');
    const style = title && svg.ownerDocument.defaultView?.getComputedStyle(title);
    const context = svg.ownerDocument.createElement('canvas').getContext('2d');
    if (context && style) context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const fallback = (parseFloat(style?.fontSize ?? '') || 19) * 0.52;
    return new Map(sections.map(section => {
        const text = section.sample || 'Scene title';
        const width = (context?.measureText(text).width ?? 0) / Array.from(text).length || fallback;
        return [section, titleDetail(section.length / section.groups.length, width)];
    }));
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
    squares.parentNode.insertBefore(rail, squares);
    const offset = (edge - outer) / 2;
    for (const square of squares.querySelectorAll<SVGGElement>(`.number-square-group[data-outer-ring="true"][data-act="${act}"]`)) {
        const angle = Number(square.dataset.startAngle);
        square.style.setProperty('--ert-rail-x', offset * Math.cos(angle) + 'px');
        square.style.setProperty('--ert-rail-y', offset * Math.sin(angle) + 'px');
    }
}

/** Keep one actual gap per crowded interval, including across the closing seam.
 * Only the Shift display changes. All original gap positions remain available. */
export function spaceShiftGaps(svg: SVGSVGElement, inner: number, outer: number): void {
    const gaps = svg.querySelectorAll<SVGTextElement>('.rt-discontinuity-marker');
    if (!gaps.length) return;
    // Leave room for four-digit badges at mid-ring and duration arcs outside.
    const middle = (inner + outer) / 2;
    const radius = outer - middle >= 44 ? outer - 14 : inner - 20;
    if (radius <= 0) return;
    const spacing = 36 / radius;
    const ordered = Array.from(gaps, marker => {
        const x = Number(marker.getAttribute('x')), y = Number(marker.getAttribute('y'));
        return { marker, angle: Math.atan2(y, x) };
    }).sort((a, b) => a.angle - b.angle);
    const end = ordered[0].angle + 2 * Math.PI - spacing;
    let last = -Infinity;
    for (const { marker, angle } of ordered) {
        if (angle - last < spacing || angle > end) {
            marker.classList.add('ert-shift-gap-hidden');
            continue;
        }
        marker.classList.add('ert-shift-gap');
        marker.style.setProperty('--ert-shift-gap-scale', String(radius / middle));
        last = angle;
    }
}

export function setWheelDensity(svg: SVGSVGElement, segments: number): void {
    const mode = svg.getAttribute('data-mode');
    if (!mode || !['narrative', 'progress', 'chronologue'].includes(mode) || svg.hasAttribute('data-ert-density')) return;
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
    const hasOuterBand = mode === 'narrative' || chronological;
    const levels = measureSections(svg, [...runs.values()]);
    const compact = new Set<number>();
    const overview = new Set<number>();
    const lanes = new Map<string, SVGGElement>();
    for (const [section, level] of levels) {
        if (section.ring !== outer || !hasOuterBand) continue;
        if (level !== 'normal') compact.add(section.act);
        if (level === 'overview') overview.add(section.act);
    }
    const ink = createSceneTitleInk(svg.ownerDocument);
    const index = wheelIndex(svg);
    const quiet = new Set<number>();
    for (const [section, level] of levels) {
        const allScenes = hasOuterBand && section.ring === outer;
        const band = overview.has(section.act) || level === 'overview';
        if (!band && !compact.has(section.act) && level === 'normal') continue;
        // With the slice borders gone, keep a thin divider between Runtime's blue rings.
        if (runtime && band && !allScenes && !quiet.has(section.ring)) {
            svg.querySelector('.rt-runtime-overlay')?.prepend(svg.ownerDocument.win.createSvg('circle', {
                cls: 'ert-runtime-ring-edge', attr: { r: section.outer },
            }));
        }
        quiet.add(section.ring);
        // Chronologue has one continuous turn, even when the book declares several acts.
        if (!runtime && allScenes && band && section.outer - section.inner > 46) {
            numberRail(svg, section, chronological ? 1 : segments);
        }
        for (const group of section.groups) {
            group.dataset.ertDetail = band ? 'overview' : 'compact';
            const id = group.querySelector('.rt-scene-path')?.id;
            const copy = id && index.byId.get(id);
            if (!copy) continue;
            if (!runtime && allScenes && group.dataset.path) lanes.set(group.dataset.path, group);
            const number = copy.numbers[0]?.closest('.number-square-group');
            number?.classList.add('ert-quiet-number');
            if (!allScenes && number) number.classList.add('ert-inner-number');
            if (band || !allScenes) copy.mark?.classList.add('ert-quiet-mark');
            // Only replace a thinned subplot warning. The All Scenes rail keeps its
            // small red tick, and the lens still has the original subplot fill.
            if (chronological && band && !allScenes && copy.arc && copy.mark?.classList.contains('ert-mark-missing-when')) {
                copy.arc.classList.add('ert-undated-slice');
                copy.mark.classList.add('ert-undated-slice');
            }
        }
    }
    if (!quiet.size) return;
    svg.dataset.ertDensity = overview.size ? 'overview' : 'compact';
    for (const label of svg.querySelectorAll<SVGTextElement>('.rt-subplot-ring-label-text')) {
        const ring = Number(label.dataset.ring);
        if (!quiet.has(ring) || (hasOuterBand && ring === outer)) continue;
        label.style.setProperty('--ert-ring-ink', ink(label.dataset.subplotColor ?? ''));
        label.classList.add('ert-readable-ring');
    }
    if (chronological) {
        const rail = [...runs.values()].find(section => section.ring === outer);
        if (rail && overview.size) spaceShiftGaps(svg, rail.inner, rail.outer);
        // Chronologue paints titles in a separate foreground layer above its time arcs.
        for (const title of svg.querySelectorAll<SVGUseElement>('.rt-scene-title-use')) {
            if (index.byId.get(title.dataset.sceneId ?? '')?.group.hasAttribute('data-ert-detail')) {
                title.classList.add('ert-quiet-title');
            }
        }
    }
    if (lanes.size) simplifyLanes(svg, lanes);
}
