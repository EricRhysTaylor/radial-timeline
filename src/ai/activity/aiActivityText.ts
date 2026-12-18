/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import { t } from '../../i18n';
import type { AiEndedJob, AiJobSnapshot } from './aiActivity';

/** The ring fills by the run's count, or circles for a run that is one call. */
export type AiRingView =
    | { mode: 'fill'; fraction: number }
    | { mode: 'circle' };

export type AiChipView =
    | { state: 'hidden' }
    | { state: 'running'; label: string; ring: AiRingView }
    | { state: 'stopped'; label: string };

/** What the status bar shows: nothing, the running job (or how many), or a stop not yet seen. */
export function buildChipView(running: readonly AiJobSnapshot[], unseen: AiEndedJob | null): AiChipView {
    if (running.length > 1) {
        return { state: 'running', label: t('ui.aiActivity.chip.jobs', { count: running.length }), ring: { mode: 'circle' } };
    }
    const job = running[0];
    if (job) {
        if (job.total === null || job.current <= 0) {
            return { state: 'running', label: job.name, ring: { mode: 'circle' } };
        }
        return {
            state: 'running',
            label: t('ui.aiActivity.chip.counted', { name: job.name, current: job.current, total: job.total }),
            ring: { mode: 'fill', fraction: Math.min(1, job.current / job.total) }
        };
    }
    if (unseen) return { state: 'stopped', label: t('ui.aiActivity.chip.stopped', { name: unseen.name }) };
    return { state: 'hidden' };
}

function callsSentence(count: number): string {
    if (count <= 0) return '';
    return count === 1 ? t('ui.aiActivity.calls.one') : t('ui.aiActivity.calls.many', { count });
}

/** The line under a running job's name in the panel. */
export function describeJobLine(job: AiJobSnapshot): string {
    const counted = job.total !== null && job.current > 0;
    if (job.stopping) {
        return counted
            ? t(`ui.aiActivity.stoppingAfter.${job.unit}`, { current: job.current })
            : t('ui.aiActivity.stopping');
    }
    if (counted) {
        const where = t(`ui.aiActivity.progress.${job.unit}`, { current: job.current, total: job.total ?? job.current });
        const calls = callsSentence(job.callsSent);
        return calls ? `${where} ${calls}` : where;
    }
    if (job.callsSent <= 0) return t('ui.aiActivity.starting');
    return job.callsSent === 1
        ? t('ui.aiActivity.waitingOneCall')
        : t('ui.aiActivity.waitingCalls', { count: job.callsSent });
}

/** 0:42, 12:05, 1:02:07. */
export function formatElapsed(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (value: number): string => String(value).padStart(2, '0');
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

function describeAgo(ms: number): string {
    const minutes = Math.floor(Math.max(0, ms) / 60_000);
    if (minutes < 1) return t('ui.aiActivity.ago.justNow');
    if (minutes === 1) return t('ui.aiActivity.ago.minute');
    if (minutes < 60) return t('ui.aiActivity.ago.minutes', { count: minutes });
    const hours = Math.floor(minutes / 60);
    return hours === 1 ? t('ui.aiActivity.ago.hour') : t('ui.aiActivity.ago.hours', { count: hours });
}

/** "Last: Gossamer, 4 minutes ago. Finished." */
export function describeLastJob(last: AiEndedJob, now: number): string {
    return t('ui.aiActivity.last', {
        name: last.name,
        ago: describeAgo(now - last.endedAt),
        outcome: t(`ui.aiActivity.outcome.${last.outcome}`)
    });
}
