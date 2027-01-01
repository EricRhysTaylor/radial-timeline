/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { App } from 'obsidian';
import type { AiJobOutcome } from './aiActivity';
import { emptySpend, localDay, type AiSpend } from './aiSpend';

export interface HistoryRun extends AiSpend {
    rowId?: string;
    name: string;
    model?: string;
    startedAt: number;
    endedAt: number;
    outcome: AiJobOutcome;
    log?: string;
}

export interface HistoryDay extends AiSpend {
    day: string;
    requests: number;
    runs: HistoryRun[];
    version?: string;
}

export type HistoryRange = 1 | 7 | 30;
const STORAGE = 'rt.ai-activity.history.v1';
const KEEP_DAYS = 366;

export function shiftDay(day: string, offset: number): string {
    const date = new Date(day + 'T12:00:00');
    date.setDate(date.getDate() + offset);
    return localDay(date.getTime());
}

function validSpend(value: AiSpend): boolean {
    return !!value && [value.costUSD, value.pricedCalls, value.unknownCalls].every(n => Number.isFinite(n) && n >= 0);
}

function validRun(run: HistoryRun): boolean {
    return validSpend(run) && typeof run.name === 'string' && Number.isFinite(run.startedAt)
        && Number.isFinite(run.endedAt) && (!run.model || typeof run.model === 'string')
        && (!run.log || typeof run.log === 'string')
        && ['finished', 'stopped', 'stoppedItself', 'failed'].includes(run.outcome);
}

/**
 * The index holds only dates. A reply writes one day, never a year's worth
 * of runs. Days use local calendar arithmetic, including across DST changes.
 */
export class AiHistory {
    private readonly cache = new Map<string, HistoryDay>();
    private readonly dates = new Set<string>();
    private checkedDay?: string;
    revision = 0;
    unavailable = false;

    constructor(private readonly storage?: Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>) {}

    private load(key: string): unknown {
        try {
            return this.storage?.loadLocalStorage(key);
        } catch {
            this.unavailable = true;
            return null;
        }
    }

    private save(key: string, value: unknown): void {
        try {
            this.storage?.saveLocalStorage(key, value);
        } catch {
            // A full device must never interrupt a run or hide Stop.
            this.unavailable = true;
        }
    }

    startDay(day: string, spend: AiSpend): void {
        if (this.checkedDay === day) return;
        if (!this.checkedDay) {
            const index = this.load(STORAGE);
            if (Array.isArray(index)) {
                for (const key of index) {
                    if (typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key)) this.dates.add(key);
                }
            }
        }
        this.checkedDay = day;
        const first = shiftDay(day, 1 - KEEP_DAYS);
        const originalSize = this.dates.size;
        for (const date of this.dates) {
            if (date >= first) continue;
            this.save(STORAGE + '.' + date, null);
            this.cache.delete(date);
            this.dates.delete(date);
        }
        if (this.dates.size !== originalSize) this.save(STORAGE, [...this.dates]);
        // Carry forward the old Today total without inventing sessions.
        const bucket = this.read(day);
        if (spend.pricedCalls + spend.unknownCalls > bucket.pricedCalls + bucket.unknownCalls) {
            bucket.requests += spend.pricedCalls + spend.unknownCalls - bucket.pricedCalls - bucket.unknownCalls;
            Object.assign(bucket, spend);
            this.write(bucket);
        } else if (bucket.pricedCalls + bucket.unknownCalls > spend.pricedCalls + spend.unknownCalls) {
            // Returning to a previous time zone or recovering a missing Today key.
            spend.costUSD = bucket.costUSD;
            spend.pricedCalls = bucket.pricedCalls;
            spend.unknownCalls = bucket.unknownCalls;
        }
    }

    /** A previous plugin instance can still receive a reply after a reload.
     * Reconcile before adding a delta or editing a row, including on a new day. */
    refresh(day: string, spend?: AiSpend): void {
        if (!this.storage || this.unavailable) return;
        const latest = this.load(STORAGE + '.' + day) as HistoryDay | null; // SAFE: validated before use below
        if (!latest || latest.day !== day || !validSpend(latest) || !Array.isArray(latest.runs)
            || !Number.isSafeInteger(latest.requests) || latest.requests < 0) return;
        const cached = this.cache.get(day);
        if (cached && cached.version === latest.version) return;
        const bucket = { ...latest, runs: latest.runs.filter(validRun) };
        this.cache.set(day, bucket);
        this.dates.add(day);
        if (spend) {
            spend.costUSD = bucket.costUSD;
            spend.pricedCalls = bucket.pricedCalls;
            spend.unknownCalls = bucket.unknownCalls;
        }
        this.revision++;
    }

    private read(day: string): HistoryDay {
        const cached = this.cache.get(day);
        if (cached) return cached;
        const stored = this.dates.has(day) ? this.load(STORAGE + '.' + day) as HistoryDay | null : null; // SAFE: validated below
        const bucket: HistoryDay = stored?.day === day && validSpend(stored) && Number.isSafeInteger(stored.requests)
            && stored.requests >= 0 && Array.isArray(stored.runs)
            ? { ...stored, runs: stored.runs.filter(validRun) }
            : { day, ...emptySpend(), requests: 0, runs: [] };
        this.cache.set(day, bucket);
        return bucket;
    }

    private write(bucket: HistoryDay): void {
        if (!this.dates.has(bucket.day)) {
            const index = this.load(STORAGE);
            if (Array.isArray(index)) {
                for (const key of index) if (typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key)) this.dates.add(key);
            }
            this.dates.add(bucket.day);
            this.save(STORAGE, [...this.dates]);
        }
        bucket.version = crypto.randomUUID();
        this.save(STORAGE + '.' + bucket.day, bucket);
        this.revision++;
    }

    /** Charge the reply once, even when the associated run ended on a different day. */
    reply(day: string, spend: AiSpend, run?: HistoryRun): void {
        const bucket = this.read(day);
        Object.assign(bucket, spend);
        bucket.requests++;
        if (run) bucket.runs.unshift(run);
        this.write(bucket);
    }

    finish(run: HistoryRun): void {
        run.rowId = crypto.randomUUID();
        this.refresh(localDay(run.endedAt));
        const bucket = this.read(localDay(run.endedAt));
        bucket.runs.unshift(run);
        this.write(bucket);
    }

    /** Late replies share the row's spend but never add a second session. */
    changed(run: HistoryRun): void {
        this.refresh(localDay(run.endedAt));
        const bucket = this.read(localDay(run.endedAt));
        const index = bucket.runs.findIndex(item => item === run || (run.rowId && item.rowId === run.rowId));
        if (index < 0) return;
        bucket.runs[index] = run;
        this.write(bucket);
    }

    range(day: string, size: HistoryRange, offset: number): HistoryDay[] {
        return Array.from({ length: Math.min(size, KEEP_DAYS - offset) }, (_, i) => this.read(shiftDay(day, -offset - i)));
    }

    hasEarlier(day: string): boolean {
        return [...this.dates].some(date => date < day);
    }
}
