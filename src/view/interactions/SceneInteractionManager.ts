/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * Scene Interaction Manager
 * 
 * Manages scene hover interactions, synopsis display, and scene title auto-expansion.
 * Extracted from the 400-line closure in TimeLineView.ts to enable reuse across modes.
 */

import type { RadialTimelineView } from '../TimeLineView';
import { measureInteraction } from '../../renderer/utils/Performance';
import {
    SceneAngleData,
    needsExpansion,
    calculateTargetSize,
    getSegmentBoundaries,
    redistributeAngles,
    expandIntoGap,
    buildArcPath
} from './SceneTitleExpansion';
import { applySceneTitleGeometry } from '../../renderer/dom/SceneTitleOrientation';
import { SCENE_TITLE_INSET } from '../../renderer/layout/LayoutConstants';
import { LENS_END_PX, LENS_FOCUS_PX, LENS_WALL_PX, lensFocus, lensLayout, needsLens, openingSpan, walkingSpan, type LensItem, type LensLayout } from './SceneLens';
import { beatStagePaths, type RingItem } from './beatStage';
import { getOuterRingIndex } from './dragGeometry';
import { wheelIndex } from '../../renderer/dom/SceneDOMIndex';
import { sceneMarkTransform } from '../../renderer/utils/DenseNumbers';
import { tracesHoveredScene } from '../../synopsis/previewSides';

/** Clip ids are document-wide, and two timelines can be open at once. */
let bandClipSeq = 0;

/** How long the pointer rests on a scene of a crowded ring before the lens opens. Any less is passing by. */
const LENS_DELAY_MS = 120;

/** A ring, or one act's stretch of it, in order. The drawing never changes under one manager. */
interface RingStretch {
    items: SceneAngleData[];
    groups: Element[];
}

interface OpenLens {
    ring: RingStretch;
    radius: number;
    focus: number;
    layout: LensLayout;
    /** When the pointer came to the focus, and how many scenes in a row it has only passed by. */
    entered: number;
    passed: number;
    /** Each redrawn scene's attributes from before the lens. */
    saved: Map<number, Array<[Element, string, string | null]>>;
}

/** A ring between two radii, as one even-odd path. */
function annulusPath(outer: number, inner: number): string {
    const circle = (r: number) => `M ${r} 0 A ${r} ${r} 0 1 1 ${-r} 0 A ${r} ${r} 0 1 1 ${r} 0 Z`;
    return `${circle(outer)} ${circle(inner)}`;
}

export class SceneInteractionManager {
    private svg: SVGSVGElement;
    private enabled: boolean = true;
    private totalSegments: number = 3;
    
    // State tracking
    private currentGroup: Element | null = null;
    private currentSceneId: string | null = null;
    private rafId: number | null = null;
    private rafWin: Window | null = null;
    private registerFn: ((fn: () => void) => void) | null = null;
    
    // Original state storage for reset
    private originalAngles = new Map<string, { start: number; end: number; path: string | null }>();
    private originalSquareTransforms = new Map<string, string>();
    private originalMarkTransforms = new Map<Element, string>();

    /** Everything a hover can mute. The wheel's scene layers never change under one manager. */
    private muteTargets?: Element[];
    /** A hovered scene is lit, so the next one only swaps what differs. */
    private selectionApplied = false;

    private readonly stretches = new Map<string, RingStretch>();
    private lens: OpenLens | null = null;
    private lensTimer: number | null = null;
    private pointer: { x: number; y: number } | null = null;

    // Groups with suppressed pointer-events during expansion (prevents hover flickering)
    private suppressedGroups = new Set<string>();

    // Text measurement element (reused to avoid constant creation/destruction)
    private measurementText: SVGTextElement;
    /**
     * The hover outline's two groups stay in the wheel and only their edges come
     * and go: adding or removing a group restyles every layer drawn after it,
     * about 400 ms each time at 1,000 scenes.
     */
    private outlineGroups?: SVGGElement[];
    private outlineEdges: Element[] = [];
    private titleCopies?: ReadonlyArray<readonly [Element, Element | null]>;
    
    // Cleanup registration (for Obsidian's Component system)
    private cleanupCallbacks: (() => void)[] = [];
    
