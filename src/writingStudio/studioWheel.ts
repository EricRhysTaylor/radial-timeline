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

/** The arc at the inside edge of All Scenes controls linked hover for
 * the whole act. Each subplot fades its own dividers and closes tiny
 * gaps at its own radius. Use CSS pixels, the same units as the pointer. */
export function studioDensity(step: number, outerInner: number, inner: number, diameter: number) {
    const scale = diameter / (VIEW_R * 2);
    const outerPx = step * outerInner * scale;
    const cellPx = step * inner * scale;
    const fade = (from: number, to: number, px: number) => {
        const t = Math.max(0, Math.min(1, (from - px) / (from - to)));
        return t * t * (3 - 2 * t);
    };
    const expand = outerPx < 7 && step < 0.16;
    const stroke = 0.6 * (1 - fade(8, 2.5, cellPx));
    // Share at most 1.7 CSS px on either side. Limit the reach on the
    // smallest wheels so a whole hit area still fits in its expanded slot.
    const join = expand ? Math.min(3.4 / scale, 3.6) * fade(3.5, 0.8, cellPx) : 0;
    const slot = Math.min(0.32, Math.max(0.16, 14 / inner, 10 / (inner * scale)));
    return {
        expand, stroke, join, slot, outerPx,
        strength: fade(6, 1.5, outerPx)
    };
}


/** Paint dense subplot runs once. Neighbors share the midpoint of a tiny
 * gap, so every painted part has a target. Larger gaps stay quiet. */
