/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */
import type { TimelineItem } from '../types';
import type { BookProfile, ChronologueBackdropMicroRing, ReadabilityScale } from '../types/settings';
import type { GossamerHistoricalRunOverlay, GossamerMinMaxBand, GossamerRun } from './gossamer';
import { parseWhenField } from './date';
import { sceneMoment } from './timeZones';
import { comparePrefixTokens, extractPrefixToken } from './prefixOrder';
import { isSearchHit, type TimelineSearchState } from '../services/searchState';

const STATUSES_REQUIRING_WHEN = new Set(['working', 'complete']);

/**
 * Normalize a value to a boolean
 * Handles various input types (boolean, string, number)
 */
export function normalizeBooleanValue(value: unknown): boolean {
    if (typeof value === 'boolean') {
        return value;
    }
    if (typeof value === 'string') {
        const lower = value.toLowerCase().trim();
        // Handle empty string or just whitespace as false
        if (lower === '' || lower === ' ') {
            return false;
        }
        return lower === 'yes' || lower === 'true' || lower === '1';
    }
    if (typeof value === 'number') {
        return value === 1;
    }
    // Handle null, undefined, or any other falsy value as false
    return false;
}

/**
 * Check if a Class field represents a story beat
 * Accepts both "Plot" (legacy) and "Beat" (recommended), case-insensitive
 */
export function isStoryBeat(classValue: unknown): boolean {
    if (typeof classValue !== 'string') return false;
    const normalized = classValue.toLowerCase().trim();
    return normalized === 'plot' || normalized === 'beat';
}

/**
 * Check if a scene is a beat note (supports both new 'Beat' and legacy 'Plot' itemType)
 */
export function isBeatNote(scene: TimelineItem | { itemType?: string }): boolean {
    return scene.itemType === 'Beat' || scene.itemType === 'Plot';
}

/**
 * Check if item IS an actual scene (not a Beat, Plot, or Backdrop)
 * Scenes are identified by itemType === 'Scene' or missing itemType (legacy)
 * Use this for filtering when you only want to process writable scene content.
 */
export function isSceneItem(item: TimelineItem | { itemType?: string }): boolean {
    return item.itemType === 'Scene' || !item.itemType;
}

/**
 * Whether a book has any scene notes yet. Without one the timeline is in its
 * zero state (placeholder rings, the invitation in the centre, no grid), and
 * a new vault may show the welcome screen. A blank book can start in the
 * Outline without manufacturing scene notes.
 */
export function hasSceneNotes(items: readonly TimelineItem[]): boolean {
    return items.some(item => item.itemType === 'Scene');
}

/**
 * Check if item is a front-matter or back-matter note (Class: Frontmatter / Backmatter).
 * These are included in manuscript export but excluded from timeline stats.
 */
export function isMatterNote(item: TimelineItem | { itemType?: string }): boolean {
    return item.itemType === 'Frontmatter' || item.itemType === 'Backmatter';
}

/**
 * Check if item is a BookMeta note (Class: BookMeta).
 * BookMeta notes are NOT included in the timeline or manuscript — they are
 * metadata-only containers parsed during getSceneData() and used during export.
 */
export function isBookMetaNote(item: TimelineItem | { itemType?: string }): boolean {
    return item.itemType === 'BookMeta';
}

/**
 * Check if item is NOT an actual scene (is Beat, Plot, Backdrop, Frontmatter, or Backmatter)
 * Only scenes should be counted in grid statistics, runtime, etc.
 * Use this for filtering when you only want to process writable scene content.
 */
export function isNonSceneItem(item: TimelineItem | { itemType?: string }): boolean {
    return isBeatNote(item) || item.itemType === 'Backdrop' || isMatterNote(item);
}

