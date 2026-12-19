/*
 * What an AI call cost, for the AI activity panel. A call is priced from the
 * provider's token report. A call the plugin cannot price is counted as
 * "not known", never as $0. Local and refused calls cost nothing.
 */
import { describe, expect, it, vi } from 'vitest';
import { AiActivity } from './aiActivity';
import { buildTodayView, describeJobLine, describeLastJob } from './aiActivityText';
import { costOfCall as costOfCallWith, costOfFailedCall as costOfFailedCallWith, localDay, readStoredDay, type StoredAiSpendDay } from './aiSpend';
import { runUsageCost } from '../log';
import { getActivePricingTable } from '../cost/providerPricing';
import type { ProviderExecutionResult } from '../types';

/** A real priced Anthropic model, whichever the pricing table lists first. */
const anthropicModel = Object.keys(getActivePricingTable().anthropic)[0];
const anthropicUsage = { input_tokens: 12_000, output_tokens: 800 };

function execution(over: Partial<ProviderExecutionResult>): ProviderExecutionResult {
    return {
        success: true, content: '{}', responseData: null, aiStatus: 'success',
        aiProvider: 'anthropic', aiModelRequested: anthropicModel, aiModelResolved: anthropicModel, ...over
    };
}

/** The usual call: one request, and it reached the provider. */
const reached = { ended: 1, connected: 1 };
const costOfCall = (provider: string, result: ProviderExecutionResult) => costOfCallWith(provider, result, reached);
const costOfFailedCall = (provider: string, error: unknown) => costOfFailedCallWith(provider, error, reached);

/** 9 a.m. local time on a day, and the same time the next day. */
const morning = new Date(2026, 11, 17, 9, 0, 0).getTime();
const DAY_MS = 24 * 60 * 60_000;

function record(stored: unknown = null) {
    let now = morning;
    const saved: StoredAiSpendDay[] = [];
    const store = { load: () => saved.length ? saved[saved.length - 1] : stored, save: (day: StoredAiSpendDay) => { saved.push(day); } };
    const activity = new AiActivity(() => now, store);
    return { activity, saved, store, advance: (ms: number) => { now += ms; }, now: () => now };
}

/** Today's block as the panel words it: the total, then the calls line. */
function todayLine(activity: AiActivity): string {
    const view = buildTodayView(activity.today(), activity.running(), activity.last(), morning);
    return view ? `${view.total} ${view.calls}` : '';
}

