/**
 * Radial Timeline Plugin for Obsidian — Change Detection
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { TimelineItem, RadialTimelineSettings, LegacyPersistedSettings, LegacyBeatDescription } from '../types';
import type { GossamerRun } from '../utils/gossamer';
import { getVersionCheckService } from '../services/VersionCheckService';
import { DEFAULT_BOOK_TITLE, getActiveBook, getActiveBookTitle, narrationModesSignature } from '../utils/books';
import { timelineSetup } from '../utils/bookSetup';
import { getActiveRecentStructuralMoves } from '../utils/recentStructuralMoves';
import { readSharedChapterTitle } from '../utils/timelineChapters';
import { readPartMarker } from '../utils/timelineParts';
import { searchHitPaths, searchOptionsSignature, type TimelineSearchState } from '../services/searchState';
import { timelineOwnSubplotColors } from './utils/subplotColors';
import { buildTimelineSegments } from './utils/TimelineSegments';
import { zoneName } from '../utils/timeZones';
import { getSynopsisHoverWordLimit } from '../utils/synopsisLimits';

/**
 * Types of changes that can trigger renders
 */
export enum ChangeType {
    NONE = 'none',
    SCENE_DATA = 'scene_data',        // Scenes added/removed/modified
    OPEN_FILES = 'open_files',        // Files opened/closed
    SEARCH = 'search',                // Search term changed
    MODE = 'mode',                    // View mode changed
    SETTINGS = 'settings',            // Settings changed
    TARGET_DATES = 'target_dates',    // Progress target ticks changed
    TIME = 'time',                    // Time-based (year progress, month)
    GOSSAMER = 'gossamer',            // Gossamer data updated
    DOMINANT_SUBPLOT = 'dominant_subplot',  // Dominant subplot changed (full render)
    SCENE_VISUAL = 'scene_visual',    // Scene fill/status/due/stage changed without layout changes
    SYNOPSIS = 'synopsis',            // Synopsis text changed
    UPDATE_STATUS = 'update_status',  // Plugin update available
    RECENT_MOVES = 'recent_moves',    // Recent structural moves list updated
}

/**
 * Snapshot of timeline state for change detection
 */
export interface TimelineSnapshot {
    // Scene data
    sceneCount: number;
    sceneHash: string;
    sceneVisualHash: string;
    pulseContextHash: string;
    
    // UI state
    openFilePaths: Set<string>;
    searchActive: boolean;
    /**
     * The committed term. Tracked separately from the result set because two
     * different terms can match the same scenes — without this the SVG is not
     * rebuilt and the previous term stays highlighted in the hover metadata.
     */
    searchTerm: string;
    searchOptionsHash: string;
    searchResults: Set<string>;
    currentMode: string;
    
    // Time-based
    currentMonth: number;
    currentDate: string; // YYYY-MM-DD
    
    // Settings that affect rendering
    sortByWhen: boolean;
    subplotAlignment: string;
    pulseHeatmap: boolean;
    aiEnabled: boolean;
    stageTargetDatesHash: string;
    chronologueDurationCap: string | undefined;
    chronologueClock: string;
    chronologueCalendarDefault: string;
    chronologueLastCalendarView: string;
    detailsSettingsHash: string;
    discontinuityThreshold: string | undefined;
    showBackdropRing: boolean;
    showCharacterLanes: boolean;
    microBackdropHash: string;
    publishStageColorsHash: string;
    subplotColorsHash: string;
    workingPatternId: string;
    customWorkingPatternsHash: string;
    dominantSubplotsHash: string;
    narrationModesHash: string;
    /** Dismissed alerts: the settings-alert badge on the timeline follows them. */
    dismissedAlertsHash: string;
    /** The wheel's segment labels: act labels, or in a saga every book's title, active or not. */
    segmentLabelsHash: string;
    activeBookId: string;
    activeBookTitle: string;
    timelineScope: string;
    readabilityScale: string;
    showChapterMarkers: boolean;
    activeNovelPandocLayoutId: string;
    
    // Gossamer
    gossamerRunExists: boolean;
    gossamerRunHash: string;
    
    // Plugin Update Status
    updateAvailable: boolean;

    // Narrative runtime view on/off (changes ring radius and draws the runtime overlay)
    runtimeModeActive: boolean;

    // Recent structural moves (Recent Moves overlay panel)
    recentMovesHash: string;
    
    timestamp: number;
}

/**
 * Result of change detection
 */
