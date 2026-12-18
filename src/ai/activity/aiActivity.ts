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

import type { BatchStopReason } from '../runtime/batchGuard';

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
    /** AIRunRequest.feature values this run sends; its calls are counted by them. */
    features: readonly string[];
    unit?: AiJobUnit;
    /** How many scenes, questions or passes the run has, when it is counted. */
    total?: number;
    /** Stop asked from the panel. The run owns what Stop means (it may ask first). */
    stop?: () => void;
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
    features: readonly string[];
    stop?: () => void;
    openWindow?: () => void;
}

export class AiActivity {
    private readonly jobs = new Map<number, JobRecord>();
    private readonly listeners = new Set<() => void>();
    private nextId = 1;
    private lastEnded: AiEndedJob | null = null;
    private unseenStop: AiEndedJob | null = null;

    constructor(private readonly now: () => number = () => Date.now()) { }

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
            stopping: false,
            canStop: !!options.stop,
            canOpenWindow: !!options.openWindow,
            stop: options.stop,
            openWindow: options.openWindow
        });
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
                this.jobs.delete(id);
                const ended: AiEndedJob = { name: job.name, endedAt: this.now(), outcome, message, reason };
                this.lastEnded = ended;
                if (outcome === 'stoppedItself') this.unseenStop = ended;
                this.emit();
            }
        };
    }

    /** A delayed send must not migrate to a different run of the same feature. */
    noteCallSent(feature: string, id?: number): void {
        // An unowned request (for example a manual lookup) belongs to no batch.
        const job = id === undefined ? undefined : this.jobs.get(id);
        if (!job?.features.includes(feature)) return;
        job.callsSent++;
        this.emit();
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
