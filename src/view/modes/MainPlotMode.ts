import { timelineSetup } from '../../utils/bookSetup';
import { TFile } from 'obsidian';
import { SceneInteractionManager } from '../interactions/SceneInteractionManager';
import { openSceneNote } from '../interactions/openSceneNote';
import { setupSceneContextMenu } from '../interactions/SceneContextMenu';
import { linkSceneHoverToTimetable } from '../interactions/TimetableLink';
import { HoverLeave } from '../interactions/hoverLeave';
import { isSubplotDragActive, wasRecentlyHandledBySubplotDrag } from '../interactions/SubplotRingDragController';
import { clearOnTapAway, firstTapShowsScene, isPen, isTouch, leavesSynopsisUp } from '../interactions/touchTap';
import { clearHoverOnDrag, pressMayClick } from '../interactions/pressHold';
import type { RadialTimelineView } from '../TimeLineView';

export function setupMainPlotMode(view: RadialTimelineView, svg: SVGSVGElement): void {
    // Main Plot mode shows main plot SCENES (not beats)
    // Story beats are removed entirely in this mode
    // No muting needed - only main plot scenes are rendered
    
    // Note: Don't add 'scene-hover' class here - it hides subplot labels!
    // The class should only be added during actual hover events

    // Create scene interaction manager for title expansion and styling
    const totalActs = timelineSetup(view.plugin.settings).actCount;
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

    // Removing scene-hover shows the subplot labels again.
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
    };

    const cancelMove = () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = null;
    };

    // Drag can begin between a pointer event and its queued lens hit test.
    const suppressDragHover = () => {
        if (!isSubplotDragActive()) return false;
        cancelMove();
        if (currentGroup) {
            svg.classList.remove('scene-hover');
            clearSelection();
        }
        return true;
    };
    clearHoverOnDrag(view.renderScope, svg, suppressDragHover);
    // A hover queued before a press must not move the wheel under a click.
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerdown', (e: PointerEvent) => {
        if (!isTouch(e)) cancelMove();
    });

    // A finger tap away from the scenes puts the tapped synopsis away.
    clearOnTapAway(view.renderScope, svg, target => target.closest('.rt-scene-group[data-item-type="Scene"]') !== null, () => {
        svg.classList.remove('scene-hover');
        clearSelection();
    });

    const getSceneIdFromGroup = (group: Element): string | null => {
        const pathEl = group.querySelector('.rt-scene-path');
        return pathEl?.id || null;
    };

    // Register handlers for Scene elements (main plot scenes)
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (e: PointerEvent) => {
        // A finger or pen has no hover to go stale: each tap shows what it lands on.
        if (isTouch(e) || isPen(e)) suspendHoverUntilPointerMove = false;
        if (currentGroup?.contains(e.target as Element) && pressMayClick(svg, e)) {
            hoverLeave.cancel();
            return;
        }
        if (suppressDragHover() || suspendHoverUntilPointerMove) return;

        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Scene"]');
        if (g) hoverLeave.cancel();
        if (!g || g === currentGroup) return;
        
        const sid = getSceneIdFromGroup(g);
        if (!sid) return;
        
        // From rest, first drop any marks another view left on the wheel.
        if (!currentGroup) clearSelection();

        // Use manager for hover interactions (handles title expansion and styling)
        // Pass mouse event to position synopsis immediately and prevent flicker
        manager.onSceneHover(g, sid, e);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', (e: PointerEvent) => {
        const toEl = e.relatedTarget as Element | null;
        if (toEl && currentGroup?.contains(toEl) && pressMayClick(svg, e)) return;
        // A lifted finger leaves the tapped synopsis up, to be read.
        if (suppressDragHover() || suspendHoverUntilPointerMove || leavesSynopsisUp(svg, e)) return;

        // Straight onto another scene of this timeline: its pointerover swaps the two.
        if (currentGroup && toEl && svg.contains(toEl) && (currentGroup.contains(toEl)
            || toEl.closest('.rt-scene-group[data-item-type="Scene"]'))) return;
        
        hoverLeave.from(toEl);
    });

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointermove', (e: PointerEvent) => {
        if (pressMayClick(svg, e)) return;
        if (suppressDragHover()) return;
        if (suspendHoverUntilPointerMove) {
            suspendHoverUntilPointerMove = false;
            return;
        }

        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
            rafId = null;
            if (!suppressDragHover()) manager.onMouseMove(e);
        });
    });
    
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', cancelMove);
    view.renderScope.register(cancelMove);

    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'click', (e: MouseEvent) => { void (async () => {
        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Scene"]');
        if (!g) return;
        e.stopPropagation();
        // A subplot drag just ended on this scene — don't also open the file.
        if (wasRecentlyHandledBySubplotDrag()) return;
        // A first finger tap shows the synopsis; the second opens the scene.
        if (firstTapShowsScene(svg, g, e)) return;

        // Suspend hover until pointer moves again after click-open.
        // Prevents stale re-hover when timeline remains visible in split panes.
        suspendHoverUntilPointerMove = true;
        svg.classList.remove('scene-hover');
        clearSelection();

        const encodedPath = g.getAttribute('data-path');
        if (!encodedPath) return;
        const filePath = decodeURIComponent(encodedPath);
        const file = view.plugin.app.vault.getAbstractFileByPath(filePath);
        if (file instanceof TFile) {
            await openSceneNote(view, file, g, e);
        }
    })(); });
}
