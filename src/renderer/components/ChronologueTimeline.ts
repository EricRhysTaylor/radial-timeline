/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { formatNumber } from '../../utils/svg';
import type { TimelineItem } from '../../types';
import { parseWhenField, parseDuration, detectDiscontinuities, detectSceneOverlaps, prepareScenesForDiscontinuityDetection, calculateAutoDiscontinuityThreshold } from '../../utils/date';
import { sceneMoment } from '../../utils/timeZones';
import { sceneKey } from '../../utils/sceneHelpers';

export interface ChronologueSceneEntry {
    scene: TimelineItem;
    date: Date;
    moment?: number;
    sourceIndex: number;
}

/**
 * Build a de-duplicated, chronologue-friendly list of scene entries.
 * Scenes are uniquely identified by their path (preferred) or title+timestamp.
 */
export function collectChronologueSceneEntries(scenes: TimelineItem[]): ChronologueSceneEntry[] {
    const seenKeys = new Set<string>();
    const entries: ChronologueSceneEntry[] = [];

    scenes.forEach((scene, index) => {
        const whenDate =
            scene.when instanceof Date
                ? scene.when
                : parseWhenField(typeof scene.when === 'string' ? scene.when : '');
        if (!whenDate) return;
        const moment = sceneMoment({ ...scene, when: whenDate }) ?? undefined;

        const key = scene.path
            ? `path:${scene.path}`
            : `title:${scene.title ?? ''}::${moment}`;

        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        entries.push({ scene, date: whenDate, moment, sourceIndex: index });
    });

    return entries;
}


/**
 * Render the chronological timeline arc with proportional tick marks
 * This creates a 3px arc around the outer perimeter with tick marks positioned
 * based on actual time proportions, not scene positions.
 * 
 * @param scenes - Array of scenes sorted in manuscript order
 * @param outerRadius - Outer radius of the scene ring
 * @param scenePositions - Optional map of scene angular positions (manuscript order, keyed by scene path/title)
 */
export function renderChronologueTimelineArc(
    scenes: TimelineItem[],
    outerRadius: number,
    scenePositions?: Map<string, { startAngle: number; endAngle: number }>,
    _durationCapMs?: number | null, // DEPRECATED: cap slider removed, kept for API compatibility
    arcRadius: number = 758,  // Absolute radius for duration arcs
    precomputedEntries?: ChronologueSceneEntry[]
): string {
    const sceneEntries = precomputedEntries ?? collectChronologueSceneEntries(scenes);
    const moments = sceneEntries.map(entryMoment);

    if (moments.length === 0) {
        return ''; // No valid dates to render
    }
    
    // Calculate time span
    const timeSpanTotalMs = Math.max(...moments) - Math.min(...moments);
    
    let svg = '';
    
    // Render the chronologue timeline elements
    // Use the passed arcRadius directly (no longer calculating as offset)
    svg += `<g class="rt-chronologue-timeline-arc">`;
    
    // Level 4 - Scene Duration Arcs (manuscript-order positions) - RENDER FIRST (behind ticks)
    if (scenePositions) {
        const durationSegments = renderDurationTickArcs({
            sceneEntries,
            arcRadius,
            timeSpanTotalMs,
            scenePositions
        });
        if (durationSegments) {
            svg += durationSegments;
        }
    }
    
    // Render time labels
    svg += `</g>`;
    
    return svg;
}

interface DurationTickArcParams {
    sceneEntries: ChronologueSceneEntry[];
    arcRadius: number;
    timeSpanTotalMs: number;
    scenePositions: Map<string, { startAngle: number; endAngle: number }>;
}

