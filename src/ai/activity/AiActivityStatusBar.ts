/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { Notice, Scope, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { t } from '../../i18n';
import { openSetup } from '../../ui/modalSetup';
import { isAiRunLogPath } from '../log';
import type { AiActivity, AiEndedJob, AiJobSnapshot } from './aiActivity';
import { HistoryPanel } from './HistoryPanel';
import { buildChipView, describeJobLine, describeLastJob, formatElapsed } from './aiActivityText';

const ELAPSED_TICK_MS = 1000;
/** The arc never shrinks to a dot: a run on scene 1 of 200 still shows. */
const MIN_RING_FILL = 6;

/** How far along a counted job's bar is, as a CSS width. */
function barWidth(job: AiJobSnapshot): string {
    return `${job.total ? Math.round(Math.min(1, job.current / job.total) * 100) : 0}%`;
}

/**
 * The AI activity shortcut, live progress and the panel a click opens.
 * It keeps no state of its own about runs: it draws what AiActivity holds.
 */
export class AiActivityStatusBar {
    private aiEnabled = false;
    private chipEl: HTMLElement | null = null;
    private ringEl: SVGElement | null = null;
    private labelEl: HTMLElement | null = null;
    private panelEl: HTMLElement | null = null;
    private panelScope?: Scope;
    /** The parts of each drawn job that change while it runs. */
    private jobEls = new Map<number, { elapsed: HTMLElement; line: HTMLElement; fill: HTMLElement | null }>();
    private lastLineEl: HTMLElement | null = null;
    private historyPanel?: HistoryPanel;
    /** Which jobs, buttons, last-run line and today's total the panel is showing. */
    private drawnShape: string | null = null;
    private tickInterval: number | undefined;
    private unsubscribe: (() => void) | null = null;

    constructor(
        private readonly plugin: RadialTimelinePlugin,
        private readonly activity: AiActivity,
        private readonly now: () => number = () => Date.now()
    ) { }

    load(): void {
        const chip = this.plugin.addStatusBarItem();
        this.chipEl = chip;
        chip.addClass('ert-ai-activity-chip', 'mod-clickable');
        chip.setAttr('role', 'button');
        chip.setAttr('tabindex', '0');
        chip.setAttr('aria-haspopup', 'dialog');
        chip.setAttr('aria-expanded', 'false');
        const ring = chip.createSvg('svg', {
            cls: 'ert-ai-activity-ring',
            attr: { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }
        });
        ring.createSvg('circle', { cls: 'ert-ai-activity-ring__track', attr: { cx: '12', cy: '12', r: '8.5' } });
        ring.createSvg('circle', { cls: 'ert-ai-activity-ring__arc', attr: { cx: '12', cy: '12', r: '8.5', pathLength: '100' } });
        this.ringEl = ring;
        this.labelEl = chip.createSpan({ cls: 'ert-ai-activity-chip__label' });

        this.plugin.registerDomEvent(chip, 'click', () => this.togglePanel());
        this.plugin.registerDomEvent(chip, 'keydown', (event: KeyboardEvent) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            this.togglePanel();
        });
        const doc = chip.ownerDocument;
        this.plugin.registerDomEvent(doc, 'pointerdown', (event: PointerEvent) => {
            if (!this.panelEl) return;
            const target = event.target as Node | null; // SAFE: a pointer event's target is a node in this document
            if (target && (this.panelEl.contains(target) || this.chipEl?.contains(target))) return;
            this.closePanel();
        });

        this.aiEnabled = this.plugin.settings.enableAiSceneAnalysis === true;
        this.unsubscribe = this.activity.onChange(() => this.render());
        this.render();
    }

    unload(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        this.removePanel();
        this.chipEl?.remove();
        this.chipEl = null;
        this.ringEl = null;
        this.labelEl = null;
    }

    /** Settings saves are frequent. Only the AI switch changes the shortcut. */
    settingsChanged(): void {
        const enabled = this.plugin.settings.enableAiSceneAnalysis === true;
        if (enabled === this.aiEnabled) return;
        this.aiEnabled = enabled;
        this.renderChip();
    }

    /** The command can also open the panel when AI is off. */
    openPanel(): void {
        if (this.panelEl || !this.chipEl) return;
        const doc = this.chipEl.ownerDocument;
        const panel = doc.body.createDiv({ cls: 'ert-ai-activity-panel' });
        panel.setAttr('role', 'dialog');
        const statusBar = doc.querySelector<HTMLElement>('.status-bar');
        if (statusBar && statusBar.offsetParent !== null) {
            const gap = 6;
            const bottom = Math.max(0, doc.win.innerHeight - statusBar.getBoundingClientRect().top) + gap;
            panel.setCssProps({ '--ert-ai-panel-bottom': `${bottom}px` });
        }
        this.panelEl = panel;
        // Obsidian dispatches shortcuts before DOM listeners. Give the panel its
        // own scope so Escape cannot reach the window running the lookup.
        const scope = new Scope(this.plugin.app.scope);
        scope.register([], 'Escape', () => {
            this.closePanel();
            return false;
        });
        this.plugin.app.keymap.pushScope(scope);
        this.panelScope = scope;
        this.chipEl.addClass('is-open');
        this.chipEl.setAttr('aria-expanded', 'true');
        this.renderPanel();
        this.tickInterval = this.plugin.registerInterval(window.setInterval(() => this.tick(), ELAPSED_TICK_MS));
    }

    closePanel(): void {
        if (!this.panelEl) return;
        this.removePanel();
        // The author has now seen why a run stopped itself.
        this.activity.markSeen();
    }

    private togglePanel(): void {
        if (this.panelEl) this.closePanel();
        else this.openPanel();
    }

    private removePanel(): void {
        if (this.tickInterval !== undefined) {
            window.clearInterval(this.tickInterval);
            this.tickInterval = undefined;
        }
        if (this.panelScope) this.plugin.app.keymap.popScope(this.panelScope);
        this.panelScope = undefined;
        this.panelEl?.remove();
        this.panelEl = null;
        this.jobEls.clear();
        this.lastLineEl = null;
        this.historyPanel = undefined;
        this.drawnShape = null;
        this.chipEl?.removeClass('is-open');
        this.chipEl?.setAttr('aria-expanded', 'false');
    }

    private render(): void {
        this.renderChip();
        if (!this.panelEl) return;
        // Rebuilding the panel under the pointer could swallow a click on
        // Stop, so a change that keeps the same jobs and buttons only
        // rewrites their text.
        if (this.panelShape() === this.drawnShape) this.updatePanel();
        else this.renderPanel();
    }

    /**
     * The ended run the panel names: one that stopped itself and has not
     * been looked at, else the last run once nothing is running.
     */
    private endedToShow(): AiEndedJob | null {
        return this.activity.unseen() ?? (this.activity.running().length === 0 ? this.activity.last() : null);
    }

    private panelShape(): string {
        const jobs = this.activity.running().map(job => `${job.id}:${job.stopping}:${job.total !== null}`).join(',');
        const ended = this.endedToShow();
        // The reason picks the link, so it is part of what is drawn.
        return `${jobs}|${ended ? `${ended.name}:${ended.endedAt}:${ended.outcome}:${ended.reason ?? ''}` : ''}`; // SAFE: only a run that stopped itself has a reason
    }

    /** Rewrites what changes while the same jobs run: clocks, progress lines and bars. */
    private updatePanel(): void {
        const now = this.now();
        for (const job of this.activity.running()) {
            const els = this.jobEls.get(job.id);
            if (!els) continue;
            els.elapsed.setText(formatElapsed(now - job.startedAt));
            els.line.setText(describeJobLine(job));
            els.fill?.setCssProps({ '--ert-ai-bar-width': barWidth(job) });
        }
        const ended = this.endedToShow();
        if (ended && this.lastLineEl) this.lastLineEl.setText(describeLastJob(ended, now));
        this.historyPanel?.update(this.endedToShow());
    }

    private renderChip(): void {
        const chip = this.chipEl;
        if (!chip || !this.ringEl || !this.labelEl) return;
        const view = buildChipView(this.activity.running(), this.activity.unseen(), this.aiEnabled);
        chip.toggleClass('is-idle', view.state === 'idle');
        chip.toggleClass('is-running', view.state === 'running');
        chip.toggleClass('is-stopped', view.state === 'stopped');
        if (view.state === 'hidden') {
            this.labelEl.setText('');
            return;
        }
        this.labelEl.setText(view.label);
        const fill = view.state === 'running' && view.ring.mode === 'fill';
        this.ringEl.toggleClass('is-fill', fill);
        this.ringEl.toggleClass('is-circle', view.state === 'running' && !fill);
        if (view.state === 'running' && view.ring.mode === 'fill') {
            const percent = Math.max(MIN_RING_FILL, Math.round(view.ring.fraction * 100));
            this.ringEl.setCssProps({ '--ert-ai-ring-fill': String(percent) });
        } else {
            this.ringEl.setCssProps({ '--ert-ai-ring-fill': '22' });
        }
    }

    private renderPanel(): void {
        const panel = this.panelEl;
        if (!panel) return;
        // A run starting or ending draws everything again. The history gives focus back.
        this.historyPanel?.keepFocus();
        panel.empty();
        this.jobEls.clear();
        this.lastLineEl = null;
        this.drawnShape = this.panelShape();
        // The panel takes its name from its own title. Only one panel exists at a time.
        const heading = panel.createDiv({ cls: 'ert-ai-activity-panel__heading' });
        const title = heading.createDiv({ cls: 'ert-ai-activity-panel__title', text: t('ui.aiActivity.title') });
        title.id = 'ert-ai-activity-title';
        panel.setAttr('aria-labelledby', title.id);

        const jobs = this.activity.running();
        if (jobs.length === 0) {
            heading.createDiv({ cls: 'ert-ai-activity-panel__note', text: t('ui.aiActivity.none') });
        }

        const ended = this.endedToShow();
        if (ended?.outcome === 'stoppedItself') {
            const lastEl = panel.createDiv({ cls: 'ert-ai-activity-panel__last' });
            this.lastLineEl = lastEl.createDiv({ cls: 'ert-ai-activity-panel__note', text: describeLastJob(ended, this.now()) });
            if (ended.message) {
                lastEl.createDiv({ cls: 'ert-ai-activity-panel__stop-reason', text: ended.message });
            }
        }

        // Keep live controls outside the scrolling history.
        if (jobs.length) {
            const list = panel.createDiv({ cls: 'ert-ai-activity-panel__jobs' });
            for (const job of jobs) this.renderJob(list, job);
        }

        this.historyPanel ??= new HistoryPanel(this.activity, this.now, path => {
            if (!isAiRunLogPath(path) || !this.plugin.app.vault.getFileByPath(path)) {
                new Notice(t('ui.aiActivity.history.missing'));
                return;
            }
            this.closePanel();
            void this.plugin.app.workspace.openLinkText(path, '', false);
        });
        this.historyPanel.mount(panel, ended);
        const footer = panel.createDiv({ cls: 'ert-ai-activity-panel__footer' });
        footer.createSpan({ text: t('ui.aiActivity.history.scope') });
        // A rejected key is fixed in Settings; the log has nothing to add.
        const keyRejected = ended?.outcome === 'stoppedItself' && ended.reason === 'auth';
        const link = footer.createEl('a', {
            cls: 'ert-ai-activity-panel__log',
            text: t(keyRejected ? 'ui.aiActivity.openAiSettings' : 'ui.aiActivity.openLog'),
            href: '#'
        });
        link.addEventListener('click', (event) => {
            event.preventDefault();
            if (keyRejected) this.openAiSettings();
            else void this.openLatestLog();
        });
    }

    /** The panel, and the stop it shows, stay if Settings could not open. */
    private openAiSettings(): void {
        if (openSetup(this.plugin, 'ai')) this.closePanel();
    }

    private renderJob(parent: HTMLElement, job: AiJobSnapshot): void {
        const jobEl = parent.createDiv({ cls: 'ert-ai-activity-job' });
        const head = jobEl.createDiv({ cls: 'ert-ai-activity-job__head' });
        head.createSpan({ cls: 'ert-ai-activity-job__name', text: job.name });
        const elapsed = head.createSpan({ cls: 'ert-ai-activity-job__elapsed', text: formatElapsed(this.now() - job.startedAt) });
        const line = jobEl.createDiv({ cls: 'ert-ai-activity-job__line', text: describeJobLine(job) });
        let fill: HTMLElement | null = null;
        if (job.total !== null) {
            const bar = jobEl.createDiv({ cls: 'ert-ai-activity-job__bar' });
            fill = bar.createDiv({ cls: 'ert-ai-activity-job__bar-fill' });
            fill.setCssProps({ '--ert-ai-bar-width': barWidth(job) });
        }
        this.jobEls.set(job.id, { elapsed, line, fill });
        if (!job.canOpenWindow && !job.canStop) return;
        const actions = jobEl.createDiv({ cls: 'ert-ai-activity-job__actions' });
        if (job.canOpenWindow) {
            const open = actions.createEl('button', { text: t('ui.aiActivity.openWindow'), attr: { type: 'button' } });
            open.addEventListener('click', () => {
                this.closePanel();
                this.activity.openWindow(job.id);
            });
        }
        if (job.canStop) {
            const stop = actions.createEl('button', {
                cls: 'ert-ai-activity-job__stop mod-warning',
                text: job.stopping ? t('ui.aiActivity.stoppingButton') : t('ui.aiActivity.stop'),
                attr: { type: 'button' }
            });
            stop.disabled = job.stopping;
            stop.addEventListener('click', () => this.activity.requestStop(job.id));
        }
    }

    /** Once a second while the panel is open: the clocks change, and at midnight today's total starts again. */
    private tick(): void {
        this.updatePanel();
    }

    private async openLatestLog(): Promise<void> {
        let latest: TFile | null = null;
        for (const file of this.plugin.app.vault.getMarkdownFiles()) {
            if (!isAiRunLogPath(file.path)) continue;
            if (!latest || file.stat.mtime > latest.stat.mtime) latest = file;
        }
        if (!latest) {
            new Notice(t('ui.aiActivity.noLog'));
            return;
        }
        this.closePanel();
        await this.plugin.app.workspace.openLinkText(latest.path, '', false);
    }
}