describe('today\'s bar: one run as a part of the day', () => {
    /** The bar as the panel draws it: the ended run is the one on the "Last:" line. */
    const bar = (r: ReturnType<typeof record>) => {
        const running = r.activity.running();
        const ended = r.activity.unseen() ?? (running.length === 0 ? r.activity.last() : null); // SAFE: the panel's own rule for the run it names
        const view = buildTodayView(r.activity.today(), running, ended, r.now());
        return view ? view.bar : 'no block';
    };
    const HOUR_MS = 60 * 60_000;

    it('the only run of the day is the whole bar', () => {
        const r = record();
        const job = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 14 });
        // Nothing has come back yet: there is no cost, so no block at all.
        expect(bar(r)).toBe('no block');
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.021 });
        expect(bar(r)).toEqual({ run: 'This run $0.021', runPercent: 100, rest: null });
    });

    it('a later run is its share of the day, beside the rest of today', () => {
        const r = record();
        r.activity.noteCallFinished(r.activity.noteCallSent('Gossamer'), { kind: 'priced', costUSD: 0.0076 });
        // Costs today and no run in view: one plain block would say nothing.
        expect(bar(r)).toBeNull();
        const job = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6 });
        // The run holds its place before its first cost, so the bar does not push Stop away later.
        expect(bar(r)).toEqual({ run: null, runPercent: 0, rest: 'Rest of today $0.0076' });
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.0045 });
        expect(bar(r)).toEqual({ run: 'This run $0.0045', runPercent: 37, rest: 'Rest of today $0.0076' });
        job.end('finished');
        expect(bar(r)).toEqual({ run: 'Last run $0.0045', runPercent: 37, rest: 'Rest of today $0.0076' });
        expect(todayLine(r.activity)).toBe('$0.012 2 calls in this vault, on this computer.');
        // A call no run sent, after the last run: it is the rest of today, not "earlier".
        r.activity.noteCallFinished(r.activity.noteCallSent('TimelineAuditAI'), { kind: 'priced', costUSD: 0.0045 });
        expect(bar(r)).toEqual({ run: 'Last run $0.0045', runPercent: 27, rest: 'Rest of today $0.012' });
    });

    it('a call that comes back after its run was stopped grows that run\'s part', () => {
        const r = record();
        r.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.3 });
        const job = r.activity.begin({ name: 'Inquiry', features: ['Inquiry'], total: 3 });
        r.activity.noteCallFinished(r.activity.noteCallSent('Inquiry', job.id), { kind: 'priced', costUSD: 0.1 });
        const sent = r.activity.noteCallSent('Inquiry', job.id);
        job.end('stopped');
        expect(bar(r)).toEqual({ run: 'Last run $0.100', runPercent: 25, rest: 'Rest of today $0.300' });
        r.activity.noteCallFinished(sent, { kind: 'priced', costUSD: 0.2 });
        expect(bar(r)).toEqual({ run: 'Last run $0.300', runPercent: 50, rest: 'Rest of today $0.300' });
    });

    it('neither part shrinks out of sight', () => {
        const small = record();
        small.activity.noteCallFinished([], { kind: 'priced', costUSD: 5 });
        const smallJob = small.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        small.activity.noteCallFinished(small.activity.noteCallSent('RuntimeAI', smallJob.id), { kind: 'priced', costUSD: 0.002 });
        expect(bar(small)).toEqual({ run: 'This run $0.0020', runPercent: 4, rest: 'Rest of today $5.00' });

        const large = record();
        large.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.002 });
        const largeJob = large.activity.begin({ name: 'Inquiry', features: ['Inquiry'] });
        large.activity.noteCallFinished(large.activity.noteCallSent('Inquiry', largeJob.id), { kind: 'priced', costUSD: 5 });
        expect(bar(large)).toEqual({ run: 'This run $5.00', runPercent: 96, rest: 'Rest of today $0.0020' });
    });

    it('several runs at once are one part, named as running now', () => {
        const r = record();
        r.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.5 });
        const runtime = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        const gossamer = r.activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'priced', costUSD: 0.2 });
        r.activity.noteCallFinished(r.activity.noteCallSent('Gossamer', gossamer.id), { kind: 'priced', costUSD: 0.3 });
        expect(bar(r)).toEqual({ run: 'Running now $0.500', runPercent: 50, rest: 'Rest of today $0.500' });
    });

    it('two runs of the same feature count one paid call exactly once', () => {
        const r = record();
        r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        const owner = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', owner.id), { kind: 'priced', costUSD: 0.5 });
        expect(r.activity.running().map(job => job.spend.costUSD)).toEqual([0, 0.5]);
        expect(r.activity.today().costUSD).toBe(0.5);
        expect(bar(r)).toEqual({ run: 'Running now $0.500', runPercent: 100, rest: null });
    });

    it('the bar names the run on the Last line: one that stopped itself and has not been looked at', () => {
        const r = record();
        const summary = r.activity.begin({ name: 'Summary refresh', features: ['SummaryRefresh'], total: 9 });
        r.activity.noteCallFinished(r.activity.noteCallSent('SummaryRefresh', summary.id), { kind: 'priced', costUSD: 0.31 });
        summary.end('stoppedItself', 'Stopped: the spending cap was reached.', 'spend_cap');
        const gossamer = r.activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('Gossamer', gossamer.id), { kind: 'priced', costUSD: 0.05 });
        gossamer.end('finished');
        // The panel still says "Last: Summary refresh … Stopped itself. $0.310", so the bar shows that run.
        expect(r.activity.unseen()?.name).toBe('Summary refresh');
        expect(bar(r)).toEqual({ run: 'Last run $0.310', runPercent: 86, rest: 'Rest of today $0.050' });
        r.activity.markSeen();
        expect(bar(r)).toEqual({ run: 'Last run $0.050', runPercent: 14, rest: 'Rest of today $0.310' });
    });

    it('a run from last night is no part of today, even a few hours later', () => {
        const r = record();
        r.advance(14 * HOUR_MS);
        const job = r.activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('Gossamer', job.id), { kind: 'priced', costUSD: 0.3 });
        job.end('finished');
        // 11 p.m. to 1 a.m.
        r.advance(2 * HOUR_MS);
        r.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.1 });
        expect(bar(r)).toBeNull();
    });

    it('a run that crosses midnight is drawn with what it has cost today, not all it has cost', () => {
        const r = record();
        r.advance(14 * HOUR_MS);
        const runtime = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 200 });
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'priced', costUSD: 4 });
        r.advance(2 * HOUR_MS);
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'priced', costUSD: 0.5 });
        // Another run's spend today is not this run's.
        r.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.3 });
        expect(r.activity.today().costUSD).toBe(0.8);
        expect(bar(r)).toEqual({ run: 'This run $0.500', runPercent: 63, rest: 'Rest of today $0.300' });
        // Its line still says all it has cost.
        expect(describeJobLine(r.activity.running()[0])).toBe('Waiting for the reply. 2 calls sent. $4.50 so far.');
        runtime.end('finished');
        expect(bar(r)).toEqual({ run: 'Last run $0.500', runPercent: 63, rest: 'Rest of today $0.300' });
    });

    it('a run whose last cost came before midnight, ended after it, is no part of today', () => {
        const r = record();
        r.advance(14 * HOUR_MS + 58 * 60_000);
        const job = r.activity.begin({ name: 'Inquiry', features: ['Inquiry'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('Inquiry', job.id), { kind: 'priced', costUSD: 5 });
        r.advance(4 * 60_000);
        job.end('finished');
        r.advance(9 * HOUR_MS);
        r.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.3 });
        expect(bar(r)).toBeNull();
        expect(todayLine(r.activity)).toBe('$0.300 1 call in this vault, on this computer.');
    });

    it('a run whose calls could not be priced holds its place, then is no part of the day', () => {
        const r = record();
        r.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.1 });
        const job = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', job.id), { kind: 'unknown' });
        expect(bar(r)).toEqual({ run: null, runPercent: 0, rest: 'Rest of today $0.100' });
        job.end('finished');
        expect(bar(r)).toBeNull();
        expect(todayLine(r.activity)).toBe('$0.100 1 call in this vault, on this computer. The cost of 1 call is not known.');
    });

    it('a day with only calls of unknown cost has no bar, and still says where it counts', () => {
        const r = record();
        const job = r.activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        r.activity.noteCallFinished(r.activity.noteCallSent('RuntimeAI', job.id), { kind: 'unknown' });
        expect(bar(r)).toBeNull();
        expect(todayLine(r.activity)).toBe('Not known In this vault, on this computer. The cost of 1 call is not known.');
    });
});