function renderDurationTickArcs(params: DurationTickArcParams): string | null {
    const { sceneEntries, arcRadius, timeSpanTotalMs, scenePositions } = params;
    if (sceneEntries.length === 0 || timeSpanTotalMs <= 0) {
        return null;
    }
    
    const sortedEntries = sceneEntries
        .slice()
        .sort((a, b) => entryMoment(a) - entryMoment(b));

    // Parse all durations and categorize them
    interface DurationInfo {
        durationMs: number | null; // null = unparseable, 0 = no duration, >0 = valid
        rawDuration: string | undefined;
    }

    const parsedDurations: DurationInfo[] = sortedEntries.map(entry => {
        const raw = entry.scene.Duration;
        if (!raw) {
            return { durationMs: 0, rawDuration: raw }; // No field
        }
        const value = parseDuration(raw);
        if (value === null) {
            return { durationMs: null, rawDuration: raw }; // Unparseable (e.g., "ongoing")
        }
        return { durationMs: value, rawDuration: raw };
    });

    // Collect valid (parseable, positive) durations
    const validDurationValues: number[] = [];
    parsedDurations.forEach(info => {
        if (info.durationMs && info.durationMs > 0) {
            validDurationValues.push(info.durationMs);
        }
    });

    if (validDurationValues.length === 0 && !parsedDurations.some(d => d.durationMs === null || d.durationMs === 0)) {
        return null;
    }

    // Scale arcs proportionally: longest duration fills 100% of available arc space
    const observedMaxDurationMs = validDurationValues.length > 0
        ? Math.max(...validDurationValues)
        : 0;
    const scaleMs = observedMaxDurationMs > 0 ? observedMaxDurationMs : 1;

    // Detect overlaps (when scene.when + duration > nextScene.when)
    const overlapIndices = detectSceneOverlaps(sortedEntries.map(entry => ({
        when: entry.date,
        moment: entryMoment(entry),
        Duration: entry.scene.Duration
    })));

    const durationPaths: string[] = [];

    const STUB_FILL_RATIO = 0.20; // Red stub fills 20% of scene arc

    sortedEntries.forEach((entry, idx) => {
        const durationInfo = parsedDurations[idx];
        const durationMs = durationInfo.durationMs;
        
        // Where this scene sits on the outer ring — same canonical key the
        // renderer stored it under.
        const outerRingPosition = scenePositions.get(sceneKey(entry.scene));
        if (!outerRingPosition) {
            return;
        }

        // Add 2px margins on both sides of the duration arc, or less on a thin
        // scene, so its arc never disappears.
        const marginAngle = Math.min(2 / arcRadius, (outerRingPosition.endAngle - outerRingPosition.startAngle) * 0.15);
        const startAngle = outerRingPosition.startAngle + marginAngle;
        const endAngle = outerRingPosition.endAngle - marginAngle;
        const availableAngle = endAngle - startAngle;
        
        if (availableAngle <= 0) return;

        let spanAngle: number;
        let isUnparseable = false;
        let isOngoing = false;
        let isOverlap = overlapIndices.has(idx);

        // Determine arc span based on duration type
        if (durationMs === null || durationMs === 0) {
            // Check if it's specifically "ongoing" (case-insensitive)
            if (durationInfo.rawDuration && durationInfo.rawDuration.toLowerCase().trim() === 'ongoing') {
                // "ongoing" fills the entire scene arc with standard color
                spanAngle = availableAngle;
                isOngoing = true;
                isOverlap = true;
            } else {
                // No duration field OR unparseable durations (e.g., "TBD", "unknown") - show red stub
                spanAngle = availableAngle * STUB_FILL_RATIO;
                isUnparseable = true;
            }
        } else {
            // Valid duration - proportional to selected cap (longest scene fills 100% if no cap)
            const ratio = scaleMs > 0 ? Math.min(durationMs / scaleMs, 1) : 1;
            spanAngle = availableAngle * ratio;
        }

        if (spanAngle <= 0) return;

        const arcStart = startAngle;
        const arcEnd = arcStart + spanAngle;
        const largeArcFlag = spanAngle > Math.PI ? 1 : 0;

        // Determine arc class and styling
        let arcClass = 'rt-duration-arc';
        if (isUnparseable) {
            arcClass += ' rt-duration-arc-unparseable'; // Red stub for unparseable
        }
        if (isOverlap) {
            arcClass += ' rt-duration-arc-overlap'; // Yellow dotted for overlaps and ongoing
        }
        if (isOngoing) {
            arcClass += ' rt-duration-arc-ongoing'; // Additional tag for ongoing durations
        }

        const x1 = formatNumber(arcRadius * Math.cos(arcStart));
        const y1 = formatNumber(arcRadius * Math.sin(arcStart));
        const x2 = formatNumber(arcRadius * Math.cos(arcEnd));
        const y2 = formatNumber(arcRadius * Math.sin(arcEnd));

        durationPaths.push(
            `<path d="M ${x1} ${y1} A ${formatNumber(arcRadius)} ${formatNumber(arcRadius)} 0 ${largeArcFlag} 1 ${x2} ${y2}" class="${arcClass}" />`
        );
    });
    
    if (durationPaths.length === 0) {
        return null;
    }
    
    return `<g class="rt-chronologue-duration-ticks">
        ${durationPaths.join('')}
    </g>`;
}

