import { timelineSetup } from '../../utils/bookSetup';
import { sceneGroupFor } from '../../renderer/dom/SceneDOMIndex';
import { TFile } from 'obsidian';
import { registerSceneDrop } from '../../timetable/timetableRegistry';
import type { TimelineItem } from '../../types';
import { handleDominantSubplotSelection } from '../interactions/DominantSubplotHandler';
import { SceneInteractionManager } from '../interactions/SceneInteractionManager';
import { OuterRingDragController, isDragInProgress, isDragInteractionActive, wasRecentlyHandledByDrag } from '../interactions/OuterRingDragController';
import { openSceneNote } from '../interactions/openSceneNote';
import { type SubplotRingDragController, isSubplotDragActive, wasRecentlyHandledBySubplotDrag } from '../interactions/SubplotRingDragController';
import { setupSceneContextMenu } from '../interactions/SceneContextMenu';
import { linkSceneHoverToTimetable } from '../interactions/TimetableLink';
import { HoverLeave } from '../interactions/hoverLeave';
import { clearOnTapAway, firstTapShowsScene, isPen, isTouch, leavesSynopsisUp } from '../interactions/touchTap';
import { clearHoverOnDrag, pressMayClick } from '../interactions/pressHold';
import type { RadialTimelineView } from '../TimeLineView';
import { characterLaneNameBeside } from '../../renderer/components/CharacterLanes';

export function setupSceneInteractions(view: RadialTimelineView, group: Element, svgElement: SVGSVGElement, scenes: TimelineItem[]): void {
    if (view.currentMode !== 'narrative') return;

    const path = group.querySelector('.rt-scene-path');
    if (!path) return;

    const encodedPath = group.getAttribute('data-path');
    if (encodedPath && encodedPath !== '') {
        const filePath = decodeURIComponent(encodedPath);
        view.renderScope.registerDomEvent(path as HTMLElement, 'click', (evt: MouseEvent) => { void (async () => {
            // Skip if drag controller is handling this interaction
            // The drag controller handles click-to-open for quick clicks and drag operations
            if (isDragInProgress() || wasRecentlyHandledByDrag() || wasRecentlyHandledBySubplotDrag()) return;
            // A first finger tap shows the synopsis; the second opens the scene.
            if (firstTapShowsScene(svgElement, group, evt)) return;

            // Suspend hover until pointer moves again after click-open.
            // This prevents immediate stale re-hover when the timeline stays visible in a split pane.
            svgElement.dispatchEvent(new CustomEvent('rt-scene-open-begin', { bubbles: true }));
            
            const file = view.plugin.app.vault.getAbstractFileByPath(filePath);
            if (!(file instanceof TFile)) return;
            
            // Handle dominant subplot selection for scenes in multiple subplots
            await handleDominantSubplotSelection(view, group, svgElement, scenes);

            await openSceneNote(view, file, group, evt);
        })(); });
    }
}

/** Names a hovered lane mark's character right beside the mark; any other target hides the name. */
function updateLaneNameBeside(svg: SVGSVGElement, target: Element | null): void {
    const beside = svg.querySelector('.ert-character-lane-beside');
    if (!beside) return;
    const mark = target?.closest('.ert-character-lane-mark');
    const lane = mark?.closest('.ert-character-lane');
    const name = lane?.getAttribute('data-character');
    const radius = lane?.getAttribute('data-radius');
    const end = mark?.getAttribute('data-end');
    const laneIndex = lane?.getAttribute('data-lane');
    const text = beside.querySelector('text');
    const textPath = beside.querySelector('textPath');
    if (!name || !radius || !end || !laneIndex || !text || !textPath) {
        beside.setAttribute('display', 'none');
        return;
    }
    beside.querySelector('path')?.setAttribute('d', characterLaneNameBeside(Number(radius), Number(end), name));
    text.setAttribute('data-lane', laneIndex);
    textPath.textContent = name;
    beside.removeAttribute('display');
}

