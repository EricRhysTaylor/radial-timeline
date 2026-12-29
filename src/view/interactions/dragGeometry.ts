/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Shared drag geometry and overlay chrome.
 *
 * Narrative drag (reorder + rename) and Chronologue drag (re-date) commit
 * completely different things, but they draw the same affordances on the same
 * ring. This module is the single source of truth for that chrome so the two
 * controllers cannot drift apart visually.
 */

import { TFile, type App } from 'obsidian';
import { arcPath } from '../../renderer/layout/Paths';
import { DRAG_DROP_TICK_INSET, DRAG_DROP_TICK_LENGTH } from '../../renderer/layout/LayoutConstants';
import { formatNumber } from '../../utils/svg';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Lucide move-horizontal, centered on origin so rotate() works naturally. */
const INDICATOR_ICON = [
    'M 6 -4 L 10 0 L 6 4',
    'M -10 0 L 10 0',
    'M -6 -4 L -10 0 L -6 4'
].join(' ');
const INDICATOR_OFFSET = 22;

export function cssEscape(value: string): string {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(value);
    }
    return value.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

/** Highest ring index present — the only ring either drag mode operates on. */
export function getOuterRingIndex(svg: SVGSVGElement): number {
    const rings = Array.from(svg.querySelectorAll<SVGGElement>('.rt-scene-group'))
        .map(group => Number(group.getAttribute('data-ring') ?? -1)) // SAFE: -1 is filtered out on the next line
        .filter(ring => ring >= 0);
    return rings.length > 0 ? Math.max(...rings) : 0;
}

export function resolvePublishStageColorFromGroup(app: App, group: SVGGElement): string {
    const readCssVariable = (name: string): string | undefined => {
        const value = getComputedStyle(group.ownerDocument.documentElement).getPropertyValue(name).trim();
        return value || undefined; // SAFE: an unset CSS variable reads as empty; undefined drives the next lookup
    };

    const normalizeStage = (raw: unknown): 'Zero' | 'Author' | 'House' | 'Press' => {
        const value: unknown = Array.isArray(raw) ? raw[0] : raw;
        const stage = (typeof value === 'string' ? value : '').trim().toLowerCase(); // SAFE: absent stage normalizes to Zero below
        if (stage === 'author') return 'Author';
        if (stage === 'house') return 'House';
        if (stage === 'press') return 'Press';
        return 'Zero';
    };

    const encodedPath = group.getAttribute('data-path');
    const filePath = encodedPath ? decodeURIComponent(encodedPath) : '';
    let stage: 'Zero' | 'Author' | 'House' | 'Press' = 'Zero';
    if (filePath) {
        const file = app.vault.getAbstractFileByPath(filePath);
        if (file instanceof TFile) {
            const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
            if (frontmatter) {
                stage = normalizeStage(
                    frontmatter['Publish Stage'] ?? frontmatter['publish stage'] ?? frontmatter['publishStage']
                );
            }
        }
    }

    return readCssVariable(`--rt-publishStageColors-${stage}`)
        || readCssVariable('--rt-publishStageColors-Zero')
        || '#9370DB'; // SAFE: brand Zero-draft violet, used only if the theme defines no stage variables at all
}

/** The subplot colour a scene group is painted with (stamped by the render), or its literal fill when the group carries none. */
export function resolveSubplotColorFromGroup(group: Element): string | undefined {
    const subplotColor = group.getAttribute('data-subplot-color');
    if (subplotColor) return subplotColor;

    const scenePath = group.querySelector<SVGPathElement>('.rt-scene-path');
    const fillAttr = scenePath?.getAttribute('fill')?.trim();
    if (fillAttr && !fillAttr.startsWith('url(')) return fillAttr;
    return undefined;
}

/** A whole ring between two radii: both circles, each drawn as two half arcs. */
export function ringOutlinePath(innerR: number, outerR: number): string {
    const circle = (r: number): string => {
        const x = formatNumber(r);
        return `M ${x} 0 A ${x} ${x} 0 1 1 ${formatNumber(-r)} 0 A ${x} ${x} 0 1 1 ${x} 0 Z`;
    };
    return `${circle(outerR)} ${circle(innerR)}`;
}

/**
 * One outline around a whole ring, marking where a drop works. Laid over the
 * rings and act spokes (under the number squares), so neighbouring rings
 * cannot cover any edge.
 */
export class RingOutline {
    private element: SVGGElement | null = null;
    private ring: number | null = null;

    constructor(private readonly svg: SVGSVGElement) {}