/**
 * Render elapsed time arc between two selected scenes (fallback when geometry not available)
 * Note: This is rarely used - the main path in ChronologueShiftController handles most cases
 */

function renderDiscontinuityMarker(angle: number, radius: number, fontSize: number, compressed = false): string {
    const x = formatNumber(radius * Math.cos(angle));
    const y = formatNumber(radius * Math.sin(angle));
    const strokeWidth = Math.max(2, Math.min(6, fontSize * 0.3));
    const markerClass = compressed ? 'rt-discontinuity-marker rt-compressed-gap-marker' : 'rt-discontinuity-marker';
    // Both variants stay upright, matching the existing Shift view.
    return `<text x="${x}" y="${y}" class="${markerClass}" text-anchor="middle" dominant-baseline="middle" font-size="${formatNumber(fontSize)}" stroke-width="${formatNumber(strokeWidth)}">∞</text>`;
}

/**
 * Arc 1: Chronological Timeline Backbone
 * Renders discontinuity symbols "∞" at large time gaps between consecutive scenes
 * 
 * @param scenes - Scenes with When dates (sorted chronologically)
 * @param outerRingInnerRadius - Inner radius of the outer scene ring
 * @param outerRingOuterRadius - Outer radius of the outer scene ring
 * @param discontinuityThreshold - Gap multiplier for discontinuity detection (default 3x median)
 * @param scenePositions - Map of scene angular positions (manuscript order, keyed by scene path/title)
 * @param precomputedEntries - Optional pre-computed chronologue scene entries
 * @param customThresholdMs - Optional: Absolute threshold in milliseconds. If provided, gaps larger than this are considered discontinuities.
 * @returns SVG string
 */