export function setupAllScenesDelegatedHover(view: RadialTimelineView, container: HTMLElement, scenes: TimelineItem[]): void {
    const svg = container.querySelector<SVGSVGElement>('.radial-timeline-svg');
    if (!svg) return;
    
    // Create scene interaction manager
    // Prefer SVG's declared segment count for accurate hover redistribution; fall back to settings.
    const svgActsAttr = svg.getAttribute('data-segment-count') ?? svg.getAttribute('data-num-acts');
    const svgActs = svgActsAttr ? parseInt(svgActsAttr, 10) : NaN;
    const totalActs = Number.isFinite(svgActs) && svgActs >= 1
        ? svgActs
        : timelineSetup(view.plugin.settings).actCount;
    const manager = new SceneInteractionManager(view, svg, totalActs);
    // Keep manager enabled in this mode and read the user setting live at hover-time.
    // This allows toggling auto-expand without reopening the timeline view.
    manager.setTitleExpansionEnabled(true);
    setupSceneContextMenu(view, svg);
    linkSceneHoverToTimetable(view, svg);

    let currentGroup: Element | null = null;
    manager.onHoverResolved = group => { currentGroup = group; };
    let rafId: number | null = null;
    let suspendHoverUntilPointerMove = false;

    const hoverLeave = new HoverLeave(svg, () => {
        svg.classList.remove('scene-hover');
        clearSelection();
    });
    manager.onHoverMiss = () => hoverLeave.from(null);
    view.renderScope.register(() => hoverLeave.cancel());
    const clearSelection = () => {
        hoverLeave.cancel();
        manager.onSceneLeave();
        currentGroup = null;
        updateLaneNameBeside(svg, null);
    };
    clearHoverOnDrag(view.renderScope, svg, () => {
        if (!currentGroup) return;
        svg.classList.remove('scene-hover');
        clearSelection();
    });

    // Custom event name isn't part of HTMLElementEventMap, so register directly.
    // SAFE: listener removed via view.renderScope.register() (Component lifecycle cleanup).
    const onSceneOpenBegin = () => {
        suspendHoverUntilPointerMove = true;
        svg.classList.remove('scene-hover');
        clearSelection();
    };
    svg.addEventListener('rt-scene-open-begin', onSceneOpenBegin);
    // A finger tap away from the scenes puts the tapped synopsis away.
    clearOnTapAway(view.renderScope, svg, target => sceneGroupFor(svg, target) !== null, () => {
        svg.classList.remove('scene-hover');
        clearSelection();
    });
    view.renderScope.register(() => svg.removeEventListener('rt-scene-open-begin', onSceneOpenBegin));

    const getSceneIdFromGroup = (group: Element): string | null => {
        const pathEl = group.querySelector('.rt-scene-path');
        return pathEl?.id || null;
    };

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (e: PointerEvent) => {
        // A finger or pen has no hover to go stale: each tap shows what it lands on.
        if (isTouch(e) || isPen(e)) suspendHoverUntilPointerMove = false;
        if (suspendHoverUntilPointerMove) return;
        if (currentGroup && pressMayClick(svg, e) && sceneGroupFor(svg, e.target as Element) === currentGroup) {
            hoverLeave.cancel();
            return;
        }

        if (isDragInteractionActive() || isSubplotDragActive()) {
            if (currentGroup) {
                svg.classList.remove('scene-hover');
                clearSelection();
            }
            return;
        }

        // Check SVG data-mode attribute for definitive mode state
        const svgMode = svg.getAttribute('data-mode');
        if (svgMode === 'gossamer') return;
        
        const target = e.target as Element;
        const g = sceneGroupFor(svg, target);
        if (g) hoverLeave.cancel();
        if (!g || g === currentGroup) {
            updateLaneNameBeside(svg, target);
            return;
        }
        const sid = getSceneIdFromGroup(g);
        if (!sid) {
            clearSelection();
            return;
        }
        // From rest, first drop any marks another view left on the wheel.
        if (!currentGroup) clearSelection();
        
        // Use manager for hover interactions - pass mouse event to position synopsis immediately
        manager.onSceneHover(g, sid, e);
        updateLaneNameBeside(svg, target);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', (e: PointerEvent) => {
        // A lifted finger leaves the tapped synopsis up, to be read.
        if (suspendHoverUntilPointerMove || leavesSynopsisUp(svg, e)) return;
        const toEl = e.relatedTarget as Element | null;
        if (currentGroup && toEl && pressMayClick(svg, e) && sceneGroupFor(svg, toEl) === currentGroup) return;

        if (isDragInteractionActive() || isSubplotDragActive()) {
            if (currentGroup) {
                svg.classList.remove('scene-hover');
                clearSelection();
            }
            return;
        }

        // Check SVG data-mode attribute for definitive mode state  
        const svgMode = svg.getAttribute('data-mode');
        if (svgMode === 'gossamer') return;
        
        // Straight onto another scene: its pointerover swaps the two, so the
        // wheel isn't lit and muted again for every scene the pointer crosses.
        // Another open timeline's scene has its own handler, so leave this one.
        if (currentGroup && toEl && svg.contains(toEl) && (currentGroup.contains(toEl) || sceneGroupFor(svg, toEl))) return;
        hoverLeave.from(toEl);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointermove', (e: PointerEvent) => {
        if (suspendHoverUntilPointerMove) {
            suspendHoverUntilPointerMove = false;
            return;
        }
        if (pressMayClick(svg, e)) return;

        if (isDragInteractionActive() || isSubplotDragActive()) {
            if (currentGroup) {
                svg.classList.remove('scene-hover');
                clearSelection();
            }
            return;
        }

        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
            manager.onMouseMove(e);
            rafId = null;
        });
    });
    
    const cancelMove = () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = null;
    };
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', cancelMove);
    // A hover queued before a press must not move the wheel under a click.
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerdown', (e: PointerEvent) => {
        if (!isTouch(e)) cancelMove();
    });
}

export function setupOuterRingDrag(view: RadialTimelineView, svg: SVGSVGElement, subplots?: SubplotRingDragController): void {
    if (view.plugin.settings.timelineScope === 'saga') return;

    const controller = new OuterRingDragController(view, svg, {
        onRefresh: () => {
            // Use direct refresh (bypasses debounce) for immediate update after drag operations
            view.refreshTimeline();
        },
        enableDebug: view.plugin.settings.enableHoverDebugLogging,
        mode: view.currentMode,
    });
    controller.attach(subplots);
    view.renderScope.register(registerSceneDrop('narrative', (source, target) => controller.placeFromTimetable(source, target)));
}