export function studioDenseBand(indices: number[], angles: Span[], bounds: Span, inner: number, join = 2.4): {
    cells: Span[]; runs: Span[];
} {
    const runs: Span[] = [];
    const reach = join / (2 * inner);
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
interface Band { inner: number; outer: number; indices: number[]; subplot?: string; cells?: Span[]; expand?: boolean; slotWidth?: number }
interface ExpandedSlot { band: Band; middle: number }

export interface StudioWheelHandle {
    svg: SVGSVGElement;
    previewScene(target: Element | null): void;
    continueCrossing(): void;
    resize(width: number): boolean;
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
    initialWidth?: number,
): StudioWheelHandle {
    const make = <K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] => doc.createElementNS(SVG_NS, tag);
    const svg = make('svg');
    svg.setAttribute('viewBox', `-${VIEW_R} -${VIEW_R} ${VIEW_R * 2} ${VIEW_R * 2}`);
    svg.setAttribute('focusable', 'false');
    svg.classList.add('ert-studio-wheel-svg');

    const members = byAct(book);
    const angles = wheelAngles(book, members);
    const bands = new Map<Element, Band>();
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

    // The Markers sidebar uses the same drawing without hover or a Studio
    // host. Preserve its existing geometry when no measured width is supplied.
    let diameter = initialWidth;
    const layouts: Array<() => void> = [];
    function drawBand(ring: SVGGElement, act: number[], band: Band): void {
        const { inner, outer, indices, subplot } = band;
        const bounds = { start: angles[act[0]].start, end: angles[act[act.length - 1]].end };
        const step = angles[act[0]].end - bounds.start;
        const group = make('g');
        ring.appendChild(group);
        if (subplot) arc(group, inner, outer, bounds.start, bounds.end, 'ert-studio-void');
        if (!indices.length) return;
        const underlay = make('path');
        underlay.classList.add('ert-studio-underlay');
        group.appendChild(underlay);
        const wedges = indices.map(index => {
            const path = make('path');
            path.classList.add('ert-studio-wedge');
            path.style.setProperty('--ert-wedge-color', subplotColor(subplot ?? book.scenes[index].subplots[0]));
            path.dataset.sceneIndex = String(index);
            wedgesByScene[index].push(path);
            bands.set(path, band);
            group.appendChild(path);
            return path;
        });
        const edges: SVGPathElement[] = [];
        let lastJoin: number | undefined;
        let merged = false;
        const layout = () => {
            const density = studioDensity(step, outerInner, inner, diameter ?? VIEW_R * 2);
            const markers = diameter === undefined;
            const expand = markers ? step * outerInner < 2.4 : density.expand;
            const stroke = markers ? (expand ? 0 : 0.6) : density.stroke;
            const gap = markers ? (expand ? 2.4 : 0) : density.join;
            const join = subplot ? Math.round(gap * 10) / 10 : 0;
            band.slotWidth = density.slot;
            if (band.expand !== expand) {
                band.expand = expand;
                for (const path of wedges) path.classList.toggle('ert-studio-dense', expand);
            }
            group.style.setProperty('--ert-studio-divider', String(stroke));
            if (!subplot) {
                const strength = markers ? (expand ? 1 : 0) : density.strength;
                group.style.setProperty('--ert-studio-outer-tone', (20 + 10 * strength) + '%');
            }
            // Resize only the artwork that changed. Never replace a live
            // scene target or rebuild the navigator during a sidebar drag.
            const merge = stroke === 0;
            if (join !== lastJoin || merge !== merged) {
                const shape = join > 0 ? studioDenseBand(indices, angles, bounds, inner, join) : undefined;
                const cells = shape?.cells;
                if (join !== lastJoin) {
                    wedges.forEach((path, i) => {
                        const span = cells?.[i] ?? angles[indices[i]];
                        const old = band.cells?.[i];
                        if (old && old.start === span.start && old.end === span.end) return;
                        path.setAttribute('d', sceneArcPath(inner, outer, span.start, span.end));
                    });
                }
                band.cells = cells;
                if (!subplot) underlay.setAttribute('d', sceneArcPath(inner, outer, bounds.start, bounds.end));
                else if (merge && shape) underlay.setAttribute('d', shape.runs.map(run =>
                    sceneArcPath(inner, outer, run.start, run.end) + ' Z').join(' '));
                else underlay.removeAttribute('d');
                group.classList.toggle('ert-studio-merged', !subplot || (merge && !!shape));
                lastJoin = join;
                merged = merge;
            }
            // On subpixel cells keep both ends of the act reachable. The
            // five-scene preview exposes every scene this covers.
            if (subplot || markers || indices.length < 10) return;
            if (density.outerPx < 0.85) {
                const width = Math.min(5 * step, 1.65 * step / density.outerPx);
                for (const side of [0, 1]) {
                    const start = side ? bounds.end - width : bounds.start;
                    if (!edges[side]) {
                        const edge = make('path');
                        edge.classList.add('ert-studio-edge', 'ert-studio-dense');
                        edge.dataset.sceneIndex = String(indices[side ? indices.length - 1 : 0]);
                        group.appendChild(edge);
                        edges.push(edge);
                    }
                    edges[side].setAttribute('d', sceneArcPath(inner, outer, start, start + width));
                }
            } else {
                for (const edge of edges.splice(0)) edge.remove();
            }
        };
        layout();
        layouts.push(layout);
    }

    const outerRing = make('g');
    outerRing.classList.add('ert-studio-ring', 'ert-studio-ring--all');
    for (const indices of members.values()) {
        if (indices.length) drawBand(outerRing, indices, { inner: outerInner, outer: scenesR, indices });
    }
    svg.appendChild(outerRing);

    subplots.slice(1).forEach((subplot, position) => {
        const outer = scenesR - (position + 1) * ringBand - RING_GAP / 2;
        const inner = outer - ringBand + RING_GAP;
        const ring = make('g');
        ring.classList.add('ert-studio-ring');
        ring.dataset.subplot = subplot;
        for (const act of members.values()) {
            if (!act.length) continue;
            const indices = act.filter(i => book.scenes[i].subplots.includes(subplot));
            drawBand(ring, act, { inner, outer, indices, subplot });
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
            if (!band?.expand) continue;
            const { inner, outer } = band;
            const radius = (inner + outer) / 2;
            const minWidth = diameter ? Math.max(5.2, 4 * VIEW_R * 2 / diameter) : 5.2;
            const width = Math.min(minWidth / radius, end - first);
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
    let pendingCrossing: (() => void) | undefined;
    // Crossing a wide ring can take several pointer moves without a new
    // pointerover. Switch to the intervening scene only after a pause.
    function continueCrossing(): void {
        if (!pendingCrossing || !win) return;
        win.clearTimeout(crossingTimer);
        crossingTimer = win.setTimeout(() => {
            const update = pendingCrossing;
            pendingCrossing = undefined;
            update?.();
        }, 100);
    }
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
            if (!band?.expand || band === source?.band) continue;
            const { inner, outer, indices, subplot } = band;
            const position = indices.indexOf(index);
            const slots = studioWindow(indices, position, angles, act, {
                anchor: source?.middle, maxWidth: band.slotWidth, hit: band.cells?.[position]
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
        pendingCrossing = undefined;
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
        if (preview !== null && !sameRing) {
            pendingCrossing = update;
            continueCrossing();
        } else if (dense) frame = win.requestAnimationFrame(update);
    }

    let current: number | null = null;
    return {
        svg, previewScene, continueCrossing, markEndpoint: index => markDenseScene(index, true),
        resize(width) {
            if (width <= 0 || width === diameter) return false;
            previewScene(null);
            diameter = width;
            for (const layout of layouts) layout();
            selection.replaceChildren();
            if (current !== null) markDenseScene(current);
            return true;
        },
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
