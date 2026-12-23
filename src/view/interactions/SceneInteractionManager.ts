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
import { beatStagePaths, type RingItem } from './beatStage';
import { getOuterRingIndex } from './dragGeometry';
import { wheelIndex } from '../../renderer/dom/SceneDOMIndex';
import { sceneMarkTransform } from '../../renderer/utils/DenseNumbers';
import { tracesHoveredScene } from '../../synopsis/previewSides';

/** Clip ids are document-wide, and two timelines can be open at once. */
let bandClipSeq = 0;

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
                if (this.originalAngles.size > 0 || this.outlineEdges.length > 0) {
                    this.resetAngularRedistribution();
                }
                if (!tracesHoveredScene(this.view.currentMode)) {
                    this.clearSelection();
                }
                return;
            }
            if (hovered && tracesHoveredScene(this.view.currentMode)) {
                if (this.originalAngles.size > 0 || this.outlineEdges.length > 0) {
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
        // If an expanded state is already active, always return to baseline first.
        // This keeps consecutive hover transitions deterministic.
        if (this.originalAngles.size > 0 || this.outlineEdges.length > 0) {
            this.resetAngularRedistribution();
        }
        
        this.currentGroup = group;
        this.currentSceneId = sceneId;
        // Before the details measure the page, so the first hover restyles the wheel once.
        this.prepareOutline();
        view.sceneDetails.hover(group, mouseEvent);
        if (view.sceneDetails.pinned && !tracesHoveredScene(view.currentMode)) return;
        this.applySelection(group, sceneId);

        // Trace the final geometry even when the title already fits.
        if (this.enabled && view.plugin.settings.enableSceneTitleAutoExpand) {
            const sceneTitle = group.querySelector('.rt-scene-title');
            if (sceneTitle) {
                this.redistributeActScenes(group);
            }
        }
        this.showHoverOutline(group);
    }
    
    /**
     * Handle scene leave.
     * Instrumented: 'hover.leave.js' / 'hover.leave.frame' (see onSceneHover).
     */
    onSceneLeave(): void {
        const view = this.view;
        // SAFE: the svg belongs to a live view; its document always has a window
        const win = this.svg.ownerDocument.defaultView!;
        const leave = () => {
            // Always reset expansion if we have stored angles
            // This ensures we clean up properly even if state changed during hover
            if (this.originalAngles.size > 0 || this.outlineEdges.length > 0) {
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
            const autoExpandEnabled = Boolean(view.plugin.settings.enableSceneTitleAutoExpand);
            if ((!this.enabled || !autoExpandEnabled) && this.originalAngles.size > 0) {
                this.resetAngularRedistribution();
                if (this.currentGroup) this.showHoverOutline(this.currentGroup);
            } else if (this.enabled && autoExpandEnabled && this.currentGroup && this.originalAngles.size === 0) {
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
        const hoveredAct = hoveredGroup.getAttribute('data-act');
        const hoveredRing = hoveredGroup.getAttribute('data-ring');
        if (!hoveredAct || !hoveredRing) return;
        const ringGroups = Array.from(this.svg.querySelectorAll('.rt-scene-group')).filter(group =>
            group.getAttribute('data-act') === hoveredAct && group.getAttribute('data-ring') === hoveredRing);
        this.storeOriginalAngles(ringGroups);
        
        // Find all elements in the same act and ring
        const actElements: SceneAngleData[] = [];
        const sceneElements: Element[] = [];
        
        ringGroups.forEach((group: Element) => {
            if (!group.querySelector('.rt-scene-path')) return;
            const isScene = !!group.querySelector('.rt-scene-title');
            if (isScene) sceneElements.push(group);
            actElements.push({
                id: group.id,
                startAngle: this.getAngleAttr(group, 'data-start-angle-raw', 'data-start-angle'),
                endAngle: this.getAngleAttr(group, 'data-end-angle-raw', 'data-end-angle'),
                innerRadius: Number(group.getAttribute('data-inner-r')) || 0,
                outerRadius: Number(group.getAttribute('data-outer-r')) || 0,
                isScene
            });
        });
        
        if (actElements.length <= 1) return; // Need at least 2 elements
        if (!sceneElements.includes(hoveredGroup)) return; // Don't expand plot slices
        
        // Measure if title needs expansion
        const hoveredData = actElements.find(e => e.id === hoveredGroup.id);
        if (!hoveredData) return;
        
        // Measure fit at the title's actual render radius (outerR - inset), not the
        // ring mid-radius — on thick rings (e.g. a single subplot) midR sits far below
        // the text path and computing angle = arc/midR over-expands the slice.
        const hoveredInsetAttr = hoveredGroup.getAttribute('data-title-inset');
        const hoveredTitleInset = hoveredInsetAttr ? Number(hoveredInsetAttr) : SCENE_TITLE_INSET;
        const hoveredTitleR = Math.max(hoveredData.innerRadius, hoveredData.outerRadius - hoveredTitleInset);
        const currentArcPx = (hoveredData.endAngle - hoveredData.startAngle) * hoveredTitleR;
        
        // Measure text width
        const hoveredSceneTitle = hoveredGroup.querySelector('.rt-scene-title');
        if (!hoveredSceneTitle) return;
        
        const titleText = hoveredSceneTitle.textContent || '';
        if (!titleText.trim()) return;
        
        // Use measurement element
        this.measurementText.textContent = titleText;
        const hoveredComputed = getComputedStyle(hoveredSceneTitle);
        
        const fontFamily = hoveredComputed.fontFamily || 'sans-serif';
        const fontSize = hoveredComputed.fontSize || '19px';
        this.measurementText.style.setProperty('--rt-measurement-font-family', fontFamily);
        this.measurementText.style.setProperty('--rt-measurement-font-size', fontSize);
        this.measurementText.style.setProperty('--rt-measurement-font-weight', hoveredComputed.fontWeight);
        
        const textBBox = this.measurementText.getBBox();
        const textWidth = textBBox.width;
        
        // Check if expansion is needed
        if (!needsExpansion(textWidth, currentArcPx)) {
            return; // Text already fits
        }

        // Calculate target size
        const targetSize = calculateTargetSize(textWidth, hoveredTitleR);
        
        // Get act boundaries
        this.refreshActCount();
        const actNum = Number(hoveredAct);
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

            const innerR = Number(group.getAttribute('data-inner-r')) || 0;
            const outerR = Number(group.getAttribute('data-outer-r')) || 0;

            // Update scene path (hotspot)
            const path = group.querySelector('.rt-scene-path') as SVGPathElement;
            if (path) {
                path.setAttribute('d', buildArcPath(innerR, outerR, result.newStartAngle, result.newEndAngle));
            }

            // Update text path (use redistributed angles for correct text positioning)
            applySceneTitleGeometry(group, result.newStartAngle, result.newEndAngle);

            // Update number square position
            const scenePathEl = group.querySelector('.rt-scene-path') as SVGPathElement;
            if (scenePathEl) {
                const sceneId = scenePathEl.id;
                const squareRadius = (innerR + outerR) / 2;
                const squareX = squareRadius * Math.cos(result.newStartAngle);
                const squareY = squareRadius * Math.sin(result.newStartAngle);

                // Today's size while the act is squeezed; the reset restores the fitted size.
                const view = this.view;
                if (view) {
                    view.setNumberSquareGroupPosition(this.svg, sceneId, squareX, squareY, true);
                }
                wheelIndex(this.svg).byId.get(sceneId)?.mark?.setAttribute('transform',
                    sceneMarkTransform((result.newStartAngle + result.newEndAngle) / 2));
            }
        });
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