/**
 * Does this item appear anywhere on the timeline?
 *
 * Scenes, beats/plots, and backdrops all render — backdrops in their own ring
 * (`BackdropRing.ts`), not the act/subplot rings. Matter notes do not: they are
 * parsed for manuscript export and skipped by `Precompute` (`renderer/utils/
 * Precompute.ts`), so nothing on screen can represent them. BookMeta notes never
 * reach the scenes array at all.
 *
 * Search consults this so a match always has somewhere to show itself. Matching
 * an unrendered item produces a hit that lights up nothing — indistinguishable
 * from a broken search, and it inflates the match count and the change-detection
 * signature with paths that are never in the DOM.
 */
export function isRenderedOnTimeline(item: TimelineItem | { itemType?: string }): boolean {
    return !isMatterNote(item) && !isBookMetaNote(item);
}

/**
 * Canonical identity for a timeline item.
 *
 * The renderer identifies the same item across three surfaces — outer-ring
 * dedupe, DOM scene ids, and subplot-ring lookups — and those surfaces MUST
 * agree or an item silently splits into two. The vault path is the identity
 * whenever there is one; the composite is only for items that never reached
 * disk. Never inline a variant of this expression.
 */
export function sceneKey(item: Pick<TimelineItem, 'path' | 'title' | 'number' | 'when'>): string {
    if (item.path) return item.path;
    return `${item.title || ''}::${item.number ?? ''}::${String(item.when ?? '')}`;
}

/**
 * Whether the timeline is ordered by When date rather than manuscript order.
 *
 * Chronologue is always chronological; every other mode follows the setting.
 * This decides both the sort and the segmentation (When ordering collapses all
 * acts into one full-circle segment), so it must be answered identically
 * everywhere — it is the `sortByWhen` argument to sortScenes below.
 */
export function usesWhenOrdering(settings: { currentMode?: string; sortByWhenDate?: boolean }): boolean {
    if (settings.currentMode === 'chronologue') return true;
    return settings.sortByWhenDate ?? false;
}

/**
 * Sort scenes based on plugin settings
 * @param scenes - Scenes to sort
 * @param sortByWhen - If true, sort by When date; if false, sort by manuscript order
 * @param forceChronological - If true, always use chronological sort (for Chronologue mode)
 */
export function sortScenes(
    scenes: TimelineItem[], 
    sortByWhen: boolean, 
    forceChronological: boolean = false,
    narrativeContext: TimelineItem[] = scenes
): TimelineItem[] {
    // When sorting by manuscript order, treat beats and scenes together
    if (!forceChronological && !sortByWhen) {
        return scenes.slice().sort(sortByManuscriptOrder);
    }
    
    // When sorting chronologically (by When date):
    // Both beats and scenes can have When dates and should be sorted together
    return sortScenesChronologically(scenes, narrativeContext);
}

/**
 * The scene sequence the Chronologue ring renders: beats and backdrops removed,
 * one entry per scene file, sorted chronologically.
 *
 * SINGLE SOURCE OF TRUTH for the Chronologue outer-ring order. Both the label
 * renderer and the drag controller read it, so a dropped scene resolves its
 * neighbours from exactly the sequence the author is looking at.
 */
export function buildChronologueSceneSequence(scenes: TimelineItem[]): TimelineItem[] {
    const seenKeys = new Set<string>();
    const combined: TimelineItem[] = [];

    scenes.forEach(scene => {
        if (isBeatNote(scene) || scene.itemType === 'Backdrop') return;
        const key = scene.path || `${scene.title || ''}::${String(scene.when || '')}`; // SAFE: pathless items are deduped on their rendered identity instead
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        combined.push(scene);
    });

    return sortScenes(combined, true, true);
}

