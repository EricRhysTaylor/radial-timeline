/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Repair Wizard - Scaffold Preview
 * Small presentational helper for the config-phase pattern preview.
 */

import type { PatternPresetId, TimeBucket } from './types';
import { TIME_BUCKET_LABELS, SCAFFOLD_PATTERNS } from './types';
import { getInitialBeatIndex } from './patternSync';
import { getFormattingLocale, t, tCount } from '../i18n';
import { formatStoryDate } from '../utils/date';

export interface ScaffoldPreviewStep {
    sceneLabel: string;
    spacingLabel: string;
}

export interface ScaffoldPreviewModel {
    startLabel: string;
    helperLabel: string;
    steps: ScaffoldPreviewStep[];
}

/**
 * @param datedScenes How many scenes already have a date. With any, the
 *   scaffold fills around those dates and the anchor is not where it starts,
 *   so the preview says that instead of promising the anchor date.
 */
export function buildScaffoldPreview(
    patternPreset: PatternPresetId,
    anchorWhen: Date,
    totalScenes: number,
    maxSteps = 5,
    datedScenes = 0
): ScaffoldPreviewModel {
    const visibleSteps = Math.max(1, Math.min(Math.max(totalScenes, 1), maxSteps));
    const undatedScenes = totalScenes - datedScenes;

    let startLabel = `Start: ${formatAnchorLabel(anchorWhen)}`;
    let helperLabel = `Scaffolds ${totalScenes} ${totalScenes === 1 ? 'scene' : 'scenes'} in narrative order.`;
    if (datedScenes > 0) {
        startLabel = t('timelineScaffoldModal.preview.startFromDated');
        helperLabel = undatedScenes > 0
            ? t('timelineScaffoldModal.preview.helperFill', { undated: tCount('scene', undatedScenes), dated: datedScenes })
            : t('timelineScaffoldModal.preview.helperNothing');
    }

    return {
        startLabel,
        helperLabel,
        steps: buildPreviewLabels(patternPreset, anchorWhen, visibleSteps).map((spacingLabel, index) => ({
            sceneLabel: `S${index + 1}`,
            spacingLabel
        }))
    };
}

function buildPreviewLabels(
    patternPreset: PatternPresetId,
    anchorWhen: Date,
    count: number
): string[] {
    const pattern = SCAFFOLD_PATTERNS[patternPreset];
    
    if (pattern.type === 'interval') {
        if (patternPreset === 'weekly') {
            return Array.from({ length: count }, (_, index) => `Week ${index + 1}`);
        } else {
            return Array.from({ length: count }, (_, index) => `Day ${index + 1}`);
        }
    }
    
    // Cycle pattern
    const startIndex = getInitialBeatIndex(anchorWhen, patternPreset);
    return buildBeatLabels(pattern.sequence, startIndex, count);
}

function buildBeatLabels(cycle: TimeBucket[], startIndex: number, count: number): string[] {
    const labels: string[] = [];

    for (let index = 0; index < count; index++) {
        const cycleIndex = (startIndex + index) % cycle.length;
        const bucket = cycle[cycleIndex];
        const bucketLabel = TIME_BUCKET_LABELS[bucket];
        labels.push(bucketLabel);
    }

    return labels;
}

function formatAnchorLabel(anchorWhen: Date): string {
    // A BCE anchor names its era; a CE one reads as it always has.
    const dateOptions: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
    const dateLabel = anchorWhen.getFullYear() > 0
        ? new Intl.DateTimeFormat(getFormattingLocale(), dateOptions).format(anchorWhen)
        : formatStoryDate(anchorWhen, dateOptions);

    const timeLabel = new Intl.DateTimeFormat(getFormattingLocale(), {
        hour: 'numeric',
        minute: '2-digit'
    }).format(anchorWhen);

    return `${dateLabel} · ${timeLabel}`;
}