    constructor(private readonly view: RadialTimelineView, svg: SVGSVGElement, totalActs?: number) {
        this.svg = svg;
        // Prefer segment count from the rendered SVG so hover redistribution matches the actual geometry.
        const svgSegments = this.getSegmentCountFromSvg(svg);
        this.totalSegments = svgSegments ?? Math.max(3, totalActs ?? 3);
        // Cleanups belong to the SVG this manager was built for, not to the view.
        this.registerFn = (fn) => view.renderScope.register(fn);
        
        // Create reusable text measurement element
        this.measurementText = svg.ownerDocument.win.createSvg('text');
        this.measurementText.classList.add('rt-measure-text');
        svg.appendChild(this.measurementText);
        // With the wheel's first drawing, so the first hover has no new group to restyle the wheel for.
        this.prepareOutline();
        
        // Register cleanup for animation frames and pin-state callback
        const onPinStateChange = (state: 'pinned' | 'unpinned' | 'stepped', hovered?: Element) => {
            if (state === 'stepped') {
                // The arrow keys moved the pin: light the new pinned scene and
                // mute the old one around the scene still under the pointer.
                if (this.currentGroup && tracesHoveredScene(this.view.currentMode)) {
                    this.applySelection(this.currentGroup, this.currentSceneId ?? '');
                }
                return;
            }
            if (state === 'pinned') {
                if (this.isGeometryChanged()) {
                    this.resetAngularRedistribution();
                }
                if (!tracesHoveredScene(this.view.currentMode)) {
                    this.clearSelection();
                }
                return;
            }
            if (hovered && tracesHoveredScene(this.view.currentMode)) {
                if (this.isGeometryChanged()) {
                    this.resetAngularRedistribution();
                }
                this.clearSelection();
                const sceneId = hovered.querySelector('.rt-scene-path')?.id ?? this.currentSceneId ?? '';
                this.currentGroup = hovered;
                this.currentSceneId = sceneId || null;
                this.svg.classList.add('scene-hover');
                this.applySelection(hovered, sceneId);
                if (this.enabled && this.view.plugin.settings.enableSceneTitleAutoExpand) {
                    if (hovered.querySelector('.rt-scene-title')) this.redistributeActScenes(hovered);
                }
                this.showHoverOutline(hovered);
            }
        };
        if (view.sceneDetails) view.sceneDetails.onPinStateChange = onPinStateChange;
        this.register(() => {
            if (view.sceneDetails?.onPinStateChange === onPinStateChange) {
                view.sceneDetails.onPinStateChange = undefined;
            }
            if (this.rafId !== null) {
                this.rafWin?.cancelAnimationFrame(this.rafId);
                this.rafId = null;
                this.rafWin = null;
            }
            this.cancelLensTimer();
        });
    }

    setActCount(count: number): void {
        this.totalSegments = Math.max(1, count);
    }
    /**
     * Read act count from the rendered SVG (authoritative for hover redistribution)
     */
    private getSegmentCountFromSvg(svg: SVGSVGElement): number | null {
        const attr = svg.getAttribute('data-segment-count') ?? svg.getAttribute('data-num-acts');
        if (!attr) return null;
        const parsed = parseInt(attr, 10);
        return Number.isFinite(parsed) && parsed >= 1 ? parsed : null;
    }

    /**
     * Safely read angle attribute with raw fallback for higher precision
     */
    private getAngleAttr(el: Element, rawAttr: string, fallbackAttr: string): number {
        const raw = el.getAttribute(rawAttr);
        if (raw !== null && raw !== undefined && raw !== '') {
            const val = Number(raw);
            if (Number.isFinite(val)) return val;
        }
        const fb = el.getAttribute(fallbackAttr);
        const fbNum = fb !== null && fb !== undefined && fb !== '' ? Number(fb) : NaN;
        return Number.isFinite(fbNum) ? fbNum : 0;
    }

    /**
     * Ensure totalActs stays in sync with the rendered SVG
     */
    private refreshActCount(): void {
        const svgSegments = this.getSegmentCountFromSvg(this.svg);
        if (svgSegments !== null) {
            this.totalSegments = svgSegments;
        }
    }

    
    /**
     * Enable or disable title expansion based on settings
     */
    setTitleExpansionEnabled(enabled: boolean): void {
        this.enabled = enabled;
    }
    
    /**
     * Handle scene hover.
     * Instrumented: 'hover.enter.js' / 'hover.enter.frame' in the perf buffer
     * (read via the "Copy performance report" command) so hover cost on large
     * books is measured, not guessed.
     */
    onSceneHover(group: Element, sceneId: string, mouseEvent?: MouseEvent): void {
        const view = this.view;
        if (!view) return;
        // SAFE: the svg belongs to a live view; its document always has a window
        const win = this.svg.ownerDocument.defaultView!;
        measureInteraction(view.plugin, 'hover.enter', win, () => this.doSceneHover(view, group, sceneId, mouseEvent));
    }

    private doSceneHover(view: RadialTimelineView, group: Element, sceneId: string, mouseEvent?: MouseEvent): void {
        if (mouseEvent) this.pointer = { x: mouseEvent.clientX, y: mouseEvent.clientY };
        this.cancelLensTimer();
        // Inside an open lens the next scene takes over in place. Otherwise an
        // expanded state always returns to baseline first, which keeps
        // consecutive hover transitions deterministic.
        const inLens = this.isExpansionOn() && this.walkLens(group, mouseEvent?.timeStamp);
        if (!inLens && this.isGeometryChanged()) {
            this.resetAngularRedistribution();
        }
        
        this.currentGroup = group;
        this.currentSceneId = sceneId;
        const lights = !view.sceneDetails.pinned || tracesHoveredScene(view.currentMode);
        // Lit before the details measure the page, so entering the wheel restyles it once, not three times.
        view.sceneDetails.hover(group, mouseEvent, () => {
            this.svg.classList.add('scene-hover');
            if (lights) this.applySelection(group, sceneId);
        });
        if (!lights) return;

        // Trace the final geometry even when the title already fits.
        if (!inLens && this.isExpansionOn()) {
            const sceneTitle = group.querySelector('.rt-scene-title');
            if (sceneTitle) {
                this.redistributeActScenes(group);
            }
        }
        this.showHoverOutline(group);
    }

