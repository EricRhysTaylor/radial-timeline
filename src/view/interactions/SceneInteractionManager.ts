/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Scene Interaction Manager
 * 
 * Manages scene hover interactions, synopsis display, and scene title auto-expansion.
 * Extracted from the 400-line closure in TimeLineView.ts to enable reuse across modes.
 */

import type { RadialTimelineView } from '../TimeLineView';
import { clearExternalSpotlight } from '../../services/SceneHighlighter';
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
import { SceneHoverShade } from './SceneHoverShade';
import { setWheelDensity, wheelScale } from './WheelDensity';
import { canGrowWindow, fitTitle, lensWidth, needsLens, openLens, withinLens, type SceneLens } from './SceneLens';
import { beatStagePaths, type RingItem } from './beatStage';
import { getOuterRingIndex, setDisplayedCenter } from './dragGeometry';
import { sceneGroupFor, wheelIndex } from '../../renderer/dom/SceneDOMIndex';
import { sceneMarkTransform } from '../../renderer/utils/DenseNumbers';
import { tracesHoveredScene } from '../../synopsis/previewSides';

/** Clip ids are document-wide, and two timelines can be open at once. */
let bandClipSeq = 0;

/** How long the pointer rests on a scene of a crowded ring before the lens opens. */
const LENS_DELAY_MS = 120;

/** One act's stretch of a ring, in order. The drawing never changes under one manager. */
interface RingStretch {
    items: SceneAngleData[];
    groups: Element[];
    crowded: boolean;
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
    /** A lens exit can resolve a different scene from the event target, even on pointermove. */
    onHoverResolved?: (group: Element, sceneId: string) => void;
    onHoverMiss?: () => void;
    private currentGroup: Element | null = null;
    private currentSceneId: string | null = null;
    private rafId: number | null = null;
    private rafWin: Window | null = null;
    private registerFn: ((fn: () => void) => void) | null = null;
    
    // Original state storage for reset
    private originalAngles = new Map<string, { start: number; end: number; path: string | null }>();
    private originalSquareTransforms = new Map<string, string>();
    private originalMarkTransforms = new Map<Element, string>();

    shade?: SceneHoverShade;
    private scale = 1;
    private pendingFit?: () => void;
    /** Everything a hover can mute. The wheel's scene layers never change under one manager. */
    private muteTargets?: Element[];
    /** A hovered scene is lit, so the next one only swaps what differs. */
    private selectionApplied = false;

    private readonly stretches = new Map<string, RingStretch>();
    private readonly lenses = new Map<RingStretch, SceneLens>();
    private readonly lensAttributes = new Map<Element, Map<string, string | null>>();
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
    private readonly foregroundTitles = new WeakMap<Element, Element>();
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
        this.scale = wheelScale(svg);
        const resize = setWheelDensity(svg, this.totalSegments, this.scale);
        this.prepareOutline();
        this.shade = SceneHoverShade.create(svg);
        const preview = (side: Parameters<SceneHoverShade['preview']>[0]) => this.shade?.preview(side);
        if (this.shade) view.sceneDetails.onPreviewChange = preview;
        this.register(() => view.sceneDetails?.releasePreviewHandler(preview));
        const win = svg.ownerDocument.defaultView;
        if (resize && win?.ResizeObserver) {
            // Refit on a settled pane size, never on a pointer move. Defer
            // switching the hover renderer until the current scene is at rest.
            const fit = () => {
                this.pendingFit = undefined;
                if (!svg.isConnected) return;
                // The tab may have folded since the observer scheduled this fit.
                const bounds = svg.getBoundingClientRect();
                if (!bounds.width || !bounds.height) return;
                const scale = wheelScale(svg);
                if (Math.abs(scale - this.scale) < 0.0001) return;
                if (this.currentGroup) {
                    this.pendingFit = fit;
                    return;
                }
                this.scale = scale;
                if (!resize(scale)) return;
                this.shade?.dispose();
                this.shade = SceneHoverShade.create(svg);
                if (this.shade) view.sceneDetails.onPreviewChange = preview;
                else if (view.sceneDetails.onPreviewChange === preview) view.sceneDetails.onPreviewChange = undefined;
            };
            let timer: number | undefined;
            const observer = new win.ResizeObserver(([entry]) => {
                win.clearTimeout(timer);
                if (!entry?.contentRect.width || !entry.contentRect.height) return;
                timer = win.setTimeout(fit, 80);
            });
            observer.observe(svg);
            this.register(() => {
                observer.disconnect();
                win.clearTimeout(timer);
                this.pendingFit = undefined;
            });
        }
        
