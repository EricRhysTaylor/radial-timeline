/*
 * The status bar icon and its panel, as an author meets them: an idle button
 * while AI is enabled, the job and its count while one does, a panel with Stop and
 * Open window on a click, and a stop that stays until it has been looked at.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    return { ...await original<Record<string, unknown>>(), Notice: dom.FakeNotice };
});

import { FakeElement, notices, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { AiActivity } from './aiActivity';
import { AiActivityStatusBar } from './AiActivityStatusBar';

interface LogFile { path: string; stat: { mtime: number } }

function setup(logs: LogFile[] = [], settingsCanOpen = true, enabled = true) {
    let now = 10_000;
    const activity = new AiActivity(() => now);
    const body = new FakeElement('body');
    const doc = Object.assign(new FakeElement('document'), { body, win: { innerHeight: 800 } });
    const chip = new FakeElement('div');
    Object.assign(chip, { ownerDocument: doc });
    const opened: string[] = [];
    /** What Obsidian's settings were asked to show, in order. */
    const settings: string[] = [];
    const plugin = {
        settings: { enableAiSceneAnalysis: enabled },
        addStatusBarItem: () => chip,
        registerDomEvent: (el: FakeElement, type: string, listener: (event?: unknown) => void) => el.addEventListener(type, listener),
        registerInterval: (id: number) => id,
        app: {
            vault: { getMarkdownFiles: () => logs },
            workspace: { openLinkText: async (path: string) => { opened.push(path); } },
            setting: settingsCanOpen ? { open: () => settings.push('open'), openTabById: (id: string) => settings.push(id) } : undefined
        },
        settingsTab: { revealSettingsSection: (tab: string, section: string) => settings.push(`${tab}/${section}`) }
    } as unknown as RadialTimelinePlugin; // SAFE: only the seams the status bar reads
    const bar = new AiActivityStatusBar(plugin, activity, () => now);
    bar.load();
    const panel = (): FakeElement | null => body.find('ert-ai-activity-panel')[0] ?? null;
    /** The buttons under each job, in order. */
    const panelButtons = (): FakeElement[] => (panel()?.find('ert-ai-activity-job__actions') ?? []).flatMap(row => row.children);
    const plainButton = (label: string): FakeElement => {
        const hit = panelButtons().find(el => el.text === label);
        if (!hit) throw new Error(`No "${label}" button in the panel: ${panel()?.content ?? 'panel closed'}`);
        return hit;
    };
    return { plugin, activity, bar, chip, doc, body, panel, panelButtons, plainButton, opened, settings, advance: (ms: number) => { now += ms; } };
}

