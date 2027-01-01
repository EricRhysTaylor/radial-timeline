/**
 * Radial Timeline Plugin for Obsidian — Scene DOM Updater
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { TimelineItem } from '../../types';
import { shouldFillMissingWhenSquare, type PluginRendererFacade } from '../../utils/sceneHelpers';
import { getMostAdvancedStageColor } from '../../utils/colour';
import { createSceneTitleInk } from '../utils/sceneTitleInk';
import { getFillForScene, sceneFillRules } from '../utils/SceneFill';
import { statusLooks } from '../utils/statusLook';
import { syncUndatedSlice, wheelIndex } from './SceneDOMIndex';

/**
 * Updates scene fills in the DOM without regenerating SVG.
 * Used for visual-only YAML changes such as Status, Due, and Publish Stage.
 */
export function updateSceneFills(
    svg: SVGSVGElement,
    plugin: PluginRendererFacade,
    scenes: TimelineItem[],
    viewMode: string
): boolean {
    try {
        const publishStageColors = plugin.settings.publishStageColors || {};
        const fillRules = sceneFillRules(viewMode, plugin.settings);
        let updated = false;
        const setWarning = (node: Element, name: string, warn: boolean) => {
            if (node.classList.contains(name) === warn) return;
            node.classList.toggle(name, warn);
            updated = true;
        };
        
        const looks = statusLooks(plugin.settings);
        const titleInk = createSceneTitleInk(svg.ownerDocument, viewMode, { looks, stageColors: publishStageColors });
        
        const { byPath } = wheelIndex(svg);
        // A note can occur in several rings. Visit each copy once and use
        // each copy's own subplot color. The stage summary still needs every row.
        const notes = new Map<string, TimelineItem>();
        for (const scene of scenes) if (scene.path) notes.set(scene.path, scene);
        for (const [path, scene] of notes) {
            for (const copy of byPath.get(path) ?? []) {
                const { group, arc, title } = copy;
                if (!arc || !title) continue;
                // The render stamps every scene group with its subplot color.
                const subplotColor = group.getAttribute('data-subplot-color');
                if (subplotColor === null) continue;
                const subplotColorResolver = () => subplotColor;

                // A status edit can change the warning even when the wedge fill stays the same.
                if (viewMode === 'chronologue' && scene.missingWhen && arc.id) {
                    const warn = shouldFillMissingWhenSquare(scene, viewMode);
                    for (const number of copy.numbers) setWarning(number, 'rt-missing-when', warn);
                    if (copy.mark) setWarning(copy.mark, 'ert-mark-missing-when', warn);
                    syncUndatedSlice(copy, warn, svg.dataset.timeRing);
                }
                
                const fill = getFillForScene(
                    scene,
                    publishStageColors,
                    subplotColorResolver,
                    fillRules.completedBySubplot,
                    fillRules.bySubplot,
                    false,
                    fillRules.pulseHeatmap,
                    looks
                );
                
                if (arc.getAttribute('fill') !== fill) {
                    arc.setAttribute('fill', fill);
                    title.setAttribute('color', titleInk(fill));
                    updated = true;
                }
            }
        }

        const dominantStageColor = getMostAdvancedStageColor(scenes, publishStageColors);
        const root = svg.ownerDocument?.documentElement;
        if (root) {
            root.style.setProperty('--rt-max-publish-stage-color', dominantStageColor);
        }

        svg.querySelectorAll<SVGTextElement>('.rt-act-label').forEach(label => {
            if (label.getAttribute('fill') !== dominantStageColor) {
                label.setAttribute('fill', dominantStageColor);
                updated = true;
            }
        });
        
        return updated;
    } catch (error) {
        console.error('[SceneDOMUpdater] Failed to update scene fills:', error);
        return false;
    }
}

