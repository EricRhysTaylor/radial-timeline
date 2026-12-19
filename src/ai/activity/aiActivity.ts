/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * The one record of the AI jobs running in this vault. Every AI run that can
 * go on after its window closes registers here; the status bar icon and the
 * AI activity panel only read it.
 */

import { AiHistory, type HistoryRun } from './aiHistory';
import type { BatchStopReason } from '../runtime/batchGuard';
import { featureName } from '../runtime/featureCapabilities';
import { addCallCost, addCallToRun, emptySpend, localDay, readStoredDay, type AiCallCost, type AiRunDayCost, type AiRunTotals, type AiSpend, type AiSpendStore } from './aiSpend';

/** What the run counts: its progress line names it ("Scene 3 of 12"). */
export type AiJobUnit = 'scene' | 'pass';

export type AiJobOutcome =
    /** Ran to its end. */
    | 'finished'
    /** The author stopped it. */
    | 'stopped'
    /** It ended on an error. */
    | 'failed'
    /** It stopped itself (a rejected key, a spending cap, repeated failures). */
    | 'stoppedItself';

export interface AiJobOptions {
    /** The name the author sees: "Runtime AI", "Gossamer". */
    name: string;
    /** Allowed features for requests carrying this job ID. */
    features: readonly string[];
    unit?: AiJobUnit;
    /** How many scenes, questions or passes the run has, when it is counted. */
    total?: number;
    /** Stop asked from the panel. The run owns what Stop means (it may ask first). */
    stop?: () => void;
    /** When Stop asks first, turning AI off must instead cancel immediately. */
    onPermissionRevoked?: () => void;
    /** Reopens the run's own window. */
    openWindow?: () => void;
}

export interface AiJobSnapshot {
    id: number;
    name: string;
    unit: AiJobUnit;
    startedAt: number;
    /** The scene, question or pass the run is on (1-based); 0 before the first. */
    current: number;
    /** Null for a run that is not counted (one call). */
    total: number | null;
    callsSent: number;
    /** What this run's calls have cost today (the day its latest priced call came back). */
    dayCost: AiRunDayCost;
    /** What this run's calls have cost so far. */
    spend: AiSpend;
    stopping: boolean;
    canStop: boolean;
    canOpenWindow: boolean;
}

export interface AiEndedJob {
    name: string;
    endedAt: number;
    outcome: AiJobOutcome;
    /** Why a run stopped itself, in the words the author was shown. */
    message?: string;
    /** Why a run stopped itself; the panel offers the fix that fits it. */
    reason?: BatchStopReason;
    /** What the run's calls cost on the day its latest priced call came back. */
    dayCost: AiRunDayCost;
    /** What the run's calls cost. */
    spend: AiSpend;
}

export interface AiJobHandle {
    readonly id: number;
    /** The run is now on this scene, question or pass (1-based). */
    setProgress(current: number, total?: number): void;
    /** Stop was asked; the run is finishing what it has in hand. */
    markStopping(): void;
    /** The run is over. Calling it again does nothing. */
    end(outcome: AiJobOutcome, message?: string, reason?: BatchStopReason): void;
}

interface JobRecord extends AiJobSnapshot {
    model?: string;
    log?: string;
    row?: HistoryRun;
    features: readonly string[];
    stop?: () => void;
    openWindow?: () => void;
}

export class AiActivity {
    private readonly jobs = new Map<number, JobRecord>();
    private readonly listeners = new Set<() => void>();
    private nextId = 1;
    /** A request on its way. Its name is the feature's on-screen name; a feature with none has no name. */
    private readonly pending = new WeakMap<readonly AiRunTotals[], { job?: JobRecord; name: string | null; model?: string; startedAt: number }>();
    /** The history row of each job that has ended, for a log written after the end. */
    private readonly endedRows = new Map<number, HistoryRun>();
    private lastEnded: AiEndedJob | null = null;
    private unseenStop: AiEndedJob | null = null;
    /** Today's total, and the day it belongs to. */
    private day: { key: string; spend: AiSpend } | null = null;

    /** Without a store, today's total lasts until the plugin unloads. */
    constructor(
        private readonly now: () => number = () => Date.now(),
        private readonly store?: AiSpendStore,
        readonly history = new AiHistory()
    ) { }

    private permission = new AbortController();

    /** Queued work must retain the permission it started under. */
    get permissionSignal(): AbortSignal {
        return this.permission.signal;
    }

    revokePermission(): void {
        const previous = this.permission;
        this.permission = new AbortController();
        previous.abort();
    }

