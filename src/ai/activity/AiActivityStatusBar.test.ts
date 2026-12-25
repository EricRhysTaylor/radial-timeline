/*
 * The status bar icon and its panel, as an author meets them: an idle button
 * while AI is enabled, the job and its count while one does, a panel with Stop and
 * Open window on a click, and a stop that stays until it has been looked at.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';

vi.mock('../../utils/domTooltip', () => ({ setAccessibleLabel: vi.fn(), setTooltip: vi.fn() }));

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class Scope {
        escape?: () => boolean;
        register(_mods: string[], key: string, listener: () => boolean) {
            if (key === 'Escape') this.escape = listener;
        }
    }
    return { ...await original<Record<string, unknown>>(), Notice: dom.FakeNotice, Scope };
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
    const scopes: { escape?: () => boolean }[] = [];
    const plugin = {
        settings: { enableAiSceneAnalysis: enabled },
        addStatusBarItem: () => chip,
        registerDomEvent: (el: FakeElement, type: string, listener: (event?: unknown) => void) => el.addEventListener(type, listener),
        registerInterval: (id: number) => id,
        app: {
            keymap: {
                pushScope: (scope: typeof scopes[number]) => scopes.push(scope),
                popScope: (scope: typeof scopes[number]) => scopes.splice(scopes.indexOf(scope), 1)
            },
            vault: { getMarkdownFiles: () => logs, getFileByPath: (path: string) => logs.find(file => file.path === path) },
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
    return { plugin, activity, bar, chip, doc, scopes, body, panel, panelButtons, plainButton, opened, settings, advance: (ms: number) => { now += ms; } };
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

    it('keeps the scroll position across panel rebuilds and displays the registry name', () => {
        const { activity, bar, panel } = setup();
        activity.noteCallFinished(activity.noteCallSent('TimelineAuditAI', undefined, 'claude-haiku-5-5'), { kind: 'local' });
        bar.openPanel();
        const list = () => panel()!.find('ert-ai-history__list')[0];
        expect(list().content).toContain('Claude Haiku 5.5');
        Object.assign(list(), { scrollTop: 150 });
        const job = activity.begin({ name: 'Pulse', features: ['PulseAnalysis'] });
        expect(list()).toMatchObject({ scrollTop: 150 });
        job.end('finished');
        expect(list()).toMatchObject({ scrollTop: 150 });
    });

    it('a second click, Escape, or a click elsewhere closes the panel', () => {
        const { activity, chip, doc, body, panel, scopes } = setup();
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        chip.click();
        expect(panel()).not.toBeNull();
        chip.click();
        expect(panel()).toBeNull();

        chip.click();
        const stop = vi.fn();
        activity.begin({ name: 'Pulse links', features: ['PulseLinks'], stop });
        expect(scopes).toHaveLength(1);
        expect(scopes[0].escape?.()).toBe(false);
        expect(panel()).toBeNull();
        expect(stop).not.toHaveBeenCalled();
        expect(scopes).toHaveLength(0);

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
        expect(panel()?.content).toContain('No requests in this period.');
        expect(panel()?.content).toContain('Open AI log');
        bar.closePanel();

        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        advance(4 * 60_000);
        bar.openPanel();
        expect(panel()?.find('ert-ai-history__run')[0].content).toContain('Gossamer');
        expect(panel()?.find('ert-ai-history__run')[0].content).toContain('Finished.');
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
        expect(panel()?.content).toContain(reason);
        expect(panel()?.find('ert-ai-activity-panel__log')[0].content).toBe('Open AI settings');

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
        expect(panel()?.content).toContain(cap);
        expect(panel()?.find('ert-ai-activity-panel__log')[0].content).toBe('Open AI log');
    });

    it('keeps the Stop button and today’s split while replies arrive and the author changes ranges', () => {
        const { activity, chip, panel, plainButton } = setup();
        activity.noteCallFinished([], { kind: 'priced', costUSD: 0.0076 });
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6, stop: vi.fn() });
        chip.click();
        const stop = plainButton('Stop');
        const part = (name: string) => panel()!.find('ert-ai-activity-panel__today-' + name);
        expect(part('legend')[0].content).toBe('Rest of today $0.0076');
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.0045 });
        expect(part('bar')[0].cssProps['--ert-ai-run-share']).toBe('37%');
        expect(part('bar')[0].getAttribute('aria-hidden')).toBe('true');
        expect(part('legend')[0].content).toBe('Rest of today $0.0076 This run $0.0045');
        expect(panel()?.content).toContain('$0.0045 so far.');
        const buttons = panel()!.find('ert-ai-history__ranges')[0].children;
        expect(buttons.map(button => button.text)).toEqual(['Today', '7 days', '30 days']);
        buttons[1].click();
        expect(panel()?.find('ert-ai-history__column')).toHaveLength(7);
        buttons[2].click();
        expect(panel()?.find('ert-ai-history__column')).toHaveLength(30);
        expect(panel()?.content).toContain('Estimated cost $0.012 2 requests');
        buttons[0].click();
        expect(plainButton('Stop')).toBe(stop);
        job.end('finished');
        expect(part('legend')[0].content).toBe('Rest of today $0.0076 Last run $0.0045');
    });

    it('keeps unknown costs visible and the reason for an automatic stop', () => {
        const { activity, chip, panel } = setup();
        const job = activity.begin({ name: 'Summary refresh', features: ['SummaryRefresh'] });
        activity.noteCallFinished(activity.noteCallSent('SummaryRefresh', job.id), { kind: 'priced', costUSD: 0.31 });
        activity.noteCallFinished(activity.noteCallSent('SummaryRefresh', job.id), { kind: 'unknown' });
        job.end('stoppedItself', 'Stopped at the cap.', 'spend_cap');
        activity.begin({ name: 'Gossamer', features: ['Gossamer'] }).end('finished');
        chip.click();
        expect(panel()?.content).toContain('Last: Summary refresh, just now. Stopped itself.');
        expect(panel()?.content).toContain('Stopped at the cap.');
        expect(panel()?.content).toContain('Estimated cost $0.310+ 2 requests');
        expect(panel()?.content).toContain('The cost of 1 call is not known.');
        expect(panel()?.find('ert-ai-activity-panel__today-bar')[0].cssProps['--ert-ai-run-share']).toBe('100%');
        expect(panel()?.find('ert-ai-activity-panel__today-legend')[0].content).toBe('Last run $0.310');
        chip.click();
        chip.click();
        expect(panel()?.find('ert-ai-activity-panel__today-bar')).toHaveLength(0);
        expect(panel()?.find('ert-ai-history__run')).toHaveLength(2);
    });

    it('opens only the selected summary and never falls back to an unrelated file', () => {
        const path = 'Radial Timeline/Logs/Pulse/older.md';
        const { activity, bar, panel, opened } = setup([
            { path, stat: { mtime: 1 } },
            { path: 'Radial Timeline/Logs/Inquiry/newest.md', stat: { mtime: 2 } }
        ]);
        for (const log of [path, 'Radial Timeline/Logs/Pulse/gone.md']) {
            const job = activity.begin({ name: 'Pulse', features: ['Pulse'] });
            activity.linkLog(job.id, log);
            job.end('finished');
        }
        bar.openPanel();
        const rows = panel()!.find('ert-ai-history__main');
        rows[0].children[1].click();
        expect(opened).toEqual([]);
        expect(notices).toContain('This log was moved or deleted.');
        rows[1].children[1].click();
        expect(opened).toEqual([path]);
        expect(panel()).toBeNull();
    });

    it('puts keyboard focus back where it was when a reply redraws the history', () => {
        const { activity, chip, panel, advance } = setup();
        // A request nine days ago, so the 7 days view has an earlier page.
        activity.noteCallFinished(activity.noteCallSent('TimelineAuditAI'), { kind: 'local' });
        advance(9 * 86_400_000);
        const pulse = activity.begin({ name: 'Pulse', features: ['PulseAnalysis'] });
        activity.linkLog(pulse.id, 'Radial Timeline/Logs/Pulse/a.md');
        pulse.end('finished');
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6, stop: vi.fn() });
        const reply = () => activity.noteCallFinished(activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.01 });
        chip.click();

        const logArrow = () => panel()!.find('ert-ai-history__main')[0].children[1];
        const before = logArrow();
        before.focus();
        reply();
        // The row was drawn again; focus is on the same run's arrow.
        expect(logArrow()).not.toBe(before);
        expect(FakeElement.focused).toBe(logArrow());

        panel()!.find('ert-ai-history__ranges')[0].children[1].click();
        const earlier = () => panel()!.find('ert-ai-history__axis')[0].children[0];
        earlier().focus();
        reply();
        expect(FakeElement.focused).toBe(earlier());

        // Paging to the first page disables the arrow: the list beside it takes focus.
        earlier().click();
        expect(earlier().disabled).toBe(true);
        expect(FakeElement.focused?.hasClass('ert-ai-history__list')).toBe(true);
    });

    it('gives focus back when a run starts or ends and the whole panel is drawn again', () => {
        const { activity, chip, panel, advance } = setup();
        activity.noteCallFinished(activity.noteCallSent('TimelineAuditAI'), { kind: 'local' });
        advance(9 * 86_400_000);
        chip.click();
        const ranges = () => panel()!.find('ert-ai-history__ranges')[0].children;
        const week = ranges()[1];
        week.click();
        week.focus();
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6, stop: vi.fn() });
        // The run's start drew new range buttons; focus is on the new "7 days".
        expect(ranges()[1]).not.toBe(week);
        expect(FakeElement.focused).toBe(ranges()[1]);

        const earlier = () => panel()!.find('ert-ai-history__axis')[0].children[0];
        const before = earlier();
        before.focus();
        job.end('finished');
        expect(earlier()).not.toBe(before);
        expect(FakeElement.focused).toBe(earlier());
    });

    it('leaves an arrow that is being pressed in place, so its click still lands', () => {
        const { activity, chip, panel, advance } = setup();
        activity.noteCallFinished(activity.noteCallSent('TimelineAuditAI'), { kind: 'local' });
        advance(9 * 86_400_000);
        const job = activity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 6, stop: vi.fn() });
        chip.click();
        panel()!.find('ert-ai-history__ranges')[0].children[1].click();
        const axis = () => panel()!.find('ert-ai-history__axis')[0];
        const pressed = axis().children[0];
        const range = axis().children[1].content;
        expect(panel()?.content).toContain('0 requests');

        FakeElement.pressed = pressed;
        activity.noteCallFinished(activity.noteCallSent('RuntimeAI', job.id), { kind: 'priced', costUSD: 0.01 });
        expect(axis().children[0]).toBe(pressed);
        expect(panel()?.content).toContain('0 requests');

        // The press ends in a click: it pages, and the reply held back is drawn.
        // A tap on a touch screen still counts as pressed when its click arrives.
        pressed.click();
        FakeElement.pressed = null;
        expect(axis().children[1].content).not.toBe(range);
        axis().children[2].click();
        expect(axis().children[1].content).toBe(range);
        expect(panel()?.content).toContain('1 request');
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
