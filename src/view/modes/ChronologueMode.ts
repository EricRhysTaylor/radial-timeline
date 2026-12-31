import { timelineSetup } from '../../utils/bookSetup';
import { setupTimeReferenceInteractions } from '../../chronologue/timeReferences/interactions';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { TFile } from 'obsidian';
import { setupChronologueShiftController } from '../interactions/ChronologueShiftController';
import { ChronologueDragController, wasRecentlyHandledByChronologueDrag } from '../interactions/ChronologueDragController';
import { type SubplotRingDragController, isSubplotDragActive, wasRecentlyHandledBySubplotDrag } from '../interactions/SubplotRingDragController';
import { registerSceneDrop } from '../../timetable/timetableRegistry';
import { handleDominantSubplotSelection } from '../interactions/DominantSubplotHandler';
import { SceneInteractionManager } from '../interactions/SceneInteractionManager';
import { openSceneNote } from '../interactions/openSceneNote';
import { setupSceneContextMenu } from '../interactions/SceneContextMenu';
import { linkSceneHoverToTimetable } from '../interactions/TimetableLink';
import { clearOnTapAway, firstTapShowsScene, isPen, isTouch, leavesSynopsisUp } from '../interactions/touchTap';
import { clearHoverOnDrag, pressMayClick } from '../interactions/pressHold';
import type { RadialTimelineView } from '../TimeLineView';

/**
 * Setup Chronologue Mode interactions
 * Handles scene hover/click interactions and integrates with shift mode
 */
export function setupChronologueMode(view: RadialTimelineView, svg: SVGSVGElement, subplots?: SubplotRingDragController): void {
    // Only setup if in Chronologue mode
    if (view.currentMode !== 'chronologue') {
        return;
    }

    // Restore the timeline before either calendar comparison takes over.
    const stopHover = setupSceneHoverInteractions(view, svg);
    setupChronologueShiftController(view, svg, stopHover);

    // Drag-to-re-date on the outer ring. Writes only When — never renumbers.
    setupChronologueDrag(view, svg, subplots);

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
function setupChronologueDrag(view: RadialTimelineView, svg: SVGSVGElement, subplots?: SubplotRingDragController): void {
    if (view.plugin.settings.timelineScope === 'saga') return;

    const controller = new ChronologueDragController(view, svg, {
        onRefresh: () => view.refreshTimeline()
    });
    controller.attach(subplots);
    view.renderScope.register(registerSceneDrop('chronologue', (source, target) => controller.placeFromTimetable(source, target)));
}

/**
 * Setup scene hover interactions for synopsis display
 */
function setupSceneHoverInteractions(view: RadialTimelineView, svg: SVGSVGElement): () => void {
    // Create scene interaction manager for title expansion
    const totalActs = timelineSetup(view.plugin.settings).actCount;
    const manager = new SceneInteractionManager(view, svg, totalActs);

    manager.setTitleExpansionEnabled(true);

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

    interface SceneElementRefs {
        path: SVGPathElement | null;
        numberSquare: SVGElement | null;
        numberText: SVGElement | null;
        title: SVGTextElement | null;
    }

    const sceneElementRefs = new Map<string, SceneElementRefs>();
    const scenesByPath = new Map<string, string[]>(); // Cache: path -> array of sceneIds

    // A pane resize can switch out of the overview without rebuilding the wheel.
    const indexScenes = () => {
        if (sceneElementRefs.size) return;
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
    };
    if (!manager.shade) indexScenes();

    let currentHoveredSceneId: string | null = null;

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
            if (!manager.shade) unhighlightScene(currentHoveredSceneId, false);
            currentHoveredSceneId = null;
        }

        // Remove scene-hover class and restore default styling
        svg.classList.remove('scene-hover');
        clearGlobalFade();
    };

    // Use the hit after the manager restores displaced wedges, including
    // exits that happen during pointermove without a new pointerover.
    manager.onHoverResolved = (_, sceneId) => {
        if (!manager.shade) {
            indexScenes();
            if (currentHoveredSceneId) unhighlightScene(currentHoveredSceneId, true);
            highlightScene(sceneId);
        }
        currentHoveredSceneId = sceneId;
    };

    const stopHover = () => {
        if (!currentHoveredSceneId) return;
        manager.onSceneLeave();
        clearHoveredScene();
    };

    manager.onHoverMiss = stopHover;
    clearHoverOnDrag(view.renderScope, svg, stopHover);

    // A finger tap away from the scenes puts the tapped synopsis away.
    clearOnTapAway(view.renderScope, svg,
        target => target.closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]') !== null,
        stopHover);

    const dragging = () => isSubplotDragActive() || svg.classList.contains('rt-dragging-outer');

    // Register hover handlers for Scene elements
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (e: PointerEvent) => {
        // Suspend hover synopsis reveal while Shift or the planet calendar
        // (Alt) owns the hover: Alt shows the planet's dates on the rim, and
        // the normal hover (Alt off) carries the planet date in its synopsis.
        // CHECK THIS FIRST before any other work!
        if (view.chronologueState.shift || view.chronologueState.alien || dragging()) {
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

        // A mouse press that slips onto the next scene folds the wheel, and it stays folded until the button is up,
        // so the click can still find the scene it pressed.
        if (!isPen(e) && pressMayClick(svg, e)) {
            stopHover();
            return;
        }

        // A finger or pen lifted from the last scene without leaving it: leave it now.
        if ((isTouch(e) || isPen(e)) && currentHoveredSceneId) stopHover();

        // The manager measures the wheel before applying both wheel-wide hover classes.
        manager.onSceneHover(g, sid, e);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointermove', (e: PointerEvent) => {
        if (!currentHoveredSceneId || isTouch(e) || view.chronologueState.shift || view.chronologueState.alien) return;
        if (pressMayClick(svg, e)) return;
        if (dragging()) {
            stopHover();
            return;
        }
        manager.onMouseMove(e);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', (e: PointerEvent) => {
        // A lifted finger leaves the tapped synopsis up, to be read.
        if (leavesSynopsisUp(svg, e)) return;
        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]');
        if (!g) return;

        const sid = sceneIdCache.get(g) ?? getSceneIdFromGroup(g);
        if (!sid) return;

        const related = e.relatedTarget as Element | null;
        if (related && g.contains(related) && pressMayClick(svg, e)) return;

        // Straight onto another scene or backdrop of this timeline: its pointerover swaps the two.
        // Shift, the planet calendar and a drag skip that handler, so clean up here.
        const toScene = related && svg.contains(related) && related.closest('.rt-scene-group[data-item-type="Scene"], .rt-scene-group[data-item-type="Backdrop"]');
        const hoverPaused = view.chronologueState.shift || view.chronologueState.alien || dragging();
        if (toScene && !hoverPaused) return;

        stopHover();
    });
    return stopHover;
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
