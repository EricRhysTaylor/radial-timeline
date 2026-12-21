import { describe, expect, it } from 'vitest';
import type { ActiveWritingSession } from '../types/settings';
import {
    formatSessionClock,
    formatSessionClockHms,
    getCountdownSegmentElapsedMs,
    getSessionProgressStep,
    getSessionStatusDisplay,
    resolveWritingSessionStageSelection,
    sessionUsesWordRing,
} from './writingSessionDisplay';

const MIN = 60_000;

function session(extra: Partial<ActiveWritingSession> = {}): ActiveWritingSession {
    return { id: 's', mode: 'drafting', startedAt: '2026-12-20T10:00:00.000Z', lastResumedAt: '2026-12-20T10:00:00.000Z',
        elapsedMsBeforePause: 0, ...extra } as ActiveWritingSession;
}

describe('writing-session clock readouts', () => {
    it('shows minutes and seconds, adding hours only when needed, and rounds partial seconds up', () => {
        expect(formatSessionClock(0)).toBe('00:00');
        expect(formatSessionClock(61_001)).toBe('01:02');
        expect(formatSessionClock(3_600_000 + 5_000)).toBe('1:00:05');
        expect(formatSessionClock(-5)).toBe('00:00');
        expect(formatSessionClockHms(61_000)).toBe('00:01:01');
    });

    it('rounds the ring to 5% steps and clamps out-of-range progress', () => {
        expect(getSessionProgressStep(0.42)).toBe(40);
        expect(getSessionProgressStep(0.43)).toBe(45);
        expect(getSessionProgressStep(-1)).toBe(0);
        expect(getSessionProgressStep(3)).toBe(100);
    });
});

describe('writing-session status', () => {
    it('starts drafting at the Zero stage when the author leaves the stage on auto', () => {
        expect(resolveWritingSessionStageSelection('drafting', 'auto')).toBe('Zero');
        expect(resolveWritingSessionStageSelection('revising', 'auto')).toBe('auto');
    });

    it('lets a countdown own the ring even when there is also a word goal', () => {
        expect(sessionUsesWordRing(session({ targetMode: 'words', goalWords: 400 }))).toBe(true);
        expect(sessionUsesWordRing(session({ targetMode: 'both', goalWords: 400, goalMinutes: 30 }))).toBe(false);
        expect(sessionUsesWordRing(session({ targetMode: 'time', goalMinutes: 30 }))).toBe(false);
    });

    it('measures a continued countdown from the start of its current sprint', () => {
        expect(getCountdownSegmentElapsedMs(session({ goalMinutes: 30, countdownSegmentStartElapsedMs: 30 * MIN }), 35 * MIN)).toBe(5 * MIN);
        expect(getCountdownSegmentElapsedMs(session(), 35 * MIN)).toBe(35 * MIN);
    });

    it('reports running, paused and complete countdowns', () => {
        const running = getSessionStatusDisplay(session({ goalMinutes: 30 }), 10 * MIN);
        expect(running).toMatchObject({ headline: '20', tone: 'running' });
        expect(getSessionStatusDisplay(session({ goalMinutes: 30, pausedAt: '2026-12-20T10:10:00.000Z' }), 10 * MIN).tone).toBe('paused');
        expect(getSessionStatusDisplay(session({ goalMinutes: 30 }), 30 * MIN).tone).toBe('complete');
    });

    it('switches a countdown to seconds in its last 15 minutes', () => {
        expect(getSessionStatusDisplay(session({ goalMinutes: 30 }), 16 * MIN).headline).toBe(String(14 * 60));
        expect(getSessionStatusDisplay(session({ goalMinutes: 30 }), 14 * MIN).headline).toBe('16');
    });

    it('shows typed words as the headline for a word-goal session', () => {
        expect(getSessionStatusDisplay(session({ targetMode: 'words', goalWords: 400, typedWords: 123.6 }), 5 * MIN))
            .toMatchObject({ headline: '124', tone: 'running' });
    });
});