export interface PluginRendererFacade {
    settings: {
        publishStageColors: Record<string, string>;
        subplotColors: string[];
        workingPatternId?: string;
        customWorkingPatterns?: Array<{
            id: string;
            name: string;
            tileW: number;
            tileH: number;
            fillOpacity: number;
            fillRule?: 'evenodd' | 'nonzero';
            shapes: Array<{ tag: 'path' | 'circle'; attrs: Record<string, string> }>;
        }>;
        enableAiSceneAnalysis: boolean;
        chronologueDurationCapSelection?: string;
        chronologueClock?: 'home' | 'local';
        showBackdropRing?: boolean;
        chronologueBackdropMicroRings?: ChronologueBackdropMicroRing[];
        dominantSubplots?: Record<string, string>;
        discontinuityThreshold?: string;
        showCharacterLanes?: boolean;
        runtimeContentType?: 'novel' | 'screenplay';
        currentMode?: string;
        sortByWhenDate?: boolean;
        subplotAlignment?: 'fill' | 'sequence';
        showChapterMarkers?: boolean;
        timelineScope?: 'book' | 'saga';
        /** Book profiles: each book's stage targets and narration default (BookProfile.narrationMode). */
        books: BookProfile[];
        /** Active book id — target ticks read per-book stageTargetDates. */
        activeBookId?: string;
        readabilityScale?: ReadabilityScale;
        actCount?: number;
        timelapseYearSimulation?: {
            enabled?: boolean;
            startDate?: string;
            finishDate?: string;
            totalScenes?: number;
        };
        synopsisGenerationMaxWords?: number;
        synopsisGenerationMaxLines?: number;
    };
    searchState: TimelineSearchState;
    openScenePaths: Set<string>;
    desaturateColor(hex: string, amount: number): string;
    calculateCompletionEstimate(scenes: TimelineItem[]): {
        date: Date | null;
        total: number;
        remaining: number;
        rate: number;
        stage: string;
        staleness: 'fresh' | 'warn' | 'late' | 'stalled';
        lastProgressDate: Date | null;
        windowDays: number;
        labelText?: string;
        isFrozen?: boolean;
    } | null;
    synopsisManager: { generateElement: (scene: TimelineItem, contentLines: string[], sceneId: string, subplotColorResolver?: (name: string) => string, alienModeActive?: boolean) => SVGGElement };
    latestStatusCounts?: Record<string, number>;
    /** Beat label angles captured during ring rendering; consumed by the Gossamer overlay. */
    _beatAngles?: Map<string, number>;
    /** Beat slice geometry captured during ring rendering; consumed by the Gossamer overlay. */
    _beatSlices?: Map<string, { startAngle: number; endAngle: number; innerR: number; outerR: number }>;
    /** Latest Gossamer run; set by GossamerCommands, consumed by the Gossamer overlay. */
    _gossamerLastRun?: GossamerRun | null;
    /** Historical Gossamer run overlays; set by GossamerCommands. */
    _gossamerHistoricalRuns?: GossamerHistoricalRunOverlay[];
    /** Min/max confidence band across Gossamer runs; set by GossamerCommands. */
    _gossamerMinMax?: GossamerMinMaxBand | null;
    /** Whether any Gossamer scores exist for the active signal; set by GossamerCommands. */
    _gossamerHasAnyScores?: boolean;
    /** Minimal workspace access used to detect Gossamer mode across timeline views. */
    app: {
        workspace: {
            getLeavesOfType(viewType: string): Array<{ view: { currentMode?: string } }>;
        };
    };
}

export interface SceneState {
    isSceneOpen: boolean;
    isSearchMatch: boolean;
    hasEdits: boolean;
}

/**
 * Read a scene's saved pulse grade (A, B or C) from its current analysis.
 * Saved results are the writer's data, so grades show whether or not AI is
 * on; only running a new analysis needs AI.
 */
export function extractGradeFromScene(
    scene: TimelineItem, 
    gradeKey: string | undefined, 
    sceneGrades: Map<string, string>, 
    plugin: PluginRendererFacade
): void {
    if (!gradeKey) return;
    const grade = readPulseGrade(scene);
    if (grade) sceneGrades.set(gradeKey, grade);
}

export type PulseGrade = 'A' | 'B' | 'C';

/**
 * The one reading of a scene's saved pulse grade: the first line of its
 * current analysis, "[Number] [Grade] / [Comment]", with an optional YAML
 * list marker. The number squares and the Narrative heatmap both use it.
 */
