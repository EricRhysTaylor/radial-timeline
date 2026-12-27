/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * What AI calls cost, for the AI activity panel. Each provider call is priced
 * once, where it returns, with the same pricing the run logs use.
 */

import type { App } from 'obsidian';
import { runUsageCost } from '../log';
import type { ProviderExecutionResult } from '../types';
import { extractTokenUsage } from '../usage/providerUsage';

/** What one provider call cost, as far as the plugin can tell. */
export type AiCallCost =
    | { kind: 'priced'; costUSD: number }
    /** A model on this computer: no charge. */
    | { kind: 'local' }
    /** The provider turned the call away before doing the work, or the call never reached it: no charge. */
    | { kind: 'refused' }
    /** A cloud call that may have been charged, with no cost the plugin can work out. */
    | { kind: 'unknown' };

/** A running total. A call of unknown cost is counted, never added as $0. */
export interface AiSpend {
    costUSD: number;
    pricedCalls: number;
    unknownCalls: number;
}

export function emptySpend(): AiSpend {
    return { costUSD: 0, pricedCalls: 0, unknownCalls: 0 };
}

/** What one run's priced calls cost on one local day. A run that crosses midnight starts the new day at nothing. */
export interface AiRunDayCost {
    day: string;
    costUSD: number;
}

/** One run's totals: every call it sent, and the part of their cost that falls on the latest day. */
export interface AiRunTotals {
    spend: AiSpend;
    dayCost: AiRunDayCost;
}

/** Adds a call to a run: to its whole total, and to its cost for the day the call came back on. */
export function addCallToRun(run: AiRunTotals, cost: AiCallCost, day: string): void {
    addCallCost(run.spend, cost);
    if (cost.kind !== 'priced') return;
    if (run.dayCost.day !== day) {
        run.dayCost.day = day;
        run.dayCost.costUSD = 0;
    }
    run.dayCost.costUSD += cost.costUSD;
}

/** What a run has cost on this day: nothing if its calls all came back on another day. */
export function runCostOn(day: string, dayCost: AiRunDayCost): number {
    return dayCost.day === day ? dayCost.costUSD : 0;
}

/** Local and refused calls cost nothing and leave the total as it is. */
export function addCallCost(spend: AiSpend, cost: AiCallCost): boolean {
    if (cost.kind === 'priced') {
        spend.costUSD += cost.costUSD;
        spend.pricedCalls += 1;
        return true;
    }
    if (cost.kind === 'unknown') {
        spend.unknownCalls += 1;
        return true;
    }
    return false;
}

/** The provider gave up waiting: it may have done the work first. */
const TIMEOUT_STATUSES = [408, 504];

/**
 * A call with no full token report. It is free when the provider answered
 * with an error status, or when no connection to the provider was ever open
 * (offline, a name that does not resolve). A dropped connection, a Stop
 * mid-flight or a timeout may all be charged: those are "not known".
 */
function withoutTokenReport(httpStatus: unknown, nothingSent: boolean): AiCallCost {
    const refused = typeof httpStatus === 'number' && httpStatus >= 400 && !TIMEOUT_STATUSES.includes(httpStatus);
    return refused || nothingSent ? { kind: 'refused' } : { kind: 'unknown' };
}

/**
 * What the transport reported for one call: how many requests it made, and
 * how many of them had a connection to the server open.
 */
export interface AiCallRequests {
    ended: number;
    connected: number;
}

/** Requests were tried and none connected. With no report at all, the call may have been sent. */
export function nothingWasSent(requests: AiCallRequests): boolean {
    return requests.ended > 0 && requests.connected === 0;
}

/** The cost of a call that came back, answer or error. */
export function costOfCall(provider: string, execution: ProviderExecutionResult, requests: AiCallRequests): AiCallCost {
    if (provider === 'ollama') return { kind: 'local' };
    const usage = extractTokenUsage(provider, execution.responseData);
    if (usage?.inputTokens === undefined || usage.outputTokens === undefined) {
        const diagnostics = execution.diagnostics as { httpStatus?: unknown } | undefined; // SAFE: untyped provider diagnostics; the status is checked before use
        return withoutTokenReport(diagnostics?.httpStatus, nothingWasSent(requests));
    }
    const cost = runUsageCost(provider, execution.aiModelResolved || execution.aiModelRequested, usage, execution.cacheStatus);
    // Tokens were used on a model the plugin has no price for.
    return typeof cost === 'number' && Number.isFinite(cost) ? { kind: 'priced', costUSD: cost } : { kind: 'unknown' };
}

/** The cost of a call that threw after it left for the provider. */
export function costOfFailedCall(provider: string, error: unknown, requests: AiCallRequests): AiCallCost {
    if (provider === 'ollama') return { kind: 'local' };
    const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined; // SAFE: a thrown value of any shape; the status is checked before use
    return withoutTokenReport(status, nothingWasSent(requests));
}

/** Today's total for this vault on this computer, as it is stored. */
export interface StoredAiSpendDay extends AiSpend {
    schemaVersion: 1;
    /** The local calendar day, YYYY-MM-DD. */
    day: string;
}

export interface AiSpendStore {
    load(): unknown;
    save(day: StoredAiSpendDay): void;
}

const SPEND_TODAY_STORAGE = 'rt.ai-activity.spend-today';

/** Obsidian's storage for this vault on this computer: never synced, so each computer counts its own calls. */
export function vaultSpendStore(app: App): AiSpendStore {
    return {
        load: () => app.loadLocalStorage(SPEND_TODAY_STORAGE) as unknown, // SAFE: untyped JSON; readStoredDay checks every field
        save: day => app.saveLocalStorage(SPEND_TODAY_STORAGE, day)
    };
}

export function localDay(now: number): string {
    const date = new Date(now);
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The stored total, if it is whole and from this day; a new day starts at nothing. */
export function readStoredDay(stored: unknown, day: string): AiSpend {
    const value = stored as Partial<StoredAiSpendDay> | null; // SAFE: Obsidian returns untyped JSON; every field is checked below
    if (!value || value.schemaVersion !== 1 || value.day !== day) return emptySpend();
    if (!isCount(value.costUSD) || !isCount(value.pricedCalls) || !isCount(value.unknownCalls)) return emptySpend();
    return { costUSD: value.costUSD, pricedCalls: value.pricedCalls, unknownCalls: value.unknownCalls };
}
