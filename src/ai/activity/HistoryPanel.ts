/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { getModelDisplayName } from '../../utils/modelResolver';
import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';
import { formatExactUsdCost } from '../cost/estimateCorpusCost';
import type { AiActivity, AiEndedJob } from './aiActivity';
import { buildTodayView, formatElapsed } from './aiActivityText';
import type { HistoryDay, HistoryRange, HistoryRun } from './aiHistory';
import { emptySpend, localDay, type AiSpend } from './aiSpend';

function amount(spend: AiSpend): string {
    if (!spend.pricedCalls && spend.unknownCalls) return t('ui.aiActivity.history.unknown');
    return formatExactUsdCost(spend.costUSD) + (spend.unknownCalls ? '+' : '');
}

function requests(count: number): string {
    return count === 1 ? t('ui.aiActivity.history.request') : t('ui.aiActivity.history.requests', { count });
}

const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const label = (day: HistoryDay): string => dateLabel.format(new Date(day.day + 'T12:00:00'));

/** A control that can hold focus: a range by its days, a paging arrow by name, a log arrow by its run. */
type FocusKey = HistoryRange | HistoryRun | string;

/**
 * History scrolls independently of Stop. A reply redraws it: the list keeps
 * its place, keyboard focus goes back to the control that had it, and a
 * button being pressed is left alone until the press is over.
 */
export class HistoryPanel {
    private size: HistoryRange = 1;
    private offset = 0;
    private drawn = '';
    private list?: HTMLElement;
    /** The arrows and the list of the current drawing. The ranges are in `controls`. */
    private focusable = new Map<HistoryRun | string, HTMLElement>();
    /** The control that had focus when the whole panel was emptied. */
    private carried?: FocusKey;
    private carriedScroll?: number;
    private period = '';
    private controls = new Map<HistoryRange, HTMLButtonElement>();
    private body!: HTMLElement;
    private ended: AiEndedJob | null = null;

    constructor(private activity: AiActivity, private now: () => number, private openLog: (path: string) => void) {}

    mount(panel: HTMLElement, ended: AiEndedJob | null): void {
        const section = panel.createDiv({ cls: 'ert-ai-history' });
        section.toggleClass('is-live', this.activity.running().length > 0);
        const tabs = section.createDiv({ cls: 'ert-ai-history__ranges' });
        const names = [t('ui.aiActivity.spend.today.label'), t('ui.aiActivity.history.week'), t('ui.aiActivity.history.month')];
        this.controls.clear();
        for (const size of [1, 7, 30] as const) {
            const button = tabs.createEl('button', { text: names[this.controls.size], attr: { type: 'button' } });
            this.controls.set(size, button);
            button.addEventListener('click', () => {
                this.size = size;
                this.offset = 0;
                this.update(this.ended);
            });
        }
        this.body = section.createDiv({ cls: 'ert-ai-history__body' });
        this.drawn = '';
        this.update(ended);
    }

    /** The whole panel is about to be emptied and drawn again: note which control has focus. */
    keepFocus(): void {
        this.carried = this.focused();
        this.carriedScroll = this.list?.scrollTop;
    }

    private focused(): FocusKey | undefined {
        const active = this.body.ownerDocument.activeElement;
        for (const [key, el] of [...this.controls, ...this.focusable]) {
            if (el === active) return key;
        }
        return undefined;
    }

