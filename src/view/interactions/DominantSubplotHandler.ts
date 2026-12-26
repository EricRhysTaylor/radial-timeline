/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { App } from 'obsidian';
import type { TimelineItem } from '../../types';
import { RadialTimelineView } from '../TimeLineView';

interface DominantSubplotView {
    plugin: {
        app?: App;
        settings: {
            dominantSubplots?: Record<string, string>;
        };
        saveSettings?: () => Promise<void>;
    };
}

/**
 * Handle dominant subplot selection when a scene is clicked in a subplot ring.
 * This sets the clicked subplot as dominant for ALL scenes in that subplot that exist in multiple subplots.
 * 
 * @param view - The view instance
 * @param clickedGroup - The scene group element that was clicked
 * @param svgElement - The SVG container element
 * @param scenes - All scenes in the timeline
 * @returns Promise that resolves when the operation is complete
 */
export async function handleDominantSubplotSelection(
    view: DominantSubplotView,
    clickedGroup: Element,
    svgElement: SVGSVGElement,
    scenes: TimelineItem[]
): Promise<void> {
    // Narrative and Chronologue use ring offset zero for All Scenes.
    // Its wedges carry the scene's subplot index for colour, so read
    // the actual ring label before treating a click as a subplot choice.
    if (clickedGroup.getAttribute('data-item-type') !== 'Scene') return;
    const ring = clickedGroup.getAttribute('data-ring');
    if (!ring || !clickedGroup.getAttribute('data-path')) return;
    const label = Array.from(svgElement.querySelectorAll('.rt-subplot-ring-label-text'))
        .find(el => el.getAttribute('data-ring') === ring);
    if (!label) return;
    // Main Plot has no separate ring. A Main Plot coloured wedge
    // on All Scenes can restore its priority over an earlier choice.
    const main = label.getAttribute('data-subplot-index') === '0';
    if (main && (clickedGroup.getAttribute('data-subplot-index') !== '0' || !view.plugin.settings.dominantSubplots)) return;
    const clickedSubplot = label.getAttribute('data-subplot-name');
    if (!clickedSubplot) return;
    
    // Find ALL scenes that belong to the clicked subplot
    const scenesInClickedSubplot = scenes.filter(s => s.subplot === clickedSubplot);
    
    // Group scenes by path to find which ones exist in multiple subplots
    const pathToScenes = new Map<string, TimelineItem[]>();
    scenes.forEach(s => {
        if (s.path) {
            if (!pathToScenes.has(s.path)) {
                pathToScenes.set(s.path, []);
            }
            pathToScenes.get(s.path)!.push(s);
        }
    });
    
    // For each scene in the clicked subplot that exists in multiple subplots,
    // set the clicked subplot as dominant
    let updatedCount = 0;
    if (!view.plugin.settings.dominantSubplots) {
        view.plugin.settings.dominantSubplots = {};
    }
    
    scenesInClickedSubplot.forEach(scene => {
        if (!scene.path) return;
        
        // Main Plot is already the default on shared scenes without a preference.
        if (main && !view.plugin.settings.dominantSubplots?.[scene.path]) return;
        const scenesWithSamePath = pathToScenes.get(scene.path) || [];
        if (scenesWithSamePath.length > 1 && view.plugin.settings.dominantSubplots?.[scene.path] !== clickedSubplot) {
            // This scene exists in multiple subplots - set dominant preference
            view.plugin.settings.dominantSubplots![scene.path] = clickedSubplot;
            updatedCount++;
        }
    });
    
    if (updatedCount > 0) {
        // Save settings and refresh timeline
        if (view.plugin.saveSettings) {
            await view.plugin.saveSettings();
        }
        
        // Trigger timeline refresh using the correct method
        const timelineView = view.plugin.app?.workspace?.getLeavesOfType('radial-timeline')?.[0]?.view as RadialTimelineView | undefined;
        if (timelineView?.refreshTimeline) {
            timelineView.refreshTimeline();
        }
    }
}