export interface ChangeDetectionResult {
    hasChanges: boolean;
    changeTypes: Set<ChangeType>;
    canUseSelectiveUpdate: boolean;
    updateStrategy: 'full' | 'selective' | 'none';
}

/**
 * Create a snapshot of current timeline state
 */
export function createSnapshot(
    scenes: TimelineItem[],
    openFilePaths: Set<string>,
    searchState: TimelineSearchState,
    currentMode: string,
    settings: RadialTimelineSettings,
    gossamerRun: GossamerRun | null | undefined,
    runtimeModeActive = false
): TimelineSnapshot {
    // A failed run can write only a warning, and a retry can replace just
    // the neighbors. These changes affect the details, not the SVG.
    const pulseContext = [String(settings.showFullTripletAnalysis !== false)];
    // Create a structural hash for fields that affect scene presence, ordering, geometry, labels, or layout.
    const sceneHash = scenes
        .map(s => {
            const warning = s.rawFrontmatter?.['Pulse Review Warning'];
            if (s.previousSceneAnalysis || s.nextSceneAnalysis || warning) {
                pulseContext.push(JSON.stringify([s.path, s.previousSceneAnalysis, s.nextSceneAnalysis, warning]));
            }
            const parts = [
                s.path || s.title || '',
                s.bookId || '',
                typeof s.bookIndex === 'number' ? String(s.bookIndex) : '',
                s.actNumber || '',
                s.subplot || '',
                s.number || '',
                s.when instanceof Date ? s.when.getTime() : (s.when || ''),
                // The real moment orders the Chronologue; the scene's own clock is its Local clock label.
                typeof s.moment === 'number' ? String(s.moment) : '',
                // Whether the book has a home decides which clock the labels show ("local only" without one).
                s.clock ? [
                    s.clock.away ? 'away' : 'home', s.clock.home.kind,
                    zoneName(s.clock.zone), zoneName(s.clock.home), s.clock.placeName, s.clock.local.getTime()
                ].join(':') : '',
                // A scene on another world reads on the home clock, so its world zone is its only trace here.
                s.clock?.world ? `${s.clock.world.worldId}:${s.clock.world.zone}:${s.clock.world.offsetMinutes}` : '',
                s.timeZoneProblem ? `${s.timeZoneProblem.problem}:${s.timeZoneProblem.text}` : '',
                s.Duration || '',
                // Runtime drives the Narrative runtime view
                s.Runtime || '',
                s.synopsis || '',
                // Pending Edits affects number square color (gray)
                s.pendingEdits || '',
                s.Purpose || '',
                // Beat hover lead line; join() writes an absent one as empty
                s['In This Book'],
                s.Context || '',
                (s as LegacyBeatDescription).Description || '', // legacy fallback
                readSharedChapterTitle(s.rawFrontmatter) || s.Chapter || '',
                // Part marker drives the P / P-C placards. Without it in the
                // signature a `Part:` edit hashes identically and the renderer
                // skips the redraw, so the badge never appears until some
                // unrelated change forces one.
                partMarkerSignature(s.rawFrontmatter),
                // Time Reference edits alter the Chronologue overlay and its interactive keys.
                JSON.stringify(s.rawFrontmatter?.['Time References'] ?? null),
                stringifyPovForHash(s.pov),
                // Range field (rendered in Gossamer mode)
                s.Range || '',
                (s.Character || []).join(','),
                JSON.stringify(s.rawFrontmatter?.Character ?? null),
                s.place || '',
                // AI Pulse Analysis grade affects number square color
                s.currentSceneAnalysis || ''
            ];
            
            // Include all Gossamer fields (Gossamer1 through Gossamer30)
            for (let i = 1; i <= 30; i++) {
                const gossamerKey = `Gossamer${i}` as Extract<keyof TimelineItem, `Gossamer${number}`>;
                parts.push(s[gossamerKey] || '');

                // Include Gossamer justifications (rendered in Gossamer mode).
                // Justifications are dynamic frontmatter keys, not typed on TimelineItem.
                const justification = s.rawFrontmatter?.[`Gossamer${i} Justification`];
                parts.push(typeof justification === 'string' ? justification : '');
            }
            
            return parts.join(':');
        })
        .join('|');

    // Visual-only fields can be updated in-place when geometry and labels are stable.
    const sceneVisualHash = scenes
        .map(s => [
            s.path || s.title || '',
            Array.isArray(s.status) ? s.status.join(',') : (s.status || ''),
            s.due || '',
            Array.isArray(s['Publish Stage']) ? s['Publish Stage'].join(',') : (s['Publish Stage'] || '')
        ].join(':'))
        .join('|');
    
    // Hash color settings to detect changes
    const publishStageColorsHash = settings.publishStageColors 
        ? JSON.stringify(settings.publishStageColors)
        : '';
    // The palette and the subplots on this timeline that wear their own color.
    const subplotColorsHash = JSON.stringify([timelineSetup(settings).subplotColors, [...timelineOwnSubplotColors(settings)]]);
    const customWorkingPatternsHash = settings.customWorkingPatterns
        ? JSON.stringify(settings.customWorkingPatterns)
        : '';
    const dominantSubplotsHash = settings.dominantSubplots
        ? JSON.stringify(settings.dominantSubplots)
        : '';
    const microBackdropHash = settings.chronologueBackdropMicroRings
        ? JSON.stringify(settings.chronologueBackdropMicroRings)
        : '';
    // Target dates are per book — hash the ACTIVE book's dates so switching
    // books (or editing its targets) swaps the ticks in place.
    const activeStageTargets = getActiveBook(settings)?.stageTargetDates;
    const stageTargetDatesHash = activeStageTargets
        ? (['Zero', 'Author', 'House', 'Press'] as const)
            .map(stage => `${stage}:${activeStageTargets[stage] ?? ''}`) // SAFE: render-fingerprint key — an unset stage target contributes an empty slot that still changes the key once it is set
            .join('|')
        : '';
    
    const now = new Date();
    
    const gossamerRunHash = (() => {
        if (!gossamerRun) return '';
        try {
            // Empty and absent display fields produce the same render fingerprint.
            const text = (value: unknown) => value ?? ''; // SAFE: Only used for comparison, never persisted.
            const beats = Array.isArray(gossamerRun.beats)
                ? gossamerRun.beats.map((beat) => ({
                    beat: text(beat?.beat),
                    score: typeof beat?.score === 'number' ? beat.score : '',
                    status: text(beat?.status),
                    range: beat?.range ? [beat.range.min, beat.range.max].join('-') : '',
                    out: beat?.isOutOfRange ? '1' : '0'
                }))
                : [];
            return JSON.stringify({
                beats,
                label: text(gossamerRun.meta?.label),
                model: text(gossamerRun.meta?.model),
                summary: text(gossamerRun.overall?.summary)
            });
        } catch {
            return String(Date.now());
        }
    })();

    const recentMovesHash = (() => {
        try {
            // The overlay's own switch counts too: turning it off must redraw the timeline without it.
            if (settings.showRecentMovesOverlay === false) return 'off';
            const entries = getActiveRecentStructuralMoves(settings).slice(0, 10);
            return JSON.stringify(entries);
        } catch {
            return '';
        }
    })();

    return {
        sceneCount: scenes.length,
        sceneHash,
        sceneVisualHash,
        pulseContextHash: pulseContext.join('|'),
        openFilePaths: new Set(openFilePaths),
        searchActive: searchState.active,
        searchTerm: searchState.term,
        searchOptionsHash: searchOptionsSignature(searchState.options),
        searchResults: searchHitPaths(searchState),
        currentMode,
        currentMonth: now.getMonth(),
        currentDate: now.toISOString().split('T')[0],
        sortByWhen: settings.sortByWhenDate === true,
        subplotAlignment: settings.subplotAlignment ?? 'fill', // SAFE: Legacy rings fill their segment.
        pulseHeatmap: settings.pulseHeatmap === true,
        aiEnabled: settings.enableAiSceneAnalysis,
        stageTargetDatesHash,
        chronologueDurationCap: settings.chronologueDurationCapSelection,
        chronologueClock: settings.chronologueClock ?? 'home', // SAFE: Books predating the clock selector use setting time.
        chronologueCalendarDefault: settings.chronologueCalendarDefault ?? 'earth', // SAFE: Without a chosen calendar Chronologue starts on Earth.
        chronologueLastCalendarView: settings.chronologueLastCalendarView ?? 'earth', // SAFE: No previous view means the original Earth calendar.
        detailsSettingsHash: JSON.stringify([
            settings.hoverMetadataFields ?? null,
            settings.backdropHoverMetadataFields ?? null,
            settings.beatYamlTemplates ?? null,
            settings.activePlanetaryProfileId ?? null,
            settings.planetaryProfiles ?? null,
            getSynopsisHoverWordLimit(settings)
        ]),
        discontinuityThreshold: settings.discontinuityThreshold,
        showBackdropRing: settings.showBackdropRing !== false,
        showCharacterLanes: settings.showCharacterLanes === true,
        microBackdropHash,
        publishStageColorsHash,
        subplotColorsHash,
        workingPatternId: settings.workingPatternId ?? '', // SAFE: No selected pattern contributes an empty ID to the snapshot.
        customWorkingPatternsHash,
        dominantSubplotsHash,
        // Each book's narration default: a saga marks every book's scenes by its own.
        narrationModesHash: narrationModesSignature(settings),
        segmentLabelsHash: buildTimelineSegments(settings).map(segment => `${segment.id}:${segment.label}`).join('|'),
        dismissedAlertsHash: (settings.dismissedAlerts ?? []).join('|'), // SAFE: a vault that never dismissed an alert has an empty list
        activeBookId: settings.activeBookId ?? '', // SAFE: A vault can have no active book yet.
        activeBookTitle: getActiveBookTitle(settings, DEFAULT_BOOK_TITLE),
        timelineScope: settings.timelineScope ?? 'book', // SAFE: Older settings show the current book only.
        readabilityScale: settings.readabilityScale ?? 'normal', // SAFE: An unset scale renders at normal size.
        showChapterMarkers: settings.showChapterMarkers === true,
        activeNovelPandocLayoutId: getActiveNovelPandocLayoutId(settings),
        gossamerRunExists: !!gossamerRun,
        gossamerRunHash,
        updateAvailable: getVersionCheckService()?.isUpdateAvailable() === true,
        runtimeModeActive,
        recentMovesHash,
        timestamp: Date.now()
    };
}