    show(ring: number | null, color?: string): void {
        if (ring === this.ring) return;
        this.clear();
        if (ring === null) return;
        const cells = Array.from(this.svg.querySelectorAll(`.rt-scene-group[data-ring="${ring}"], .rt-void-cell[data-ring="${ring}"]`));
        const innerR = Math.min(...cells.map(el => Number(el.getAttribute('data-inner-r'))));
        const outerR = Math.max(...cells.map(el => Number(el.getAttribute('data-outer-r'))));
        if (!Number.isFinite(innerR) || !Number.isFinite(outerR)) return;

        const doc = this.svg.ownerDocument;
        const outline = doc.createElementNS(SVG_NS, 'g');
        outline.classList.add('rt-membership-ring-outline');
        if (color) outline.style.setProperty('--rt-membership-color', color);
        const geometry = ringOutlinePath(innerR, outerR);
        for (const cls of ['rt-membership-ring-halo', 'rt-membership-ring-line']) {
            const path = doc.createElementNS(SVG_NS, 'path');
            path.classList.add(cls);
            path.setAttribute('d', geometry);
            outline.appendChild(path);
        }
        const squares = this.svg.querySelector('.rt-number-squares');
        if (squares) squares.before(outline);
        else this.svg.appendChild(outline);
        this.element = outline;
        this.ring = ring;
    }

    clear(): void {
        this.element?.remove();
        this.element = null;
        this.ring = null;
    }
}

const LABEL_GAP = 16;

/** Where a label starts: after the pointer, or before it when the window ends first. */
export function beside(pointer: number, size: number, room: number): number {
    const after = pointer + LABEL_GAP;
    if (after + size <= room) return after;
    return Math.max(0, Math.min(pointer - LABEL_GAP - size, room - size));
}

/** The label beside the pointer during a drag: what the drop will do, then a quieter second line. */
export class DragLabel {
    private parts: { root: HTMLElement; action: HTMLElement; detail: HTMLElement } | null = null;

    constructor(private readonly svg: SVGSVGElement) {}

    show(action: string, detail: string, pointer: { x: number; y: number } | null): void {
        const body = this.svg.ownerDocument?.body;
        if (!body) return;
        if (!this.parts) {
            const root = body.createDiv({ cls: 'ert-drag-membership-preview' });
            this.parts = {
                root,
                action: root.createDiv({ cls: 'ert-drag-membership-preview-action' }),
                detail: root.createDiv({ cls: 'ert-drag-membership-preview-detail' }),
            };
        }
        const { root, action: actionEl, detail: detailEl } = this.parts;
        if (actionEl.textContent !== action) actionEl.setText(action);
        if (detailEl.textContent !== detail) detailEl.setText(detail);
        if (pointer) {
            const view = this.svg.win;
            root.style.setProperty('--rt-drag-preview-x', `${beside(pointer.x, root.offsetWidth, view.innerWidth)}px`);
            root.style.setProperty('--rt-drag-preview-y', `${beside(pointer.y, root.offsetHeight, view.innerHeight)}px`);
        }
    }

    hide(): void {
        this.parts?.root.remove();
        this.parts = null;
    }
}

// The indicator can appear before or after a hover window moves the wedge.
// Keep the displayed midpoint separate from the angles used for drop ordering.
const displayedCenters = new WeakMap<Element, number>();
const visibleIndicators = new WeakMap<Element, SVGGElement>();

export function setDisplayedCenter(group: Element, angle?: number): void {
    if (angle === undefined) displayedCenters.delete(group);
    else displayedCenters.set(group, angle);
    const indicator = visibleIndicators.get(group);
    if (indicator) positionIndicator(group, indicator);
}

function positionIndicator(group: Element, indicator: SVGGElement): void {
    const centerAngle = displayedCenters.get(group) ??
        (Number(group.getAttribute('data-start-angle')) + Number(group.getAttribute('data-end-angle'))) / 2;
    const r = Number(group.getAttribute('data-outer-r')) + INDICATOR_OFFSET;
    if (!Number.isFinite(centerAngle) || !Number.isFinite(r)) return;
    const x = r * Math.cos(centerAngle);
    const y = r * Math.sin(centerAngle);
    const rotDeg = (centerAngle * 180) / Math.PI + 90;
    indicator.setAttribute('transform', `translate(${x}, ${y}) rotate(${rotDeg})`);
}

/**
 * Drop tick, drop arc and hover indicator for one SVG.
 *
 * Elements are created lazily in `#rt-overlays` and re-adopted if a re-render
 * replaced them, so a controller instance survives a timeline refresh.
 */