        // Register cleanup for animation frames and pin-state callback
        const onPinStateChange = (state: 'pinned' | 'unpinned' | 'stepped', hovered?: Element) => {
            if (clearExternalSpotlight(this.svg)) this.syncTitleCopies();
            if (state === 'stepped') {
                // The arrow keys moved the pin: light the new pinned scene and
                // mute the old one around the scene still under the pointer.
                if (this.currentGroup && tracesHoveredScene(this.view.currentMode)) {
                    this.applySelection(this.currentGroup, this.currentSceneId ?? '');
                    this.shade?.draw(this.currentGroup, this.view.sceneDetails.pinned?.path, this.anchoredPaths);
                }
                return;
            }
            if (state === 'pinned') {
                if (this.isGeometryChanged()) {
                    this.resetAngularRedistribution();
                }
                if (this.shade) {
                    this.cancelLensTimer();
                    this.shade.clear();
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
                if (!this.shade) this.svg.classList.add('scene-hover');
                this.applySelection(hovered, sceneId);
                if (this.isExpansionOn()) {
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
        // A long sweep can land on a displaced neighbor or a trailing sliver.
        // Restore both rings before deciding which scene to show at that point.
        if (mouseEvent && this.lenses.size && this.outsideLens(group)) {
            this.resetAngularRedistribution();
            const hit = this.restingScene(mouseEvent);
            if (!hit) return;
            group = hit.group;
            sceneId = hit.id;
        }
        const inLens = this.isExpansionOn() && this.lenses.size > 0 &&
            group.getAttribute('data-ert-preview-side') === 'lens';
        if (!inLens && this.isGeometryChanged()) {
            this.resetAngularRedistribution();
        }
        
        this.currentGroup = group;
        this.currentSceneId = sceneId;
        this.onHoverResolved?.(group, sceneId);
        if (clearExternalSpotlight(this.svg)) this.syncTitleCopies();
        const lights = !view.sceneDetails.pinned || tracesHoveredScene(view.currentMode);
        // Lit before the details measure the page, so entering the wheel restyles it once, not three times.
        view.sceneDetails.hover(group, mouseEvent, () => {
            // Chronologue's global fade would also mute a pinned scene.
            // Batch it with the selection after hover() reads the wheel bounds.
            if (!this.shade) {
                if (view.currentMode === 'chronologue' && !view.sceneDetails.pinned) {
                    this.svg.classList.add('rt-global-fade');
                }
                this.svg.classList.add('scene-hover');
            }
            if (lights) this.applySelection(group, sceneId);
        });
        if (!lights) return;

        // Trace the final geometry even when the title already fits.
        if (inLens && group.querySelector('.rt-scene-title')) {
            this.openLensAt(group);
            if (this.lenses.size) this.scheduleLens(group);
        } else if (this.isExpansionOn()) {
            const sceneTitle = group.querySelector('.rt-scene-title');
            if (sceneTitle) {
                this.redistributeActScenes(group);
            }
        }
        this.showHoverOutline(group);
    }

    private isExpansionOn(): boolean {
        if (!this.enabled || !this.view.plugin.settings.enableSceneTitleAutoExpand) return false;
        return this.view.currentMode !== 'chronologue' || !(this.view.chronologueState.shift ||
            this.view.chronologueState.alien || this.svg.classList.contains('rt-dragging-outer'));
    }

    private isGeometryChanged(): boolean {
        return this.originalAngles.size > 0 || this.outlineEdges.length > 0 || this.lenses.size > 0;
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
            this.pendingFit?.();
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
        // The original edge can fall inside a moving wedge. In that case
        // pointerover alone would miss the exit until the next wedge.
        if (this.lenses.size && this.currentGroup && this.currentGroup.contains(e.target as Node)
            && this.outsideLens(this.currentGroup)) {
            this.resetAngularRedistribution();
            const hit = this.restingScene(e);
            if (hit) this.onSceneHover(hit.group, hit.id, e);
            return;
        }
        // While sweeping, wait for a pause before magnifying another scene.
        if (this.currentGroup && (this.lensTimer !== null || this.lenses.size)) this.scheduleLens(this.currentGroup);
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
            if (!expansionOn && (this.originalAngles.size > 0 || this.lenses.size)) {
                this.resetAngularRedistribution();
                if (this.currentGroup) this.showHoverOutline(this.currentGroup);
            } else if (expansionOn && this.currentGroup && this.originalAngles.size === 0 && !this.lenses.size && this.lensTimer === null) {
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
        if (clearExternalSpotlight(this.svg)) this.syncTitleCopies();
        if (this.shade) {
            this.shade.clear();
            return;
        }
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
        if (this.shade) {
            this.shade.select(group, !!this.view.sceneDetails.pinned);
            return;
        }
        // Highlight the path
        const pathEl = group.querySelector('.rt-scene-path');
        if (pathEl) pathEl.classList.add('rt-selected');
        
        // Highlight number square and text
        const currentPathAttr = group.getAttribute('data-path');
        // The global fade also affects the linked badge. Keep its grade colour
        // and foreground together when the lens reveals both copies.
        const index = wheelIndex(this.svg);
        const numbers = this.view.currentMode === 'chronologue' && currentPathAttr
            ? index.byPath.get(decodeURIComponent(currentPathAttr))?.flatMap(copy => copy.numbers) ?? []
            : index.byId.get(sceneId)?.numbers ?? [];
        numbers.forEach(number => number.classList.add('rt-selected'));
        
        const sceneTitle = group.querySelector('.rt-scene-title');
        if (sceneTitle) sceneTitle.classList.add('rt-selected');
        
        // Related scenes stay lit: the same note on other rings and, for a beat on the
        // Narrative timeline, the scenes in its stage (up to the next beat).
        const related = new Set<Element>();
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
        this.titleCopies ??= Array.from(this.svg.querySelectorAll('.rt-scene-title-use[data-scene-id]'), copy => {
            const title = this.svg.getElementById(`scene-title-${copy.getAttribute('data-scene-id')}`);
            if (title) this.foregroundTitles.set(title, copy);
            return [copy, title] as const;
        });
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
            
            setDisplayedCenter(group);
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
        if (!hoveredData?.isScene) return; // Don't expand plot slices
        // Chronologue only borrows space through the temporary lens. Never
        // fall through to the act-based redistribution on a time scale.
        if (this.view.currentMode === 'chronologue' && !this.canMagnify(hoveredGroup, stretch)) return;
        // A crowded ring opens around the scene the pointer rests on, not under a sweep.
        if (stretch.crowded || (this.needsSectionLens(hoveredGroup) && this.canMagnify(hoveredGroup, stretch))) {
            this.scheduleLens(hoveredGroup);
            return;
        }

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

        // The same magnifier handles a clipped title on an otherwise roomy wheel.
        if (this.canMagnify(hoveredGroup, stretch)) {
            this.scheduleLens(hoveredGroup);
            return;
        }
        if (actElements.length <= 1) return;
        this.storeOriginalAngles(stretch.groups);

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
        setDisplayedCenter(group, (startAngle + endAngle) / 2);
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

    /** Chronologue follows one continuous sequence per ring, independent of acts. */
    private ringStretch(group: Element): RingStretch | null {
        const chronological = this.view.currentMode === 'chronologue';
        const act = chronological ? 'time' : group.getAttribute('data-act');
        const ring = group.getAttribute('data-ring');
        if (!act || !ring || (chronological && group.getAttribute('data-item-type') !== 'Scene')) return null;
        const key = `${act}|${ring}`;
        const cached = this.stretches.get(key);
        if (cached) return cached;
        const section = chronological ? '[data-item-type="Scene"]' : `[data-act="${act}"]`;
        const groups = Array.from(this.svg.querySelectorAll(`.rt-scene-group${section}[data-ring="${ring}"]`))
            .filter(member => member.querySelector('.rt-scene-path'));
        // Beats are painted before scenes, so DOM order is not angular order.
        groups.sort((a, b) =>
            this.getAngleAttr(a, 'data-start-angle-raw', 'data-start-angle') -
            this.getAngleAttr(b, 'data-start-angle-raw', 'data-start-angle'));
        const stretch = this.describeStretch(groups);
        this.stretches.set(key, stretch);
        return stretch;
    }

    private describeStretch(groups: Element[]): RingStretch {
        const items = groups.map(member => ({
            id: member.id,
            startAngle: this.getAngleAttr(member, 'data-start-angle-raw', 'data-start-angle'),
            endAngle: this.getAngleAttr(member, 'data-end-angle-raw', 'data-end-angle'),
            innerRadius: Number(member.getAttribute('data-inner-r')) || 0,
            outerRadius: Number(member.getAttribute('data-outer-r')) || 0,
            isScene: !!member.querySelector('.rt-scene-title'),
        }));
        // A Sequence-aligned scene only ever grows into the gap after it.
        const crowded = !groups.some(member => member.getAttribute('data-aligned') === 'true')
            && items.length > 1 && needsLens(items, (items[0].innerRadius + items[0].outerRadius) / 2);
        return { items, groups, crowded };
    }

    // ========================================================================
    // Crowded rings: the lens (SceneLens.ts)
    // ========================================================================

    private outsideLens(group: Element): boolean {
        const stretch = this.ringStretch(group);
        const lens = stretch && this.lenses.get(stretch);
        if (!stretch || !lens) return false;
        const slice = lens.slices.find(s => stretch.groups[s.index] === group);
        if (!slice) return lens.trail.some(s => stretch.groups[s.index] === group);
        // A wide time interval can be a displaced neighbor, never the new
        // focus. Restore the scale and hit-test at the resting pointer.
        if (!canGrowWindow(stretch.items[slice.index]) && this.view.currentMode === 'chronologue') return true;
        // Avoid reading the SVG transform for motion wholly inside the original five.
        if (slice.startAngle >= lens.bounds.startAngle && slice.endAngle <= lens.bounds.endAngle) return false;
        return !withinLens(lens, this.pointerAngle(stretch.items, slice.index));
    }

    private restingScene(event: MouseEvent): { group: Element; id: string } | null {
        const hit = this.svg.ownerDocument.elementFromPoint(event.clientX, event.clientY);
        const group = hit && this.svg.contains(hit) ? sceneGroupFor(this.svg, hit) : null;
        const id = group?.querySelector('.rt-scene-path')?.id;
        if (group && id) return { group, id };
        // The displaced wedge can uncover empty space. Clear the mode's cache
        // along with the manager's shade, just as on an ordinary pointer exit.
        if (this.onHoverMiss) this.onHoverMiss();
        else this.onSceneLeave();
        return null;
    }

    private cancelLensTimer(): void {
        if (this.lensTimer === null) return;
        this.svg.ownerDocument.defaultView?.clearTimeout(this.lensTimer);
        this.lensTimer = null;
    }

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
            else if (this.lenses.size) {
                // Only a real pause starts a new sweep from the visible titles.
                // Keep the boundary fixed through motion, including slow frames.
                for (const lens of this.lenses.values()) {
                    const { slices } = lens;
                    lens.bounds = { startAngle: slices[0].startAngle, endAngle: slices[slices.length - 1].endAngle };
                }
            } else {
                this.openLensAt(group);
                this.showHoverOutline(group);
            }
        }, LENS_DELAY_MS);
    }

    private openLensAt(group: Element): void {
        this.clearPointerAnchor();
        const active = this.ringStretch(group);
        if (!active || !this.canMagnify(group, active)) {
            this.closeLens();
            return;
        }
        const targets = new Map<RingStretch, Element>([[active, group]]);
        const path = group.getAttribute('data-path');
        if (path && this.linksSceneRings()) {
            // Each drawing of the note has its own neighbors, often at another angle.
            for (const copy of wheelIndex(this.svg).byPath.get(decodeURIComponent(path)) ?? []) {
                if (copy.group === group || !copy.title) continue;
                if (this.view.currentMode !== 'chronologue' && copy.group.getAttribute('data-act') !== group.getAttribute('data-act')) continue;
                const ring = this.ringStretch(copy.group);
                if (ring && !targets.has(ring) && this.canMagnify(copy.group, ring)) targets.set(ring, copy.group);
            }
        }
        for (const [stretch, old] of this.lenses) {
            if (targets.has(stretch)) continue;
            old.covered.forEach(i => this.restoreLensMember(stretch.groups[i]));
            this.lenses.delete(stretch);
        }
        for (const [stretch, member] of targets) {
            this.drawLens(stretch, member, stretch === active);
        }
    }

    private linksSceneRings(): boolean {
        const mode = this.svg.dataset.mode;
        return mode === 'narrative' || mode === 'progress' || mode === 'chronologue';
    }

    private needsSectionLens(group: Element): boolean {
        if (group.hasAttribute('data-ert-detail')) return true;
        const path = group.getAttribute('data-path');
        if (!path || !this.linksSceneRings()) return false;
        return wheelIndex(this.svg).byPath.get(decodeURIComponent(path))?.some(
            copy => copy.group.hasAttribute('data-ert-detail')) ?? false;
    }

    private canMagnify(group: Element, stretch: RingStretch): boolean {
        if (!this.linksSceneRings() || group.getAttribute('data-aligned') === 'true') return false;
        // Time scale gaps must never be redistributed as ordinary scenes.
        const index = stretch.groups.indexOf(group);
        if (index < 0 || stretch.items.length < 2) return false;
        return this.view.currentMode !== 'chronologue' || canGrowWindow(stretch.items[index]);
    }

    private drawLens(stretch: RingStretch, group: Element, driven: boolean): void {
        const { items, groups } = stretch;
        const index = groups.indexOf(group);
        if (index < 0) return;
        const { innerRadius, outerRadius } = items[index];
        const inset = Number(group.getAttribute('data-title-inset') ?? SCENE_TITLE_INSET);
        const radius = Math.max(innerRadius, outerRadius - inset);
        const previous = this.lenses.get(stretch);
        const at = driven ? this.pointerAngle(items, index) : undefined;
        const item = items[index];
        const text = this.measureTitle(group) ?? 0;
        const arc = (item.endAngle - item.startAngle) * radius;
        // Linked copies can have very different room. Only a crowded section
        // needs the five-slot minimum. Never inherit another title’s width.
        const dense = canGrowWindow(item) && (stretch.crowded || group.hasAttribute('data-ert-detail'));
        const next = dense
            ? openLens(items, index, at, lensWidth(item, calculateTargetSize(Math.max(150, 72 / this.scale, text), radius)),
                driven ? previous : undefined)
            : fitTitle(items, index, needsExpansion(text, arc) ? calculateTargetSize(text, radius) : 0, at);
        this.lenses.set(stretch, next);

        // Only touch members that change roles. In particular, most of
        // the covered wedges stay hidden as the window walks the ring.
        const drawn = new Map(next.trail.map(slice => [slice.index, slice]));
        const focus = new Set(next.slices.map(slice => slice.index));
        for (const slice of next.slices) drawn.set(slice.index, slice);
        const wasFocus = new Set(previous?.slices.map(slice => slice.index));
        const wasDrawn = new Set([...wasFocus, ...(previous?.trail.map(slice => slice.index) ?? [])]);
        previous?.covered.forEach(i => {
            if (!next.covered.has(i)) this.restoreLensMember(groups[i]);
        });
        next.covered.forEach(i => {
            const slice = drawn.get(i);
            const member = groups[i];
            const changed = !previous?.covered.has(i) || wasDrawn.has(i) !== !!slice || wasFocus.has(i) !== focus.has(i);
            if (changed) {
                if (previous?.covered.has(i)) this.restoreLensMember(member);
                this.prepareLensMember(member, !!slice, focus.has(i));
            }
            if (!slice) return;
            // Keep the path itself current for hit testing, the companion
            // editor outline, hover shade and the drag indicator.
            this.placeSlice(member, slice.startAngle, slice.endAngle);
            if (!dense && !items[i].isScene) {
                const degrees = (slice.startAngle - items[i].startAngle) * 180 / Math.PI;
                // Shift can replace or reposition a separator while magnified.
                // Rotate its container so label layout owns the child transforms.
                this.setForLens(member.querySelector('.ert-beat-label'), 'transform', `rotate(${degrees})`);
            }
        });
        const first = next.slices[0];
        if (this.shade && first) {
            const square = this.squareGroup(groups[first.index]);
            if (square) this.shade.reserveBadgeSpace(square, first.startAngle, (innerRadius + outerRadius) / 2);
        }
        if (driven && next.displacedBy !== undefined) this.anchorPointer(group, groups[next.displacedBy]);
    }

    // When the last scene grows inward from a spoke it can slide underneath
    // the pointer that opened its neighbor. Keep only that tiny spot assigned
    // to the original scene until the pointer moves. The original paths own
    // click and drag handlers, so only their painted copies are non-interactive.
    private readonly anchoredPaths = new Map<SVGPathElement, SVGPathElement>();

    private anchorPointer(group: Element, neighbor: Element): void {
        const matrix = this.svg.getScreenCTM()?.inverse();
        const path = group.querySelector<SVGPathElement>('.rt-scene-path');
        const other = neighbor.querySelector<SVGPathElement>('.rt-scene-path');
        if (!path || !other || !matrix || !this.pointer) return;
        const { x, y } = this.pointer;
        const cx = matrix.a * x + matrix.c * y + matrix.e;
        const cy = matrix.b * x + matrix.d * y + matrix.f;
        const r = Math.hypot(matrix.a, matrix.b);
        const spot = `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2*r} 0 a ${r} ${r} 0 1 0 ${-2*r} 0 Z`;
        for (const hit of [path, other]) {
            const paint = hit.cloneNode(false) as SVGPathElement;
            paint.removeAttribute('id');
            paint.setAttribute('pointer-events', 'none');
            paint.setAttribute('aria-hidden', 'true');
            hit.after(paint);
            this.anchoredPaths.set(hit, paint);
            // The companion outline follows the painted arc, excluding the pointer hit area.
            const arc = paint.getAttribute('d') ?? '';
            hit.setAttribute('data-ert-painted-d', arc);
            hit.setAttribute('d', arc + ' Z ' + spot);
            hit.setAttribute('fill-rule', 'evenodd');
            // Titles clip against this path via <use>. Hiding it would also hide the title.
            hit.setAttribute('opacity', '0');
            hit.setAttribute('pointer-events', 'fill');
        }
    }

    private clearPointerAnchor(): void {
        for (const [hit, paint] of this.anchoredPaths) {
            hit.setAttribute('d', paint.getAttribute('d') ?? '');
            for (const name of ['data-ert-painted-d', 'fill-rule', 'opacity', 'pointer-events']) hit.removeAttribute(name);
            paint.remove();
        }
        this.anchoredPaths.clear();
    }

    private foregroundTitle(member: Element): Element | null {
        if (this.view.currentMode !== 'chronologue') return null;
        if (this.shade) return this.shade.title(member);
        const title = member.querySelector('.rt-scene-title');
        return title ? this.foregroundTitles.get(title) ?? null : null;
    }

    private prepareLensMember(member: Element, drawn: boolean, numbered: boolean): void {
        const square = this.squareGroup(member);
        const mark = this.sceneMark(member);
        // Most covered cells in a dense wheel are already invisible.
        // Leave hidden SVG title copies, grade marks and badges alone so
        // folding the lens doesn't rebuild hundreds of text layouts.
        if (!this.shade || mark?.classList.contains('ert-mark-missing-when')) this.setForLens(mark, 'display', 'none');
        if (!numbered && (!this.shade || square?.matches('.ert-hover-badge, .ert-hover-focus'))) {
            this.setForLens(square, 'display', 'none');
        }
        const foreground = this.foregroundTitle(member);
        if (!drawn) {
            if (!this.shade || foreground?.classList.contains('rt-search-result')) this.setForLens(foreground, 'display', 'none');
            // Removing a whole group also tears down the referenced SVG text
            // in the foreground. Only the path paints and receives hits here.
            this.setForLens(this.shade ? member.querySelector('.rt-scene-path') : member, 'display', 'none');
            return;
        }
        if (numbered) {
            this.shade?.setLensMember(member, true);
            // A neighbour can cross onto the dimmed half of the wheel.
            this.setForLens(member, 'data-ert-preview-side', 'lens');
            this.setForLens(square, 'data-ert-preview-side', 'lens');
            this.setForLens(foreground, 'data-ert-preview-side', 'lens');
            square?.classList.add('ert-number-in-lens');
        }
        this.rememberForLens(mark, 'transform');
        this.rememberForLens(member.querySelector('.rt-scene-path'), 'd');
        this.rememberForLens(member.querySelector('path[id^="textPath-"]'), 'd');
        this.rememberForLens(member.querySelector('.rt-scene-title'), 'dy');
        this.rememberForLens(square, 'transform');
    }

    private sceneMark(member: Element): Element | null {
        const id = member.querySelector('.rt-scene-path')?.id ?? '';
        return wheelIndex(this.svg).byId.get(id)?.mark ?? null;
    }

    private restoreLensMember(member: Element): void {
        this.shade?.setLensMember(member, false);
        setDisplayedCenter(member);
        const square = this.squareGroup(member);
        if (square?.classList.contains('ert-number-in-lens')) {
            square.classList.remove('ert-number-in-lens');
        }
        for (const el of [member, square, this.foregroundTitle(member), this.sceneMark(member), member.querySelector('.rt-scene-path'),
            member.querySelector('path[id^="textPath-"]'), member.querySelector('.rt-scene-title'),
            member.querySelector('.ert-beat-label')]) {
            if (!el) continue;
            this.lensAttributes.get(el)?.forEach((value, name) => {
                if (value === null) el.removeAttribute(name);
                else el.setAttribute(name, value);
            });
            this.lensAttributes.delete(el);
        }
    }

    private closeLens(): void {
        this.shade?.clearBadgeOverlap();
        this.clearPointerAnchor();
        if (!this.lenses.size) return;
        this.cancelLensTimer();
        for (const [stretch, lens] of this.lenses) {
            lens.covered.forEach(i => this.restoreLensMember(stretch.groups[i]));
        }
        this.lenses.clear();
        this.lensAttributes.clear();
    }


    private squareGroup(group: Element): SVGGElement | null {
        const id = group.querySelector('.rt-scene-path')?.id;
        return id ? this.view.getSquareGroupForSceneId(this.svg, id) : null;
    }

    private rememberForLens(element: Element | null, name: string): void {
        if (!element) return;
        const attributes = this.lensAttributes.get(element) ?? new Map<string, string | null>();
        if (!attributes.has(name)) attributes.set(name, element.getAttribute(name));
        this.lensAttributes.set(element, attributes);
    }

    private setForLens(element: Element | null, name: string, value: string): void {
        if (!element) return;
        this.rememberForLens(element, name);
        element.setAttribute(name, value);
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
        this.removeHoverOutline();
        if (!tracesHoveredScene(this.view.currentMode) || group.getAttribute('data-item-type') !== 'Scene') return;
        this.shade?.draw(group, this.view.sceneDetails.pinned?.path, this.anchoredPaths);
        const groups = this.prepareOutline();
        if (!groups) return;
        const doc = this.svg.ownerDocument.win;

        // Neighbors can paint over shared edges on every ring, expanded or not.
        // Trace the settled geometry above the wedges and below the numbers.
        const path = group.getAttribute('data-path');
        const copies = path ? wheelIndex(this.svg).byPath.get(decodeURIComponent(path))?.map(copy => copy.group) ?? [group] : [group];
        // A displaced wedge no longer points at its original time. Mark the
        // true start on the inside edge of the unchanged calendar.
        const outer = this.view.currentMode === 'chronologue' && this.lenses.size
            ? copies.find(copy => copy.getAttribute('data-ring') === this.svg.dataset.timeRing) : undefined;
        if (outer && !outer.querySelector('.rt-scene-path[data-undated]')) {
            const angle = this.getAngleAttr(outer, 'data-start-angle-raw', 'data-start-angle');
            const radius = Number(outer.getAttribute('data-outer-r'));
            const marker = doc.createSvg('circle', { attr: {
                cx: radius * Math.cos(angle), cy: radius * Math.sin(angle), r: 4,
                fill: 'var(--text-normal)', stroke: 'var(--background-primary)', 'stroke-width': 1.5
            } });
            groups[0].appendChild(marker);
            this.outlineEdges.push(marker);
        }
        const paintedPath = (member: Element) => {
            const arc = member.querySelector<SVGPathElement>('.rt-scene-path');
            return arc && (this.anchoredPaths.get(arc) ?? arc).getAttribute('d');
        };
        const trace = (edge: SVGPathElement) => {
            groups.forEach((outline, i) => {
                const drawn = i === 0 ? edge : edge.cloneNode(true) as Element;
                outline.appendChild(drawn);
                this.outlineEdges.push(drawn);
            });
        };

        // The shade covers the original borders. Trace just the expanded title
        // slots in one stroke so shared edges stay even and the trail stays quiet.
        const neighbors: string[] = [];
        for (const [stretch, lens] of this.lenses) {
            for (const { index } of lens.slices) {
                const member = stretch.groups[index];
                if (copies.includes(member) || !member.hasAttribute('data-ert-detail')) continue;
                const d = paintedPath(member);
                if (d) neighbors.push(d);
            }
        }
        if (neighbors.length) {
            trace(doc.createSvg('path', { cls: 'ert-lens-borders', attr: {
                d: neighbors.join(' '), 'data-ert-preview-side': 'lens'
            } }));
        }
        for (const copy of copies) {
            const d = paintedPath(copy);
            if (!d) continue;
            const edge = doc.createSvg('path', { attr: { d } });
            const side = copy.getAttribute('data-ert-preview-side');
            if (side) edge.setAttribute('data-ert-preview-side', side);
            trace(edge);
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
