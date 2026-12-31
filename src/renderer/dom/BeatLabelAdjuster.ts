/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { wheelScale } from '../utils/wheelPixels';
import { windowZoom } from '../../utils/readability';
import { formatNumber } from '../../utils/svg';
import { BEAT_LABEL_BREATHING_ROOM_PX } from '../layout/LayoutConstants';

type BeatLabelAdjustState = { retryId?: number; signature?: string; success?: boolean; lastAbortSignature?: string };
const beatLabelAdjustState = new WeakMap<HTMLElement, BeatLabelAdjustState>();

/** Beat labels proper — the "—" separators this module adds share the class but carry no text path. */
const BEAT_LABEL_SELECTOR = '.rt-storybeat-title:not(.rt-plot-dash-separator)';

/**
 * A label's start angle as the renderer placed it, before any overlap shift.
 * Recorded on the first layout so a later re-layout starts from the slice,
 * not from wherever the previous pass pushed the label.
 */
const LABEL_ORIGIN_ATTR = 'data-label-origin';

/** Measuring arc: long enough that no label clips, so its full length is measured. */
const MEASURE_ARC_SPAN = Math.PI / 2;

function readLabelGeometry(pathElement: SVGPathElement): { originalStartAngle: number; radius: number } | null {
    const d = pathElement.getAttribute('d');
    if (!d) return null;
    const arcMatch = d.match(/M\s+([-\d.]+)\s+([-\d.]+)\s+A\s+([-\d.]+)/);
    if (!arcMatch) return null;
    const radius = parseFloat(arcMatch[3]);
    const recordedOrigin = pathElement.getAttribute(LABEL_ORIGIN_ATTR);
    if (recordedOrigin !== null) return { originalStartAngle: parseFloat(recordedOrigin), radius };
    const originalStartAngle = Math.atan2(parseFloat(arcMatch[2]), parseFloat(arcMatch[1]));
    pathElement.setAttribute(LABEL_ORIGIN_ATTR, String(originalStartAngle));
    return { originalStartAngle, radius };
}

const TWO_PI = 2 * Math.PI;

/** Labels start at their beat and run clockwise. Reserve the first label
 * across twelve o'clock too. Hidden names still open from either target. */
export function beatLabels(labels: { angle: number; length: number; radius: number }[], scale: number): boolean[] {
    let free = -Infinity;
    const seam = labels.length ? labels[0].angle + 2 * Math.PI : 0;
    return labels.map(({ angle, length, radius }) => {
        const end = angle + length + 5 / (scale * radius);
        if (angle < free || end > seam) return false;
        free = end;
        return true;
    });
}

/** How much larger than normal the renderer drew the wheel's labels. */
function enlargedBy(svg: SVGSVGElement): number {
    return parseFloat(svg.style.getPropertyValue('--ert-label-scale')) || 1;
}

const fitNames = new WeakMap<SVGSVGElement, (scale: number) => void>();

export function resizeGossamerNames(svg: SVGSVGElement, scale: number): void {
    fitNames.get(svg)?.(scale);
}

/** An angle folded into [0, 2π). */
function ringAngle(angle: number): number {
    return ((angle % TWO_PI) + TWO_PI) % TWO_PI;
}

/** The parts of an SVG text path that a label's length is read from. */
export type MeasurableLabelText = Pick<SVGTextPathElement, 'getComputedTextLength' | 'getNumberOfChars' | 'getStartPositionOfChar' | 'getSubStringLength'>;

/**
 * A label's length along its arc, letter spacing included.
 * Chromium counts letter spacing in getComputedTextLength. WebKit (iPad) leaves it out,
 * so an arc sized from it was too short there and the longest names lost their last letter.
 * Both engines place the letters with the spacing, so the length is read from where the
 * first and last letters sit. In a right-to-left name (Hebrew, Arabic) the last letter sits
 * before the first, so the way between them is the short one: the measuring arc is a quarter
 * turn, and no name reaches half the ring. The ring is centered on the SVG origin.
 */
