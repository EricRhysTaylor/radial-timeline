/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * The writing-session panel's words: clock readouts, mode and stage names, the
 * idle summary, the live status line and the ring's progress step. Pure functions
 * of the session and the clock, so the timeline view only draws what they return.
 */

import { t, tCount } from '../i18n';
import type {
    ActiveWritingSession,
    WritingSessionMode,
    WritingSessionStage,
    WritingSessionStagePreference,
    WritingSessionTargetMode
} from '../types/settings';

/** The ring fills in steps of this many percent; each step has its own CSS class. */
export const SESSION_PROGRESS_STEP_PERCENT = 5;
const SESSION_SECONDS_DISPLAY_THRESHOLD_MS = 15 * 60 * 1000;

type SessionClockUnit = 'min' | 'sec';

interface SessionClockDisplay {
    value: string;
    unit: SessionClockUnit;
    label: string;
}

interface SessionStatusDisplay {
    headline: string;
    detail: string;
    tone: 'running' | 'paused' | 'complete';
}

export function formatSessionClock(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatSessionClockHms(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatWritingSessionMode(mode: WritingSessionMode): string {
    if (mode === 'drafting') return t('ui.timeLineView.modeFreshDraftingLower');
    if (mode === 'revising') return t('ui.timeLineView.modeRevisionLower');
    if (mode === 'editing') return t('ui.timeLineView.modeLineEditLower');
    return t('ui.timeLineView.modePlanningLower');
}

export function formatWritingSessionStage(stage: WritingSessionStage | WritingSessionStagePreference | undefined): string {
    if (!stage || stage === 'auto') return t('ui.timeLineView.stageAuto');
    return stage;
}

export function resolveWritingSessionStageSelection(
    mode: WritingSessionMode,
    stage: WritingSessionStagePreference
): WritingSessionStagePreference {
    if (mode === 'drafting' && stage === 'auto') return 'Zero';
    return stage;
}

export function sessionHasWordGoal(active: ActiveWritingSession): boolean {
    return (active.targetMode === 'words' || active.targetMode === 'both') && Boolean(active.goalWords);
}

// A countdown timer always owns the rings (center + tab): in "word + time"
// mode word progress starts at 0 and would render an empty arc, hiding the
// countdown entirely. Words drive the ring only when no timer is set.
export function sessionUsesWordRing(active: ActiveWritingSession): boolean {
    return sessionHasWordGoal(active) && !active.goalMinutes;
}

export function formatWordCount(value: number): string {
    return tCount('word', value);
}

export function formatWritingSessionModeTitle(mode: WritingSessionMode): string {
    if (mode === 'drafting') return t('ui.timeLineView.modeFreshDrafting');
    if (mode === 'revising') return t('ui.timeLineView.modeRevision');
    if (mode === 'editing') return t('ui.timeLineView.modeLineEdit');
    return t('ui.timeLineView.modePlanning');
}

/** The idle panel's summary: "400 words + 40 min" over "Planning · Author". */
export function formatIdleWritingSessionMeta(
    goalMinutes: number,
    goalWords: number,
    targetMode: WritingSessionTargetMode,
    mode: WritingSessionMode,
    stage: WritingSessionStagePreference
): { target: string; detail: string } {
    const target = targetMode === 'time'
        ? t('ui.timeLineView.minTarget', { minutes: goalMinutes })
        : targetMode === 'words'
            ? t('ui.timeLineView.wordTarget', { words: goalWords })
            : t('ui.timeLineView.wordsPlusMinutes', { words: goalWords, minutes: goalMinutes });
    return {
        target,
        detail: [formatWritingSessionModeTitle(mode), formatWritingSessionStage(stage)].join(' · '),
    };
}

export function formatCompletedSessionSummary(active: ActiveWritingSession, elapsedMs: number): string {
    const minutes = Math.max(1, Math.round(elapsedMs / 60000));
    const details = [
        t('ui.timeLineView.minutesShort', { minutes }),
        formatWritingSessionMode(active.mode),
        active.bookTitle,
    ].filter(Boolean).join(' ');
    return t('ui.timeLineView.saveSessionPrompt', { details });
}

export function getCountdownSegmentElapsedMs(active: ActiveWritingSession, elapsedMs: number): number {
    if (!active.goalMinutes) return elapsedMs;
    return Math.max(0, elapsedMs - (active.countdownSegmentStartElapsedMs ?? 0));
}

export function formatSessionClockDisplay(ms: number, mode: 'countdown' | 'elapsed'): SessionClockDisplay {
    const safeMs = Math.max(0, ms);
    const showSeconds = mode === 'countdown'
        ? safeMs <= SESSION_SECONDS_DISPLAY_THRESHOLD_MS
        : safeMs < 60000;
    if (showSeconds) {
        const value = String(Math.max(0, Math.ceil(safeMs / 1000)));
        return { value, unit: 'sec', label: t('ui.timeLineView.secondsShort', { seconds: value }) };
    }
    const minutes = mode === 'countdown'
        ? Math.ceil(safeMs / 60000)
        : Math.floor(safeMs / 60000);
    const value = String(Math.max(0, minutes));
    return { value, unit: 'min', label: t('ui.timeLineView.minutesShort', { minutes: value }) };
}

export function getSessionStatusDisplay(active: ActiveWritingSession, elapsedMs: number): SessionStatusDisplay {
    if (sessionUsesWordRing(active)) {
        const typedWords = Math.max(0, Math.round(active.typedWords || 0));
        const goalWords = Math.max(1, Math.round(active.goalWords || 1));
        const detail = [
            t('ui.timeLineView.wordsTyped', { typed: typedWords, goal: goalWords }),
            t('ui.timeLineView.clockElapsed', { clock: formatSessionClockHms(elapsedMs) }),
        ].join(' · ');
        if (active.pausedAt) {
            return { headline: active.idleAuto ? t('ui.timeLineView.idle') : t('ui.timeLineView.paused'), detail, tone: 'paused' };
        }
        return { headline: String(typedWords), detail, tone: 'running' };
    }
    const goalMs = active.goalMinutes ? active.goalMinutes * 60000 : undefined;
    const countdownElapsedMs = getCountdownSegmentElapsedMs(active, elapsedMs);
    const remainingMs = goalMs ? Math.max(0, goalMs - countdownElapsedMs) : undefined;
    const clockDisplay = formatSessionClockDisplay(remainingMs ?? elapsedMs, goalMs ? 'countdown' : 'elapsed');
    const wordsTyped = sessionHasWordGoal(active)
        ? t('ui.timeLineView.wordsTyped', { typed: Math.max(0, Math.round(active.typedWords || 0)), goal: Math.max(1, Math.round(active.goalWords || 1)) }) // SAFE: live session readout — an unstarted session shows 0 typed, and the 1-word floor keeps the denominator non-zero
        : '';
    const withWordsTyped = (clockText: string): string => [clockText, wordsTyped].filter(Boolean).join(' · ');
    if (goalMs && remainingMs === 0) {
        return {
            headline: t('ui.timeLineView.sessionComplete'),
            detail: t('ui.timeLineView.sessionCompleteDetail'),
            tone: 'complete',
        };
    }
    if (active.pausedAt) {
        return {
            headline: active.idleAuto ? t('ui.timeLineView.idle') : t('ui.timeLineView.paused'),
            detail: withWordsTyped(goalMs
                ? t('ui.timeLineView.clockLeft', { clock: clockDisplay.label })
                : t('ui.timeLineView.clockElapsed', { clock: clockDisplay.label })),
            tone: 'paused',
        };
    }
    return {
        headline: clockDisplay.value,
        detail: withWordsTyped(goalMs
            ? t('ui.timeLineView.clockRemaining', { clock: clockDisplay.label })
            : t('ui.timeLineView.clockElapsed', { clock: clockDisplay.label })),
        tone: 'running',
    };
}

export function getSessionProgressStep(progress: number): number {
    const clamped = Math.min(1, Math.max(0, progress));
    return Math.round((clamped * 100) / SESSION_PROGRESS_STEP_PERCENT) * SESSION_PROGRESS_STEP_PERCENT;
}
