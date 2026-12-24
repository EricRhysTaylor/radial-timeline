/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Writing Studio: the compact wheel
 * ---------------------------------
 * The book's timeline at navigator size, beside the manuscript, ringed as
 * Narrative mode rings it: one ring per subplot, the outermost (the main
 * plot's) drawn as All Scenes, and every other subplot ring inside it with
 * each scene at the same angle as on the outer ring (the timeline's sequence
 * layout). Like every timeline, it has at least three rings: ring 1 is All
 * Scenes, rings 2 and 3 a subplot or an empty ring (placeholderRingCount).
 * Acts divide the circle.
 *
 * Deliberately quieter than the timeline (Eric, 2026-11-26): every scene is
 * muted gray except the reading position and hover preview. Three kinds
 * of space stay distinct. Scene runs are gray, visible gaps are dimmer,
 * and empty rings use the timeline's placeholder style.
 *
 * Chapters run around the rim as a thin gray band, one arc per chapter over
 * its scenes; the chapter being read wears the timeline's chapter-marker
 * color. Pressing an arc goes to the chapter's opening scene.
 *
 * The hub shows the number and the caption names the scene. Dense acts
 * open five stable click targets on hover without moving the chapter band.
 */

import { sceneArcPath } from '../renderer/components/SceneArcs';
import { SVG_NS } from '../inquiry/minimap/svgUtils';
import { compareSubplotOrder } from '../renderer/utils/Precompute';
import { placeholderRingCount } from '../renderer/modules/ModeRenderingHelpers';
import { placeholderRingGeometry } from '../renderer/components/PlaceholderRings';
import { TimelineMode } from '../modes/ModeDefinition';
import type { StudioBook } from './studioModel';

const VIEW_R = 100;
/** The wheel's outer edge (the chapter band's rim), in viewBox units. */
export const STUDIO_WHEEL_RIM = 99;
/** The hub's radius: the rings start outside it. */
export const STUDIO_WHEEL_HUB = 30;
/** The chapter band, around the rim. */
const CHAPTER_OUTER_R = STUDIO_WHEEL_RIM;
const CHAPTER_INNER_R = 95.5;
/** The scenes' outer edge: inside the chapter band when the book has chapters. */
const SCENES_R_WITH_CHAPTERS = 93.5;
const SCENES_R_WITHOUT_CHAPTERS = 98;
const CENTER_R = STUDIO_WHEEL_HUB;
const RING_GAP = 1.2;
/** The space between two chapter arcs, in radians. */
const CHAPTER_GAP = 0.03;
const START = -Math.PI / 2;
const TAU = Math.PI * 2;

interface Span { start: number; end: number }

/** Stop the gap from swallowing a short chapter, even a chapter of one scene. */
export function chapterSpan(start: number, end: number): Span {
    const inset = Math.min(CHAPTER_GAP / 2, (end - start) * 0.12);
    return { start: start + inset, end: end - inset };
}

/** Five fixed targets, in sequence. Choose the slots that fit on either side
 * of the pointer so a scene at a spoke opens toward the inside of its act.
 * Keep the same slots when moving between them, including on linked rings. */
export function studioWindow(
    indices: number[], position: number, angles: Span[], act = indices,
    { anchor, maxWidth = 0.16, hit = angles[indices[position]] }: { anchor?: number; maxWidth?: number; hit?: Span } = {}
): Array<Span & { index: number }> {
    const span = angles[indices[position]];
    const first = angles[act[0]].start;
    const end = angles[act[act.length - 1]].end;
    const count = Math.min(5, indices.length);
    const width = Math.min(maxWidth, (end - first) / (count + 1));
    const middle = anchor ?? (span.start + span.end) / 2;
    // A subplot can start or end anywhere in the act. Borrow slots from
    // the other side when it runs out of scenes or reaches a spoke.
    // A widened hit area can reach a spoke before the actual scene does.
    const before = Math.min(position, Math.floor(((anchor ?? hit.start) - first) / width));
    const after = Math.min(indices.length - position - 1, Math.floor((end - (anchor ?? hit.end)) / width));
    const left = Math.min(before, Math.max(2, count - 1 - after));
    const size = Math.min(count, left + 1 + after);
    const start = Math.max(first, Math.min(middle - (left + 0.5) * width, end - size * width));
    return indices.slice(position - left, position - left + size).map((index, i) => ({
        index, start: start + width * i, end: start + width * (i + 1)
    }));
}

const MIN_CELL_WIDTH = 2.4;

/** Paint dense subplot runs once. Neighbors share the midpoint of a tiny
 * gap, so every painted part has a target. Larger gaps stay quiet. */
export function studioDenseBand(indices: number[], angles: Span[], bounds: Span, inner: number): {
    cells: Span[]; runs: Span[];
} {
    const runs: Span[] = [];
    const reach = MIN_CELL_WIDTH / (2 * inner);
    const cells = indices.map((index, i) => {
        const span = angles[index];
        const previous = i ? angles[indices[i - 1]].end : bounds.start;
        const next = i + 1 < indices.length ? angles[indices[i + 1]].start : bounds.end;
        const start = Math.max(span.start - reach, i ? (span.start + previous) / 2 : bounds.start);
        const end = Math.min(span.end + reach, i + 1 < indices.length ? (span.end + next) / 2 : bounds.end);
        const last = runs[runs.length - 1];
        if (last && start <= last.end) last.end = end;
        else runs.push({ start, end });
        return { start, end };
    });
    return { cells, runs };
}

/** One ring's ordered scenes within one act. */
interface Band { inner: number; outer: number; indices: number[]; subplot?: string; cells?: Span[] }
interface ExpandedSlot { band: Band; middle: number }

export interface StudioWheelHandle {
    svg: SVGSVGElement;
    previewScene(target: Element | null): void;
    /** Paint a selected marker end on all dense copies without changing its click targets. */
    markEndpoint: (index: number) => void;
    /** Mark the scene being read (by manuscript index), and its chapter, or none. */
    setCurrent(index: number | null): void;
}

/** Subplots in timeline ring order: the main plot outermost, then by scene count. */
export function wheelSubplotOrder(book: StudioBook): string[] {
    const counts = new Map<string, number>();
    for (const scene of book.scenes) for (const subplot of scene.subplots) counts.set(subplot, (counts.get(subplot) ?? 0) + 1); // SAFE: counting; a subplot's first scene counts from 0
    return [...counts].map(([subplot, count]) => ({ subplot, count })).sort(compareSubplotOrder).map(entry => entry.subplot);
}

/** Empty rings inside the subplot rings, so the wheel has the timeline's minimum of three rings. */
export function wheelPaddingRings(book: StudioBook): number {
    return placeholderRingCount(TimelineMode.NARRATIVE, wheelSubplotOrder(book).length);
}

function byAct(book: StudioBook): Map<number, number[]> {
    const groups = new Map<number, number[]>(book.acts.map(act => [act, []]));
    for (const scene of book.scenes) groups.get(scene.act)?.push(scene.index);
    return groups;
}

/** Each scene's angular span, acts sharing the circle equally and scenes their act equally. */
export function wheelAngles(book: StudioBook, groups = byAct(book)): Array<{ start: number; end: number }> {
    const actCount = Math.max(1, book.acts.length);
    const actSpan = TAU / actCount;
    const spans = new Array<{ start: number; end: number }>(book.scenes.length);
    book.acts.forEach((act, actIndex) => {
        const members = groups.get(act)!; // SAFE: each act has an entry, even when empty.
        const share = actSpan / Math.max(1, members.length);
        members.forEach((index, position) => {
            const start = START + actIndex * actSpan + position * share;
            spans[index] = { start, end: start + share };
        });
    });
    return spans;
}

/**
 * The empty stretches of one subplot ring: unbroken runs of scenes not on
 * that subplot, split at act boundaries, as first and last scene index.
 */
export function wheelVoidRuns(book: StudioBook, subplot: string): Array<{ first: number; last: number }> {
    const runs: Array<{ first: number; last: number }> = [];
    let open: { first: number; last: number } | null = null;
    for (const scene of book.scenes) {
        const empty = !scene.subplots.includes(subplot);
        if (empty && open && book.scenes[open.last].act === scene.act) {
            open.last = scene.index;
        } else if (empty) {
            open = { first: scene.index, last: scene.index };
            runs.push(open);
        } else {
            open = null;
        }
    }
    return runs;
}

/** The timeline's wheel radius (hub 200, rim 766), for placeholder proportions. */
const TIMELINE_RIM = 766;

/**
 * Draw the wheel. The reading position and hover preview reuse the timeline's
 * subplot palette. Wedges, expanded targets and chapter arcs carry
 * `data-scene-index`; the host listens for clicks on it.
 */
export function buildStudioWheel(
    doc: Document,
    book: StudioBook,
    subplotColor: (subplot: string) => string,
): StudioWheelHandle {
    const make = <K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] => doc.createElementNS(SVG_NS, tag);
    const svg = make('svg');
    svg.setAttribute('viewBox', `-${VIEW_R} -${VIEW_R} ${VIEW_R * 2} ${VIEW_R * 2}`);
    svg.setAttribute('focusable', 'false');
    svg.classList.add('ert-studio-wheel-svg');

    const members = byAct(book);
    const angles = wheelAngles(book, members);
    const bands = new Map<Element, Band>();
    const denseActs = new Set<number>();
    const subplots = wheelSubplotOrder(book);
    const scenesR = book.chapters.length > 0 ? SCENES_R_WITH_CHAPTERS : SCENES_R_WITHOUT_CHAPTERS;
    // One ring per subplot, as on the timeline: the outermost is All Scenes.
    // Never fewer than the timeline's minimum (three): Narrative's own
    // padding rule adds empty rings inside the subplot rings.
    const paddingRings = wheelPaddingRings(book);
    const ringCount = subplots.length + paddingRings;
    const ringBand = (scenesR - CENTER_R) / ringCount;
    const outerInner = scenesR - ringBand + RING_GAP / 2;
    const wedgesByScene: SVGPathElement[][] = book.scenes.map(() => []);

    const arc = (parent: SVGGElement, inner: number, outer: number, start: number, end: number, cls: string): SVGPathElement => {
        const path = make('path');
        path.setAttribute('d', sceneArcPath(inner, outer, start, end));
        path.classList.add(cls);
        parent.appendChild(path);
        return path;
    };

    // The reading position and expanded hover preview reuse the ring's subplot color.
    const addWedge = (parent: SVGGElement, index: number, band: Band, span = angles[index]): void => {
        if (!span) return;
        const { inner, outer } = band;
        const subplot = band.subplot ?? book.scenes[index].subplots[0];
        const path = arc(parent, inner, outer, span.start, span.end, 'ert-studio-wedge');
        path.style.setProperty('--ert-wedge-color', subplotColor(subplot)); // SAFE: CSS custom property carrying the timeline's subplot color to writing-studio.css
        path.dataset.sceneIndex = String(index);
        wedgesByScene[index].push(path);
        // The normal 0.6-unit border obscures the fill once a scene gets this narrow.
        if (denseActs.has(book.scenes[index].act)) {
            path.classList.add('ert-studio-dense');
            bands.set(path, band);
        }
    };

    const outerRing = make('g');
    outerRing.classList.add('ert-studio-ring', 'ert-studio-ring--all');
    // A continuous underlay avoids hairline seams between subpixel All Scenes targets.
    for (const [number, act] of members) {
        if (!act.length) continue;
        const span = angles[act[0]];
        if ((span.end - span.start) * outerInner < MIN_CELL_WIDTH) {
            denseActs.add(number);
            arc(outerRing, outerInner, scenesR, span.start, angles[act[act.length - 1]].end, 'ert-studio-underlay');
        }
    }
    for (const indices of members.values()) {
        const band = { inner: outerInner, outer: scenesR, indices };
        for (const index of indices) addWedge(outerRing, index, band);
    }
    // On the smallest navigator, several consecutive cells can occupy one
    // pixel. At a spoke, offer the first or last scene on its own side.
    // The enlarged window then exposes every cell covered by this target.
    for (const act of denseActs) {
        const indices = members.get(act)!; // SAFE: only populated acts are dense.
        const first = indices[0], last = indices[indices.length - 1];
        const step = angles[first].end - angles[first].start;
        if (step >= 0.014 || indices.length < 10) continue;
        const width = Math.min(5 * step, 0.032);
        for (const index of [first, last]) {
            const start = index === first ? angles[first].start : angles[last].end - width;
            const edge = arc(outerRing, outerInner, scenesR, start, start + width, 'ert-studio-edge');
            edge.classList.add('ert-studio-dense');
            edge.dataset.sceneIndex = String(index);
        }
    }
    svg.appendChild(outerRing);

    // The other subplots, inward, in ring order; the first subplot's ring is All Scenes.
    subplots.slice(1).forEach((subplot, position) => {
        const outer = scenesR - (position + 1) * ringBand - RING_GAP / 2;
        const inner = outer - ringBand + RING_GAP;
        const ring = make('g');
        ring.classList.add('ert-studio-ring');
        ring.dataset.subplot = subplot;
        // Regular acts retain the individual scene and void cells.
        const voids = denseActs.size === members.size ? [] : wheelVoidRuns(book, subplot);
        for (const run of voids) {
            if (denseActs.has(book.scenes[run.first].act)) continue;
            arc(ring, inner, outer, angles[run.first].start, angles[run.last].end, 'ert-studio-void');
        }
        for (const [act, indices] of members) {
            if (!indices.length) continue;
            const onRing = indices.filter(i => book.scenes[i].subplots.includes(subplot));
            const band: Band = { inner, outer, indices: onRing, subplot };
            if (!denseActs.has(act)) {
                for (const index of onRing) addWedge(ring, index, band);
                continue;
            }
            const bounds = { start: angles[indices[0]].start, end: angles[indices[indices.length - 1]].end };
            const { cells, runs } = studioDenseBand(onRing, angles, bounds, inner);
            band.cells = cells;
            arc(ring, inner, outer, bounds.start, bounds.end, 'ert-studio-void');
            for (const run of runs) arc(ring, inner, outer, run.start, run.end, 'ert-studio-underlay');
            onRing.forEach((index, i) => addWedge(ring, index, band, cells[i]));
        }
        svg.appendChild(ring);
    });

    // Padding rings: room for a subplot not yet written. Drawn as the
    // timeline draws its placeholder rings (an inset band inside an outline
    // ring, at the timeline's proportions), so an empty ring never reads as a
    // muted subplot ring.
    const scale = TIMELINE_RIM / VIEW_R;
    for (let pad = 0; pad < paddingRings; pad++) {
        const position = subplots.length + pad;
        const outer = scenesR - position * ringBand - RING_GAP / 2;
        const inner = outer - ringBand + RING_GAP;
        const g = placeholderRingGeometry({ innerR: inner * scale, outerR: outer * scale });
        const ring = make('g');
        ring.classList.add('ert-studio-ring', 'ert-studio-ring--empty');
        arc(ring, g.bandInnerR / scale, g.bandOuterR / scale, START, START + TAU, 'ert-studio-placeholder-band');
        for (const r of [g.outlineInnerR / scale, g.outlineOuterR / scale]) {
            const circle = make('circle');
            circle.setAttribute('r', String(r));
            circle.classList.add('ert-studio-placeholder-outline');
            ring.appendChild(circle);
        }
        svg.appendChild(ring);
    }

    const chapterArcs: SVGPathElement[] = [];
    if (book.chapters.length > 0) {
        const chapters = make('g');
        chapters.classList.add('ert-studio-chapters');
        for (const chapter of book.chapters) {
            const { start, end } = chapterSpan(angles[chapter.firstScene].start, angles[chapter.lastScene].end);
            const path = arc(chapters, CHAPTER_INNER_R, CHAPTER_OUTER_R, start, end, 'ert-studio-chapter');
            path.dataset.sceneIndex = String(chapter.firstScene);
            path.dataset.chapterIndex = String(chapter.index);
            chapterArcs.push(path);
        }
        svg.appendChild(chapters);
    }

    if (book.acts.length > 1) {
        const spokes = make('g');
        spokes.classList.add('ert-studio-spokes');
        book.acts.forEach((_act, actIndex) => {
            const angle = START + (actIndex * TAU) / book.acts.length;
            const line = make('line');
            line.setAttribute('x1', String(CENTER_R * Math.cos(angle)));
            line.setAttribute('y1', String(CENTER_R * Math.sin(angle)));
            line.setAttribute('x2', String((scenesR + 1) * Math.cos(angle)));
            line.setAttribute('y2', String((scenesR + 1) * Math.sin(angle)));
            spokes.appendChild(line);
        });
        svg.appendChild(spokes);
    }

    const centerText = make('text');
    centerText.classList.add('ert-studio-wheel-center');
    centerText.setAttribute('x', '0');
    centerText.setAttribute('y', '0');
    centerText.setAttribute('text-anchor', 'middle');
    centerText.setAttribute('dominant-baseline', 'central');
    svg.appendChild(centerText);

    // Paint selection above the dividers. The original paths still own all
    // hit testing, including both ends of a link in the Markers sidebar.
    const selection = make('g');
    selection.classList.add('ert-studio-selection');
    svg.appendChild(selection);
    function markDenseScene(index: number, marker = false): void {
        const span = angles[index];
        if (!span) return;
        const act = members.get(book.scenes[index].act);
        if (!act) return;
        const first = angles[act[0]].start;
        const end = angles[act[act.length - 1]].end;
        for (const wedge of wedgesByScene[index]) {
            const band = bands.get(wedge);
            if (!band) continue;
            const { inner, outer } = band;
            const width = Math.min(5.2 / ((inner + outer) / 2), end - first);
            const start = Math.max(first, Math.min((span.start + span.end - width) / 2, end - width));
            const mark = arc(selection, inner, outer, start, start + width, 'ert-studio-location');
            if (marker) mark.classList.add('is-marker-end');
            else mark.style.setProperty('--ert-wedge-color', wedge.style.getPropertyValue('--ert-wedge-color'));
        }
    }

    const lens = make('g');
    lens.classList.add('ert-studio-window');
    // Paint the focus border above both neighbors without reordering hit targets.
    const outline = make('path');
    outline.classList.add('ert-studio-focus-outline');
    svg.append(lens, outline);
    let frame: number | undefined;
    let crossingTimer: number | undefined;
    let preview: number | null = null;
    const win = doc.defaultView;
    const showNumber = (index: number | null) => {
        const scene = index !== null ? book.scenes[index] : undefined;
        centerText.textContent = scene ? (scene.prefix ?? String(scene.index + 1)) : '';
        centerText.classList.toggle('is-long', centerText.textContent.length >= 4);
    };
    function focus(index: number | null): void {
        preview = index;
        showNumber(index ?? current);
        const edges: string[] = [];
        for (const part of Array.from(lens.children)) {
            const active = part.getAttribute('data-scene-index') === String(index);
            part.classList.toggle('is-target', active);
            if (active) edges.push(part.getAttribute('d') + ' Z');
        }
        if (edges.length) outline.setAttribute('d', edges.join(' '));
        else outline.removeAttribute('d');
    }

    const expanded = new WeakMap<Element, ExpandedSlot>();
    function expand(index: number, source?: ExpandedSlot): void {
        if (!svg.isConnected || preview === index) return;
        const act = members.get(book.scenes[index].act);
        if (!act) return;
        // Keep the five targets under the pointer stationary. Only the
        // other rings follow it, each with its own same-act neighbors.
        for (const part of Array.from(lens.children)) {
            if (expanded.get(part)?.band !== source?.band) part.remove();
        }
        for (const wedge of wedgesByScene[index]) {
            const band = bands.get(wedge);
            if (!band || band === source?.band) continue;
            const { inner, outer, indices, subplot } = band;
            // Give smaller radii a wider angle for a usable click target.
            const width = subplot ? Math.min(0.28, 14 / ((inner + outer) / 2)) : 0.16;
            const position = indices.indexOf(index);
            const slots = studioWindow(indices, position, angles, act, {
                anchor: source?.middle, maxWidth: width, hit: band.cells?.[position]
            });
            for (const slot of slots) {
                const path = arc(lens, inner, outer, slot.start, slot.end, 'ert-studio-slot');
                if (subplot) {
                    path.classList.add('ert-studio-linked');
                    path.dataset.subplot = subplot;
                }
                path.dataset.sceneIndex = String(slot.index);
                path.style.setProperty('--ert-wedge-color', subplotColor(subplot ?? book.scenes[slot.index].subplots[0]));
                expanded.set(path, { band, middle: (slot.start + slot.end) / 2 });
            }
        }
        focus(index);
    }

    function previewScene(target: Element | null): void {
        if (frame !== undefined) win?.cancelAnimationFrame(frame);
        win?.clearTimeout(crossingTimer);
        if (target && lens.contains(target)) {
            const value = target.getAttribute('data-scene-index');
            if (value !== null) expand(Number(value), expanded.get(target));
            return;
        }
        const dense = target?.classList.contains('ert-studio-dense');
        const update = () => {
            if (lens.childElementCount) lens.replaceChildren();
            if (preview !== null) focus(null);
            if (dense && target) expand(Number(target.getAttribute('data-scene-index')));
        };
        // Coalesce quick sweeps into one paint. Only allow extra travel
        // time when crossing other rings on the way to a linked window.
        if (!win || !target) return update();
        const band = bands.get(target);
        const sameRing = band && Array.from(lens.children).some(part => expanded.get(part)?.band === band);
        if (preview !== null && !sameRing) crossingTimer = win.setTimeout(update, 60);
        else if (dense) frame = win.requestAnimationFrame(update);
    }

    let current: number | null = null;
    return {
        svg, previewScene, markEndpoint: index => markDenseScene(index, true),
        setCurrent(index) {
            if (index === current) return;
            if (current !== null) for (const wedge of wedgesByScene[current] ?? []) wedge.classList.remove('is-current'); // SAFE: a scene with no drawn wedge has none to unlight
            current = index;
            selection.replaceChildren();
            if (index !== null) markDenseScene(index);
            if (index !== null) for (const wedge of wedgesByScene[index] ?? []) wedge.classList.add('is-current'); // SAFE: a scene with no drawn wedge has none to light
            const scene = index !== null ? book.scenes[index] : undefined;
            for (const chapterArc of chapterArcs) {
                chapterArc.classList.toggle('is-current', !!scene && scene.chapter === Number(chapterArc.dataset.chapterIndex));
            }
            showNumber(preview ?? current);
        },
    };
}