    /** `pressOver`: the call comes from a button's own click, which ends its press. */
    update(ended: AiEndedJob | null, pressOver = false): void {
        this.ended = ended;
        const now = this.now();
        const day = localDay(now);
        const today = this.activity.today();
        const history = this.activity.history;
        const key = [day, history.revision, this.size, this.offset].join('/');
        if (key === this.drawn) return;
        // Replacing a button under a press would lose its click. The panel's
        // clock asks again within a second.
        if (!pressOver && this.body.querySelector('button:active')) return;
        this.drawn = key;
        for (const [size, button] of this.controls) button.setAttr('aria-pressed', String(size === this.size));
        const period = [day, this.size, this.offset].join('/');
        const scroll = period === this.period ? this.carriedScroll ?? this.list?.scrollTop : 0;
        this.carriedScroll = undefined;
        this.period = period;
        const held = this.focused() ?? this.carried;
        this.carried = undefined;
        this.focusable.clear();
        this.body.empty();
        const days = history.range(day, this.size, this.offset);
        const totals = emptySpend();
        let count = 0;
        for (const item of days) {
            count += item.requests;
            totals.costUSD += item.costUSD;
            totals.pricedCalls += item.pricedCalls;
            totals.unknownCalls += item.unknownCalls;
        }
        const summary = this.body.createDiv({ cls: 'ert-ai-history__summary' });
        setTooltip(summary.createSpan({ text: t('ui.aiActivity.history.estimate') }), t('ui.aiActivity.spend.caveat'));
        summary.createSpan({ cls: 'ert-ai-history__amount', text: amount(totals) });
        summary.createSpan({ text: requests(count) });
        if (totals.unknownCalls) {
            const unknown = totals.unknownCalls;
            this.body.createDiv({ cls: 'ert-ai-activity-panel__note', text: unknown === 1
                ? t('ui.aiActivity.spend.unknown.one') : t('ui.aiActivity.spend.unknown.many', { count: unknown }) });
        }
        if (this.size > 1) this.chart(days);
        else {
            const bar = buildTodayView(today, this.activity.running(), ended, now)?.bar;
            if (bar) {
                const track = this.body.createDiv({ cls: 'ert-ai-activity-panel__today-bar', attr: { 'aria-hidden': 'true' } });
                track.setCssProps({ '--ert-ai-run-share': bar.runPercent + '%' });
                const legend = this.body.createDiv({ cls: 'ert-ai-activity-panel__today-legend' });
                for (const part of ['rest', 'run'] as const) {
                    if (!bar[part]) continue;
                    track.createDiv({ cls: 'ert-ai-activity-panel__today-part is-' + part });
                    legend.createSpan({ cls: 'ert-ai-activity-panel__today-key is-' + part, text: bar[part] });
                }
            }
        }
        if (history.unavailable) this.body.createDiv({ cls: 'ert-ai-activity-panel__stop-reason', text: t('ui.aiActivity.history.unavailable') });
        const list = this.body.createDiv({ cls: 'ert-ai-history__list', attr: { tabindex: '0', role: 'region' } });
        setAccessibleLabel(list, t('ui.aiActivity.history.runs'));
        if (!count && !days.some(item => item.runs.length) && !this.activity.running().length) {
            list.createDiv({ cls: 'ert-ai-activity-panel__note', text: t('ui.aiActivity.history.empty') });
        }
        for (const item of days) {
            if (!item.runs.length) continue;
            const group = list.createDiv({ cls: 'ert-ai-history__day' });
            group.createSpan({ text: this.size === 1 ? t('ui.aiActivity.history.runs') : label(item) });
            if (this.size > 1) group.createSpan({ text: amount(item) });
            for (const run of item.runs) this.row(list, run);
        }
        this.list = list;
        this.focusable.set('list', list);
        if (scroll) list.scrollTop = scroll;
        if (held === undefined) return;
        // An arrow that is gone, or now disabled, hands focus to the list beside it.
        const next = typeof held === 'number' ? this.controls.get(held) : this.focusable.get(held);
        const usable = next && !(next as HTMLButtonElement).disabled ? next : list;
        usable.focus({ preventScroll: true });
    }

    private chart(days: HistoryDay[]): void {
        const plot = this.body.createDiv({ cls: 'ert-ai-history__plot' });
        const peak = Math.max(...days.map(item => item.costUSD));
        const first = days[days.length - 1];
        for (const item of [...days].reverse()) {
            const hint = [label(item), amount(item), requests(item.requests)].join(' · ');
            const column = plot.createDiv({ cls: 'ert-ai-history__column', attr: { role: 'img' } });
            setTooltip(column, hint);
            column.toggleClass('has-cost', item.costUSD > 0);
            column.setCssProps({ '--ert-ai-height': (peak ? item.costUSD / peak * 100 : 0) + '%' });
        }
        const axis = this.body.createDiv({ cls: 'ert-ai-history__axis' });
        this.page(axis, -1, !this.activity.history.hasEarlier(first.day));
        axis.createSpan({ text: label(first) + ' – ' + label(days[0]) });
        this.page(axis, 1, this.offset === 0);
    }

    private page(axis: HTMLElement, direction: number, disabled: boolean): void {
        const button = axis.createEl('button', { cls: 'clickable-icon ert-ai-history__icon', attr: { type: 'button' } });
        this.focusable.set(direction < 0 ? 'earlier' : 'later', button);
        setTooltip(button, t(direction < 0 ? 'ui.aiActivity.history.earlier' : 'ui.aiActivity.history.later'));
        setIcon(button, direction < 0 ? 'chevron-left' : 'chevron-right');
        button.disabled = disabled;
        button.addEventListener('click', () => {
            this.offset -= direction * this.size;
            this.update(this.ended, true);
        });
    }

    private row(list: HTMLElement, run: HistoryRun): void {
        const row = list.createDiv({ cls: 'ert-ai-history__run' });
        const time = timeLabel.format(run.endedAt);
        const link = run.log;
        const main = row.createDiv({ cls: 'ert-ai-history__main' });
        main.createSpan({ cls: 'ert-ai-history__name', text: run.name });
        if (link) {
            const button = main.createEl('button', { cls: 'clickable-icon ert-ai-history__icon ert-ai-history__icon--log', attr: { type: 'button' } });
            this.focusable.set(run, button);
            setTooltip(button, t('ui.aiActivity.history.log', { name: run.name, time }));
            setIcon(button, 'arrow-up-right');
            button.addEventListener('click', () => this.openLog(link));
        }
        main.createSpan({ cls: 'ert-ai-history__cost', text: amount(run) });
        const details = row.createDiv({ cls: 'ert-ai-history__details' });
        details.createSpan({ text: time });
        if (run.model) details.createSpan({ cls: 'ert-ai-history__model', text: getModelDisplayName(run.model) });
        details.createSpan({ text: formatElapsed(run.endedAt - run.startedAt) });
        const status = details.createSpan({ text: t(`ui.aiActivity.outcome.${run.outcome}`) });
        status.toggleClass('is-warning', run.outcome !== 'finished');
    }
}