    begin(options: AiJobOptions): AiJobHandle {
        const id = this.nextId++;
        const total = typeof options.total === 'number' && options.total > 0 ? options.total : null;
        this.jobs.set(id, {
            id,
            name: options.name,
            unit: options.unit ?? 'scene',
            features: options.features,
            startedAt: this.now(),
            current: 0,
            total,
            callsSent: 0,
            spend: emptySpend(),
            dayCost: { day: localDay(this.now()), costUSD: 0 },
            stopping: false,
            canStop: !!options.stop,
            canOpenWindow: !!options.openWindow,
            stop: options.stop,
            openWindow: options.openWindow
        });
        const permission = this.permissionSignal;
        const revoke = () => {
            if (!this.jobs.get(id)?.stopping) (options.onPermissionRevoked ?? options.stop)?.();
        };
        permission.addEventListener('abort', revoke, { once: true });
        this.emit();
        return {
            id,
            setProgress: (current, nextTotal) => {
                const job = this.jobs.get(id);
                if (!job) return;
                if (typeof nextTotal === 'number' && nextTotal > 0) job.total = nextTotal;
                const ceiling = job.total ?? Number.POSITIVE_INFINITY;
                job.current = Math.max(0, Math.min(current, ceiling));
                this.emit();
            },
            markStopping: () => {
                const job = this.jobs.get(id);
                if (!job || job.stopping) return;
                job.stopping = true;
                this.emit();
            },
            end: (outcome, message, reason) => {
                const job = this.jobs.get(id);
                if (!job) return;
                permission.removeEventListener('abort', revoke);
                this.jobs.delete(id);
                const ended: AiEndedJob = { name: job.name, endedAt: this.now(), outcome, message, reason, spend: job.spend, dayCost: job.dayCost };
                this.currentDay();
                // Only feature metadata goes into history. Stop messages may contain provider text.
                job.row = {
                    name: job.name, model: job.model, log: job.log, startedAt: job.startedAt,
                    endedAt: ended.endedAt, outcome, ...job.spend
                };
                this.history.finish(job.row);
                this.endedRows.set(id, job.row);
                this.lastEnded = ended;
                if (outcome === 'stoppedItself') this.unseenStop = ended;
                this.emit();
            }
        };
    }

    /**
     * The latest summary written by this specific job, never a content log.
     * A failed run often writes its log after it has ended: the row it left
     * in history takes the link then.
     */
    linkLog(id: number | undefined, path: string): void {
        if (id === undefined) return;
        const job = this.jobs.get(id);
        if (job) {
            job.log = path;
            return;
        }
        const row = this.endedRows.get(id);
        if (!row) return;
        row.log = path;
        this.history.changed(row);
        this.emit();
    }

    /** The returned array also identifies individual requests without a batch owner. */
    async localRequest<T>(feature: string, id: number, model: string, send: () => Promise<T>): Promise<T> {
        const call = this.noteCallSent(feature, id, model);
        try {
            return await send();
        } finally {
            this.noteCallFinished(call, { kind: 'local' });
        }
    }

    noteCallSent(feature: string, id?: number, model?: string): AiRunTotals[] {
        const candidate = id === undefined ? undefined : this.jobs.get(id);
        const job = candidate?.features.includes(feature) ? candidate : undefined;
        const totals: AiRunTotals[] = [];
        this.pending.set(totals, { job, name: featureName(feature), model, startedAt: this.now() });
        if (job) {
            job.callsSent++;
            job.model = model ?? job.model;
            totals.push({ spend: job.spend, dayCost: job.dayCost });
            this.emit();
        }
        return totals;
    }

    noteCallFinished(runTotals: readonly AiRunTotals[], cost: AiCallCost, failed = false): void {
        const today = this.currentDay();
        const call = this.pending.get(runTotals);
        this.pending.delete(runTotals);
        const charged = addCallCost(today.spend, cost);
        for (const run of runTotals) addCallToRun(run, cost, today.key);
        const row = call?.job?.row;
        if (row && call?.job) {
            Object.assign(row, call.job.spend);
            this.history.changed(row);
        }
        // A request outside a job gets a row of its own, under the name the
        // author knows it by. One with no such name is counted in the day only.
        let single: HistoryRun | undefined;
        if (call && !call.job && call.name) {
            single = {
                name: call.name, model: call.model, startedAt: call.startedAt, endedAt: this.now(),
                outcome: failed || cost.kind === 'refused' ? 'failed' : 'finished', ...emptySpend()
            };
            addCallCost(single, cost);
        }
        this.history.reply(today.key, today.spend, single);
        if (!charged) {
            this.emit();
            return;
        }
        this.emit();
        // Last: a save that fails leaves the totals right until the plugin unloads.
        this.store?.save({ schemaVersion: 1, day: today.key, ...today.spend });
    }

    /** What AI calls from this vault on this computer have cost today. */
    today(): AiSpend {
        return { ...this.currentDay().spend };
    }

    /** A new local day starts at nothing. */
    private currentDay(): { key: string; spend: AiSpend } {
        const key = localDay(this.now());
        if (this.day?.key !== key) this.day = { key, spend: readStoredDay(this.readStore(), key) };
        this.history.startDay(key, this.day.spend);
        return this.day;
    }

    /** A total that cannot be read is treated like one that is not there. */
    private readStore(): unknown {
        try {
            return this.store?.load();
        } catch (error) {
            console.error('[Radial Timeline] Could not read today\'s AI spend.', error);
            return null;
        }
    }

    running(): AiJobSnapshot[] {
        return [...this.jobs.values()].map(job => ({
            id: job.id,
            name: job.name,
            unit: job.unit,
            startedAt: job.startedAt,
            current: job.current,
            total: job.total,
            callsSent: job.callsSent,
            spend: { ...job.spend },
            dayCost: { ...job.dayCost },
            stopping: job.stopping,
            canStop: job.canStop,
            canOpenWindow: job.canOpenWindow
        }));
    }

    /** The most recent run that ended, for "Last: Gossamer, 4 minutes ago." */
    last(): AiEndedJob | null {
        return this.lastEnded;
    }

    /** A run that stopped itself and has not been looked at yet. */
    unseen(): AiEndedJob | null {
        return this.unseenStop;
    }

    /** The author opened the panel: the stop has been seen. */
    markSeen(): void {
        if (!this.unseenStop) return;
        this.unseenStop = null;
        this.emit();
    }

    requestStop(id: number): void {
        const job = this.jobs.get(id);
        if (!job || job.stopping) return;
        job.stop?.();
    }

    openWindow(id: number): void {
        this.jobs.get(id)?.openWindow?.();
    }

    onChange(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    private emit(): void {
        for (const listener of [...this.listeners]) listener();
    }
}