/**
 * Compare two snapshots and detect what changed
 */
export function detectChanges(
    prev: TimelineSnapshot | null,
    current: TimelineSnapshot
): ChangeDetectionResult {
    const changeTypes = new Set<ChangeType>();
    
    if (!prev) {
        // First render - always full render
        return {
            hasChanges: true,
            changeTypes: new Set([ChangeType.SCENE_DATA]),
            canUseSelectiveUpdate: false,
            updateStrategy: 'full'
        };
    }
    
    // Detect scene data changes
    if (prev.sceneHash !== current.sceneHash || prev.sceneCount !== current.sceneCount) {
        changeTypes.add(ChangeType.SCENE_DATA);
    }

    if (!changeTypes.has(ChangeType.SCENE_DATA) && prev.sceneVisualHash !== current.sceneVisualHash) {
        changeTypes.add(ChangeType.SCENE_VISUAL);
    }
    
    if (prev.pulseContextHash !== current.pulseContextHash || prev.detailsSettingsHash !== current.detailsSettingsHash) {
        changeTypes.add(ChangeType.SYNOPSIS);
    }

    // Detect open file changes
    if (!setsEqual(prev.openFilePaths, current.openFilePaths)) {
        changeTypes.add(ChangeType.OPEN_FILES);
    }
    
    // Detect search changes. The term and the scope options are part of the
    // signature, not just the matched paths: two terms can produce an identical
    // result set while highlighting different words inside it.
    if (prev.searchActive !== current.searchActive ||
        prev.searchTerm !== current.searchTerm ||
        prev.searchOptionsHash !== current.searchOptionsHash ||
        !setsEqual(prev.searchResults, current.searchResults)) {
        changeTypes.add(ChangeType.SEARCH);
    }
    
    // Detect mode changes
    if (prev.currentMode !== current.currentMode) {
        changeTypes.add(ChangeType.MODE);
    }
    
    // Target-date ticks can be swapped in place without rebuilding the full SVG.
    if (
        prev.stageTargetDatesHash !== current.stageTargetDatesHash) {
        changeTypes.add(ChangeType.TARGET_DATES);
    }

    // Detect settings changes (excluding dominant subplots and target ticks - handled separately)
    if (prev.sortByWhen !== current.sortByWhen || 
        prev.subplotAlignment !== current.subplotAlignment ||
        prev.pulseHeatmap !== current.pulseHeatmap ||
        prev.aiEnabled !== current.aiEnabled ||
        prev.chronologueDurationCap !== current.chronologueDurationCap ||
        prev.chronologueClock !== current.chronologueClock ||
        prev.chronologueCalendarDefault !== current.chronologueCalendarDefault ||
        prev.chronologueLastCalendarView !== current.chronologueLastCalendarView ||
        prev.discontinuityThreshold !== current.discontinuityThreshold ||
        prev.showBackdropRing !== current.showBackdropRing ||
        prev.showCharacterLanes !== current.showCharacterLanes ||
        prev.microBackdropHash !== current.microBackdropHash ||
        prev.publishStageColorsHash !== current.publishStageColorsHash ||
        prev.subplotColorsHash !== current.subplotColorsHash ||
        prev.workingPatternId !== current.workingPatternId ||
        prev.customWorkingPatternsHash !== current.customWorkingPatternsHash ||
        prev.narrationModesHash !== current.narrationModesHash ||
        prev.dismissedAlertsHash !== current.dismissedAlertsHash ||
        prev.segmentLabelsHash !== current.segmentLabelsHash ||
        prev.activeBookId !== current.activeBookId ||
        prev.activeBookTitle !== current.activeBookTitle ||
        prev.timelineScope !== current.timelineScope ||
        prev.readabilityScale !== current.readabilityScale ||
        prev.showChapterMarkers !== current.showChapterMarkers ||
        prev.activeNovelPandocLayoutId !== current.activeNovelPandocLayoutId) {
        changeTypes.add(ChangeType.SETTINGS);
    }
    
    // A dominant subplot change moves scenes between rings, so it always takes a full render.
    if (prev.dominantSubplotsHash !== current.dominantSubplotsHash) {
        changeTypes.add(ChangeType.DOMINANT_SUBPLOT);
    }
    
    // Detect time changes
    if (prev.currentMonth !== current.currentMonth || prev.currentDate !== current.currentDate) {
        changeTypes.add(ChangeType.TIME);
    }
    
    // Detect gossamer changes
    if (prev.gossamerRunExists !== current.gossamerRunExists ||
        prev.gossamerRunHash !== current.gossamerRunHash) {
        changeTypes.add(ChangeType.GOSSAMER);
    }
    
    // Detect update status changes
    if (prev.updateAvailable !== current.updateAvailable) {
        changeTypes.add(ChangeType.UPDATE_STATUS);
    }
    
    // Detect the Narrative runtime view turning on or off
    if (prev.runtimeModeActive !== current.runtimeModeActive) {
        changeTypes.add(ChangeType.SETTINGS);
    }

    // Detect recent-moves overlay changes (Recent Moves panel)
    if (prev.recentMovesHash !== current.recentMovesHash) {
        changeTypes.add(ChangeType.RECENT_MOVES);
    }
    
    // Determine update strategy
    const hasChanges = changeTypes.size > 0;
    
    // Selective updates are possible for certain change types only
    const selectiveChangeTypes = [
        ChangeType.OPEN_FILES, 
        ChangeType.SEARCH, 
        ChangeType.TIME,
        ChangeType.TARGET_DATES,
        ChangeType.SCENE_VISUAL,
        ChangeType.SYNOPSIS          // DOM update for synopsis text
    ];
    const canUseSelectiveUpdate = hasChanges && 
        Array.from(changeTypes).every(type => selectiveChangeTypes.includes(type));
    
    let updateStrategy: 'full' | 'selective' | 'none' = 'none';
    if (hasChanges) {
        updateStrategy = canUseSelectiveUpdate ? 'selective' : 'full';
    }
    
    return {
        hasChanges,
        changeTypes,
        canUseSelectiveUpdate,
        updateStrategy
    };
}

