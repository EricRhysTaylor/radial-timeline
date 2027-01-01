/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { describe, expect, it, vi } from 'vitest';
import { AiActivity } from './aiActivity';
import { AiHistory, shiftDay } from './aiHistory';
import { emptySpend, localDay } from './aiSpend';

function fixture() {
    const data = new Map<string, unknown>();
    const storage = {
        loadLocalStorage: (key: string) => structuredClone(data.get(key)),
        saveLocalStorage: (key: string, value: unknown) => {
            if (value === null) data.delete(key);
            else data.set(key, structuredClone(value));
        }
    };
    let now = new Date(2026, 11, 18, 23, 59).getTime();
    const reload = () => new AiActivity(() => now, {
        load: () => storage.loadLocalStorage('today'), save: value => storage.saveLocalStorage('today', value)
    }, new AiHistory(storage));
    const activity = reload();
    return { activity, data, reload, day: () => localDay(now), advance: (ms: number) => { now += ms; } };
}

describe('Vault-local AI history', () => {
    it('stores a batch once, keeps only its latest summary and excludes stop messages', () => {
        const { activity: a, data, reload, day, advance } = fixture();
        const job = a.begin({ name: 'Pulse', features: ['PulseAnalysis'] });
        for (let i = 0; i < 2; i++) {
            const call = a.noteCallSent('PulseAnalysis', job.id, 'test-model');
            advance(1500);
            a.noteCallFinished(call, { kind: 'priced', costUSD: 0.25 });
            a.linkLog(job.id, 'Radial Timeline/Logs/Pulse/' + i + '.md');
        }
        job.end('stoppedItself', 'private response');
        job.end('failed');
        const restored = reload();
        expect(restored.today().costUSD).toBe(0.5);
        const bucket = restored.history.range(day(), 1, 0)[0];
        expect(bucket.requests).toBe(2);
        expect(bucket.runs).toHaveLength(1);
        expect(bucket.runs[0]).toMatchObject({
            name: 'Pulse', model: 'test-model', costUSD: 0.5, outcome: 'stoppedItself',
            log: 'Radial Timeline/Logs/Pulse/1.md'
        });
        expect(bucket.runs[0].endedAt - bucket.runs[0].startedAt).toBe(3000);
        expect(JSON.stringify([...data])).not.toContain('private response');
    });

    it('merges a late reply and log with jobs written by a reloaded plugin', () => {
        const { activity: old, reload, day } = fixture();
        const job = old.begin({ name: 'Pulse', features: ['PulseAnalysis'] });
        const late = old.noteCallSent('PulseAnalysis', job.id);
        old.noteCallFinished(old.noteCallSent('PulseAnalysis', job.id), { kind: 'priced', costUSD: 1 });
        job.end('stopped');
        const fresh = reload();
        fresh.noteCallFinished(fresh.noteCallSent('TimelineAuditAI'), { kind: 'priced', costUSD: 0.5 });
        old.noteCallFinished(late, { kind: 'priced', costUSD: 0.25 });
        old.linkLog(job.id, 'late.md');
        for (const instance of [fresh, reload()]) {
            expect(instance.today().costUSD).toBe(1.75);
            expect(instance.history.range(day(), 1, 0)[0]).toMatchObject({
                requests: 3, costUSD: 1.75, runs: [{ costUSD: 0.5 }, { costUSD: 1.25, log: 'late.md' }]
            });
        }
    });

    it('counts a late reply on its return day and updates only its own stopped run', () => {
        const { activity: a, day, advance, reload } = fixture();
        const old = a.begin({ name: 'Inquiry', features: ['Inquiry'] });
        const late = a.noteCallSent('Inquiry', old.id);
        old.end('stopped');
        advance(120000);
        const next = a.begin({ name: 'Inquiry', features: ['Inquiry'] });
        a.noteCallFinished(late, { kind: 'priced', costUSD: 0.3 });
        next.end('finished');
        const restored = reload();
        restored.today();
        const [today, yesterday] = restored.history.range(day(), 7, 0);
        expect(today).toMatchObject({ requests: 1, costUSD: 0.3, runs: [{ costUSD: 0 }] });
        expect(yesterday).toMatchObject({ requests: 0, costUSD: 0, runs: [{ costUSD: 0.3, outcome: 'stopped' }] });
    });

    it('keeps individual and refused requests separate from the running job and unknown costs separate from free ones', () => {
        const { activity: a, day } = fixture();
        const job = a.begin({ name: 'Pulse', features: ['PulseAnalysis'] });
        a.noteCallFinished(a.noteCallSent('TimelineAuditAI', job.id), { kind: 'unknown' }, true);
        a.noteCallFinished(a.noteCallSent('TimelineAuditAI'), { kind: 'refused' });
        a.noteCallFinished(a.noteCallSent('PulseAnalysis', job.id), { kind: 'local' });
        job.end('finished');
        const [bucket] = a.history.range(day(), 1, 0);
        expect(bucket).toMatchObject({ requests: 3, costUSD: 0, unknownCalls: 1, pricedCalls: 0 });
        expect(bucket.runs.map(run => [run.outcome, run.unknownCalls])).toEqual([['finished', 0], ['failed', 0], ['failed', 1]]);
    });

    it('names a request outside a job as the author knows the feature, and gives one with no such name no row', () => {
        const { activity: a, data, day } = fixture();
        a.noteCallFinished(a.noteCallSent('TimelineAuditAI', undefined, 'test-model'), { kind: 'priced', costUSD: 0.002 });
        a.noteCallFinished(a.noteCallSent('NoNameOnScreen'), { kind: 'priced', costUSD: 0.001 });
        const [bucket] = a.history.range(day(), 1, 0);
        // Both are counted and charged to the day; only the named one is a row.
        expect(bucket).toMatchObject({ requests: 2, pricedCalls: 2 });
        expect(bucket.costUSD).toBeCloseTo(0.003);
        expect(bucket.runs.map(run => run.name)).toEqual(['Timeline audit']);
        expect(JSON.stringify([...data])).not.toMatch(/TimelineAuditAI|NoNameOnScreen/);
    });

    it('links a log written after its job ended to that job’s row, and saves it', () => {
        const { activity: a, day, reload } = fixture();
        const failed = a.begin({ name: 'Gossamer', features: ['Gossamer'] });
        const other = a.begin({ name: 'Pulse', features: ['PulseAnalysis'] });
        failed.end('failed');
        other.end('finished');
        const redraw = vi.fn();
        a.onChange(redraw);
        a.linkLog(failed.id, 'Radial Timeline/Logs/Gossamer/failed.md');
        // The open panel draws the arrow at once.
        expect(redraw).toHaveBeenCalledOnce();
        const restored = reload();
        restored.today();
        expect(restored.history.range(day(), 1, 0)[0].runs.map(run => [run.name, run.log])).toEqual([
            ['Pulse', undefined],
            ['Gossamer', 'Radial Timeline/Logs/Gossamer/failed.md']
        ]);
    });

    it('carries over a pre-update total without inventing rows or doubling the count on reload', () => {
        const { data, day, reload } = fixture();
        data.set('today', { schemaVersion: 1, day: day(), costUSD: 1, pricedCalls: 2, unknownCalls: 1 });
        for (let i = 0; i < 2; i++) {
            const a = reload();
            a.today();
            expect(a.history.range(day(), 1, 0)[0]).toMatchObject({ requests: 3, costUSD: 1, runs: [] });
        }
    });

    it('pages by calendar date and removes expired rows from storage and memory', () => {
        const { activity: a, day, advance, data } = fixture();
        expect(shiftDay('2024-03-01', -1)).toBe('2024-02-29');
        a.noteCallFinished(a.noteCallSent('TimelineAuditAI'), { kind: 'local' });
        expect(JSON.stringify([...data])).toContain('Timeline audit');
        advance(365 * 86400000);
        a.today();
        expect(a.history.hasEarlier(shiftDay(day(), -29))).toBe(true);
        expect(a.history.range(day(), 30, 360)).toHaveLength(6);
        expect(a.history.range(day(), 30, 360)[5].requests).toBe(1);
        advance(86400000);
        a.today();
        expect(a.history.hasEarlier(day())).toBe(false);
        expect(JSON.stringify([...data])).not.toContain('Timeline audit');
        expect(a.history.range(day(), 30, 360)[5].requests).toBe(0);
    });

    it('keeps the panel usable when local storage fails', () => {
        const fail = () => { throw new Error('quota'); };
        const history = new AiHistory({ loadLocalStorage: fail, saveLocalStorage: fail });
        history.startDay('2026-11-10', emptySpend());
        history.reply('2026-11-10', emptySpend());
        expect(history.unavailable).toBe(true);
        expect(history.range('2026-11-10', 1, 0)[0].requests).toBe(1);
    });
});
