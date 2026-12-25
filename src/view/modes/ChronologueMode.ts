import { setupTimeReferenceInteractions } from '../../chronologue/timeReferences/interactions';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import { TFile } from 'obsidian';
import { setupChronologueShiftController } from '../interactions/ChronologueShiftController';
import { ChronologueDragController, wasRecentlyHandledByChronologueDrag } from '../interactions/ChronologueDragController';
import { isSubplotDragActive, wasRecentlyHandledBySubplotDrag } from '../interactions/SubplotRingDragController';
import { registerSceneDrop } from '../../timetable/timetableRegistry';
import { handleDominantSubplotSelection } from '../interactions/DominantSubplotHandler';
import { SceneInteractionManager } from '../interactions/SceneInteractionManager';
import { openSceneNote } from '../interactions/openSceneNote';
import { setupSceneContextMenu } from '../interactions/SceneContextMenu';
import { linkSceneHoverToTimetable } from '../interactions/TimetableLink';
import { clearOnTapAway, firstTapShowsScene, isPen, isTouch, leavesSynopsisUp } from '../interactions/touchTap';
import type { RadialTimelineView } from '../TimeLineView';

/**
 * Setup Chronologue Mode interactions
 * Handles scene hover/click interactions and integrates with shift mode
 */
export function setupChronologueMode(view: RadialTimelineView, svg: SVGSVGElement): void {
    // Only setup if in Chronologue mode
    if (view.currentMode !== 'chronologue') {
        return;
    }

    // Setup shift mode controller - pass view directly like yesterday
    setupChronologueShiftController(view, svg);

    // Drag-to-re-date on the outer ring. Writes only When — never renumbers.
    setupChronologueDrag(view, svg);

    // Standard scene hover interactions (will check shift mode internally)
    setupSceneHoverInteractions(view, svg);

    // Scene click interactions (will delegate to shift mode if active)
    setupSceneClickInteractions(view, svg);

    setupSceneContextMenu(view, svg);
    linkSceneHoverToTimetable(view, svg);
    setupTimeReferenceInteractions(view, svg);
}

/**
 * Setup drag-to-re-date on the Chronologue outer ring.
 *
 * Saga scope spans multiple books and has no single chronology to place into,
 * so it is excluded — matching the narrative drag guard.
 */
function setupChronologueDrag(view: RadialTimelineView, svg: SVGSVGElement): void {
    if (view.plugin.settings.timelineScope === 'saga') return;

    const controller = new ChronologueDragController(view, svg, {
        onRefresh: () => view.refreshTimeline()
    });
    controller.attach();
    view.renderScope.register(registerSceneDrop('chronologue', (source, target) => controller.placeFromTimetable(source, target)));
}

/**
 * Setup scene hover interactions for synopsis display
 */