export function placedTextLength(text: MeasurableLabelText, radius: number): number {
    const computed = text.getComputedTextLength();
    const count = text.getNumberOfChars();
    if (computed === 0 || count < 2) return computed;
    const first = text.getStartPositionOfChar(0);
    const last = text.getStartPositionOfChar(count - 1);
    const sweep = ringAngle(Math.atan2(last.y, last.x) - Math.atan2(first.y, first.x));
    const rightToLeft = sweep > Math.PI;
    const between = rightToLeft ? TWO_PI - sweep : sweep;
    const lastLetter = text.getSubStringLength(count - 1, 1);
    // Right to left, the letter at the far end of the arc is the first one.
    const farLetter = rightToLeft ? Math.max(lastLetter, text.getSubStringLength(0, 1)) : lastLetter;
    return Math.max(computed, between * radius + farLetter);
}

/**
 * Labels in the order the overlap cascade walks them. The cascade only ever
 * pushes a label forward, so wherever it starts is a seam it cannot resolve:
 * the last label can run into the first. Start after the widest empty stretch
 * of ring rather than at a fixed angle — a fixed seam at 9 o'clock sat right
 * between All Is Lost and Dark Night of the Soul in a Save the Cat book.
 */
export function cascadeOrder<T extends { originalStartAngle: number; pathId: string }>(labels: T[]): T[] {
    const sorted = [...labels].sort((a, b) => {
        const delta = ringAngle(a.originalStartAngle) - ringAngle(b.originalStartAngle);
        return delta !== 0 ? delta : a.pathId.localeCompare(b.pathId);
    });
    let seam = 0;
    let widestGap = -1;
    sorted.forEach((label, i) => {
        const previous = sorted[(i - 1 + sorted.length) % sorted.length];
        const gap = sorted.length === 1 ? TWO_PI : ringAngle(label.originalStartAngle - previous.originalStartAngle);
        if (gap > widestGap) {
            widestGap = gap;
            seam = i;
        }
    });
    return [...sorted.slice(seam), ...sorted.slice(0, seam)];
}

function arcPath(radius: number, startAngle: number, span: number): string {
    const x1 = radius * Math.cos(startAngle);
    const y1 = radius * Math.sin(startAngle);
    const x2 = radius * Math.cos(startAngle + span);
    const y2 = radius * Math.sin(startAngle + span);
    const largeArc = span > Math.PI ? 1 : 0;
    return `M ${formatNumber(x1)} ${formatNumber(y1)} A ${formatNumber(radius)} ${formatNumber(radius)} 0 ${largeArc} 1 ${formatNumber(x2)} ${formatNumber(y2)}`;
}

/**
 * Swap every beat label on the ring between its beat-system name and the
 * author's In This Book name, then lay the ring out again: a longer name
 * pushes its neighbours along, so every label is re-measured, not just the
 * swapped ones. No-op when no beat carries an In This Book name.
 */
export function showBeatLabels(container: HTMLElement, names: 'in-book' | 'canonical'): void {
    const swappable = container.querySelectorAll<SVGTextElement>(`${BEAT_LABEL_SELECTOR}[data-beat-label-in-book]`);
    if (swappable.length === 0) return;

    const nameAttr = names === 'in-book' ? 'data-beat-label-in-book' : 'data-beat-label-canonical';
    swappable.forEach((label) => {
        const textPath = label.querySelector('textPath');
        const name = label.getAttribute(nameAttr);
        if (!textPath || name === null) return;
        textPath.textContent = name;
    });

    const state = beatLabelAdjustState.get(container);
    if (state) state.success = false;
    adjustBeatLabelsAfterRender(container);
}

function getLabelSignature(container: HTMLElement): string {
    const ids = Array.from(container.querySelectorAll('.rt-storybeat-title textPath'))
        .map((tp) => (tp as SVGTextPathElement).getAttribute('href') || '')
        .join('|');
    return ids;
}

function bringChapterMarkersToFront(container: HTMLElement): void {
    const markerLayer = container.querySelector<SVGGElement>('#timeline-scene-layer > .ert-chapter-markers');
    const sceneLayer = markerLayer?.parentElement;
    if (markerLayer && sceneLayer) {
        sceneLayer.appendChild(markerLayer);
    }
}

/**
 * Measures and adjusts plot label positions after SVG is rendered
 * Uses actual SVG getComputedTextLength() for perfect accuracy
 */
