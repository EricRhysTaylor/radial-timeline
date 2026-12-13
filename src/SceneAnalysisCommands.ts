/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */
import RadialTimelinePlugin from './main';
import { Vault, Notice } from 'obsidian';
import { SceneAnalysisProcessingModal, type ProcessingMode } from './modals/SceneAnalysisProcessingModal';
import { normalizeBooleanValue } from './utils/sceneHelpers';
import {
    calculateSceneCount,
    getAllSceneData,
    getSubplotNamesFromFM,
    hasProcessableContent,
    getPulseUpdateFlag
} from './sceneAnalysis/data';
import {
    processWithModal,
    processSubplotWithModal,
    processEntireSubplotWithModalInternal
} from './sceneAnalysis/Processor';
import { t } from './i18n';

export { calculateSceneCount, calculateFlaggedCount, getDistinctSubplotNames } from './sceneAnalysis/data';
export {
    purgeBeatsByManuscriptOrder,
    purgeBeatsBySubplotName
} from './sceneAnalysis/Maintenance';

export async function processByManuscriptOrder(
    plugin: RadialTimelinePlugin,
    vault: Vault
): Promise<void> {
    // If there's already an active processing modal, just reopen it
    if (plugin.activeBeatsModal && plugin.activeBeatsModal.isProcessing) {
        plugin.activeBeatsModal.open();
        new Notice(t('sceneAnalysis.synopsis.notices.reopeningSession'));
        return;
    }

    // Create modal with scene count calculator
    const modal = new SceneAnalysisProcessingModal(
        plugin.app,
        plugin,
        (mode: ProcessingMode) => calculateSceneCount(plugin, vault, mode),
        async (mode, _weakThreshold, _targetWords, isResuming) => {
            await processWithModal(plugin, vault, mode, modal, isResuming);
        },
        true // Resume reruns in the same window with the same mode
    );
    
    modal.open();
}

export async function processEntireSubplotWithModal(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    subplotName: string
): Promise<void> {
    // If there's already an active processing modal, just reopen it
    if (plugin.activeBeatsModal && plugin.activeBeatsModal.isProcessing) {
        plugin.activeBeatsModal.open();
        new Notice(t('sceneAnalysis.synopsis.notices.reopeningSession'));
        return;
    }

    // Create a function to get scene count for the entire subplot
    const getSceneCount = async (): Promise<number> => {
        try {
            const allScenes = await getAllSceneData(plugin, vault);
            const filtered = allScenes.filter(scene => getSubplotNamesFromFM(scene.frontmatter).includes(subplotName));
            return filtered.filter(scene => hasProcessableContent(scene.frontmatter)).length;
        } catch {
            return 0;
        }
    };

    // Pre-check: verify there are scenes to process BEFORE opening modal
    const sceneCount = await getSceneCount();
    if (sceneCount === 0) {
        new Notice(t('sceneAnalysis.pipeline.notices.noScenesContentSubplot', { name: subplotName }));
        return;
    }

    // Create the modal with subplot-specific context
    const modal = new SceneAnalysisProcessingModal(
        plugin.app,
        plugin,
        getSceneCount,
        async (_mode, _weakThreshold, _targetWords, isResuming) => {
            await processEntireSubplotWithModalInternal(plugin, vault, subplotName, modal, isResuming);
        },
        true, // Resume the same subplot run
        subplotName, // pass subplot name for resume functionality
        true // isEntireSubplot = true
    );

    // Scope is already chosen, so skip the confirmation step.
    modal.openAndRun();
}

// Internal processing function for entire subplot that works with the modal
export async function processBySubplotNameWithModal(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    subplotName: string
): Promise<void> {
    // If there's already an active processing modal, just reopen it
    if (plugin.activeBeatsModal && plugin.activeBeatsModal.isProcessing) {
        plugin.activeBeatsModal.open();
        new Notice(t('sceneAnalysis.synopsis.notices.reopeningSession'));
        return;
    }

    // Create a function to get scene count for the subplot
    const getSceneCount = async (): Promise<number> => {
        try {
            const allScenes = await getAllSceneData(plugin, vault);
            const filtered = allScenes.filter(scene => getSubplotNamesFromFM(scene.frontmatter).includes(subplotName));
            const validScenes = filtered.filter(scene => {
                const pulseUpdate = getPulseUpdateFlag(scene.frontmatter);
                return hasProcessableContent(scene.frontmatter) && normalizeBooleanValue(pulseUpdate);
            });
            return validScenes.length;
        } catch {
            return 0;
        }
    };

    // Pre-check: verify there are scenes to process BEFORE opening modal
    const sceneCount = await getSceneCount();
    if (sceneCount === 0) {
        new Notice(t('sceneAnalysis.pipeline.notices.noFlaggedPulseUpdateSubplot', { name: subplotName }));
        return;
    }

    // Create the modal with subplot-specific context
    const modal = new SceneAnalysisProcessingModal(
        plugin.app,
        plugin,
        getSceneCount,
        async () => {
            await processSubplotWithModal(plugin, vault, subplotName, modal);
        },
        true, // Resume the same subplot run
        subplotName, // pass subplot name for resume functionality
        false // isEntireSubplot = false (flagged scenes only)
    );

    // Scope is already chosen, so skip the confirmation step.
    modal.openAndRun();
}