function setupSceneHoverInteractions(view: RadialTimelineView, svg: SVGSVGElement): void {
    // Create scene interaction manager for title expansion
    const totalActs = Math.max(3, view.plugin.settings.actCount ?? 3);
    const manager = new SceneInteractionManager(view, svg, totalActs);

    // ALWAYS DISABLE title expansion in Chronologue mode:
    // - Not needed: Chronological order focuses on temporal relationships, not scene titles
    // - Causes layout breaks: If a scene is expanded when entering shift mode, the expanded 
    //   state persists and breaks the layout
    // - User settings toggle is ignored for Chronologue mode
    manager.setTitleExpansionEnabled(false);

    const sceneIdCache = new WeakMap<Element, string>();

    const getSceneIdFromGroup = (group: Element): string | null => {
        const cached = sceneIdCache.get(group);
        if (cached) return cached;

        const pathEl = group.querySelector<SVGPathElement>('.rt-scene-path');
        const sceneId = pathEl?.id ?? null;
        if (sceneId) {
            sceneIdCache.set(group, sceneId);
        }
        return sceneId;
    };

    const numberSquareBySceneId = new Map<string, SVGElement>();
    svg.querySelectorAll<SVGElement>('.rt-number-square[data-scene-id]').forEach(square => {
        const sceneId = square.getAttribute('data-scene-id');
        if (sceneId) {
            numberSquareBySceneId.set(sceneId, square);
        }
    });

    const numberTextBySceneId = new Map<string, SVGElement>();
    svg.querySelectorAll<SVGElement>('.rt-number-text[data-scene-id]').forEach(text => {
        const sceneId = text.getAttribute('data-scene-id');
        if (sceneId) {
            numberTextBySceneId.set(sceneId, text);
        }
    });

    interface SceneElementRefs {
        path: SVGPathElement | null;
        numberSquare: SVGElement | null;
        numberText: SVGElement | null;
        title: SVGTextElement | null;
    }

    const sceneElementRefs = new Map<string, SceneElementRefs>();
    const scenesByPath = new Map<string, string[]>(); // Cache: path -> array of sceneIds

    svg.querySelectorAll<SVGGElement>('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]').forEach(group => {
        const sceneId = getSceneIdFromGroup(group);
        if (!sceneId) return;

        const pathEl = group.querySelector<SVGPathElement>('.rt-scene-path');
        const titleEl = group.querySelector<SVGTextElement>('.rt-scene-title');

        sceneElementRefs.set(sceneId, {
            path: pathEl,
            numberSquare: numberSquareBySceneId.get(sceneId) ?? null,
            numberText: numberTextBySceneId.get(sceneId) ?? null,
            title: titleEl ?? null,
        });

        // Build path-to-sceneIds cache for fast lookups
        const pathAttr = group.getAttribute('data-path');
        if (pathAttr) {
            if (!scenesByPath.has(pathAttr)) {
                scenesByPath.set(pathAttr, []);
            }
            scenesByPath.get(pathAttr)!.push(sceneId);
        }
    });

    const fadeTargets: SVGElement[] = [];
    const seen = new Set<SVGElement>();
    svg.querySelectorAll<SVGElement>('.rt-scene-path, .rt-number-square, .rt-number-text, .rt-scene-title').forEach(el => {
        if (!seen.has(el)) {
            fadeTargets.push(el);
            seen.add(el);
        }
    });

    let currentHoveredSceneId: string | null = null;

    // Optimized: Use CSS class on parent instead of iterating all elements
    const applyGlobalFade = () => {
        if (svg.classList.contains('rt-global-fade')) return;
        svg.classList.add('rt-global-fade');
    };

    const clearGlobalFade = () => {
        if (!svg.classList.contains('rt-global-fade')) return;
        svg.classList.remove('rt-global-fade');
    };

    const highlightScene = (sceneId: string): void => {
        const refs = sceneElementRefs.get(sceneId);
        if (!refs) return;

        // Highlight the primary scene
        if (refs.path) {
            refs.path.classList.add('rt-selected');
            refs.path.classList.remove('rt-non-selected');
        }
        if (refs.numberSquare) {
            refs.numberSquare.classList.remove('rt-non-selected');
        }
        if (refs.numberText) {
            refs.numberText.classList.remove('rt-non-selected');
        }
        if (refs.title) {
            refs.title.classList.remove('rt-non-selected');
        }

        // Find and highlight all matching scenes in other rings using cached path mapping
        const primaryGroup = refs.path?.closest('.rt-scene-group[data-item-type="Scene"]');
        const currentPathAttr = primaryGroup?.getAttribute('data-path');
        if (currentPathAttr) {
            const matchingSceneIds = scenesByPath.get(currentPathAttr);
            if (matchingSceneIds) {
                matchingSceneIds.forEach(matchSceneId => {
                    if (matchSceneId === sceneId) return; // Skip self

                    const matchRefs = sceneElementRefs.get(matchSceneId);
                    if (!matchRefs) return;

                    if (matchRefs.path) {
                        matchRefs.path.classList.add('rt-selected');
                        matchRefs.path.classList.remove('rt-non-selected');
                    }
                    if (matchRefs.numberSquare) {
                        matchRefs.numberSquare.classList.remove('rt-non-selected');
                    }
                    if (matchRefs.numberText) {
                        matchRefs.numberText.classList.remove('rt-non-selected');
                    }
                    if (matchRefs.title) {
                        matchRefs.title.classList.remove('rt-non-selected');
                    }
                });
            }
        }
    };

    const unhighlightScene = (sceneId: string, keepFaded: boolean): void => {
        const refs = sceneElementRefs.get(sceneId);
        if (!refs) return;

        // Unhighlight the primary scene
        if (refs.path) {
            refs.path.classList.remove('rt-selected');
            if (keepFaded) {
                refs.path.classList.add('rt-non-selected');
            } else {
                refs.path.classList.remove('rt-non-selected');
            }
        }

        const toggleFade = (el: SVGElement | null) => {
            if (!el) return;
            if (keepFaded) {
                el.classList.add('rt-non-selected');
            } else {
                el.classList.remove('rt-non-selected');
            }
        };

        toggleFade(refs.numberSquare);
        toggleFade(refs.numberText);
        toggleFade(refs.title);

        // Find and unhighlight all matching scenes using cached path mapping
        const primaryGroup = refs.path?.closest('.rt-scene-group[data-item-type="Scene"]');
        const currentPathAttr = primaryGroup?.getAttribute('data-path');
        if (currentPathAttr) {
            const matchingSceneIds = scenesByPath.get(currentPathAttr);
            if (matchingSceneIds) {
                matchingSceneIds.forEach(matchSceneId => {
                    if (matchSceneId === sceneId) return; // Skip self

                    const matchRefs = sceneElementRefs.get(matchSceneId);
                    if (!matchRefs) return;

                    if (matchRefs.path) {
                        matchRefs.path.classList.remove('rt-selected');
                        if (keepFaded) {
                            matchRefs.path.classList.add('rt-non-selected');
                        } else {
                            matchRefs.path.classList.remove('rt-non-selected');
                        }
                    }

                    toggleFade(matchRefs.numberSquare);
                    toggleFade(matchRefs.numberText);
                    toggleFade(matchRefs.title);
                });
            }
        }
    };

    /** The hovered scene goes back to rest: no highlight or fade. */
    const clearHoveredScene = (): void => {
        if (currentHoveredSceneId) {
            unhighlightScene(currentHoveredSceneId, false);
            currentHoveredSceneId = null;
        }

        // Remove scene-hover class and restore default styling
        svg.classList.remove('scene-hover');
        clearGlobalFade();
    };

    // A finger tap away from the scenes puts the tapped synopsis away.
    clearOnTapAway(view.renderScope, svg,
        target => target.closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]') !== null,
        () => {
            manager.onSceneLeave();
            clearHoveredScene();
        });

    // Register hover handlers for Scene elements
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (e: PointerEvent) => {
        // Suspend hover synopsis reveal while Shift or the planet calendar
        // (Alt) owns the hover: Alt shows the planet's dates on the rim, and
        // the normal hover (Alt off) carries the planet date in its synopsis.
        // CHECK THIS FIRST before any other work!
        if (view.chronologueState.shift || view.chronologueState.alien || isSubplotDragActive()) {
            return;
        }

        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]');
        if (!g) return;

        const sid = sceneIdCache.get(g) ?? getSceneIdFromGroup(g);
        if (!sid) return;

        if (currentHoveredSceneId === sid) {
            view.sceneDetails.hover(g, e);
            return;
        }

        const previousSceneId = currentHoveredSceneId;
        // A finger or pen lifted from the last scene without leaving it: leave it now.
        if ((isTouch(e) || isPen(e)) && previousSceneId) manager.onSceneLeave();
        // The global fade mutes every scene that isn't hovered, the pinned one
        // too. With a pin, the shared hover below mutes the rest instead and
        // keeps the pinned scene lit, as in Narrative.
        if (!view.sceneDetails.pinned) applyGlobalFade();
        currentHoveredSceneId = sid;

        if (previousSceneId) {
            unhighlightScene(previousSceneId, true);
        }

        // Add scene-hover class to hide subplot labels during hover
        svg.classList.add('scene-hover');

        highlightScene(sid);

        // Use manager for scene title expansion
        manager.onSceneHover(g, sid, e);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', (e: PointerEvent) => {
        // A lifted finger leaves the tapped synopsis up, to be read.
        if (leavesSynopsisUp(svg, e)) return;
        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]');
        if (!g) return;

        const sid = sceneIdCache.get(g) ?? getSceneIdFromGroup(g);
        if (!sid) return;

        const related = e.relatedTarget as Element | null;

        // Straight onto another scene or backdrop of this timeline: its pointerover swaps the two.
        // Shift, the planet calendar and a drag skip that handler, so clean up here.
        const toScene = related && svg.contains(related) && related.closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]');
        const hoverPaused = view.chronologueState.shift || view.chronologueState.alien || isSubplotDragActive();
        if (toScene && !hoverPaused) return;

        manager.onSceneLeave();
        if (!toScene) clearHoveredScene();
    });
}

