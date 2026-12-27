/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { t } from '../../i18n';
import { formatExactUsdCost } from '../cost/estimateCorpusCost';
import type { AiEndedJob, AiJobSnapshot } from './aiActivity';
import { localDay, runCostOn, type AiSpend } from './aiSpend';

/** The ring fills by the run's count, or circles for a run that is one call. */
export type AiRingView =
    | { mode: 'fill'; fraction: number }
    | { mode: 'circle' };

export type AiChipView =
    | { state: 'hidden' }
    | { state: 'idle'; label: string }
    | { state: 'running'; label: string; ring: AiRingView }
    | { state: 'stopped'; label: string };

/** Active work and unseen stops take priority over the idle shortcut. */
export function buildChipView(running: readonly AiJobSnapshot[], unseen: AiEndedJob | null, aiEnabled: boolean): AiChipView {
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
    return aiEnabled ? { state: 'idle', label: t('ui.aiActivity.title') } : { state: 'hidden' };
}

function callsSentence(count: number): string {
    if (count <= 0) return '';
    return count === 1 ? t('ui.aiActivity.calls.one') : t('ui.aiActivity.calls.many', { count });
}

function unknownSentence(count: number): string {
    if (count <= 0) return '';
    return count === 1 ? t('ui.aiActivity.spend.unknown.one') : t('ui.aiActivity.spend.unknown.many', { count });
}

const joinSentences = (...sentences: string[]): string => sentences.filter(Boolean).join(' ');

/** "$0.042 so far." while a run is going; nothing for a run that has cost nothing. */
function spendSoFar(spend: AiSpend): string {
    const priced = spend.pricedCalls > 0 ? t('ui.aiActivity.spend.soFar', { cost: formatExactUsdCost(spend.costUSD) }) : '';
    return joinSentences(priced, unknownSentence(spend.unknownCalls));
}

/** "$0.12 in 14 calls." for a total that is finished or belongs to a day. */
function spendInCalls(spend: AiSpend): string {
    const cost = formatExactUsdCost(spend.costUSD);
    const priced = spend.pricedCalls <= 0 ? ''
        : spend.pricedCalls === 1 ? t('ui.aiActivity.spend.inCalls.one', { cost })
            : t('ui.aiActivity.spend.inCalls.many', { cost, count: spend.pricedCalls });
    return joinSentences(priced, unknownSentence(spend.unknownCalls));
}

function describeProgress(job: AiJobSnapshot): string {
    const counted = job.total !== null && job.current > 0;
    if (job.stopping) {
        return counted
            ? t(`ui.aiActivity.stoppingAfter.${job.unit}`, { current: job.current })
            : t('ui.aiActivity.stopping');
    }
    if (counted) {
        const where = t(`ui.aiActivity.progress.${job.unit}`, { current: job.current, total: job.total ?? job.current });
        return joinSentences(where, callsSentence(job.callsSent));
    }
    if (job.callsSent <= 0) return t('ui.aiActivity.starting');
    return job.callsSent === 1
        ? t('ui.aiActivity.waitingOneCall')
        : t('ui.aiActivity.waitingCalls', { count: job.callsSent });
}

/** The line under a running job's name in the panel: where it is, and what it has cost. */
export function describeJobLine(job: AiJobSnapshot): string {
    return joinSentences(describeProgress(job), spendSoFar(job.spend));
}

/** Under this, a cost is not drawn or named as a part of the day: it would read as $0. */
const SMALLEST_SHOWN_USD = 0.0000005;
/** Neither part of the day's bar shrinks out of sight. */
const MIN_PART_PERCENT = 4;

/** Today's total in the panel, and the bar that shows one run as a part of the day. */
export interface AiTodayView {
    /** "$0.012", or "Not known" when no call today could be priced. */
    total: string;
    /** "14 calls in this vault, on this computer." and any calls of unknown cost. */
    calls: string;
    /** The bar. Null when there is no run to set against the day. */
    bar: {
        /** "This run $0.0045". Null while a run has cost nothing yet today. */
        run: string | null;
        /** The run's part of the bar; the rest of today has what is left. */
        runPercent: number;
        /** "Rest of today $0.0076". Null when the run is the whole day. */
        rest: string | null;
    } | null;
}

/**
 * The run the bar picks out, with what it has cost today: what is running
 * now, else the ended run the panel names on its "Last:" line.
 */
function runInView(running: readonly AiJobSnapshot[], ended: AiEndedJob | null, day: string): { name: string; costUSD: number } | null {
    if (running.length > 0) {
        return {
            name: t(running.length === 1 ? 'ui.aiActivity.spend.today.thisRun' : 'ui.aiActivity.spend.today.running'),
            costUSD: running.reduce((sum, job) => sum + runCostOn(day, job.dayCost), 0)
        };
    }
    return ended ? { name: t('ui.aiActivity.spend.today.lastRun'), costUSD: runCostOn(day, ended.dayCost) } : null;
}

function todayCalls(today: AiSpend): string {
    const priced = today.pricedCalls <= 0 ? t('ui.aiActivity.spend.today.where')
        : today.pricedCalls === 1 ? t('ui.aiActivity.spend.today.calls.one')
            : t('ui.aiActivity.spend.today.calls.many', { count: today.pricedCalls });
    return joinSentences(priced, unknownSentence(today.unknownCalls));
}

function todayPart(name: string, costUSD: number): string {
    return t('ui.aiActivity.spend.today.part', { name, cost: formatExactUsdCost(costUSD) });
}

/**
 * What today's block shows. Null when no cloud call has cost anything today.
 * `ended` is the run on the panel's "Last:" line, so the bar and that line
 * name the same run.
 */
export function buildTodayView(today: AiSpend, running: readonly AiJobSnapshot[], ended: AiEndedJob | null, now: number): AiTodayView | null {
    if (today.pricedCalls <= 0 && today.unknownCalls <= 0) return null;
    const view: AiTodayView = {
        total: today.pricedCalls > 0 ? formatExactUsdCost(today.costUSD) : t('ui.aiActivity.spend.today.notKnown'),
        calls: todayCalls(today),
        bar: null
    };
    const run = runInView(running, ended, localDay(now));
    if (!run || today.costUSD < SMALLEST_SHOWN_USD) return view;
    // Guard against rounding when summing concurrent runs in a different order.
    const runCost = Math.min(run.costUSD, today.costUSD);
    const restCost = today.costUSD - runCost;
    const rest = restCost < SMALLEST_SHOWN_USD ? null : todayPart(t('ui.aiActivity.spend.today.rest'), restCost);
    if (runCost < SMALLEST_SHOWN_USD) {
        // A run that is going holds its place in the bar, so its first cost
        // does not move the Stop button. An ended run that cost nothing today
        // is no part of the day.
        return running.length > 0 ? { ...view, bar: { run: null, runPercent: 0, rest } } : view;
    }
    const share = Math.round((runCost / today.costUSD) * 100);
    return {
        ...view,
        bar: {
            run: todayPart(run.name, runCost),
            runPercent: rest ? Math.min(100 - MIN_PART_PERCENT, Math.max(MIN_PART_PERCENT, share)) : 100,
            rest
        }
    };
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

/** "Last: Gossamer, 4 minutes ago. Finished. $0.31 in 1 call." */
export function describeLastJob(last: AiEndedJob, now: number): string {
    return joinSentences(t('ui.aiActivity.last', {
        name: last.name,
        ago: describeAgo(now - last.endedAt),
        outcome: t(`ui.aiActivity.outcome.${last.outcome}`)
    }), spendInCalls(last.spend));
}
