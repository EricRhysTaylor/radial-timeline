/**
 * Radial Timeline Plugin for Obsidian — Scene DOM Updater
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type { TimelineItem } from '../../types';
import { shouldFillMissingWhenSquare, type PluginRendererFacade } from '../../utils/sceneHelpers';
import { getMostAdvancedStageColor } from '../../utils/colour';
import { createSceneTitleInk } from '../utils/sceneTitleInk';
import { getFillForScene, isPulseHeatmapOn } from '../utils/SceneFill';
import { wheelIndex } from './SceneDOMIndex';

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
        const currentMode = plugin.settings.currentMode || 'narrative';
        const forceSubplotFillColors = currentMode === 'narrative' || currentMode === 'chronologue';
        const pulseHeatmap = isPulseHeatmapOn(viewMode, plugin.settings);
        const missingWhen = new Map<string, boolean>();
        
        const titleInk = createSceneTitleInk(svg.ownerDocument, currentMode);
        let updated = false;
        
        const { byPath } = wheelIndex(svg);
        // A note can occur in several rings. Visit each copy once and use
        // each copy's own subplot color. The stage summary still needs every row.
        const notes = new Map<string, TimelineItem>();
        for (const scene of scenes) if (scene.path) notes.set(scene.path, scene);
        for (const [path, scene] of notes) {
            for (const { group, arc, title } of byPath.get(path) ?? []) {
                if (!arc || !title) continue;
                // The render stamps every scene group with its subplot color.
                const subplotColor = group.getAttribute('data-subplot-color');
                if (subplotColor === null) continue;
                const subplotColorResolver = () => subplotColor;

                // A status edit can change the warning even when the wedge fill stays the same.
                if (currentMode === 'chronologue' && scene.missingWhen && arc.id) {
                    missingWhen.set(arc.id, shouldFillMissingWhenSquare(scene, currentMode));
                }
                
                const fill = getFillForScene(
                    scene,
                    publishStageColors,
                    subplotColorResolver,
                    false,
                    forceSubplotFillColors,
                    false,
                    pulseHeatmap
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
        
        // Squares, numbers and grade marks live in a separate layer. Join once across all ring copies.
        if (missingWhen.size) {
            const mark = (selector: string, warning: string) => svg.querySelectorAll(selector).forEach(node => {
                const warn = missingWhen.get(node.getAttribute('data-scene-id') ?? '');
                if (warn === undefined || node.classList.contains(warning) === warn) return;
                node.classList.toggle(warning, warn);
                updated = true;
            });
            mark('.rt-number-square, .rt-number-text', 'rt-missing-when');
            mark('.ert-scene-mark', 'ert-mark-missing-when');
        }

        return updated;
    } catch (error) {
        console.error('[SceneDOMUpdater] Failed to update scene fills:', error);
        return false;
    }
}