    private isExpansionOn(): boolean {
        return this.enabled && Boolean(this.view.plugin.settings.enableSceneTitleAutoExpand);
    }

    private isGeometryChanged(): boolean {
        return this.originalAngles.size > 0 || this.outlineEdges.length > 0 || this.lens !== null;
    }
    
    /**
     * Handle scene leave.
     * Instrumented: 'hover.leave.js' / 'hover.leave.frame' (see onSceneHover).
     */
    onSceneLeave(): void {
        const view = this.view;
        this.cancelLensTimer();
        // SAFE: the svg belongs to a live view; its document always has a window
        const win = this.svg.ownerDocument.defaultView!;
        const leave = () => {
            // Always reset expansion if we have stored angles
            // This ensures we clean up properly even if state changed during hover
            if (this.isGeometryChanged()) {
                this.resetAngularRedistribution();
            }

            // Clear selection
            this.clearSelection();

            this.currentGroup = null;
            view?.sceneDetails.leave();
            this.currentSceneId = null;
        };
        if (view) {
            measureInteraction(view.plugin, 'hover.leave', win, leave);
        } else {
            leave();
        }
    }
    
    /**
     * Update synopsis position on mouse move
     */
    onMouseMove(e: MouseEvent): void {
        this.pointer = { x: e.clientX, y: e.clientY };
        // Still moving: a sweep opens no lens.
        if (this.currentGroup && this.lensTimer !== null) this.scheduleLens(this.currentGroup);
        if (this.rafId !== null) return;

        const win = this.svg.ownerDocument.defaultView;
        if (!win) return;
        this.rafWin = win;
        const rafId = win.requestAnimationFrame(() => {
            this.rafId = null;
            this.rafWin = null;
            
            const view = this.view;
            if (!view || (view.sceneDetails.pinned && !tracesHoveredScene(view.currentMode))) return;

            // Live-sync title expansion with current setting without requiring view reopen.
            const expansionOn = this.isExpansionOn();
            if (!expansionOn && (this.originalAngles.size > 0 || this.lens)) {
                this.resetAngularRedistribution();
                if (this.currentGroup) this.showHoverOutline(this.currentGroup);
            } else if (this.lens) {
                this.meetWall();
            } else if (expansionOn && this.currentGroup && this.originalAngles.size === 0 && this.lensTimer === null) {
                const sceneTitle = this.currentGroup.querySelector('.rt-scene-title');
                if (sceneTitle) {
                    this.redistributeActScenes(this.currentGroup);
                    this.showHoverOutline(this.currentGroup);
                }
            }

        });
        this.rafId = rafId;
    }
    
    /**
     * Clean up resources
     */
    cleanup(): void {
        this.cancelLensTimer();
        if (this.rafId !== null) {
            this.rafWin?.cancelAnimationFrame(this.rafId);
            this.rafId = null;
            this.rafWin = null;
        }
        
        if (this.measurementText && this.measurementText.parentNode) {
            this.measurementText.parentNode.removeChild(this.measurementText);
        }
        
        this.resetAngularRedistribution();
        this.clearSelection();

        // Belt-and-suspenders: ensure pointer-events restored even if reset was a no-op
        this.suppressedGroups.forEach(id => {
            const group = this.svg.getElementById(id);
            if (group) group.removeAttribute('pointer-events');
        });
        this.suppressedGroups.clear();

        this.cleanupCallbacks.forEach(fn => {
            try { fn(); } catch { /* ignore */ }
        });
        this.cleanupCallbacks = [];
    }
    
    // ========================================================================
    // Private Helper Methods
    // ========================================================================
    
    private clearSelection(): void {
        this.selectionApplied = false;
        const all = this.getMuteTargets();
        all.forEach(el => el.classList.remove('rt-selected'));
        
        // Only clear muted state when NOT in Gossamer mode
        const view = this.view;
        if (view && view.currentMode !== 'gossamer') {
            all.forEach(el => el.classList.remove('rt-non-selected'));
            this.syncTitleCopies();
        }
    }

    private getMuteTargets(): Element[] {
        return this.muteTargets ??= Array.from(this.svg.querySelectorAll(
            '.rt-scene-path, .rt-number-square, .rt-number-text, .rt-scene-title, .rt-discontinuity-marker'));
    }

