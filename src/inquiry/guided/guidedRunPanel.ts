/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * The small popover under the Inquiry glyph during "Ask every question".
 * It shows the question being asked or asked next, the countdown, the last
 * answer, and the run's buttons. Everything else the author sees during the
 * run (the glyph, the minimap, the findings) is the single-question run's.
 *
 * The countdown repaints four times a second. Buttons are rebuilt only when
 * the run's step changes, so a click is never lost to a repaint.
 */

import { ButtonComponent, setIcon } from 'obsidian';
import { t } from '../../i18n';
import { formatExactUsdCost } from '../../ai/cost/estimateCorpusCost';
import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';
import type { GuidedRunState } from './guidedRun';

export type GuidedRunCostKind =
    /** A Local LLM: no price. */
    | 'local'
    /** Claude or OpenAI: the first question stores the book, the rest read it. */
    | 'cached'
    /** Gemini: every question sends the whole book. */
    | 'uncached';

export interface GuidedRunPanelInfo {
    modelLabel: string;
    costKind: GuidedRunCostKind;
    /** Whole run, before Start. Undefined when there is no estimate. */
    estimateUSD?: number;
    /** Questions skipped because their saved answer is current. */
    currentCount: number;
    countdownSeconds: number;
    /** Set once the run has saved its index note. */
    indexNotePath?: string;
}

export interface GuidedRunPanelHandlers {
    start(): void;
    close(): void;
    startNow(): void;
    skip(): void;
    stop(): void;
    resume(): void;
    openIndexNote(path: string): void;
    /** Opens the Inquiry log of the question that failed. */
    openLog(): void;
    pointerEnter(): void;
    pointerLeave(): void;
}

type ButtonSpec = [string, () => void, ('cta' | 'warning')?];

const ZONES = ['setup', 'pressure', 'payoff'] as const;

/** The zone names as the settings show them; the briefing reader uses them too. */
export const ZONE_KEYS = {
    setup: 'settings.inquiry.zone.setup',
    pressure: 'settings.inquiry.zone.pressure',
    payoff: 'settings.inquiry.zone.payoff'
} as const;

export class GuidedRunPanel {
    readonly el: HTMLDivElement;
    private renderedKey = '';
    private barEl?: HTMLDivElement;
    private statusEl?: HTMLDivElement;
    private costEl?: HTMLSpanElement;

    constructor(container: HTMLElement, private readonly handlers: GuidedRunPanelHandlers) {
        this.el = container.createDiv({ cls: 'ert-ui ert-inquiry-guided', attr: { role: 'region' } });
        setAccessibleLabel(this.el, t('ui.inquiryGuided.title'));
        this.el.addEventListener('pointerenter', () => this.handlers.pointerEnter());
        this.el.addEventListener('pointerleave', () => this.handlers.pointerLeave());
    }

    destroy(): void {
        this.el.remove();
    }

    /** Places the popover under the glyph, centred on it. */
    position(anchor: SVGGraphicsElement, container: HTMLElement): void {
        const anchorRect = anchor.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const matrix = anchor.getScreenCTM();
        if (!anchorRect.width || !containerRect.width || !matrix) return;
        // The glyph is drawn around its group's origin. Its box is not
        // centred there (the zones reach further one way), so the card
        // lines up with the origin, not the middle of the box.
        const centre = matrix.e - containerRect.left;
        const width = this.el.offsetWidth || 440;
        const left = Math.max(8, Math.min(containerRect.width - width - 8, centre - width / 2));
        const top = Math.min(anchorRect.bottom - containerRect.top + 8, Math.max(8, containerRect.height - this.el.offsetHeight - 8));
        this.el.style.setProperty('--ert-guided-left', `${Math.round(left)}px`);
        this.el.style.setProperty('--ert-guided-top', `${Math.round(top)}px`);
    }

    render(state: GuidedRunState, info: GuidedRunPanelInfo): void {
        const key = this.structureKey(state, info);
        if (key !== this.renderedKey) {
            this.renderedKey = key;
            this.build(state, info);
        }
        this.updateLive(state);
    }

    /** Everything that changes the popover's layout or buttons; the countdown is left out. */
    private structureKey(state: GuidedRunState, info: GuidedRunPanelInfo): string {
        return [
            state.phase,
            state.index,
            state.answered,
            state.halt?.kind ?? '',
            state.lastAnswer?.questionId ?? '',
            info.indexNotePath ?? '',
            info.estimateUSD ?? ''
        ].join('|');
    }

