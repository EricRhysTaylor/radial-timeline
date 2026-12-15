import type RadialTimelinePlugin from '../main';
import type { TimelineItem } from '../types';
import { isSceneItem } from '../utils/sceneHelpers';
import { STAGE_ORDER } from '../utils/constants';
import { isCompleteStatus, normalizePublishStage } from '../progress/progressSnapshot';

const COMPLETION_ESTIMATE_WINDOW_DAYS = 30;

export interface CompletionEstimate {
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
    /** Number of incomplete scenes in stages lower than the active stage */
    stragglerCount?: number;
    /**
     * Set only when the pace window has no completions. `rate` and `date`
     * then come from the window that ends on this day, the last completion.
     */
    lastKnownPaceEnd?: Date;
    /** Scenes in the done count (active stage or later) with a completion date this calendar month, up to today. */
    completedThisMonth?: number;
}

const MS_IN_DAY = 24 * 60 * 60 * 1000;

interface DatedCompletion { path: string; time: number }

/** Scenes completed in the `windowDays` that end at `endTime`, each counted once. */
function countCompletionsInWindow(completions: DatedCompletion[], endTime: number, windowDays: number): number {
    const startTime = endTime - windowDays * MS_IN_DAY;
    const paths = new Set<string>();
    for (const { path, time } of completions) {
        if (time >= startTime && time <= endTime) paths.add(path);
    }
    return paths.size;
}

/** One pace rule for the live window and the last known one. */
function paceFromWindow(completed: number, windowDays: number, remaining: number, today: Date) {
    const scenesPerDay = completed > 0 ? completed / windowDays : 0;
    const daysNeeded = scenesPerDay > 0 ? remaining / scenesPerDay : Number.POSITIVE_INFINITY;
    const date = Number.isFinite(daysNeeded) && daysNeeded >= 0
        ? new Date(today.getTime() + Math.ceil(daysNeeded) * MS_IN_DAY)
        : null;
    return { scenesPerWeek: scenesPerDay * 7, date };
}

/**
 * Timeline Metrics Service - Estimation and tick tracking system.
 * 
 * ESTIMATION/TICK TRACKING SYSTEM (this service):
 * - Calculates completion estimates based on pace (scenes per week)
 * - Tracks progress through stages (continuous, not binary)
 * - Shows tick marks on timeline with target dates
 * - Calculates staleness (warn/late/stalled) for pace tracking
 * - Much more nuanced - tracks continuous progress, not just completions
 * 
 * Used by:
 * - Timeline tick marks (target date ticks, estimation ticks)
 * - Completion estimate calculations
 * - Pace tracking and remaining scene counts
 * 
 * SEPARATE FROM: MilestonesService (stage completion milestones)
 * - MilestonesService: Binary detection (stage done or not)
 * - Shows hero cards in settings, pulsing indicator on timeline
 * - Celebration & encouragement, not progress tracking
 * 
 * Keep these systems separate - they serve different purposes:
 * - Estimation: Progress tracking & planning (continuous: pace, dates, remaining)
 * - Milestones: Celebration & encouragement (binary: stage done or not)
 */
export class TimelineMetricsService {
    constructor(private plugin: RadialTimelinePlugin) {}