    private applySelection(group: Element, sceneId: string): void {
        // Highlight the path
        const pathEl = group.querySelector('.rt-scene-path');
        if (pathEl) pathEl.classList.add('rt-selected');
        
        // Highlight number square and text
        const numbers = wheelIndex(this.svg).byId.get(sceneId)?.numbers ?? [];
        numbers.forEach(number => number.classList.add('rt-selected'));
        
        const sceneTitle = group.querySelector('.rt-scene-title');
        if (sceneTitle) sceneTitle.classList.add('rt-selected');
        
        // Related scenes stay lit: the same note on other rings and, for a beat on the
        // Narrative timeline, the scenes in its stage (up to the next beat).
        const related = new Set<Element>();
        const currentPathAttr = group.getAttribute('data-path');
        if (currentPathAttr) this.keepPathLit(currentPathAttr, related, group);
        const pinned = this.view.sceneDetails.pinned;
        if (pinned) this.keepPathLit(encodeURIComponent(pinned.path), related, group);
        if (group.getAttribute('data-item-type') === 'Beat' && currentPathAttr && this.view.currentMode === 'narrative') {
            for (const path of beatStagePaths(this.outerRingItems(), currentPathAttr)) this.keepPathLit(path, related, group);
        }

        // Moving straight from another scene: that one is no longer selected.
        // Chronologue lights the scene's other cells itself (highlightScene).
        if (this.selectionApplied) {
            const selected = new Set<Element | null>([pathEl, sceneTitle, ...numbers]);
            const keepsCopies = this.view.currentMode === 'chronologue';
            this.getMuteTargets().forEach(el => {
                if (!el.classList.contains('rt-selected') || selected.has(el)) return;
                if (keepsCopies && related.has(el) && el.classList.contains('rt-scene-path')) return;
                el.classList.remove('rt-selected');
            });
        }
        this.selectionApplied = true;

        // Mute everything else
        this.getMuteTargets().forEach(el => {
            const lit = el.classList.contains('rt-selected') || related.has(el);
            const muted = el.classList.contains('rt-non-selected');
            if (!lit) {
                if (!muted) el.classList.add('rt-non-selected');
            }
            // A mode's own hover may have muted a scene that stays lit here,
            // such as the pinned scene in Chronologue: light it again.
            // Gossamer's muting is its own (clearSelection leaves it too).
            else if (muted && this.view.currentMode !== 'gossamer') el.classList.remove('rt-non-selected');
        });
        this.syncTitleCopies();
    }

    /**
     * Chronologue paints each title through an SVG <use> above the rings. The
     * copy can't see classes on its hidden source, so it carries the muted and
     * selected marks itself: the stylesheet mutes it through
     * --ert-scene-title-fill and, while a scene is pinned, bolds the selected copy.
     */
    private syncTitleCopies(): void {
        if (this.view.currentMode !== 'chronologue') return;
        // One wheel per manager: pair each copy with its title once.
        this.titleCopies ??= Array.from(this.svg.querySelectorAll('.rt-scene-title-use[data-scene-id]'), copy =>
            [copy, this.svg.getElementById(`scene-title-${copy.getAttribute('data-scene-id')}`)] as const);
        for (const [copy, title] of this.titleCopies) {
            for (const mark of ['rt-non-selected', 'rt-selected']) {
                const on = !!title?.classList.contains(mark);
                if (copy.classList.contains(mark) !== on) copy.classList.toggle(mark, on);
            }
        }
    }
    
    /** Every drawing of the note at this (encoded) path, on any ring, joins the lit set. */
    private keepPathLit(encodedPath: string, related: Set<Element>, hovered: Element): void {
        for (const { group, arc, title, numbers } of wheelIndex(this.svg).byPath.get(decodeURIComponent(encodedPath)) ?? []) {
            if (group === hovered) continue;
            if (arc) related.add(arc);
            if (title) related.add(title);
            numbers.forEach(number => related.add(number));
        }
    }

    /** The outer ring's scenes and beats in book order (clockwise from the top). */
    private outerRingItems(): RingItem[] {
        const outer = getOuterRingIndex(this.svg);
        return Array.from(this.svg.querySelectorAll<SVGGElement>(`.rt-scene-group[data-ring="${outer}"][data-path]:not([data-path=""])`))
            .map(group => ({ group, angle: Number(group.getAttribute('data-start-angle-raw')) }))
            .sort((a, b) => a.angle - b.angle)
            .map(({ group }): RingItem => {
                const path = group.getAttribute('data-path')!; // SAFE: the selector requires a non-empty data-path
                if (group.getAttribute('data-item-type') !== 'Beat') return { kind: 'Scene', path };
                return { kind: 'Beat', path, beatKind: group.getAttribute('data-beat-kind') === 'run' ? 'run' : 'moment' };
            });
    }

    // ========================================================================
    // Scene Title Expansion Logic
    // ========================================================================
    