export class DragOverlays {
    private tick: SVGPathElement | null = null;
    private arc: SVGPathElement | null = null;
    private indicator: SVGGElement | null = null;
    private indicatorOwner: SVGGElement | null = null;

    /**
     * @param arcRadius - Where the drag arc runs. Each mode keeps it clear of its
     *   own perimeter labels; the drop tick hangs inward from it.
     */
    constructor(
        private readonly svg: SVGSVGElement,
        private readonly arcRadius: number
    ) {}

    createIndicator(): void {
        if (this.indicator?.isConnected) return;
        const doc = this.svg.ownerDocument;
        const group = doc.createElementNS(SVG_NS, 'g');
        group.classList.add('rt-drag-reorder-indicator');
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', INDICATOR_ICON);
        group.appendChild(path);
        this.mount(group);
        this.indicator = group;
    }

    showIndicator(group: SVGGElement, color: string | undefined): void {
        if (!this.indicator) return;
        if (this.indicatorOwner) visibleIndicators.delete(this.indicatorOwner);
        this.indicatorOwner = group;
        visibleIndicators.set(group, this.indicator);
        positionIndicator(group, this.indicator);
        if (color) {
            this.indicator.style.setProperty('--rt-drag-indicator-color', color);
        } else {
            this.indicator.style.removeProperty('--rt-drag-indicator-color');
        }
        this.indicator.classList.add('rt-visible');
    }

    hideIndicator(): void {
        if (!this.indicator) return;
        if (this.indicatorOwner) visibleIndicators.delete(this.indicatorOwner);
        this.indicatorOwner = null;
        this.indicator.classList.remove('rt-visible');
        this.indicator.style.removeProperty('--rt-drag-indicator-color');
    }

    showTick(startAngle: number, color: string | undefined): void {
        const rOuter = this.arcRadius - DRAG_DROP_TICK_INSET;
        const rInner = rOuter - DRAG_DROP_TICK_LENGTH;
        const tick = this.ensureTick();
        tick.classList.remove('ert-hidden');
        tick.setAttribute(
            'd',
            `M ${rInner * Math.cos(startAngle)} ${rInner * Math.sin(startAngle)} `
            + `L ${rOuter * Math.cos(startAngle)} ${rOuter * Math.sin(startAngle)}`
        );
        applyStroke(tick, color);
    }

    /**
     * Arc from the dragged scene to the drop point, along the book's own order:
     * clockwise to a later point, counter-clockwise to an earlier one. It never
     * crosses the seam at the book's opening — reaching an earlier scene by
     * running forward past the closing scene would picture time wrapping round.
     */
    showArc(startAngle: number, endAngle: number, color: string | undefined): void {
        const arc = this.ensureArc();
        arc.classList.remove('ert-hidden');
        arc.setAttribute('d', arcPath(this.arcRadius, startAngle, endAngle));
        applyStroke(arc, color);
    }

    /** Hide tick and arc. The indicator is hover chrome and is left alone. */
    clear(): void {
        [this.tick, this.arc].forEach(element => {
            if (!element) return;
            element.setAttribute('d', '');
            element.removeAttribute('stroke');
            element.style.removeProperty('--rt-drag-stroke-color');
            element.classList.add('ert-hidden');
        });
    }

    private ensureTick(): SVGPathElement {
        this.tick = this.ensureOverlayPath(this.tick, 'rt-drop-target-tick');
        return this.tick;
    }

    private ensureArc(): SVGPathElement {
        this.arc = this.ensureOverlayPath(this.arc, 'rt-drop-target-arc');
        return this.arc;
    }

    private ensureOverlayPath(current: SVGPathElement | null, className: string): SVGPathElement {
        if (current?.isConnected) return current;

        const existing = this.svg.querySelector<SVGPathElement>(`.${className}`);
        if (existing) {
            existing.classList.add('ert-hidden');
            existing.setAttribute('d', '');
            existing.removeAttribute('stroke');
            return existing;
        }

        const path = this.svg.ownerDocument.createElementNS(SVG_NS, 'path');
        path.classList.add(className, 'ert-hidden');
        path.setAttribute('d', '');
        this.mount(path);
        return path;
    }

    private mount(element: SVGElement): void {
        const overlays = this.svg.querySelector<SVGGElement>('#rt-overlays');
        if (overlays) overlays.appendChild(element);
        else this.svg.appendChild(element);
    }
}

function applyStroke(element: SVGPathElement, color: string | undefined): void {
    if (color) {
        element.style.setProperty('--rt-drag-stroke-color', color);
        element.setAttribute('stroke', color);
    } else {
        element.style.removeProperty('--rt-drag-stroke-color');
        element.removeAttribute('stroke');
    }
}