    calculateCompletionEstimate(scenes: TimelineItem[]): CompletionEstimate | null {
        const sceneNotesOnly = scenes.filter(isSceneItem);
        if (sceneNotesOnly.length === 0) return null;

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayTime = today.getTime();
        const windowDays = COMPLETION_ESTIMATE_WINDOW_DAYS;
        const windowStartTime = todayTime - windowDays * 24 * 60 * 60 * 1000;

        const normalizeStage = (raw: unknown): (typeof STAGE_ORDER)[number] => {
            return normalizePublishStage(raw);
        };

        const isCompleted = (status: TimelineItem['status']): boolean => {
            return isCompleteStatus(status);
        };

        // Count recent completions per stage within the rolling window to detect active working stage
        const recentCompletionsByStage: Record<string, number> = {};
        for (const stage of STAGE_ORDER) {
            recentCompletionsByStage[stage] = 0;
        }
        
        sceneNotesOnly.forEach(scene => {
            if (!isCompleted(scene.status)) return;
            const dueStr = scene.due;
            if (!dueStr) return;
            try {
                const dueDate = new Date(dueStr + 'T00:00:00');
                dueDate.setHours(0, 0, 0, 0);
                const dueTime = dueDate.getTime();
                if (isNaN(dueTime)) return;
                if (dueTime >= windowStartTime && dueTime <= todayTime) {
                    const stage = normalizeStage(scene['Publish Stage']);
                    recentCompletionsByStage[stage]++;
                }
            } catch {
                // ignore parse errors
            }
        });

        // Determine active stage: prefer stage with most recent completions,
        // fall back to highest stage with incomplete work
        let activeStage: (typeof STAGE_ORDER)[number] = 'Zero';
        let maxRecentCompletions = 0;
        
        // Check stages from highest to lowest for recent activity
        for (const stage of [...STAGE_ORDER].reverse()) {
            if (recentCompletionsByStage[stage] > maxRecentCompletions) {
                maxRecentCompletions = recentCompletionsByStage[stage];
                activeStage = stage;
            }
        }
        
        // If no recent completions, fall back to highest stage with incomplete work
        if (maxRecentCompletions === 0) {
            const stageWithIncomplete = [...STAGE_ORDER].reverse().find(stage =>
                sceneNotesOnly.some(scene => normalizeStage(scene['Publish Stage']) === stage && !isCompleted(scene.status))
            );
            const stageWithAnyScenes = [...STAGE_ORDER].reverse().find(stage =>
                sceneNotesOnly.some(scene => normalizeStage(scene['Publish Stage']) === stage)
            );
            activeStage = stageWithIncomplete ?? stageWithAnyScenes ?? 'Zero';
        }
        
        const activeStageIndex = STAGE_ORDER.indexOf(activeStage);
        
        // Count scenes at active stage (for display purposes)
        const stageScenes = sceneNotesOnly.filter(scene => normalizeStage(scene['Publish Stage']) === activeStage);
        if (stageScenes.length === 0 && maxRecentCompletions === 0) return null;

        // Count remaining work for the active stage revision round
        // Remaining includes:
        //   1. Scenes AT active stage that are NOT complete (being worked on)
        //   2. Scenes at LOWER stages that ARE complete (waiting to be promoted and revised)
        // Stragglers are scenes at lower stages that are NOT complete (haven't finished their stage)
        
        const processedPaths = new Set<string>();
        let incompleteAtActiveStage = 0;
        let completedAtLowerStages = 0; // These are PENDING work for active stage
        let stragglerCount = 0; // incomplete scenes in stages LOWER than active (not ready yet)
        
        const currentStatusCounts: Record<string, number> = {};
        
        sceneNotesOnly.forEach(scene => {
            if (!scene.path || processedPaths.has(scene.path)) return;
            processedPaths.add(scene.path);
            
            const sceneStage = normalizeStage(scene['Publish Stage']);
            const sceneStageIndex = STAGE_ORDER.indexOf(sceneStage);
            const normalizedStatus = scene.status?.toString().trim().toLowerCase() || 'todo';
            const isSceneComplete = normalizedStatus === 'complete' || normalizedStatus === 'done' || normalizedStatus === 'completed';
            
            // Only count scenes at active stage or lower for this revision round
            if (sceneStageIndex > activeStageIndex) {
                // Scene is at a HIGHER stage than active - already past this revision round
                // These count as truly complete for our estimate
                if (isSceneComplete) {
                    currentStatusCounts['Completed'] = (currentStatusCounts['Completed'] || 0) + 1;
                }
                return;
            }
            
            if (sceneStageIndex === activeStageIndex) {
                // Scene is AT the active stage
                if (isSceneComplete) {
                    currentStatusCounts['Completed'] = (currentStatusCounts['Completed'] || 0) + 1;
                } else {
                    incompleteAtActiveStage++;
                    if (scene.due) {
                        try {
                            const dueDate = new Date(scene.due + 'T00:00:00');
                            if (!isNaN(dueDate.getTime()) && dueDate.getTime() < todayTime) {
                                currentStatusCounts['Due'] = (currentStatusCounts['Due'] || 0) + 1;
                            } else {
                                currentStatusCounts[normalizedStatus] = (currentStatusCounts[normalizedStatus] || 0) + 1;
                            }
                        } catch {
                            currentStatusCounts[normalizedStatus] = (currentStatusCounts[normalizedStatus] || 0) + 1;
                        }
                    } else {
                        currentStatusCounts[normalizedStatus] = (currentStatusCounts[normalizedStatus] || 0) + 1;
                    }
                }
            } else {
                // Scene is at a LOWER stage than active
                if (isSceneComplete) {
                    // Complete at lower stage = waiting to be promoted to active stage
                    // This is PENDING work for the active stage revision round
                    completedAtLowerStages++;
                    // Don't count as "Completed" for status display - it's pending
                } else {
                    // Incomplete at lower stage = straggler (hasn't finished that stage yet)
                    stragglerCount++;
                    currentStatusCounts[normalizedStatus] = (currentStatusCounts[normalizedStatus] || 0) + 1;
                }
            }
        });

        this.plugin.latestStatusCounts = currentStatusCounts;

        const totalForEstimate = processedPaths.size;
        
        // Remaining = incomplete at active stage + complete at lower stages (pending promotion)
        // Plus stragglers (incomplete at lower stages - will eventually need to be done too)
        const remainingScenes = incompleteAtActiveStage + completedAtLowerStages + stragglerCount;

        if (remainingScenes <= 0) {
            this.captureLatestStats(totalForEstimate, 0, 0);
            return null;
        }

        // Count completions across ALL stages within the rolling window (not just active stage)
        // This way, completing scenes in any stage contributes to the pace calculation
        const completions: DatedCompletion[] = [];
        let lastProgressDate: Date | null = null;

        sceneNotesOnly.forEach(scene => {
            const scenePath = scene.path;
            if (!scenePath) return;
            if (!isCompleted(scene.status)) return;

            const dueStr = scene.due;
            if (!dueStr) return;

            try {
                const dueDate = new Date(dueStr + 'T00:00:00');
                dueDate.setHours(0, 0, 0, 0);
                const dueTime = dueDate.getTime();
                if (isNaN(dueTime)) return;

                if (!lastProgressDate || dueTime > lastProgressDate.getTime()) {
                    lastProgressDate = new Date(dueTime);
                }
                if (dueTime <= todayTime) completions.push({ path: scenePath, time: dueTime });
            } catch {
                // ignore parse errors
            }
        });

        const completedWindow = countCompletionsInWindow(completions, todayTime, windowDays);
        const hasEnoughSamples = completedWindow >= 2; // require at least 2 completions for a confident pace
        let { scenesPerWeek, date: estimatedDate } = paceFromWindow(completedWindow, windowDays, remainingScenes, today);

        // A quiet window keeps the pace of the window that ended at the last
        // completion. Two dated completions at least. The settings bars and the
        // timeline tick both read this date.
        let lastKnownPaceEnd: Date | undefined;
        if (completedWindow === 0 && new Set(completions.map(c => c.path)).size >= 2) {
            const windowEnd = completions.reduce((latest, c) => Math.max(latest, c.time), 0);
            const known = paceFromWindow(countCompletionsInWindow(completions, windowEnd, windowDays), windowDays, remainingScenes, today);
            if (known.date) {
                ({ scenesPerWeek, date: estimatedDate } = known);
                lastKnownPaceEnd = new Date(windowEnd);
            }
        }

        const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
        // The bar's done count: complete at this stage or a later one.
        const donePaths = new Set(sceneNotesOnly
            .filter(scene => STAGE_ORDER.indexOf(normalizeStage(scene['Publish Stage'])) >= activeStageIndex)
            .map(scene => scene.path));
        const completedThisMonth = new Set(completions
            .filter(c => c.time >= monthStart && donePaths.has(c.path))
            .map(c => c.path)).size;

        // A last known pace is old by definition, even beside a future Due.
        const staleness = lastKnownPaceEnd ? 'stalled' : this.classifyStaleness(lastProgressDate, today);
        const labelText = (staleness === 'stalled' || !estimatedDate || !hasEnoughSamples) ? '?' : undefined;

        const result: CompletionEstimate = {
            date: estimatedDate,
            total: totalForEstimate,
            remaining: remainingScenes,
            rate: parseFloat(scenesPerWeek.toFixed(1)),
            stage: activeStage,
            staleness,
            lastProgressDate,
            windowDays,
            labelText,
            isFrozen: false,
            stragglerCount: stragglerCount > 0 ? stragglerCount : undefined,
            completedThisMonth,
            ...(lastKnownPaceEnd ? { lastKnownPaceEnd } : {}),
        };

        // Recorded progress remains valid when the pace window cannot supply a date.
        this.captureLatestStats(totalForEstimate, remainingScenes, scenesPerWeek);
        return result;
    }

    private captureLatestStats(total: number, remaining: number, rate: number): void {
        this.plugin.latestTotalScenes = total;
        this.plugin.latestRemainingScenes = remaining;
        this.plugin.latestScenesPerWeek = rate;
    }

    private classifyStaleness(lastProgressDate: Date | null, today: Date): CompletionEstimate['staleness'] {
        // No dated completion yet (a new project): nothing has stalled.
        if (!lastProgressDate) return 'fresh';
        const msInDay = 24 * 60 * 60 * 1000;
        const daysSince = Math.floor((today.getTime() - lastProgressDate.getTime()) / msInDay);
        if (daysSince <= 7) return 'fresh';
        if (daysSince <= 10) return 'warn';
        if (daysSince <= 20) return 'late';
        return 'stalled';
    }

}