export function renderChronologicalBackboneArc(
    scenes: TimelineItem[],
    outerRingInnerRadius: number,
    outerRingOuterRadius: number,
    discontinuityThreshold: number = 3,
    scenePositions?: Map<string, { startAngle: number; endAngle: number }>,
    precomputedEntries?: ChronologueSceneEntry[],
    customThresholdMs?: number,
    compressedGaps: Array<{ startMs: number; endMs: number; angle: number; scenePath?: string }> = []
): string {
    const sceneEntries = precomputedEntries ?? collectChronologueSceneEntries(scenes);
    if ((sceneEntries.length === 0 || !scenePositions) && !compressedGaps.length) return '';

    // USE THE SAME HELPER AS SETTINGS - SINGLE SOURCE OF TRUTH
    const preparedScenes = prepareScenesForDiscontinuityDetection(scenes);
    
    if (preparedScenes.length < 3 && !compressedGaps.length) return '';
    
    // Calculate what the auto threshold would be
    const autoThreshold = calculateAutoDiscontinuityThreshold(scenes);
    
    // Use custom threshold if provided, otherwise use the calculated auto threshold
    const effectiveThreshold = customThresholdMs ?? autoThreshold;
    
    if ((!effectiveThreshold || effectiveThreshold <= 0) && !compressedGaps.length) {
        return '';
    }
    
    // Detect discontinuities using the effective threshold
    const discontinuityIndices = effectiveThreshold ? detectDiscontinuities(preparedScenes, effectiveThreshold) : [];
    
    if (discontinuityIndices.length === 0 && !compressedGaps.length) {
        return '';
    }
    
    // Build a map from timestamp to sceneEntry for positioning
    const timestampToEntry = new Map<number, ChronologueSceneEntry>();
    sceneEntries.forEach(entry => {
        if (entry.scene.itemType === 'Scene') {
            timestampToEntry.set(entryMoment(entry), entry);
        }
    });
    
    // Place discontinuity markers at the exact middle of the outer scene ring (radially)
    const markerRadius = (outerRingInnerRadius + outerRingOuterRadius) / 2;
    
    let svg = `<g class="rt-chronologue-backbone-discontinuities">`;
    
    // Add discontinuity "∞" symbols at detected gaps
    discontinuityIndices.forEach(sceneIndex => {
        if (sceneIndex >= preparedScenes.length) return;
        
        const currScene = preparedScenes[sceneIndex];
        const previousScene = preparedScenes[sceneIndex - 1];
        if (previousScene && compressedGaps.some(gap => previousScene.moment <= gap.startMs && currScene.moment >= gap.endMs)) return;
        const nextScene = sceneIndex < preparedScenes.length - 1 ? preparedScenes[sceneIndex + 1] : null;
        
        // Check if adjacent scenes have very close timestamps
        const TIME_TOLERANCE_MS = 60000; // 1 minute
        const hasAdjacentSameTime = nextScene && 
            Math.abs(currScene.moment - nextScene.moment) < TIME_TOLERANCE_MS;
        
        if (hasAdjacentSameTime) {
            return;
        }
        
        // Find the scene entry for positioning
        const sceneEntry = timestampToEntry.get(currScene.moment);
        if (!sceneEntry) return;
        
        // Where this scene sits on the outer ring — same canonical key the
        // renderer stored it under.
        const outerRingPosition = scenePositions?.get(sceneKey(sceneEntry.scene));

        if (!outerRingPosition) return;
        
        // Position the "∞" at the MIDDLE of the scene arc (both angularly and radially)
        const midAngle = (outerRingPosition.startAngle + outerRingPosition.endAngle) / 2;
        
        // Calculate dynamic font size based on angular width of the scene slice
        const angularWidth = outerRingPosition.endAngle - outerRingPosition.startAngle;
        const arcLengthAtMarker = markerRadius * angularWidth; // Arc length in pixels
        
        // Scale font-size to fit within the slice: aim for 60% of arc length to prevent overflow
        // Clamp between 8px (minimum readable) and 20px (maximum for large slices)
        const dynamicFontSize = Math.max(8, Math.min(20, arcLengthAtMarker * 0.6));
        
        svg += renderDiscontinuityMarker(midAngle, markerRadius, dynamicFontSize);
    });
    
    compressedGaps.forEach(gap => {
        const scenePosition = gap.scenePath ? scenePositions?.get(gap.scenePath) : undefined;
        const angle = scenePosition ? (scenePosition.startAngle + scenePosition.endAngle) / 2 : gap.angle;
        svg += renderDiscontinuityMarker(angle, markerRadius, 20, true);
    });

    svg += `</g>`;
    
    return svg;
}


function entryMoment(entry: ChronologueSceneEntry): number {
    return entry.moment ?? sceneMoment({ moment: entry.scene.moment, when: entry.date }) ?? entry.date.getTime();
}