export function readPulseGrade(scene: TimelineItem): PulseGrade | undefined {
    const analysisText = scene["currentSceneAnalysis"];
    if (typeof analysisText !== 'string' || !analysisText) return undefined;
    const newline = analysisText.indexOf('\n');
    const firstLine = (newline > -1 ? analysisText.substring(0, newline) : analysisText).trim();
    if (!firstLine) return undefined;
    const gradeMatch = firstLine.match(/^-?\s*(?:\d+(?:\.\d+)?\s+)?([ABC])(?![A-Za-z0-9])/i);
    return gradeMatch?.[1] ? gradeMatch[1].toUpperCase() as PulseGrade : undefined;
}

/**
 * Helper function to check scene state
 */
export function getSceneState(scene: TimelineItem, plugin: PluginRendererFacade): SceneState {
    const isSceneOpen = !!(scene.path && plugin.openScenePaths.has(scene.path));
    const isSearchMatch = isSearchHit(plugin.searchState, scene.path);
    const hasEdits = !!(scene.pendingEdits && scene.pendingEdits.trim() !== '');
    return { isSceneOpen, isSearchMatch, hasEdits };
}

/**
 * Helper function to build square classes
 */
export function buildSquareClasses(
    isSceneOpen: boolean, 
    isSearchMatch: boolean, 
    hasEdits: boolean
): string {
    let classes = 'rt-number-square';
    if (isSceneOpen) classes += ' rt-scene-is-open';
    if (isSearchMatch) classes += ' rt-search-result';
    if (hasEdits) classes += ' rt-has-edits';
    return classes;
}

/**
 * Helper function to build text classes
 */
export function buildTextClasses(
    isSceneOpen: boolean, 
    isSearchMatch: boolean, 
    hasEdits: boolean
): string {
    let classes = 'rt-number-text';
    if (isSceneOpen) classes += ' rt-scene-is-open';
    if (isSearchMatch) classes += ' rt-search-result';
    if (hasEdits) classes += ' rt-has-edits';
    return classes;
}

function normalizeStatusValue(status: TimelineItem['status']): string | null {
    if (!status) return null;
    if (Array.isArray(status)) {
        for (const entry of status) {
            if (typeof entry === 'string') {
                const trimmed = entry.trim();
                if (trimmed) return trimmed;
            }
        }
        return null;
    }
    if (typeof status === 'string') {
        const trimmed = status.trim();
        return trimmed || null;
    }
    return null;
}

export function shouldDisplayMissingWhenWarning(scene?: TimelineItem): boolean {
    if (!scene || !scene.missingWhen) return false;
    const normalizedStatus = normalizeStatusValue(scene.status);
    if (!normalizedStatus) return false;
    return STATUSES_REQUIRING_WHEN.has(normalizedStatus.toLowerCase());
}

/**
 * The red Missing When fill on a scene's number square shows in Chronologue
 * only, the mode that places scenes by When. The hover warning
 * (shouldDisplayMissingWhenWarning) still shows in every mode.
 */
export function shouldFillMissingWhenSquare(scene: TimelineItem | undefined, currentMode: string | undefined): boolean {
    return currentMode === 'chronologue' && shouldDisplayMissingWhenWarning(scene);
}