export function adjustBeatLabelsAfterRender(container: HTMLElement, attempt: number = 0): void {
    const state = beatLabelAdjustState.get(container) || {};
    if (!container.isConnected) return;
    const labels = container.querySelectorAll(BEAT_LABEL_SELECTOR);
    if (labels.length === 0) {
        bringChapterMarkersToFront(container);
        return;
    }

    const SPACE_BEFORE_DASH = 6;
    const SPACE_AFTER_DASH = 4;
    const TEXT_START_OFFSET = 2;
    const EXTRA_BREATHING_ROOM = BEAT_LABEL_BREATHING_ROOM_PX;

    interface Placement {
        data: LabelData;
        size: number;
        startAngle: number;
        /** Set when the name was pushed along, so a dash marks the shift. */
        dashAngle?: number;
        pathAngleSpan: number;
        textAngleSpan: number;
        end: number;
    }

    interface LabelData {
        element: SVGTextElement;
        textPath: SVGTextPathElement;
        pathElement: SVGPathElement;
        pathId: string;
        originalStartAngle: number;
        textLength: number;
        radius: number;
    }

    const svgRoot = container.querySelector<SVGSVGElement>('svg.radial-timeline-svg');
    const gossamer = svgRoot?.dataset?.mode === 'gossamer';
    const isHidden = !svgRoot || svgRoot.getBoundingClientRect().width === 0 || container.ownerDocument.visibilityState === 'hidden';
    const MAX_ATTEMPTS = 10;
    const signature = getLabelSignature(container);

    if (state.signature !== signature) {
        state.signature = signature;
        state.success = false;
        if (state.retryId) window.cancelAnimationFrame(state.retryId);
        beatLabelAdjustState.set(container, state);
    }

    if (state.signature === signature && state.success) {
        return;
    }

    if (isHidden && attempt < MAX_ATTEMPTS) {
        const rafId = window.requestAnimationFrame(() => adjustBeatLabelsAfterRender(container, attempt + 1));
        state.retryId = rafId;
        beatLabelAdjustState.set(container, state);
        return;
    }

    // Every label gets a long arc before any is measured: letters past the end of a short one have no place to read.
    // All the arcs first, then all the measuring, so the browser lays the ring out once.
    labels.forEach((label) => {
        const pathId = label.querySelector('textPath')?.getAttribute('href')?.substring(1);
        const pathElement = pathId ? container.querySelector<SVGPathElement>(`#${pathId}`) : null;
        const geometry = pathElement ? readLabelGeometry(pathElement) : null;
        if (!pathElement || !geometry) return;
        pathElement.setAttribute('d', arcPath(geometry.radius, geometry.originalStartAngle, MEASURE_ARC_SPAN));
        // An earlier fit can have drawn the name smaller than the renderer asked for.
        (label as SVGTextElement).style.removeProperty('font-size');
    });

    const labelData: LabelData[] = [];
    let measurableCount = 0;
    labels.forEach((label) => {
        const textElement = label as SVGTextElement;
        const textPath = textElement.querySelector('textPath') as SVGTextPathElement;
        if (!textPath) return;

        const pathId = textPath.getAttribute('href')?.substring(1);
        if (!pathId) return;

        const pathElement = container.querySelector(`#${pathId}`) as SVGPathElement;
        if (!pathElement) return;

        if (textPath.getComputedTextLength() === 0) {
            return;
        }
        measurableCount++;

        const geometry = readLabelGeometry(pathElement);
        if (!geometry) return;
        const textLength = placedTextLength(textPath, geometry.radius);

        labelData.push({
            element: textElement,
            textPath,
            pathElement,
            pathId,
            originalStartAngle: geometry.originalStartAngle,
            textLength,
            radius: geometry.radius
        });
    });

    if (measurableCount < labels.length && attempt < MAX_ATTEMPTS) {
        state.signature = signature;
        state.success = false;
        beatLabelAdjustState.set(container, state);
        window.setTimeout(() => adjustBeatLabelsAfterRender(container, attempt + 1), 50);
        return;
    }

    if (measurableCount === 0 && attempt >= MAX_ATTEMPTS) {
        state.lastAbortSignature = signature;
        beatLabelAdjustState.set(container, state);
        return;
    }

    const ringOrder = cascadeOrder(labelData);
    const [seamLabel] = ringOrder;

    /** Unwrapped from the seam, so angles only grow along the cascade. */
    const originAngle = (data: LabelData) =>
        seamLabel.originalStartAngle + ringAngle(data.originalStartAngle - seamLabel.originalStartAngle);

    /** Lay the names out at a share of the size they were measured at. */
    const place = (size: number): Placement[] => {
        let lastEnd = Number.NEGATIVE_INFINITY;
        return ringOrder.map((data) => {
            const textLength = data.textLength * size;
            const radius = Math.max(1, data.radius);
            const pathAngleSpan = (TEXT_START_OFFSET + textLength + EXTRA_BREATHING_ROOM) / radius;
            const textAngleSpan = (TEXT_START_OFFSET + textLength) / radius;
            let startAngle = originAngle(data);
            let dashAngle: number | undefined;
            if (startAngle < lastEnd) {
                startAngle = lastEnd + EXTRA_BREATHING_ROOM / radius;
                dashAngle = startAngle - SPACE_BEFORE_DASH / radius;
            }

            lastEnd = startAngle + textAngleSpan + SPACE_AFTER_DASH / radius;
            return { data, size, startAngle, dashAngle, pathAngleSpan, textAngleSpan, end: lastEnd };
        });
    };

    const draw = (placements: Placement[]) => placements.forEach(({ data, size, startAngle, dashAngle, pathAngleSpan }) => {
        const { element, pathElement, pathId, radius } = data;
        pathElement.setAttribute('d', arcPath(radius, startAngle, pathAngleSpan));
        const fontSize = String(Number(element.getAttribute('font-size')) * size);
        element.style.setProperty('font-size', fontSize + 'px');

        let separator = container.querySelector<SVGTextElement>(`#plot-separator-${pathId}`);
        if (dashAngle === undefined) {
            separator?.remove();
            return;
        }
        const dashRadius = radius + 1;
        const x = dashRadius * Math.cos(dashAngle);
        const y = dashRadius * Math.sin(dashAngle);
        const deg = (dashAngle + Math.PI / 2) * 180 / Math.PI;
        if (!separator) {
            separator = container.ownerDocument.win.createSvg('text');
            separator.setAttribute('id', `plot-separator-${pathId}`);
            separator.setAttribute('class', 'rt-storybeat-title rt-plot-dash-separator');
            separator.setAttribute('text-anchor', 'middle');
            separator.setAttribute('dy', '-3');
            separator.textContent = '—';
            pathElement.parentElement?.appendChild(separator);
        }
        separator.setAttribute('font-size', fontSize);
        separator.setAttribute('transform', `translate(${formatNumber(x)}, ${formatNumber(y)}) rotate(${formatNumber(deg)})`);
    });

    const pastOneTurn = (placements: Placement[]) =>
        placements[placements.length - 1].end > seamLabel.originalStartAngle + TWO_PI;

    if (gossamer && seamLabel) {
        const layouts = [1, 1 / enlargedBy(svgRoot)].map(size => {
            let placements = place(size);
            // A cascade longer than one turn drifts away from the actual beats.
            // Re-anchor the names and omit collisions instead of wrapping twice.
            if (pastOneTurn(placements)) {
                placements = placements.map(item => ({ ...item, startAngle: originAngle(item.data), dashAngle: undefined }));
            }
            return { placements, labels: placements.map(({ data, startAngle, textAngleSpan }) =>
                ({ angle: startAngle, radius: data.radius, length: textAngleSpan })) };
        });
        const [large, normal] = layouts;
        let drawn: typeof large | undefined;
        const fit = (cssScale: number) => {
            // The gap between names is judged by the screen, so zooming in hides none.
            const scale = cssScale * windowZoom(svgRoot.ownerDocument.win);
            // Larger names must not cost a name that shows at the normal size.
            const [largeShown, normalShown] = layouts.map(({ labels }) => beatLabels(labels, scale));
            const dropsOne = normalShown.some((shown, i) => shown && !largeShown[i]);
            const layout = dropsOne ? normal : large;
            const visible = dropsOne ? normalShown : largeShown;
            layout.placements.forEach(({ data }, i) => {
                data.element.closest('.rt-scene-group')?.classList.toggle('ert-beat-crowded', !visible[i]);
            });
            if (drawn === layout) return;
            draw(layout.placements);
            drawn = layout;
        };
        fitNames.set(svgRoot, fit);
        fit(wheelScale(svgRoot));
    } else if (svgRoot && seamLabel) {
        // Larger names must not run past a full turn and cover the first ones.
        const large = place(1);
        draw(pastOneTurn(large) ? place(1 / enlargedBy(svgRoot)) : large);
    }

    bringChapterMarkersToFront(container);
    state.success = true;
    beatLabelAdjustState.set(container, state);
}