/**
 * Helper: Compare two sets for equality
 */
function setsEqual<T>(a: Set<T>, b: Set<T>): boolean {
    if (a.size !== b.size) return false;
    for (const item of a) {
        if (!b.has(item)) return false;
    }
    return true;
}

/**
 * Signature fragment for a scene's Part marker.
 *
 * Distinguishes absent, untitled, and each distinct title, so switching a
 * marker between "numeral only" and a name is a change the renderer sees.
 */
function partMarkerSignature(frontmatter: Record<string, unknown> | undefined): string {
    const marker = readPartMarker(frontmatter);
    if (!marker) return '';
    return marker.titled ? `part:${marker.title ?? ''}` : 'part:untitled'; // SAFE: The prefix still distinguishes an empty title from an untitled part.
}

function stringifyPovForHash(pov: TimelineItem['pov']): string {
    return typeof pov === 'string' ? pov : '';
}

function getActiveNovelPandocLayoutId(settings: RadialTimelineSettings): string {
    const activeBook = getActiveBook(settings);
    const bookLayoutId = activeBook?.lastUsedPandocLayoutByPreset?.novel;
    if (typeof bookLayoutId === 'string' && bookLayoutId.trim()) {
        return bookLayoutId.trim();
    }
    const globalLayoutId = (settings as LegacyPersistedSettings).lastUsedPandocLayoutByPreset?.novel;
    return typeof globalLayoutId === 'string' ? globalLayoutId.trim() : '';
}