/**
 * Setup scene click interactions for opening files
 */
function setupSceneClickInteractions(view: RadialTimelineView, svg: SVGSVGElement): void {
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'click', (e: MouseEvent) => { void (async () => {
        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]');
        if (!g) return;

        // A drag just ended on this scene — don't also open the file.
        if (wasRecentlyHandledByChronologueDrag() || wasRecentlyHandledBySubplotDrag()) {
            e.stopPropagation();
            return;
        }

        // When shift/alt mode is active, delegate to shift controller
        if (view.chronologueState.shift || view.chronologueState.alien) {
            const handled = view.handleShiftModeClick?.(e, g);
            if (handled) {
                return; // Shift/ALT mode handled the click
            }
        }

        // A first finger tap shows the synopsis; the second opens the scene.
        if (firstTapShowsScene(svg, g, e)) {
            e.stopPropagation();
            return;
        }

        // Handle dominant subplot selection for scenes in multiple subplots
        const scenes = view.sceneData;
        if (scenes.length > 0) {
            await handleDominantSubplotSelection(view, g, svg, scenes);
        }

        // Normal behavior: open scene file
        e.stopPropagation();

        const encodedPath = g.getAttribute('data-path');
        if (!encodedPath) return;

        const filePath = decodeURIComponent(encodedPath);
        if (view.plugin.app) {
            const file = view.plugin.app.vault.getAbstractFileByPath(filePath);
            if (file instanceof TFile) {
                await openSceneNote(view, file, g, e);
            }
        }
    })(); });
}