    /** Only the hovered scene's act and ring can move, so only they are stored. */
    private storeOriginalAngles(groups: Element[]): void {
        if (this.originalAngles.size > 0) return; // Already stored
        
        const view = this.view;
        if (!view) return;
        
        groups.forEach((group: Element) => {
            const start = this.getAngleAttr(group, 'data-start-angle-raw', 'data-start-angle');
            const end = this.getAngleAttr(group, 'data-end-angle-raw', 'data-end-angle');
            const scenePathEl = group.querySelector<SVGPathElement>('.rt-scene-path');
            this.originalAngles.set(group.id, { start, end, path: scenePathEl?.getAttribute('d') ?? null });

            // Store original number square transforms
            if (scenePathEl) {
                const sceneId = scenePathEl.id;
                const mark = wheelIndex(this.svg).byId.get(sceneId)?.mark;
                if (mark) this.originalMarkTransforms.set(mark, mark.getAttribute('transform') ?? '');
                const numberSquareGroup = view.getSquareGroupForSceneId(this.svg, sceneId);
                
                if (numberSquareGroup) {
                    const originalTransform = numberSquareGroup.getAttribute('transform') || '';
                    this.originalSquareTransforms.set(sceneId, originalTransform);
                }
            }
        });
    }
    
    private removeHoverOutline(): void {
        this.outlineEdges.forEach(edge => edge.remove());
        this.outlineEdges = [];
    }

    private resetAngularRedistribution(): void {
        this.removeHoverOutline();
        this.closeLens();
        this.originalAngles.forEach((angles, groupId) => {
            const group = this.svg.getElementById(groupId);
            if (!group) return;
            
            // Restore the rendered path exactly, including its original radius precision.
            const path = group.querySelector('.rt-scene-path');
            if (path && angles.path !== null) path.setAttribute('d', angles.path);
            
            // Reset text path
            applySceneTitleGeometry(group, angles.start, angles.end);
            
            // Reset number square transform
            const scenePathEl = group.querySelector('.rt-scene-path') as SVGPathElement;
            if (scenePathEl) {
                const sceneId = scenePathEl.id;
                const originalTransform = this.originalSquareTransforms.get(sceneId);
                if (originalTransform !== undefined) {
                    const match = originalTransform.match(/translate\(([^,]+),\s*([^)]+)\)/);
                    if (match) {
                        const view = this.view;
                        if (view) {
                            view.setNumberSquareGroupPosition(
                                this.svg,
                                sceneId,
                                parseFloat(match[1]),
                                parseFloat(match[2])
                            );
                        }
                    }
                }
            }
        });
        
        // Restore pointer-events on suppressed groups
        this.suppressedGroups.forEach(id => {
            const group = this.svg.getElementById(id);
            if (group) group.removeAttribute('pointer-events');
        });
        this.suppressedGroups.clear();

