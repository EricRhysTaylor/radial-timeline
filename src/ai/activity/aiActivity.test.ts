/*
 * The AI activity record: what is running, how far it has got, and the last
 * run. The status bar icon and its panel draw only what this holds.
 */
import { describe, expect, it, vi } from 'vitest';
import { AiActivity } from './aiActivity';
import { buildChipView, describeJobLine, describeLastJob, formatElapsed } from './aiActivityText';

function record(start = 1_000) {
    let now = start;
    const activity = new AiActivity(() => now);
    return { activity, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('AI activity record', () => {
    it('hides the idle shortcut when AI is off, keeping any running job visible', () => {
        const { activity } = record();
        expect(buildChipView(activity.running(), activity.unseen(), false)).toEqual({ state: 'hidden' });
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        expect(buildChipView(activity.running(), activity.unseen(), false).state).toBe('running');
        job.end('finished');
        expect(activity.running()).toEqual([]);
        expect(buildChipView(activity.running(), activity.unseen(), false)).toEqual({ state: 'hidden' });
    });

    it('a counted run names its scene and fills the ring by it: 3 of 12 is a quarter', () => {
        const { activity } = record();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        // Before the first scene there is no count to show yet.
        expect(buildChipView(activity.running(), null, true)).toEqual({ state: 'running', label: 'Runtime AI', ring: { mode: 'circle' } });
        job.setProgress(3);
        expect(buildChipView(activity.running(), null, true)).toEqual({
            state: 'running', label: 'Runtime AI · 3 of 12', ring: { mode: 'fill', fraction: 0.25 }
        });
    });

    it('a one-call run circles, and two runs show as a count', () => {
        const { activity } = record();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        expect(buildChipView(activity.running(), null, true)).toEqual({ state: 'running', label: 'Gossamer', ring: { mode: 'circle' } });
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 }).setProgress(3);
        expect(buildChipView(activity.running(), null, true)).toEqual({ state: 'running', label: '2 AI jobs', ring: { mode: 'circle' } });
    });

    it('counts a call only for the run that sends that feature', () => {
        const { activity } = record();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        const gossamer = activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        runtime.setProgress(3);
        activity.noteCallSent('RuntimeAI', runtime.id);
        activity.noteCallSent('RuntimeAI', runtime.id);
        activity.noteCallSent('RuntimeAI', runtime.id);
        activity.noteCallSent('Gossamer', gossamer.id);
        activity.noteCallSent('TimelineAuditAI');
        const [first, second] = activity.running();
        expect(first.callsSent).toBe(3);
        expect(second.callsSent).toBe(1);
        expect(describeJobLine(first)).toBe('Scene 3 of 12. 3 calls sent.');
        expect(describeJobLine(second)).toBe('Waiting for the reply. One call.');
    });

    it('says what Stop is doing, by the unit the run counts', () => {
        const { activity } = record();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        runtime.setProgress(3);
        runtime.markStopping();
        expect(describeJobLine(activity.running()[0])).toBe('Stopping after scene 3. Nothing more is sent.');
        const inquiry = activity.begin({ name: 'Inquiry', features: ['InquiryMode'], unit: 'pass' });
        inquiry.setProgress(2, 3);
        expect(describeJobLine(activity.running()[1])).toBe('Pass 2 of 3.');
        inquiry.markStopping();
        expect(describeJobLine(activity.running()[1])).toBe('Stopping after pass 2. Nothing more is sent.');
    });

    it('Stop from the panel calls the run’s own stop, once', () => {
        const { activity } = record();
        const stop = vi.fn();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12, stop });
        const { id, canStop, canOpenWindow } = activity.running()[0];
        expect(canStop).toBe(true);
        expect(canOpenWindow).toBe(false);
        activity.requestStop(id);
        job.markStopping();
        activity.requestStop(id);
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('turning off AI cancels current jobs without prompting or touching finished and future jobs', () => {
        const { activity } = record();
        const stop = vi.fn();
        const revoke = vi.fn();
        const prompt = vi.fn();
        activity.begin({ name: 'Done', features: [], stop }).end('finished');
        activity.begin({ name: 'Scan', features: [], stop });
        activity.begin({ name: 'Inquiry', features: [], stop: prompt, onPermissionRevoked: revoke });
        const original = activity.permissionSignal;
        activity.revokePermission();
        expect(original.aborted).toBe(true);
        expect(activity.permissionSignal.aborted).toBe(false);
        expect(stop).toHaveBeenCalledOnce();
        expect(revoke).toHaveBeenCalledOnce();
        expect(prompt).not.toHaveBeenCalled();
        const next = activity.begin({ name: 'New', features: [], stop });
        activity.requestStop(next.id);
        expect(stop).toHaveBeenCalledTimes(2);
    });

    it('a run that stopped itself stays on the icon until it is seen', () => {
        const { activity } = record();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        job.end('stoppedItself', 'Stopped: your AI account reached its spending limit. No more scenes were sent.');
        expect(buildChipView(activity.running(), activity.unseen(), false)).toEqual({ state: 'stopped', label: 'Runtime AI stopped' });
        activity.markSeen();
        expect(buildChipView(activity.running(), activity.unseen(), false)).toEqual({ state: 'hidden' });
        // The reason is still there for the panel's "Last" line.
        expect(activity.last()?.message).toContain('spending limit');
    });

    it('a run the author stopped, or one that finished, leaves no icon behind', () => {
        const { activity } = record();
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] }).end('stopped');
        expect(activity.unseen()).toBeNull();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        expect(activity.unseen()).toBeNull();
    });

    it('ending a run twice keeps the first outcome', () => {
        const { activity } = record();
        const job = activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        job.end('stopped');
        job.end('finished');
        job.setProgress(4);
        expect(activity.last()?.outcome).toBe('stopped');
        expect(activity.running()).toEqual([]);
    });

    it('remembers the last run and how long ago it ended', () => {
        const { activity, advance, now } = record();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        const last = activity.last();
        expect(last).not.toBeNull();
        if (!last) return;
        expect(describeLastJob(last, now())).toBe('Last: Gossamer, just now. Finished.');
        advance(4 * 60_000);
        expect(describeLastJob(last, now())).toBe('Last: Gossamer, 4 minutes ago. Finished.');
        advance(60 * 60_000);
        expect(describeLastJob(last, now())).toBe('Last: Gossamer, 1 hour ago. Finished.');
    });

    it('tells its listeners of every change, and stops when they leave', () => {
        const { activity } = record();
        const listener = vi.fn();
        const leave = activity.onChange(listener);
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 2 });
        job.setProgress(1);
        activity.noteCallSent('RuntimeAI', job.id);
        job.end('finished');
        expect(listener).toHaveBeenCalledTimes(4);
        leave();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        expect(listener).toHaveBeenCalledTimes(4);
    });

    it('writes elapsed time as a clock', () => {
        expect(formatElapsed(42_000)).toBe('0:42');
        expect(formatElapsed(65_000)).toBe('1:05');
        expect(formatElapsed(3_727_000)).toBe('1:02:07');
    });
});