describe('what one AI call cost', () => {
    it('prices a call from its token report, with the pricing the run logs use', () => {
        const cost = costOfCall('anthropic', execution({ responseData: { usage: anthropicUsage } }));
        const expected = runUsageCost('anthropic', anthropicModel, { inputTokens: 12_000, outputTokens: 800 });
        expect(expected).toBeGreaterThan(0);
        expect(cost).toEqual({ kind: 'priced', costUSD: expected });
    });

    it('a failed answer that used tokens is still priced: it was paid for', () => {
        const cost = costOfCall('anthropic', execution({
            success: false, content: null, aiStatus: 'rejected', aiReason: 'truncated', responseData: { usage: anthropicUsage }
        }));
        expect(cost.kind).toBe('priced');
    });

    it('a local model costs nothing, with or without a token report', () => {
        expect(costOfCall('ollama', execution({ aiProvider: 'ollama', responseData: { usage: { prompt_tokens: 900, completion_tokens: 40 } } })))
            .toEqual({ kind: 'local' });
        expect(costOfFailedCall('ollama', new Error('connection refused'))).toEqual({ kind: 'local' });
    });

    it('a call the provider answered with an error status costs nothing', () => {
        const refusals = [['auth', 401], ['auth', 403], ['rate_limit', 429], ['rejected', 400], ['unavailable', 500], ['unavailable', 529]] as const;
        for (const [aiStatus, httpStatus] of refusals) {
            expect(costOfCall('openai', execution({
                success: false, content: null, aiStatus, responseData: { error: { message: 'no' } }, diagnostics: { httpStatus }
            }))).toEqual({ kind: 'refused' });
        }
        expect(costOfFailedCall('anthropic', Object.assign(new Error('Too many requests'), { status: 429 }))).toEqual({ kind: 'refused' });
    });

    it('does not call a cost $0 when it cannot know it', () => {
        // A model the plugin has no price for.
        expect(costOfCall('anthropic', execution({ aiModelRequested: 'unlisted-model', aiModelResolved: 'unlisted-model', responseData: { usage: anthropicUsage } })))
            .toEqual({ kind: 'unknown' });
        // An answer with no token report.
        expect(costOfCall('anthropic', execution({ responseData: {}, diagnostics: { httpStatus: 200 } }))).toEqual({ kind: 'unknown' });
        // A blocked Gemini answer reports the prompt's tokens and no output count.
        expect(costOfCall('google', execution({
            aiProvider: 'google', success: false, content: null, aiStatus: 'rejected',
            responseData: { usageMetadata: { promptTokenCount: 90_000 } }, diagnostics: { httpStatus: 200 }
        }))).toEqual({ kind: 'unknown' });
        // The provider may have done the work before the wait ran out, or before Stop.
        expect(costOfCall('anthropic', execution({ success: false, content: null, aiStatus: 'timeout', diagnostics: { httpStatus: 504 } }))).toEqual({ kind: 'unknown' });
        expect(costOfCall('anthropic', execution({ success: false, content: null, aiStatus: 'rejected', aiReason: 'cancelled' }))).toEqual({ kind: 'unknown' });
        expect(costOfFailedCall('anthropic', new Error('AI request cancelled'))).toEqual({ kind: 'unknown' });
        // The connection dropped while the answer was coming: the provider bills what it wrote.
        expect(costOfFailedCall('anthropic', new Error('Provider response connection ended before completion.'))).toEqual({ kind: 'unknown' });
        expect(costOfFailedCall('openai', new Error('socket hang up'))).toEqual({ kind: 'unknown' });
        expect(costOfCall('anthropic', execution({ success: false, content: null, aiStatus: 'unavailable' }))).toEqual({ kind: 'unknown' });
    });

    it('a call that never connected costs nothing: nothing was sent', () => {
        // Offline: the provider's name does not resolve, so no request is written.
        const neverConnected = { ended: 1, connected: 0 };
        const failed = execution({ success: false, content: null, aiStatus: 'unavailable', responseData: { error: { message: 'getaddrinfo ENOTFOUND api.anthropic.com' } } });
        expect(costOfCallWith('anthropic', failed, neverConnected)).toEqual({ kind: 'refused' });
        expect(costOfFailedCallWith('openai', new Error('getaddrinfo ENOTFOUND api.openai.com'), neverConnected)).toEqual({ kind: 'refused' });
        // One request connected (a Gemini cache was set up) and the next did not: the first may be charged.
        expect(costOfCallWith('google', execution({ ...failed, aiProvider: 'google' }), { ended: 2, connected: 1 })).toEqual({ kind: 'unknown' });
        // No word from the transport is not word that nothing was sent.
        expect(costOfCallWith('anthropic', failed, { ended: 0, connected: 0 })).toEqual({ kind: 'unknown' });
        expect(costOfFailedCallWith('anthropic', new Error('AI request cancelled'), { ended: 0, connected: 0 })).toEqual({ kind: 'unknown' });
    });
});