        // Clear stored state after reset
        this.originalMarkTransforms.forEach((transform, mark) => mark.setAttribute('transform', transform));
        this.originalAngles.clear();
        this.originalSquareTransforms.clear();
        this.originalMarkTransforms.clear();
    }
    
    private redistributeActScenes(hoveredGroup: Element): void {
        const stretch = this.ringStretch(hoveredGroup);
        if (!stretch) return;
        const { items: actElements } = stretch;
        const hoveredData = actElements.find(e => e.id === hoveredGroup.id);
        if (actElements.length <= 1 || !hoveredData?.isScene) return; // Don't expand plot slices
        // A crowded ring opens around the scene the pointer rests on, not under a sweep.
        if (this.isCrowded(stretch)) {
            this.scheduleLens(hoveredGroup);
            return;
        }
        this.storeOriginalAngles(stretch.groups);

        // Measure if title needs expansion
        // Measure fit at the title's actual render radius (outerR - inset), not the
        // ring mid-radius — on thick rings (e.g. a single subplot) midR sits far below
        // the text path and computing angle = arc/midR over-expands the slice.
        const hoveredInsetAttr = hoveredGroup.getAttribute('data-title-inset');
        const hoveredTitleInset = hoveredInsetAttr ? Number(hoveredInsetAttr) : SCENE_TITLE_INSET;
        const hoveredTitleR = Math.max(hoveredData.innerRadius, hoveredData.outerRadius - hoveredTitleInset);
        const currentArcPx = (hoveredData.endAngle - hoveredData.startAngle) * hoveredTitleR;
        
        const textWidth = this.measureTitle(hoveredGroup);
        if (textWidth === null) return;

        // Check if expansion is needed
        if (!needsExpansion(textWidth, currentArcPx)) {
            return; // Text already fits
        }

        // Calculate target size
        const targetSize = calculateTargetSize(textWidth, hoveredTitleR);
        
        // Get act boundaries
        this.refreshActCount();
        const actNum = Number(hoveredGroup.getAttribute('data-act'));
        const actBounds = getSegmentBoundaries(actNum, this.totalSegments);
        
        // A Sequence-aligned scene is pinned to its outer-ring angle, so it
        // grows into the gap ahead instead of the ring repacking around it.
        const isAligned = hoveredGroup.getAttribute('data-aligned') === 'true';
        const redistribution = isAligned
            ? expandIntoGap(actElements, hoveredGroup.id, targetSize, actBounds.end)
            : redistributeAngles(
                actElements,
                hoveredGroup.id,
                targetSize,
                actBounds.start,
                actBounds.end
            );
        if (redistribution.length === 0) return; // Nothing to grow into
        
        // Apply redistribution
        redistribution.forEach(result => {
            const group = this.svg.getElementById(result.id);
            if (!group) return;

            this.placeSlice(group, result.newStartAngle, result.newEndAngle);
        });
    }

    /** Moves one drawn slice, with its title, number square and grade mark. */
    private placeSlice(group: Element, startAngle: number, endAngle: number): void {
        const innerR = Number(group.getAttribute('data-inner-r')) || 0;
        const outerR = Number(group.getAttribute('data-outer-r')) || 0;
        applySceneTitleGeometry(group, startAngle, endAngle);
        const path = group.querySelector('.rt-scene-path');
        if (!path) return;
        path.setAttribute('d', buildArcPath(innerR, outerR, startAngle, endAngle));
        const squareRadius = (innerR + outerR) / 2;
        // Today's size while the act is squeezed; the reset restores the fitted size.
        this.view.setNumberSquareGroupPosition(this.svg, path.id,
            squareRadius * Math.cos(startAngle), squareRadius * Math.sin(startAngle), true);
        wheelIndex(this.svg).byId.get(path.id)?.mark?.setAttribute('transform', sceneMarkTransform((startAngle + endAngle) / 2));
    }

    /** The title's drawn width, or null when there is none. */
    private measureTitle(group: Element): number | null {
        const title = group.querySelector('.rt-scene-title');
        const text = title?.textContent ?? '';
        if (!title || !text.trim()) return null;
        this.measurementText.textContent = text;
        const computed = getComputedStyle(title);
        this.measurementText.style.setProperty('--rt-measurement-font-family', computed.fontFamily || 'sans-serif');
        this.measurementText.style.setProperty('--rt-measurement-font-size', computed.fontSize || '19px');
        this.measurementText.style.setProperty('--rt-measurement-font-weight', computed.fontWeight);
        return this.measurementText.getBBox().width;
    }

    /** The scenes and beats that share a scene's ring, and its act unless `wholeRing`. */
    private ringStretch(group: Element, wholeRing = false): RingStretch | null {
        const act = group.getAttribute('data-act');
        const ring = group.getAttribute('data-ring');
        if (!act || !ring) return null;
        const key = wholeRing ? ring : `${act}|${ring}`;
        const cached = this.stretches.get(key);
        if (cached) return cached;
        const inAct = wholeRing ? '' : `[data-act="${act}"]`;
        const members = Array.from(this.svg.querySelectorAll(`.rt-scene-group${inAct}[data-ring="${ring}"]`))
            .filter(member => member.querySelector('.rt-scene-path'))
            .map(member => ({ group: member, item: {
                id: member.id,
                startAngle: this.getAngleAttr(member, 'data-start-angle-raw', 'data-start-angle'),
                endAngle: this.getAngleAttr(member, 'data-end-angle-raw', 'data-end-angle'),
                innerRadius: Number(member.getAttribute('data-inner-r')) || 0,
                outerRadius: Number(member.getAttribute('data-outer-r')) || 0,
                isScene: !!member.querySelector('.rt-scene-title'),
            } }))
            .sort((a, b) => a.item.startAngle - b.item.startAngle);
        const stretch = { items: members.map(({ item }) => item), groups: members.map(member => member.group) };
        this.stretches.set(key, stretch);
        return stretch;
    }

    // ========================================================================
    // Crowded rings: the lens (SceneLens.ts)
    // ========================================================================

    /** A Sequence-aligned scene only ever grows into the gap after it, so its ring has no lens. */
    private isCrowded({ items, groups }: RingStretch): boolean {
        return needsLens(items, (items[0].innerRadius + items[0].outerRadius) / 2)
            && !groups.some(member => member.getAttribute('data-aligned') === 'true');
    }

    private cancelLensTimer(): void {
        if (this.lensTimer === null) return;
        this.svg.ownerDocument.defaultView?.clearTimeout(this.lensTimer);
        this.lensTimer = null;
    }

    /** Opens the lens once the pointer rests here. */
    private scheduleLens(group: Element): void {
        const win = this.svg.ownerDocument.defaultView;
        if (!win) return;
        this.cancelLensTimer();
        const armed = win.performance.now();
        this.lensTimer = win.setTimeout(() => {
            this.lensTimer = null;
            if (this.currentGroup !== group || !this.isExpansionOn()) return;
            // A slow frame held this timer up, and pointer moves may be waiting behind it.
            if (win.performance.now() - armed > LENS_DELAY_MS * 1.3) this.scheduleLens(group);
            else this.openLens(group);
        }, LENS_DELAY_MS);
    }

    private openLens(group: Element): void {
        const ring = this.ringStretch(group, true);
        if (!ring) return;
        const { items, groups } = ring;
        const hovered = groups.indexOf(group);
        const radius = (items[hovered].innerRadius + items[hovered].outerRadius) / 2;
        const pointer = this.pointerAngle(items, hovered);
        const focus = lensFocus(items, hovered, pointer, LENS_END_PX / radius);
        const span = openingSpan(items, focus, pointer, this.lensWidth(ring, focus, radius), radius);
        this.lens = { ring, radius, focus, layout: new Map(), entered: -Infinity, passed: 0, saved: new Map() };
        this.applyLens(this.lens, focus, span);
        // At the book's edge the first or last scene opens under the pointer.
        if (focus !== hovered) this.hoverInLens(groups[focus]);
        else this.showHoverOutline(group);
    }

    private hoverInLens(group: Element): void {
        this.doSceneHover(this.view, group, group.querySelector('.rt-scene-path')?.id ?? '');
    }

    /** The book's ends are walls: a pointer that brings an open lens up to one is on the first or last scene. */
    private meetWall(): void {
        const lens = this.lens;
        if (!lens) return;
        const { items, groups } = lens.ring;
        const pointer = this.pointerAngle(items, lens.focus);
        const focus = lensFocus(items, lens.focus, pointer, LENS_WALL_PX / lens.radius);
        if (focus === lens.focus) return;
        this.removeHoverOutline();
        this.applyLens(lens, focus, openingSpan(items, focus, pointer, this.lensWidth(lens.ring, focus, lens.radius), lens.radius));
        this.hoverInLens(groups[focus]);
    }

    /** Moves an open lens on to a scene it shows. False when the scene lies outside it, or the pointer sweeps on. */
    private walkLens(group: Element, now = Infinity): boolean {
        const lens = this.lens;
        if (!lens) return false;
        const next = lens.ring.groups.indexOf(group);
        const drawn = lens.layout.get(next);
        if (!drawn?.opened) return false;
        if (next === lens.focus) return true;
        lens.passed = now - lens.entered < LENS_DELAY_MS ? lens.passed + 1 : 0;
        lens.entered = now;
        if (lens.passed >= 2) return false;
        this.removeHoverOutline();
        this.applyLens(lens, next, walkingSpan(lens.focus, next, drawn, this.lensWidth(lens.ring, next, lens.radius)));
        return true;
    }

    /** The hovered scene's width: room for its title, and never less than the top of the bell. */
    private lensWidth({ items, groups }: RingStretch, index: number, radius: number): number {
        const inset = Number(groups[index].getAttribute('data-title-inset') ?? SCENE_TITLE_INSET);
        const titleRadius = Math.max(items[index].innerRadius, items[index].outerRadius - inset);
        return Math.max(LENS_FOCUS_PX / radius, calculateTargetSize(this.measureTitle(groups[index]) ?? 0, titleRadius));
    }

    private applyLens(lens: OpenLens, focus: number, span: LensItem): void {
        const layout = lensLayout(lens.ring.items, focus, span, lens.radius);
        const before = lens.layout;
        lens.focus = focus;
        lens.layout = layout;
        before.forEach((_, i) => { if (!layout.has(i)) this.restoreFromLens(lens, i); });
        layout.forEach((slice, i) => {
            const was = before.get(i);
            // Redrawing a scene restyles it, so leave alone what stays as it is.
            if (before.has(i) && (slice === was || (slice && was && slice.opened === was.opened
                && Math.abs(slice.startAngle - was.startAngle) < 1e-7 && Math.abs(slice.endAngle - was.endAngle) < 1e-7))) return;
            const group = lens.ring.groups[i];
            const item = lens.ring.items[i];
            const square = this.squareGroup(group);
            const mark = wheelIndex(this.svg).byId.get(group.querySelector('.rt-scene-path')?.id ?? '')?.mark ?? null;
            if (!lens.saved.has(i)) {
                const touched: Array<[Element | null, string]> = [
                    [group, 'display'], [group.querySelector('.rt-scene-path'), 'd'], [group.querySelector('path[id^="textPath-"]'), 'd'],
                    [group.querySelector('.rt-scene-title'), 'dy'], [square, 'display'], [square, 'transform'], [mark, 'display'], [mark, 'transform'],
                ];
                lens.saved.set(i, touched.flatMap(([element, name]): Array<[Element, string, string | null]> =>
                    element ? [[element, name, element.getAttribute(name)]] : []));
            }
            const show = (element: Element | null, on: boolean) => {
                if (on) element?.removeAttribute('display');
                else element?.setAttribute('display', 'none');
            };
            show(group, !!slice);
            show(square, !!slice?.opened);
            // A scene that only gives up its number keeps its grade.
            show(mark, slice?.startAngle === item.startAngle && slice.endAngle === item.endAngle);
            square?.classList.toggle('ert-number-in-lens', !!slice?.opened);
            if (slice) this.placeSlice(group, slice.startAngle, slice.endAngle);
        });
    }

    private restoreFromLens(lens: OpenLens, index: number): void {
        lens.saved.get(index)?.forEach(([element, name, value]) => {
            if (value === null) element.removeAttribute(name);
            else element.setAttribute(name, value);
        });
        lens.saved.delete(index);
        this.squareGroup(lens.ring.groups[index])?.classList.remove('ert-number-in-lens');
    }

    private closeLens(): void {
        const lens = this.lens;
        if (!lens) return;
        this.lens = null;
        Array.from(lens.saved.keys()).forEach(index => this.restoreFromLens(lens, index));
    }

    private squareGroup(group: Element): SVGGElement | null {
        const id = group.querySelector('.rt-scene-path')?.id;
        return id ? this.view.getSquareGroupForSceneId(this.svg, id) : null;
    }

    /** The pointer's angle on the wheel; the scene's middle when the wheel was not reached by pointer. */
    private pointerAngle(items: SceneAngleData[], index: number): number {
        const middle = (items[index].startAngle + items[index].endAngle) / 2;
        const matrix = this.svg.getScreenCTM()?.inverse();
        if (!this.pointer || !matrix) return middle;
        const x = matrix.a * this.pointer.x + matrix.c * this.pointer.y + matrix.e;
        const y = matrix.b * this.pointer.x + matrix.d * this.pointer.y + matrix.f;
        let angle = Math.atan2(y, x);
        while (angle < items[0].startAngle) angle += 2 * Math.PI;
        return angle > items[items.length - 1].endAngle ? middle : angle;
    }

    private showHoverOutline(group: Element): void {
        if (!tracesHoveredScene(this.view.currentMode) || group.getAttribute('data-item-type') !== 'Scene') return;
        this.removeHoverOutline();
        const groups = this.prepareOutline();
        if (!groups) return;
        const doc = this.svg.ownerDocument.win;

        // Neighbors can paint over shared edges on every ring, expanded or not.
        // Trace the settled geometry above the wedges and below the numbers.
        const path = group.getAttribute('data-path');
        const copies = path ? Array.from(this.svg.querySelectorAll(`.rt-scene-group[data-path="${path}"]`)) : [group];
        for (const copy of copies) {
            const d = copy.querySelector('.rt-scene-path')?.getAttribute('d');
            if (!d) continue;
            const edge = doc.createSvg('path', { attr: { d } });
            const side = copy.getAttribute('data-ert-preview-side');
            if (side) edge.setAttribute('data-ert-preview-side', side);
            groups.forEach((outline, i) => {
                const drawn = i === 0 ? edge : edge.cloneNode(true) as Element;
                outline.appendChild(drawn);
                this.outlineEdges.push(drawn);
            });
        }
    }

    /** The groups the outline is drawn in, added to the wheel once. */
    private prepareOutline(): SVGGElement[] | undefined {
        if (this.outlineGroups || !tracesHoveredScene(this.view.currentMode)) return this.outlineGroups;
        const layer = this.svg.querySelector('#timeline-scene-layer');
        if (!layer) return undefined;
        const outline = this.svg.ownerDocument.win.createSvg('g');
        outline.classList.add('ert-scene-expansion-outline');
        outline.setAttribute('aria-hidden', 'true');
        layer.insertBefore(outline, layer.querySelector(':scope > .rt-number-squares'));
        const overBands = this.traceOverBackdropBands(outline);
        this.outlineGroups = overBands ? [outline, overBands] : [outline];
        return this.outlineGroups;
    }

    /**
     * Bands drawn above the scenes hide the edges that meet them: Chronologue's
     * backdrop ring and micro-backdrop band, and the band behind Narrative's
     * character lanes, which mutes to the slice colour on hover. A copy of the
     * outline goes above the last band, clipped to the bands, so only those
     * edges show through and the number badges stay on top of the rest.
     */
    private traceOverBackdropBands(outline: SVGGElement): SVGGElement | undefined {
        if (this.view.currentMode !== 'chronologue' && this.view.currentMode !== 'narrative') return undefined;
        // Document order: the last band's group is the one drawn last.
        const bands = Array.from(this.svg.querySelectorAll(
            '.rt-backdrop-ring-background, .rt-backdrop-micro-ring-background, .ert-character-lane-hover-backdrop'));
        const ring = bands[bands.length - 1]?.closest('.rt-backdrop-ring, .rt-backdrop-micro-rings, .ert-character-lanes');
        if (!ring?.parentNode) return undefined;
        const d = bands.map(band => {
            const r = Number(band.getAttribute('r'));
            // Half a unit past each side, as far as the band's own border lines reach.
            const half = Number(band.getAttribute('stroke-width')) / 2 + 0.5;
            return Number.isFinite(r) && Number.isFinite(half) ? annulusPath(r + half, Math.max(0, r - half)) : '';
        }).filter(Boolean).join(' ');
        if (!d) return undefined;

        const doc = this.svg.ownerDocument.win;
        const copy = outline.cloneNode(true) as SVGGElement;
        const id = `ert-hover-band-clip-${++bandClipSeq}`;
        const clip = doc.createSvg('clipPath', { attr: { id } });
        clip.appendChild(doc.createSvg('path', { attr: { d, 'clip-rule': 'evenodd' } }));
        copy.prepend(clip);
        copy.setAttribute('clip-path', `url(#${id})`);
        ring.parentNode.insertBefore(copy, ring.nextSibling);
        return copy;
    }

    private register(fn: () => void): void {
        if (this.registerFn) {
            try {
                this.registerFn(fn);
                return;
            } catch {
                // fall through to manual queue
            }
        }
        this.cleanupCallbacks.push(fn);
    }
}