    private build(state: GuidedRunState, info: GuidedRunPanelInfo): void {
        // A keyboard user keeps their place: focus returns to the same button, or the first one.
        const focused = this.el.ownerDocument.activeElement;
        const hadFocus = focused !== null && focused.instanceOf(HTMLElement) && this.el.contains(focused);
        const focusedText = hadFocus ? focused.textContent : null;
        const focusedLog = hadFocus && focused.classList.contains('ert-inquiry-guided-log');
        this.buildContent(state, info);
        if (!hadFocus) return;
        const buttons = Array.from(this.el.querySelectorAll('button'));
        const match = buttons.find(button => focusedLog
            ? button.classList.contains('ert-inquiry-guided-log')
            : button.textContent === focusedText);
        (match ?? buttons.find(button => button.classList.contains('mod-cta')) ?? buttons[0])?.focus();
    }

    private buildContent(state: GuidedRunState, info: GuidedRunPanelInfo): void {
        this.el.empty();
        this.barEl = undefined;
        this.statusEl = undefined;
        this.costEl = undefined;
        this.el.dataset.phase = state.phase;
        if (state.phase === 'ready') {
            this.buildReady(state, info);
        } else if (state.phase === 'finished') {
            this.buildFinished(state, info);
        } else {
            this.buildRun(state, info);
        }
    }

    private buildReady(state: GuidedRunState, info: GuidedRunPanelInfo): void {
        const head = this.el.createDiv({ cls: 'ert-inquiry-guided-titlebar' });
        head.createDiv({ cls: 'ert-inquiry-guided-title', text: t('ui.inquiryGuided.title') });
        if (state.toAsk === 0) {
            this.iconLine('check-circle', t('ui.inquiryGuided.allCurrent'));
            this.footer([[t('ui.inquiryGuided.close'), () => this.handlers.close(), 'cta']]);
            return;
        }
        head.createSpan({ cls: 'ert-inquiry-guided-count', text: state.toAsk === 1 ? t('ui.inquiryGuided.toAskOne') : t('ui.inquiryGuided.toAskMany', { count: state.toAsk }) });
        this.zoneStrip(state, 'pending');
        if (info.currentCount > 0) {
            this.el.createDiv({ cls: 'ert-inquiry-guided-note', text: info.currentCount === 1 ? t('ui.inquiryGuided.skipsCurrentOne') : t('ui.inquiryGuided.skipsCurrentMany', { count: info.currentCount }) });
        }

        this.iconLine(info.costKind === 'local' ? 'cpu' : 'coins', this.costHead(info));
        if (info.costKind !== 'local') {
            this.el.createDiv({ cls: 'ert-inquiry-guided-note', text: info.costKind === 'cached' ? t('ui.inquiryGuided.cacheCached') : t('ui.inquiryGuided.cacheUncached') });
        }
        this.el.createDiv({ cls: 'ert-inquiry-guided-note', text: t('ui.inquiryGuided.howItRuns', { seconds: info.countdownSeconds }) });
        this.footer([
            [t('ui.inquiryGuided.cancel'), () => this.handlers.close()],
            [t('ui.inquiryGuided.start'), () => this.handlers.start(), 'cta']
        ]);
    }

    /** How many questions in each zone have the status, in the glyph's zone colours. */
    private zoneStrip(state: GuidedRunState, status: 'pending' | 'answered'): void {
        const zones = this.el.createDiv({ cls: 'ert-inquiry-guided-zones' });
        ZONES.forEach(zone => {
            const count = state.questions.filter(question => question.zone === zone && state.statuses[question.id] === status).length;
            const cell = zones.createDiv({ cls: `ert-inquiry-guided-zones-cell is-${zone}${count === 0 ? ' is-empty' : ''}` });
            cell.createDiv({ cls: 'ert-inquiry-guided-zones-count', text: String(count) });
            cell.createDiv({ cls: 'ert-inquiry-guided-zone', text: t(ZONE_KEYS[zone]) });
        });
    }

    /** A line led by an icon: the cost, the index note, all answers current. */
    private iconLine(icon: string, text: string): void {
        const line = this.el.createDiv({ cls: 'ert-inquiry-guided-costline' });
        setIcon(line.createSpan({ cls: 'ert-inquiry-guided-costline-icon' }), icon);
        line.createSpan({ text });
    }

