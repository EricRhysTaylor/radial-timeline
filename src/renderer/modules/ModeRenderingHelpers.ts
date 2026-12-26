/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Mode Rendering Helpers
 * 
 * Helper functions to make rendering decisions based on the active mode definition.
 */

import { TimelineMode } from '../../modes/ModeDefinition';
import { getModeDefinition } from '../../modes/ModeRegistry';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { t } from '../../i18n';
import { getTimelineScope } from '../../utils/books';
import { DEFAULT_MAIN_PLOT_NAME } from '../../utils/mainPlot';
import {
    SUBPLOT_OUTER_RADIUS_CHRONOLOGUE,
    SUBPLOT_OUTER_RADIUS_MAINPLOT,
    SUBPLOT_OUTER_RADIUS_STANDARD,
    CHAPTER_LANE_INSET
} from '../layout/LayoutConstants';

// Type alias for compatibility
type PluginFacade = PluginRendererFacade;

/**
 * Check if story beats should be shown in the outer ring
 * 
 * @param mode - The mode of the timeline being drawn
 * @param plugin - Plugin facade with settings
 * @returns true if beats should be shown, false if they should be hidden/removed
 */
export function shouldRenderStoryBeats(mode: string, plugin: PluginFacade): boolean {
    if (getTimelineScope(plugin.settings) === 'saga') {
        return false;
    }

    const modeDef = getModeDefinition(mode as TimelineMode);
    
    // Check if beats are shown in this mode
    return modeDef.rendering.beatDisplay !== 'none';
}

/**
 * Check if subplot rings should be shown
 * 
 * @param mode - The mode of the timeline being drawn
 * @returns true if subplot rings should be shown, false if hidden
 */
export function shouldShowSubplotRings(mode: string): boolean {
    const modeDef = getModeDefinition(mode as TimelineMode);
    
    // Check if inner rings are visible (not hidden)
    return modeDef.rendering.innerRingContent !== 'hidden';
}

/**
 * Whether a mode's outer ring holds every scene rather than Main Plot only.
 *
 * Asked by the renderer, and by the header to decide whether the subplot
 * alignment toggle applies. One answer, two callers.
 *
 * 'narrative' → true, 'chronologue' → true, 'subplot-only' → false
 */
export function modeHasAllScenesOuterRing(mode: string): boolean {
    const modeDef = getModeDefinition(mode as TimelineMode);
    return modeDef.rendering.outerRingContent === 'narrative' ||
           modeDef.rendering.outerRingContent === 'chronologue';
}

/**
 * Where the subplot rings end. Chronologue and the Narrative runtime view pull
 * the rings in to the same radius to make room for their scene arcs and the
 * labels around the perimeter; Progress widens Main Plot; every other view uses
 * the standard radius.
 *
 * One answer for the renderer, the ring layout and synopsis placement.
 */
export function resolveSubplotOuterRadius(mode: string, runtimeView: boolean, showChapterMarkers: boolean): number {
    if (mode === 'chronologue' || runtimeView) return SUBPLOT_OUTER_RADIUS_CHRONOLOGUE;
    if (mode === 'progress') return SUBPLOT_OUTER_RADIUS_MAINPLOT;
    return SUBPLOT_OUTER_RADIUS_STANDARD - (showChapterMarkers ? CHAPTER_LANE_INSET : 0);
}

/**
 * The fewest rings a ring view shows (Eric, 2026-11-19: "never allow fewer
 * than 3 rings even if one or two are empty … A timeline with only 1 ring
 * looks lame"). The Community wheel keeps the same minimum; see the decision
 * "2026-11-19 Community wheel is a hybrid of Narrative and progress".
 */
export const MIN_TIMELINE_RINGS = 3;

/**
 * How many placeholder rings pad the inside of the timeline, toward the hub.
 * Narrative, Progress and Chronologue pad (Eric, 2026-12-12: "make sure all 4
 * modes use the 2 dummy rings as needed"). Gossamer doesn't: its rings are only
 * a plain background for the score traces, so the subplot count doesn't matter
 * there (Eric, 2026-12-12: "undo that just for Gossamer"). Every mode keeps the
 * zero state's three placeholders.
 *
 * `sceneRingCount` is the number of scene rings: `masterSubplotOrder` without
 * Chronologue's Backdrop and MicroBackdrop bands, which are thin fixed-width
 * strips, not rings of scenes. The outer ring (all scenes in Narrative,
 * Chronologue and Gossamer; Main Plot alone in Progress) sits in the main
 * plot's slot, so the count already includes it: a Main-Plot-only book is that
 * one ring plus two placeholders, as on the Community. A book with no rings is
 * the zero state, three placeholders, so the first scene lands on the outer
 * ring without the rings moving.
 */
export function placeholderRingCount(mode: string, sceneRingCount: number): number {
    if (mode === String(TimelineMode.GOSSAMER) && sceneRingCount > 0) return 0;
    return Math.max(0, MIN_TIMELINE_RINGS - sceneRingCount);
}

/**
 * Check if subplot rings align each scene to its outer-ring angle (Sequence)
 * rather than spreading to fill their segment (Fill).
 *
 * Alignment needs an all-scenes outer ring to align against, so the mode gate
 * is structural, not a list of allowed modes: Progress mode's outer ring holds
 * only Main Plot scenes, so there is nothing to align to and the setting has
 * no effect there.
 *
 * @param mode - The mode of the timeline being drawn
 * @param plugin - Plugin facade with settings
 * @returns true if subplot scenes should be drawn at their outer-ring angles
 */
export function usesSequenceAlignment(mode: string, plugin: PluginFacade): boolean {
    if (plugin.settings.subplotAlignment !== 'sequence') return false;
    return modeHasAllScenesOuterRing(mode);
}

/**
 * Get the subplot label text for a given subplot name and ring position
 * 
 * @param mode - The mode of the timeline being drawn
 * @param subplot - Subplot name
 * @param isOuterRing - Whether this is the outer ring
 * @returns Label text (uppercase)
 */
export function getSubplotLabelText(mode: string, subplot: string, isOuterRing: boolean): string {
    if (!isOuterRing) {
        return subplot.toUpperCase();
    }
    
    // Outer ring label depends on mode
    const modeDef = getModeDefinition(mode as TimelineMode);
    
    // Check outer ring content type
    if (modeDef.rendering.outerRingContent === 'narrative') {
        return t('timeline.subplotRing.allScenes');
    } else if (modeDef.rendering.outerRingContent === 'subplot-only') {
        // Ring 1 holds the main plot alone. Keep the translated label while it
        // has the default name; once the author renames it, show that name.
        return subplot === DEFAULT_MAIN_PLOT_NAME ? t('timeline.subplotRing.mainPlot') : subplot.toUpperCase();
    } else if (modeDef.rendering.outerRingContent === 'chronologue') {
        return t('timeline.subplotRing.chronologue');
    }

    return subplot.toUpperCase();
}