describe('what a run and a day have cost', () => {
    it('adds each call to the run that sent it and to today, and says so in the panel', () => {
        const { activity, now } = record();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        runtime.setProgress(2);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'priced', costUSD: 0.02 });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'priced', costUSD: 0.022 });
        const [first, second] = activity.running();
        expect(first.spend).toEqual({ costUSD: expect.closeTo(0.042), pricedCalls: 2, unknownCalls: 0 });
        expect(second.spend).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(describeJobLine(first)).toBe('Scene 2 of 12. 2 calls sent. $0.042 so far.');
        // A run that has cost nothing says nothing about cost.
        expect(describeJobLine(second)).toBe('Starting.');
        expect(todayLine(activity)).toBe('$0.042 2 calls in this vault, on this computer.');

        runtime.end('finished');
        expect(describeLastJob(activity.last()!, now())).toBe('Last: Runtime AI, just now. Finished. $0.042 in 2 calls.');
    });

    it('counts a call of unknown cost, and never adds it as $0', () => {
        const { activity } = record();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        runtime.setProgress(1);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'unknown' });
        expect(describeJobLine(activity.running()[0])).toBe('Scene 1 of 12. 1 call sent. The cost of 1 call is not known.');
        expect(todayLine(activity)).toBe('Not known In this vault, on this computer. The cost of 1 call is not known.');
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'priced', costUSD: 1.5 });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'unknown' });
        expect(describeJobLine(activity.running()[0])).toBe('Scene 1 of 12. 3 calls sent. $1.50 so far. The cost of 2 calls is not known.');
        expect(todayLine(activity)).toBe('$1.50 1 call in this vault, on this computer. The cost of 2 calls is not known.');
    });

    it('local and refused calls leave the totals as they are, and nothing is saved', () => {
        const { activity, saved } = record();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        runtime.setProgress(1);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'local' });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', runtime.id), { kind: 'refused' });
        expect(describeJobLine(activity.running()[0])).toBe('Scene 1 of 12. 2 calls sent.');
        expect(todayLine(activity)).toBe('');
        expect(saved).toEqual([]);
    });

    it('a call that comes back after its run was stopped still counts, for the run and for today', () => {
        const { activity, now } = record();
        const job = activity.begin({ name: 'Inquiry', features: ['Inquiry'], unit: 'pass', total: 3 });
        activity.noteCallFinished(activity.noteCallSent('Inquiry', job.id), { kind: 'priced', costUSD: 0.31 });
        // Pass 2 is out when the author presses Stop. It is cut off a moment later.
        const sent = activity.noteCallSent('Inquiry', job.id);
        job.end('stopped');
        expect(describeLastJob(activity.last()!, now())).toBe('Last: Inquiry, just now. Stopped. $0.310 in 1 call.');
        activity.noteCallFinished(sent, { kind: 'unknown' });
        expect(describeLastJob(activity.last()!, now())).toBe('Last: Inquiry, just now. Stopped. $0.310 in 1 call. The cost of 1 call is not known.');
        expect(activity.today()).toEqual({ costUSD: 0.31, pricedCalls: 1, unknownCalls: 1 });
    });

    it('two runs keep their own totals, and a later run does not inherit an earlier one\'s late call', () => {
        const { activity } = record();
        const first = activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        const sent = activity.noteCallSent('Gossamer', first.id);
        first.end('stopped');
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        activity.noteCallFinished(sent, { kind: 'priced', costUSD: 0.3 });
        expect(activity.running()[0].spend).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(activity.today().pricedCalls).toBe(1);
    });

    it('a call no run on the icon sent still counts for today', () => {
        const { activity } = record();
        activity.noteCallFinished(activity.noteCallSent('TimelineAuditAI'), { kind: 'priced', costUSD: 0.05 });
        expect(todayLine(activity)).toBe('$0.050 1 call in this vault, on this computer.');
    });

    it('keeps today across a restart, and starts again the next day', () => {
        const first = record();
        first.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.4 });
        first.activity.noteCallFinished([], { kind: 'unknown' });
        const stored = first.saved[first.saved.length - 1];
        expect(stored).toEqual({ schemaVersion: 1, day: localDay(morning), costUSD: 0.4, pricedCalls: 1, unknownCalls: 1 });

        // Obsidian restarts the same day: the total is still there.
        const second = record(stored);
        expect(second.activity.today()).toEqual({ costUSD: 0.4, pricedCalls: 1, unknownCalls: 1 });
        second.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.1 });
        expect(second.activity.today().costUSD).toBeCloseTo(0.5);

        // Left open past midnight: a new day starts at nothing.
        second.advance(DAY_MS);
        expect(todayLine(second.activity)).toBe('');
        second.activity.noteCallFinished([], { kind: 'priced', costUSD: 0.02 });
        expect(second.saved[second.saved.length - 1]).toEqual({
            schemaVersion: 1, day: localDay(morning + DAY_MS), costUSD: 0.02, pricedCalls: 1, unknownCalls: 0
        });
    });

    it('ignores a stored total that is from another day or is not whole', () => {
        const day = localDay(morning);
        const empty = { costUSD: 0, pricedCalls: 0, unknownCalls: 0 };
        expect(readStoredDay(null, day)).toEqual(empty);
        expect(readStoredDay({ schemaVersion: 1, day: '2026-12-16', costUSD: 3, pricedCalls: 9, unknownCalls: 0 }, day)).toEqual(empty);
        expect(readStoredDay({ schemaVersion: 2, day, costUSD: 3, pricedCalls: 9, unknownCalls: 0 }, day)).toEqual(empty);
        expect(readStoredDay({ schemaVersion: 1, day, costUSD: 'lots', pricedCalls: 9, unknownCalls: 0 }, day)).toEqual(empty);
        expect(readStoredDay({ schemaVersion: 1, day, costUSD: 3, pricedCalls: 9, unknownCalls: 0 }, day))
            .toEqual({ costUSD: 3, pricedCalls: 9, unknownCalls: 0 });
    });

    it('a total that cannot be read starts today at nothing, and the panel still opens', () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const activity = new AiActivity(() => morning, { load: () => { throw new Error('storage unavailable'); }, save: () => {} });
        expect(activity.today()).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(logged).toHaveBeenCalledWith('[Radial Timeline] Could not read today\'s AI spend.', expect.any(Error));
        logged.mockRestore();
    });

    it('a total that cannot be saved is still counted and shown before the save fails', () => {
        const activity = new AiActivity(() => morning, { load: () => null, save: () => { throw new Error('storage unavailable'); } });
        let shown = '';
        activity.onChange(() => { shown = todayLine(activity); });
        // The AI client catches this, so the paid answer still reaches the run.
        expect(() => activity.noteCallFinished([], { kind: 'priced', costUSD: 0.2 })).toThrow('storage unavailable');
        expect(shown).toBe('$0.200 1 call in this vault, on this computer.');
        expect(activity.today().costUSD).toBe(0.2);
    });
});
