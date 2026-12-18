/*
 * What an AI call cost, for the AI activity panel. A call is priced from the
 * provider's token report. A call the plugin cannot price is counted as
 * "not known", never as $0. Local and refused calls cost nothing.
 */
import { describe, expect, it, vi } from 'vitest';
import { AiActivity } from './aiActivity';
import { describeJobLine, describeLastJob, describeToday } from './aiActivityText';
import { costOfCall, costOfFailedCall, localDay, readStoredDay, type StoredAiSpendDay } from './aiSpend';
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
});

describe('what a run and a day have cost', () => {
    it('adds each call to the run that sent it and to today, and says so in the panel', () => {
        const { activity, now } = record();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        runtime.setProgress(2);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'priced', costUSD: 0.02 });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'priced', costUSD: 0.022 });
        const [first, second] = activity.running();
        expect(first.spend).toEqual({ costUSD: expect.closeTo(0.042), pricedCalls: 2, unknownCalls: 0 });
        expect(second.spend).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(describeJobLine(first)).toBe('Scene 2 of 12. 2 calls sent. $0.042 so far.');
        // A run that has cost nothing says nothing about cost.
        expect(describeJobLine(second)).toBe('Starting.');
        expect(describeToday(activity.today())).toBe('Today in this vault, on this computer: $0.042 in 2 calls.');

        runtime.end('finished');
        expect(describeLastJob(activity.last()!, now())).toBe('Last: Runtime AI, just now. Finished. $0.042 in 2 calls.');
    });

    it('counts a call of unknown cost, and never adds it as $0', () => {
        const { activity } = record();
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 }).setProgress(1);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'unknown' });
        expect(describeJobLine(activity.running()[0])).toBe('Scene 1 of 12. 1 call sent. The cost of 1 call is not known.');
        expect(describeToday(activity.today())).toBe('Today in this vault, on this computer: The cost of 1 call is not known.');
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'priced', costUSD: 1.5 });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'unknown' });
        expect(describeJobLine(activity.running()[0])).toBe('Scene 1 of 12. 3 calls sent. $1.50 so far. The cost of 2 calls is not known.');
        expect(describeToday(activity.today())).toBe('Today in this vault, on this computer: $1.50 in 1 call. The cost of 2 calls is not known.');
    });

    it('local and refused calls leave the totals as they are, and nothing is saved', () => {
        const { activity, saved } = record();
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 }).setProgress(1);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'local' });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI'), { kind: 'refused' });
        expect(describeJobLine(activity.running()[0])).toBe('Scene 1 of 12. 2 calls sent.');
        expect(describeToday(activity.today())).toBe('');
        expect(saved).toEqual([]);
    });

    it('a call that comes back after its run was stopped still counts, for the run and for today', () => {
        const { activity, now } = record();
        const job = activity.begin({ name: 'Inquiry', features: ['Inquiry'], unit: 'pass', total: 3 });
        activity.noteCallFinished(activity.noteCallSent('Inquiry'), { kind: 'priced', costUSD: 0.31 });
        // Pass 2 is out when the author presses Stop. It is cut off a moment later.
        const sent = activity.noteCallSent('Inquiry');
        job.end('stopped');
        expect(describeLastJob(activity.last()!, now())).toBe('Last: Inquiry, just now. Stopped. $0.310 in 1 call.');
        activity.noteCallFinished(sent, { kind: 'unknown' });
        expect(describeLastJob(activity.last()!, now())).toBe('Last: Inquiry, just now. Stopped. $0.310 in 1 call. The cost of 1 call is not known.');
        expect(activity.today()).toEqual({ costUSD: 0.31, pricedCalls: 1, unknownCalls: 1 });
    });

    it('two runs keep their own totals, and a later run does not inherit an earlier one\'s late call', () => {
        const { activity } = record();
        const first = activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        const sent = activity.noteCallSent('Gossamer');
        first.end('stopped');
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        activity.noteCallFinished(sent, { kind: 'priced', costUSD: 0.3 });
        expect(activity.running()[0].spend).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(activity.today().pricedCalls).toBe(1);
    });

    it('a call no run on the icon sent still counts for today', () => {
        const { activity } = record();
        activity.noteCallFinished(activity.noteCallSent('TimelineAuditAI'), { kind: 'priced', costUSD: 0.05 });
        expect(describeToday(activity.today())).toBe('Today in this vault, on this computer: $0.050 in 1 call.');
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
        expect(describeToday(second.activity.today())).toBe('');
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
        activity.onChange(() => { shown = describeToday(activity.today()); });
        // The AI client catches this, so the paid answer still reaches the run.
        expect(() => activity.noteCallFinished([], { kind: 'priced', costUSD: 0.2 })).toThrow('storage unavailable');
        expect(shown).toBe('Today in this vault, on this computer: $0.200 in 1 call.');
        expect(activity.today().costUSD).toBe(0.2);
    });
});