    private costHead(info: GuidedRunPanelInfo): string {
        if (info.costKind === 'local') return info.modelLabel + ' · ' + t('ui.inquiryGuided.costLocal');
        return info.estimateUSD === undefined
            ? t('ui.inquiryGuided.costUnknown', { model: info.modelLabel })
            : t('ui.inquiryGuided.costEstimate', { model: info.modelLabel, cost: formatExactUsdCost(info.estimateUSD) });
    }

    private buildRun(state: GuidedRunState, info: GuidedRunPanelInfo): void {
        const question = state.index >= 0 ? state.questions[state.index] : undefined;
        if (question) {
            const head = this.el.createDiv({ cls: 'ert-inquiry-guided-head' });
            head.createSpan({ cls: `ert-inquiry-guided-zone is-${question.zone}`, text: t(ZONE_KEYS[question.zone]) });
            head.createSpan({ cls: 'ert-inquiry-guided-count', text: t('ui.inquiryGuided.questionOf', { current: state.position, total: state.toAsk }) });
            if (question.label.trim().toLowerCase() !== question.zone) {
                head.createSpan({ cls: 'ert-inquiry-guided-label', text: question.label });
            }
            this.el.createDiv({ cls: 'ert-inquiry-guided-question', text: question.text });
        }
        if (state.lastAnswer && state.phase !== 'asking') {
            const last = this.el.createDiv({ cls: 'ert-inquiry-guided-last' });
            last.createSpan({ cls: `ert-inquiry-guided-last-label is-${state.lastAnswer.zone}`, text: t('ui.inquiryGuided.lastAnswer', { label: state.lastAnswer.label }) });
            last.appendText(` ${state.lastAnswer.scenesCited === 1 ? t('ui.inquiryGuided.scenesCitedOne') : t('ui.inquiryGuided.scenesCitedMany', { count: state.lastAnswer.scenesCited })}`);
            if (state.lastAnswer.briefSaved) last.appendText(` ${t('ui.inquiryGuided.briefSaved')}`);
        }
        if (state.phase === 'countdown' || state.phase === 'asking') {
            const track = this.el.createDiv({ cls: 'ert-inquiry-guided-bar' });
            this.barEl = track.createDiv({ cls: `ert-inquiry-guided-bar-fill${state.phase === 'asking' ? ' is-asking' : ''}` });
        }
        // The countdown rewrites this line every second: a screen reader hears phase changes only.
        this.statusEl = this.el.createDiv({ cls: 'ert-inquiry-guided-status', attr: { 'aria-live': state.phase === 'countdown' ? 'off' : 'polite' } });
        const detail = this.haltDetail(state);
        if (detail) this.el.createDiv({ cls: 'ert-inquiry-guided-note', text: detail });

        this.footer(this.runButtons(state), lead => {
            if (state.phase === 'halted' && state.halt?.kind === 'failed') {
                const log = new ButtonComponent(lead).setIcon('file-text').onClick(event => {
                    event.stopPropagation();
                    this.handlers.openLog();
                });
                log.buttonEl.addClass('ert-inquiry-guided-log');
                setAccessibleLabel(log.buttonEl, t('ui.inquiryGuided.openLog'));
                setTooltip(log.buttonEl, t('ui.inquiryGuided.openLog'));
            }
            this.costEl = lead.createSpan({ cls: 'ert-inquiry-guided-cost' });
        });
    }

    /** In the order shown, left to right: the main button last, on the right. */
    private runButtons(state: GuidedRunState): ButtonSpec[] {
        switch (state.phase) {
            case 'countdown':
                return [
                    [t('ui.inquiryGuided.stop'), () => this.handlers.stop(), 'warning'],
                    [t('ui.inquiryGuided.skip'), () => this.handlers.skip()],
                    [t('ui.inquiryGuided.startNow'), () => this.handlers.startNow(), 'cta']
                ];
            case 'asking':
                return [[t('ui.inquiryGuided.stop'), () => this.handlers.stop(), 'warning']];
            case 'stopping':
                return [[t('ui.inquiryGuided.close'), () => this.handlers.close()]];
            case 'halted':
                if (state.halt?.kind !== 'cache') {
                    return [
                        [t('ui.inquiryGuided.close'), () => this.handlers.close()],
                        [t('ui.inquiryGuided.skip'), () => this.handlers.skip()],
                        [t('ui.inquiryGuided.tryAgain'), () => this.handlers.resume(), 'cta']
                    ];
                }
                return [
                    [t('ui.inquiryGuided.close'), () => this.handlers.close()],
                    [t('ui.inquiryGuided.resume'), () => this.handlers.resume(), 'cta']
                ];
            case 'stopped':
            default:
                return [
                    [t('ui.inquiryGuided.close'), () => this.handlers.close()],
                    [t('ui.inquiryGuided.resume'), () => this.handlers.resume(), 'cta']
                ];
        }
    }