describe('AI activity icon in the status bar', () => {
    beforeEach(() => { resetFakeDom(); });

    it('opens from the status bar before the first job when AI is on', () => {
        const { chip, panel } = setup();
        expect(chip.hasClass('is-idle')).toBe(true);
        chip.click();
        expect(panel()?.content).toContain('No AI job is running.');
        chip.click();
        expect(panel()).toBeNull();
        expect(chip.hasClass('is-running')).toBe(false);
        expect(chip.hasClass('is-stopped')).toBe(false);
        expect(chip.content).toBe('AI activity');
    });

    it('follows the AI setting without waiting for a job or a reload', () => {
        const { bar, chip, plugin, panel } = setup([], true, false);
        expect(chip.hasClass('is-idle')).toBe(false);
        expect(chip.content).toBe('');
        plugin.settings.enableAiSceneAnalysis = true;
        bar.settingsChanged();
        expect(chip.hasClass('is-idle')).toBe(true);
        expect(chip.content).toBe('AI activity');
        plugin.settings.enableAiSceneAnalysis = false;
        bar.settingsChanged();
        expect(chip.hasClass('is-idle')).toBe(false);
        expect(chip.content).toBe('');
        bar.openPanel();
        expect(panel()?.content).toContain('No AI job is running.');
        bar.closePanel();
    });

    it('keeps Stop accessible while a job winds down after AI is disabled', () => {
        const { bar, chip, plugin, activity, plainButton } = setup();
        const stop = vi.fn();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], stop });
        plugin.settings.enableAiSceneAnalysis = false;
        bar.settingsChanged();
        expect(chip.hasClass('is-running')).toBe(true);
        chip.click();
        plainButton('Stop').click();
        expect(stop).toHaveBeenCalledOnce();
        job.end('stopped');
        expect(chip.content).toBe('');
        bar.closePanel();
    });

    it('names the running job and fills the ring by its count', () => {
        const { activity, chip } = setup();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        job.setProgress(3);
        expect(chip.hasClass('is-running')).toBe(true);
        expect(chip.content).toBe('Runtime AI · 3 of 12');
        const ring = chip.find('ert-ai-activity-ring')[0];
        expect(ring.hasClass('is-fill')).toBe(true);
        expect(ring.cssProps['--ert-ai-ring-fill']).toBe('25');
        job.end('finished');
        expect(chip.hasClass('is-running')).toBe(false);
        expect(chip.content).toBe('AI activity');
    });

    it('circles for a one-call job', () => {
        const { activity, chip } = setup();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        const ring = chip.find('ert-ai-activity-ring')[0];
        expect(chip.content).toBe('Gossamer');
        expect(ring.hasClass('is-circle')).toBe(true);
        expect(ring.hasClass('is-fill')).toBe(false);
    });

    it('a click opens the panel with each job, its progress, Open window and Stop', () => {
        const { activity, chip, panel, panelButtons, plainButton, advance } = setup();
        const stop = vi.fn();
        const openWindow = vi.fn();
        const runtime = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12, stop, openWindow });
        runtime.setProgress(3);
        activity.noteCallSent('RuntimeAI', runtime.id);
        activity.noteCallSent('RuntimeAI', runtime.id);
        activity.noteCallSent('RuntimeAI', runtime.id);
        const gossamer = activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        activity.noteCallSent('Gossamer', gossamer.id);
        advance(42_000);
        expect(chip.content).toBe('2 AI jobs');

        chip.click();
        const text = panel()?.content ?? '';
        expect(text).toContain('AI activity');
        expect(text).toContain('Runtime AI 0:42 Scene 3 of 12. 3 calls sent.');
        expect(text).toContain('Gossamer 0:42 Waiting for the reply. One call.');
        expect(text).toContain('Open AI log');
        expect(panel()?.find('ert-ai-activity-job__bar-fill')[0].cssProps['--ert-ai-bar-width']).toBe('25%');
        // Gossamer gave neither a stop nor a window: it has no buttons.
        expect(panelButtons().map(el => el.text)).toEqual(['Open window', 'Stop']);

        plainButton('Stop').click();
        expect(stop).toHaveBeenCalledTimes(1);
        runtime.markStopping();
        expect(panel()?.content).toContain('Stopping after scene 3. Nothing more is sent.');
        expect(plainButton('Stopping…').disabled).toBe(true);

        plainButton('Open window').click();
        expect(openWindow).toHaveBeenCalledTimes(1);
        expect(panel()).toBeNull();
    });

    it('keeps the same Stop button while the run moves on, so a click on it is never lost', () => {
        const { activity, chip, panel, plainButton } = setup();
        const stop = vi.fn();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12, stop });
        job.setProgress(3);
        chip.click();
        const button = plainButton('Stop');
        const title = panel()?.find('ert-ai-activity-panel__title')[0];

        job.setProgress(4);
        activity.noteCallSent('RuntimeAI', job.id);
        expect(panel()?.content).toContain('Scene 4 of 12. 1 call sent.');
        expect(panel()?.find('ert-ai-activity-job__bar-fill')[0].cssProps['--ert-ai-bar-width']).toBe('33%');
        // The very same elements: nothing was rebuilt under the pointer.
        expect(plainButton('Stop')).toBe(button);
        expect(panel()?.find('ert-ai-activity-panel__title')[0]).toBe(title);
        button.click();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('says nothing about the last run while a job is running, unless that run stopped itself', () => {
        const { activity, bar, panel } = setup();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 }).setProgress(3);
        bar.openPanel();
        expect(panel()?.content).not.toContain('Last:');
        bar.closePanel();

        // Summary refresh stopped itself, then another run finished: the
        // reason is still the one shown, because nobody has looked at it yet.
        const reason = 'Stopped: your AI account reached its spending limit. No more scenes were sent.';
        activity.begin({ name: 'Summary refresh', features: ['SummaryRefresh'] }).end('stoppedItself', reason);
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        bar.openPanel();
        expect(panel()?.content).toContain('Last: Summary refresh, just now. Stopped itself.');
        expect(panel()?.content).toContain(reason);
    });

    it('a second click, Escape, or a click elsewhere closes the panel', () => {
        const { activity, chip, doc, body, panel } = setup();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        chip.click();
        expect(panel()).not.toBeNull();
        chip.click();
        expect(panel()).toBeNull();

        chip.click();
        doc.dispatch('keydown', { key: 'Escape' });
        expect(panel()).toBeNull();

        chip.click();
        // A press inside the panel keeps it open; one outside closes it.
        doc.dispatch('pointerdown', { target: panel() });
        expect(panel()).not.toBeNull();
        doc.dispatch('pointerdown', { target: body });
        expect(panel()).toBeNull();
    });

    it('a run that stopped itself keeps its icon until the panel has been opened and closed', () => {
        const { activity, chip, panel } = setup();
        const reason = 'Stopped: your AI account reached its spending limit. No more scenes were sent.';
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 }).end('stoppedItself', reason);
        expect(chip.hasClass('is-stopped')).toBe(true);
        expect(chip.content).toBe('Runtime AI stopped');

        chip.click();
        expect(panel()?.content).toContain('No AI job is running.');
        expect(panel()?.content).toContain('Last: Runtime AI, just now. Stopped itself.');
        expect(panel()?.content).toContain(reason);
        // Still there while it is being read.
        expect(chip.hasClass('is-stopped')).toBe(true);

        chip.click();
        expect(chip.hasClass('is-stopped')).toBe(false);
        expect(chip.content).toBe('AI activity');
    });

    it('the command opens the panel with nothing running, and says what ran last', () => {
        const { activity, bar, panel, advance } = setup();
        bar.openPanel();
        expect(panel()?.content).toBe('AI activity No AI job is running. Open AI log');
        bar.closePanel();

        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        advance(4 * 60_000);
        bar.openPanel();
        expect(panel()?.content).toBe('AI activity No AI job is running. Last: Gossamer, 4 minutes ago. Finished. Open AI log');
    });

    it('Open AI log opens the newest log, and says so when there is none', async () => {
        const logs: LogFile[] = [
            { path: 'Radial Timeline/Logs/Gossamer/older.md', stat: { mtime: 100 } },
            { path: 'Radial Timeline/Logs/Inquiry/newest.md', stat: { mtime: 300 } },
            // Newer, but not logs an AI run wrote for reading: a scene-move log and full-payload copies.
            { path: 'Radial Timeline/Logs/Moves/scene moved.md', stat: { mtime: 700 } },
            { path: 'Radial Timeline/Logs/Inquiry/Content/payload.md', stat: { mtime: 800 } },
            { path: 'Radial Timeline/Logs/Content/payload.md', stat: { mtime: 850 } },
            { path: 'Book/Scene 1.md', stat: { mtime: 900 } }
        ];
        const withLogs = setup(logs);
        withLogs.bar.openPanel();
        withLogs.panel()?.find('ert-ai-activity-panel__log')[0].dispatch('click');
        await Promise.resolve();
        await Promise.resolve();
        expect(withLogs.opened).toEqual(['Radial Timeline/Logs/Inquiry/newest.md']);
        expect(withLogs.panel()).toBeNull();

        const none = setup([]);
        none.bar.openPanel();
        none.panel()?.find('ert-ai-activity-panel__log')[0].dispatch('click');
        await Promise.resolve();
        expect(notices).toContain('No AI log has been written yet.');
    });

    it('a rejected key leads to AI settings, where it is fixed, and not to the log', () => {
        const { activity, bar, chip, panel, opened, settings } = setup([
            { path: 'Radial Timeline/Logs/Runtime/a log.md', stat: { mtime: 100 } }
        ]);
        const reason = 'Stopped: the AI provider did not accept your API key. Check it in Settings → AI. No more scenes were sent.';
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 14 }).end('stoppedItself', reason, 'auth');
        chip.click();
        expect(panel()?.content).toBe(`AI activity No AI job is running. Last: Runtime AI, just now. Stopped itself. ${reason} Open AI settings`);

        panel()?.find('ert-ai-activity-panel__log')[0].dispatch('click');
        // Obsidian's settings open on the plugin's AI tab, and no log opens.
        expect(settings).toEqual(['open', 'radial-timeline', 'ai/ai']);
        expect(opened).toEqual([]);
        // Following the link counts as having looked: the panel and the icon go.
        expect(panel()).toBeNull();
        expect(chip.hasClass('is-stopped')).toBe(false);

        // The command still names the reason, with the same way to fix it.
        bar.openPanel();
        expect(panel()?.content).toContain('Open AI settings');
        bar.closePanel();

        // Any other reason is not fixed in Settings: its link is still the log.
        const cap = 'Stopped: your AI account reached its spending limit. No more scenes were sent.';
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 14 }).end('stoppedItself', cap, 'spend_cap');
        bar.openPanel();
        expect(panel()?.content).toBe(`AI activity No AI job is running. Last: Runtime AI, just now. Stopped itself. ${cap} Open AI log`);
    });

    it('the panel says what a run has cost, what the last run cost, and today\'s total', () => {
        const { activity, chip, panel, plainButton } = setup();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12, stop: vi.fn() });
        job.setProgress(1);
        const sent = activity.noteCallSent('RuntimeAI', job.id);
        chip.click();
        // Nothing has cost anything yet: no total, and no note about how it is worked out.
        expect(panel()?.content).toBe('AI activity Runtime AI 0:00 Scene 1 of 12. 1 call sent. Stop Open AI log');
        expect(panel()?.find('ert-ai-activity-panel__today')[0].hasClass('is-empty')).toBe(true);
        const stop = plainButton('Stop');

        activity.noteCallFinished(sent, { kind: 'priced', costUSD: 0.021 });
        expect(panel()?.content).toBe(
            'AI activity Today $0.021 1 call in this vault, on this computer. This run $0.021 '
            + 'Worked out from token counts. Your provider\'s bill may differ. '
            + 'Runtime AI 0:00 Scene 1 of 12. 1 call sent. $0.021 so far. Stop Open AI log'
        );
        expect(panel()?.find('ert-ai-activity-panel__today')[0].hasClass('is-empty')).toBe(false);
        // The first cost of the day did not rebuild the Stop button under the pointer.
        expect(plainButton('Stop')).toBe(stop);

        job.setProgress(2);
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', job.id), { kind: 'unknown' });
        job.end('stopped');
        expect(panel()?.content).toBe(
            'AI activity No AI job is running. Last: Runtime AI, just now. Stopped. $0.021 in 1 call. The cost of 1 call is not known. '
            + 'Today $0.021 1 call in this vault, on this computer. The cost of 1 call is not known. Last run $0.021 '
            + 'Worked out from token counts. Your provider\'s bill may differ. Open AI log'
        );
    });

    it('today\'s bar draws the run as its part of the day, and holds the run\'s place before its first cost', () => {
        const { activity, chip, panel, plainButton } = setup();
        const part = (name: string) => panel()!.find(`ert-ai-activity-panel__today-${name}`);
        const hidden = (name: string) => part(name).map(el => el.hasClass('is-empty'));
        // A call from earlier today, sent by no run on the icon.
        activity.noteCallFinished([], { kind: 'priced', costUSD: 0.0076 });
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6, stop: vi.fn() });
        chip.click();
        // The run has cost nothing yet. The bar is already there, all "Rest of today",
        // so the run's first cost does not push the Stop button away from the pointer.
        expect(panel()?.content).toBe(
            'AI activity Today $0.0076 1 call in this vault, on this computer. Rest of today $0.0076 '
            + 'Worked out from token counts. Your provider\'s bill may differ. '
            + 'Runtime AI 0:00 Starting. Stop Open AI log'
        );
        expect(hidden('bar')).toEqual([false]);
        expect(hidden('legend')).toEqual([false]);
        // The rest of today, then the run: in the bar and under it.
        expect(hidden('part')).toEqual([false, true]);
        expect(hidden('key')).toEqual([false, true]);
        const stop = plainButton('Stop');

        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.0045 });
        expect(part('bar')[0].cssProps['--ert-ai-run-share']).toBe('37%');
        expect(part('bar')[0].getAttribute('aria-hidden')).toBe('true');
        expect(hidden('part')).toEqual([false, false]);
        expect(hidden('key')).toEqual([false, false]);
        expect(part('legend')[0].content).toBe('Rest of today $0.0076 This run $0.0045');
        expect(part('total')[0].content).toBe('$0.012');
        expect(plainButton('Stop')).toBe(stop);

        job.end('finished');
        expect(part('legend')[0].content).toBe('Rest of today $0.0076 Last run $0.0045');
        expect(part('bar')[0].cssProps['--ert-ai-run-share']).toBe('37%');
    });

    it('the only run of the day fills the bar, with no part for the rest of today', () => {
        const { activity, chip, panel } = setup();
        const part = (name: string) => panel()!.find(`ert-ai-activity-panel__today-${name}`);
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6 });
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.0045 });
        chip.click();
        expect(part('bar')[0].cssProps['--ert-ai-run-share']).toBe('100%');
        expect(part('part').map(el => el.hasClass('is-empty'))).toEqual([true, false]);
        expect(part('key').map(el => el.hasClass('is-empty'))).toEqual([true, false]);
        expect(part('legend')[0].content).toBe('This run $0.0045');
    });

    it('the bar and the Last line name the same run, and the bar goes when there is no run to pick out', () => {
        const { activity, chip, panel } = setup();
        const part = (name: string) => panel()!.find(`ert-ai-activity-panel__today-${name}`);
        const summary = activity.begin({ name: 'Summary refresh', features: ['SummaryRefresh'], total: 9 });
        activity.noteCallFinished(activity.noteCallSent('SummaryRefresh', summary.id), { kind: 'priced', costUSD: 0.31 });
        summary.end('stoppedItself', 'Stopped: the spending cap was reached.', 'spend_cap');
        // A later run that cost nothing: a local model.
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        chip.click();
        // The run that stopped itself has not been looked at, so the panel names it, twice.
        expect(panel()?.content).toBe(
            'AI activity No AI job is running. Last: Summary refresh, just now. Stopped itself. $0.310 in 1 call. '
            + 'Stopped: the spending cap was reached. '
            + 'Today $0.310 1 call in this vault, on this computer. Last run $0.310 '
            + 'Worked out from token counts. Your provider\'s bill may differ. Open AI log'
        );
        expect(part('bar')[0].cssProps['--ert-ai-run-share']).toBe('100%');

        // Closed and opened again: the stop has been seen, and the last run is Gossamer, which cost nothing.
        chip.click();
        chip.click();
        expect(panel()?.content).toBe(
            'AI activity No AI job is running. Last: Gossamer, just now. Finished. '
            + 'Today $0.310 1 call in this vault, on this computer. '
            + 'Worked out from token counts. Your provider\'s bill may differ. Open AI log'
        );
        expect(part('bar')[0].hasClass('is-empty')).toBe(true);
        expect(part('legend')[0].hasClass('is-empty')).toBe(true);
    });

    it('keeps the panel and the stopped icon when Settings cannot open', () => {
        const { activity, chip, panel, settings } = setup([], false);
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 14 }).end('stoppedItself', 'Stopped: the key was rejected.', 'auth');
        chip.click();
        panel()?.find('ert-ai-activity-panel__log')[0].dispatch('click');
        expect(settings).toEqual([]);
        expect(notices).toContain('Could not open Radial Timeline settings. Open them from Obsidian and check again here.');
        // The reason has not been dealt with, so nothing is cleared.
        expect(panel()).not.toBeNull();
        expect(chip.hasClass('is-stopped')).toBe(true);
    });

    it('unload removes the icon and the panel', () => {
        const { activity, bar, chip, panel } = setup();
        const parent = new FakeElement('div');
        parent.insertBefore(chip, null);
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        bar.openPanel();
        bar.unload();
        expect(panel()).toBeNull();
        expect(parent.children).toEqual([]);
        // A change after unload draws nothing.
        activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'] });
        expect(chip.content).toBe('Gossamer');
    });
});