/** Display placement only. These keys never become a scene's When or elapsed time. */
export function buildChronologicalPlacements(scenes: TimelineItem[]) {
    const books = new Map<string, TimelineItem[]>();
    for (const scene of scenes) {
        const book = `${scene.bookIndex ?? 0}::${scene.bookId ?? ''}`;
        const entries = books.get(book) ?? [];
        entries.push(scene);
        books.set(book, entries);
    }
    const placements = new Map<string, {
        anchor?: TimelineItem;
        beforeAnchor: boolean;
        /** The real moment, for order. */
        time: number;
        /** The time the ring shows, on the home clock (`when`), for a follower kept where it stands. */
        shownAt: number;
        bookOrder: number;
        anchorOrder: number;
        manuscriptOrder: number;
    }>();
    // Order is the real moment (utils/sceneClock), never the clock as written:
    // 10:15 PM in Rome comes before 3:30 PM in Minneapolis on the same day.
    const dated = (scene: TimelineItem): number | null => {
        if (typeof scene.when === 'string') {
            const parsed = parseWhenField(scene.when);
            return parsed ? sceneMoment({ when: parsed }) : null;
        }
        return sceneMoment(scene);
    };
    const shown = (scene: TimelineItem): number | null => {
        const when = typeof scene.when === 'string' ? parseWhenField(scene.when) : scene.when;
        return when instanceof Date && !Number.isNaN(when.getTime()) ? when.getTime() : null;
    };
    const orderedBooks = [...books.values()].sort((a, b) =>
        (a[0].bookIndex ?? 0) - (b[0].bookIndex ?? 0)
        || (a[0].bookId ?? '').localeCompare(b[0].bookId ?? '')
    );
    orderedBooks.forEach((entries, bookOrder) => {
        const manuscript = entries.slice().sort(sortByManuscriptOrder);
        const firstAnchor = manuscript.find(scene => isSceneItem(scene) && dated(scene) !== null);
        let anchor: TimelineItem | undefined;
        let anchorOrder = firstAnchor ? manuscript.indexOf(firstAnchor) : 0;
        manuscript.forEach((scene, manuscriptOrder) => {
            const when = dated(scene);
            if (when !== null && isSceneItem(scene)) {
                anchor = scene;
                anchorOrder = manuscriptOrder;
            }
            const placementAnchor = when !== null ? scene : anchor ?? firstAnchor;
            placements.set(sceneKey(scene), {
                anchor: placementAnchor,
                beforeAnchor: when === null && !anchor && !!firstAnchor,
                time: when ?? (placementAnchor ? dated(placementAnchor)! : Number.NEGATIVE_INFINITY),
                shownAt: (when !== null ? shown(scene) : placementAnchor ? shown(placementAnchor) : null) ?? Number.NEGATIVE_INFINITY,
                bookOrder,
                anchorOrder: when !== null ? manuscriptOrder : anchorOrder,
                manuscriptOrder
            });
        });
    });
    return placements;
}

/** Sort anchor groups within their own books, using the full manuscript even for a subplot subset. */
export function sortScenesChronologically(scenes: TimelineItem[], narrativeContext: TimelineItem[] = scenes): TimelineItem[] {
    const placements = buildChronologicalPlacements(narrativeContext);
    const keyed = scenes.map(scene => {
        const placement = placements.get(sceneKey(scene));
        if (!placement) throw new Error(`Chronology context is missing scene: ${scene.title}`);
        return { scene, ...placement };
    });
    return keyed.sort((a, b) => {
        if (a.time !== b.time) return a.time < b.time ? -1 : 1;
        return a.bookOrder - b.bookOrder || a.anchorOrder - b.anchorOrder || a.manuscriptOrder - b.manuscriptOrder;
    }).map(entry => entry.scene);
}

/**
 * Extract a sortable prefix token from a scene/beat title.
 * Returns null if no numeric prefix is present.
 */
export function extractPositionToken(item: TimelineItem): string | null {
    return extractPrefixToken(item.title || '');
}

/**
 * Sort scenes by manuscript order (prefix number, then alphanumeric)
 */
export function sortByManuscriptOrder(a: TimelineItem, b: TimelineItem): number {
    return compareManuscriptTitles(a.title || '', b.title || '');
}

/**
 * Manuscript order of two titles: prefix number first, then the full title.
 * The one rule behind `sortByManuscriptOrder`, for lists that hold titles but
 * not timeline items (the Release scenes dialog).
 */
export function compareManuscriptTitles(a: string, b: string): number {
    const tokenCmp = comparePrefixTokens(extractPrefixToken(a), extractPrefixToken(b));
    if (tokenCmp !== 0) return tokenCmp;

    // If prefix tokens are equal or absent, sort by full title.
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