    private haltDetail(state: GuidedRunState): string {
        if (state.phase !== 'halted' || !state.halt) return '';
        if (state.halt.kind === 'cache') return t('ui.inquiryGuided.cacheStopNext');
        if (state.halt.kind === 'failed') return t('ui.inquiryGuided.failedDetail');
        return '';
    }

    private buildFinished(state: GuidedRunState, info: GuidedRunPanelInfo): void {
        const head = this.el.createDiv({ cls: 'ert-inquiry-guided-titlebar' });
        head.createDiv({ cls: 'ert-inquiry-guided-title', text: t('ui.inquiryGuided.finishedTitle') });
        head.createSpan({ cls: 'ert-inquiry-guided-count', text: state.answered === 1 ? t('ui.inquiryGuided.answeredOne') : t('ui.inquiryGuided.answeredMany', { count: state.answered }) });
        this.zoneStrip(state, 'answered');
        if (info.indexNotePath) this.iconLine('file-text', t('ui.inquiryGuided.indexNoteSaved'));
        this.el.createDiv({ cls: 'ert-inquiry-guided-note', text: t('ui.inquiryGuided.findingsHint') });
        const indexNotePath = info.indexNotePath;
        const buttons: ButtonSpec[] = [[t('ui.inquiryGuided.close'), () => this.handlers.close(), indexNotePath ? undefined : 'cta']];
        if (indexNotePath) buttons.push([t('ui.inquiryGuided.openIndexNote'), () => this.handlers.openIndexNote(indexNotePath), 'cta']);
        this.footer(buttons, lead => {
            this.costEl = lead.createSpan({ cls: 'ert-inquiry-guided-cost' });
        });
    }

    /** The card's last row: anything `fillLead` adds sits on the left, the buttons on the right. */
    private footer(specs: ButtonSpec[], fillLead?: (lead: HTMLDivElement) => void): void {
        const row = this.el.createDiv({ cls: 'ert-inquiry-guided-footer' });
        const lead = row.createDiv({ cls: 'ert-inquiry-guided-footer-lead' });
        fillLead?.(lead);
        const group = row.createDiv({ cls: 'ert-inquiry-guided-buttons' });
        specs.forEach(([label, onClick, kind]) => {
            const button = new ButtonComponent(group).setButtonText(label).onClick(event => {
                event.stopPropagation();
                onClick();
            });
            if (kind === 'cta') button.setCta();
            if (kind === 'warning') button.setDestructive();
        });
    }

    /** The parts that change every tick: the bar, the status line and the cost. */
    private updateLive(state: GuidedRunState): void {
        if (this.barEl) {
            const share = state.phase === 'countdown' && state.countdownTotalMs > 0
                ? state.countdownMs / state.countdownTotalMs
                : 1;
            this.barEl.style.setProperty('--ert-guided-share', String(Math.max(0, Math.min(1, share))));
        }
        if (this.statusEl) this.statusEl.setText(this.statusText(state));
        if (this.costEl) {
            this.costEl.setText(state.answered > 0 && state.costUSD > 0
                ? t('ui.inquiryGuided.costSoFar', { cost: formatExactUsdCost(state.costUSD) })
                : '');
        }
    }

    private statusText(state: GuidedRunState): string {
        switch (state.phase) {
            case 'countdown':
                if (state.waitingForOther) return t('ui.inquiryGuided.waitingForOther');
                return state.paused
                    ? t('ui.inquiryGuided.paused')
                    : t('ui.inquiryGuided.startsIn', { seconds: Math.max(1, Math.ceil(state.countdownMs / 1000)) });
            case 'asking':
                return t('ui.inquiryGuided.asking');
            case 'stopping':
                return t('ui.inquiryGuided.stopping');
            case 'stopped':
                return t('ui.inquiryGuided.stopped', { answered: state.answered, total: state.toAsk });
            case 'halted': {
                const halt = state.halt;
                if (!halt) return '';
                if (halt.kind === 'cache') return t('ui.inquiryGuided.cacheStop', { label: halt.questionLabel });
                if (halt.kind === 'blocked') return t('ui.inquiryGuided.blocked', { label: halt.questionLabel, reason: halt.reason });
                return t('ui.inquiryGuided.failed', { label: halt.questionLabel, reason: halt.reason });
            }
            default:
                return '';
        }
    }
}
