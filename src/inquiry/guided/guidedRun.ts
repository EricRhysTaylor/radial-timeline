/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * "Ask every question": the Inquiry view asks each enabled question in turn,
 * Setup, then Pressure, then Payoff, exactly as a click on its button would.
 *
 * This module owns only what a click does not have: the order, the pause
 * between questions, skipping questions whose saved answer is current, Stop
 * and Resume, the cache safety stop, and the running cost. Asking a question
 * is the view's single-question run (`deps.askQuestion`), so the request, the
 * glyph, the minimap, the findings, the brief and the log are the same as a
 * click's. No DOM here: the view renders `GuidedRunState`.
 */

import type { InquiryZone } from '../state';
import {
    evaluateOmnibusCachePass,
    type OmnibusCacheProbe
} from '../runner/omnibusCacheHealth';

export type GuidedRunPhase =
    /** Start card: what the run will ask and what it costs. Nothing asked yet. */
    | 'ready'
    /** Waiting before the next question. Paused while the author reads. */
    | 'countdown'
    /** A question's request is open. */
    | 'asking'
    /** Stop was clicked while a question was open; waiting for it to close. */
    | 'stopping'
    /** The author stopped the run. Resume asks the next question. */
    | 'stopped'
    /** The run stopped itself: a question failed or the cache was not read. */
    | 'halted'
    /** Every question was asked, skipped or already current. */
    | 'finished';

export type GuidedQuestionStatus =
    /** Not asked yet in this run. */
    | 'pending'
    /** Its saved answer is current: the run does not ask it. */
    | 'current'
    | 'answered'
    /** The author clicked Skip this question. */
    | 'skipped';

export interface GuidedRunQuestion {
    id: string;
    label: string;
    zone: InquiryZone;
    /** The question as the run will ask it. */
    text: string;
}

/** What one question's single-question run came back with. */
export type GuidedQuestionOutcome =
    | {
        kind: 'answered';
        /** Brief the run saved, for the index note. */
        briefPath?: string;
        scenesCited: number;
        /** This question's cost, when the model has a price. */
        costUSD?: number;
        /** The provider's cache counts for this request; null when it gave none. */
        cacheProbe: OmnibusCacheProbe | null;
    }
    /** The run saved an error result (provider error, no answer, bad answer). */
    | { kind: 'failed'; reason: string; /** That question's Inquiry log. */ logPath?: string }
    /** The request was closed by Stop. Nothing was saved for it. */
    | { kind: 'stopped' }
    /** The question could not start (AI off, no book, request too large). */
    | { kind: 'blocked'; reason: string };

export type GuidedHaltReason =
    | { kind: 'failed'; questionLabel: string; reason: string; logPath?: string }
    | { kind: 'blocked'; questionLabel: string; reason: string }
    | { kind: 'cache'; questionLabel: string };

export interface GuidedLastAnswer {
    questionId: string;
    label: string;
    zone: InquiryZone;
    scenesCited: number;
    /** False when Stop landed after the answer was stored but before its brief was written. */
    briefSaved: boolean;
}

export interface GuidedRunState {
    phase: GuidedRunPhase;
    questions: readonly GuidedRunQuestion[];
    statuses: Readonly<Record<string, GuidedQuestionStatus>>;
    /** Index into `questions` of the question being asked or asked next; -1 when none is left. */
    index: number;
    /** Questions this run will ask (not current when it started). */
    toAsk: number;
    /** Questions answered in this run. */
    answered: number;
    /** 1-based place of the current question among `toAsk`. */
    position: number;
    countdownMs: number;
    countdownTotalMs: number;
    /** True while the author's pointer is over the popover or the findings. */
    paused: boolean;
    lastAnswer?: GuidedLastAnswer;
    halt?: GuidedHaltReason;
    costUSD: number;
    /** True while the countdown has ended but another question (one the author clicked) is still being asked. */
    waitingForOther: boolean;
    briefPaths: readonly string[];
}

export interface GuidedRunTimers {
    setInterval(handler: () => void, ms: number): number;
    clearInterval(id: number): void;
    now(): number;
}

export interface GuidedRunDeps {
    questions: readonly GuidedRunQuestion[];
    /** Ids whose saved answer is current for this book, model and corpus. */
    currentIds: ReadonlySet<string>;
    /** Asks one question: the view's single-question run. */
    askQuestion(question: GuidedRunQuestion): Promise<GuidedQuestionOutcome>;
    /** Closes the open request: the single-question cancel. */
    cancelQuestion(): void;
    /** False while another question (one the author clicked) is being asked; the run waits for it. */
    canAsk(): boolean;
    /**
     * Stop the run when a question after the first does not read the cached
     * book. Only for providers whose cache the run relies on (Claude, OpenAI):
     * a Local model has no price, and Gemini sends the whole book each time.
     */
    checkCache: boolean;
    /**
     * How long the provider keeps the book in its cache. A question asked
     * after a longer wait (the author read for a long time) stores the book
     * again; that is not a miss.
     */
    cacheWindowMs?: number | null;
    countdownMs: number;
    onChange(state: GuidedRunState): void;
    /** Called once when the run ends with every question done. */
    onFinished(state: GuidedRunState): void | Promise<void>;
    timers?: GuidedRunTimers;
}

const TICK_MS = 250;

const defaultTimers: GuidedRunTimers = {
    setInterval: (handler, ms) => window.setInterval(handler, ms),
    clearInterval: id => window.clearInterval(id),
    now: () => Date.now()
};

export class GuidedRun {
    private state: GuidedRunState;
    private readonly timers: GuidedRunTimers;
    private tickId: number | null = null;
    private lastTickAt = 0;
    private cacheArmed = false;
    private lastAnswerAt: number | null = null;
    private disposed = false;
    private finishedNotified = false;

    constructor(private readonly deps: GuidedRunDeps) {
        this.timers = deps.timers ?? defaultTimers;
        const statuses: Record<string, GuidedQuestionStatus> = {};
        deps.questions.forEach(q => {
            statuses[q.id] = deps.currentIds.has(q.id) ? 'current' : 'pending';
        });
        const toAsk = deps.questions.filter(q => statuses[q.id] === 'pending').length;
        this.state = {
            phase: 'ready',
            questions: deps.questions,
            statuses,
            index: this.nextPendingIndex(statuses, 0),
            toAsk,
            answered: 0,
            position: toAsk > 0 ? 1 : 0,
            countdownMs: 0,
            countdownTotalMs: deps.countdownMs,
            paused: false,
            costUSD: 0,
            waitingForOther: false,
            briefPaths: []
        };
    }

    getState(): GuidedRunState {
        return this.state;
    }

    /** Start card's Start: asks the first question at once. */
    start(): void {
        if (this.state.phase !== 'ready') return;
        if (this.state.index < 0) {
            this.finish();
            return;
        }
        if (!this.deps.canAsk()) {
            // A question the author clicked is still running: wait for it, as the countdown does.
            this.update({ phase: 'countdown', countdownMs: 0, countdownTotalMs: this.deps.countdownMs, waitingForOther: true });
            this.startTicking();
            return;
        }
        void this.askCurrent();
    }

    /** Asks the waiting question now, without the rest of the countdown. */
    startNow(): void {
        if (this.state.phase !== 'countdown') return;
        if (!this.deps.canAsk()) {
            this.update({ countdownMs: 0, waitingForOther: true });
            return;
        }
        void this.askCurrent();
    }

    /** Skips the waiting question and counts down to the one after it. */
    skip(): void {
        if (this.state.phase !== 'countdown' && this.state.phase !== 'stopped' && this.state.phase !== 'halted') return;
        const question = this.state.questions[this.state.index];
        if (!question) return;
        const statuses = { ...this.state.statuses, [question.id]: 'skipped' as const };
        this.advanceFrom(statuses);
    }

    /** Stops the run. An open request is closed, as a single question's cancel does. */
    stop(): void {
        if (this.state.phase === 'asking') {
            this.update({ phase: 'stopping' });
            this.deps.cancelQuestion();
            return;
        }
        if (this.state.phase === 'countdown') {
            this.stopTicking();
            this.update({ phase: 'stopped', waitingForOther: false });
        }
    }

    /** After Stop or a halt: counts down to the question that was next. */
    resume(): void {
        if (this.state.phase !== 'stopped' && this.state.phase !== 'halted') return;
        if (this.state.index < 0) {
            this.finish();
            return;
        }
        this.cacheArmed = false; // A resumed run arms the cache again on its first question.
        this.beginCountdown({ halt: undefined });
    }

    /** The countdown waits while the author reads the popover or the findings. */
    setPaused(paused: boolean): void {
        if (this.state.paused === paused) return;
        this.update({ paused });
    }

    /** The view closed: no further question is asked. An open request runs on, as a click's does. */
    dispose(): void {
        this.disposed = true;
        this.stopTicking();
    }

    private async askCurrent(): Promise<void> {
        const question = this.state.questions[this.state.index];
        if (!question || this.disposed) return;
        this.stopTicking();
        const cacheWindow = this.deps.cacheWindowMs;
        if (cacheWindow && this.lastAnswerAt !== null && this.timers.now() - this.lastAnswerAt >= cacheWindow) {
            this.cacheArmed = false;
        }
        this.update({ phase: 'asking', countdownMs: 0, waitingForOther: false });
        let outcome: GuidedQuestionOutcome;
        try {
            outcome = await this.deps.askQuestion(question);
        } catch (error) {
            outcome = { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
        }
        if (this.disposed) return;
        this.handleOutcome(question, outcome);
    }

    private handleOutcome(question: GuidedRunQuestion, outcome: GuidedQuestionOutcome): void {
        const stopRequested = this.state.phase === 'stopping';
        if (outcome.kind === 'answered') {
            this.lastAnswerAt = this.timers.now();
            const statuses = { ...this.state.statuses, [question.id]: 'answered' as const };
            const answered = this.state.answered + 1;
            const patch: Partial<GuidedRunState> = {
                statuses,
                answered,
                lastAnswer: { questionId: question.id, label: question.label, zone: question.zone, scenesCited: outcome.scenesCited, briefSaved: Boolean(outcome.briefPath) },
                costUSD: this.state.costUSD + (outcome.costUSD ?? 0),
                briefPaths: outcome.briefPath ? [...this.state.briefPaths, outcome.briefPath] : this.state.briefPaths
            };
            if (this.deps.checkCache && outcome.cacheProbe) {
                const decision = evaluateOmnibusCachePass({
                    passIndex: answered,
                    probe: outcome.cacheProbe,
                    cacheArmedBefore: this.cacheArmed
                });
                this.cacheArmed = decision.cacheArmed;
                // A miss with nothing left to ask costs nothing more: the run finishes.
                const nextIndex = this.nextPendingIndex(statuses, this.state.index + 1);
                // A Stop the author asked for wins over the cache halt.
                if (decision.abort && nextIndex >= 0 && !stopRequested) {
                    this.update({ ...patch, index: nextIndex, position: this.positionOf(nextIndex) });
                    this.halt({ kind: 'cache', questionLabel: question.label });
                    return;
                }
            }
            if (stopRequested) {
                // The answer arrived whole before the request closed: it is saved.
                const nextIndex = this.nextPendingIndex(statuses, this.state.index + 1);
                this.update({ ...patch, phase: 'stopped', index: nextIndex, position: this.positionOf(nextIndex) });
                this.finishIfDone();
                return;
            }
            this.advanceFrom(statuses, patch);
            return;
        }
        if (outcome.kind === 'stopped' || stopRequested) {
            this.update({ phase: 'stopped' });
            return;
        }
        this.halt(outcome.kind === 'failed'
            ? { kind: 'failed', questionLabel: question.label, reason: outcome.reason, logPath: outcome.logPath }
            : { kind: 'blocked', questionLabel: question.label, reason: outcome.reason });
    }

    private advanceFrom(statuses: Record<string, GuidedQuestionStatus>, patch: Partial<GuidedRunState> = {}): void {
        const index = this.nextPendingIndex(statuses, this.state.index + 1);
        if (index < 0) {
            this.update({ ...patch, statuses, index });
            this.finish();
            return;
        }
        this.update({ ...patch, statuses, index });
        this.beginCountdown();
    }

    private beginCountdown(patch: Partial<GuidedRunState> = {}): void {
        this.update({
            ...patch,
            phase: 'countdown',
            waitingForOther: false,
            countdownMs: this.deps.countdownMs,
            countdownTotalMs: this.deps.countdownMs,
            position: this.positionOf(this.state.index)
        });
        this.startTicking();
    }

    private halt(halt: GuidedHaltReason): void {
        this.stopTicking();
        this.update({ phase: 'halted', halt, waitingForOther: false });
    }

    private finishIfDone(): void {
        if (this.state.index < 0) this.finish();
    }

    private finish(): void {
        this.stopTicking();
        this.update({ phase: 'finished', index: -1, waitingForOther: false });
        if (this.finishedNotified) return;
        this.finishedNotified = true;
        void this.deps.onFinished(this.state);
    }

    private startTicking(): void {
        this.stopTicking();
        this.lastTickAt = this.timers.now();
        this.tickId = this.timers.setInterval(() => this.tick(), TICK_MS);
    }

    private stopTicking(): void {
        if (this.tickId !== null) {
            this.timers.clearInterval(this.tickId);
            this.tickId = null;
        }
    }

    private tick(): void {
        const now = this.timers.now();
        const elapsed = now - this.lastTickAt;
        this.lastTickAt = now;
        if (this.state.phase !== 'countdown') return;
        // Start or Start now was clicked while another question ran: go as soon as it ends, pause or not.
        if (this.state.waitingForOther && this.state.countdownMs === 0 && this.deps.canAsk()) {
            void this.askCurrent();
            return;
        }
        if (this.state.paused) return;
        const countdownMs = Math.max(0, this.state.countdownMs - elapsed);
        if (countdownMs <= 0) {
            if (!this.deps.canAsk()) {
                if (!this.state.waitingForOther || this.state.countdownMs !== 0) this.update({ countdownMs: 0, waitingForOther: true });
                return;
            }
            void this.askCurrent();
            return;
        }
        this.update({ countdownMs });
    }

    private nextPendingIndex(statuses: Record<string, GuidedQuestionStatus>, from: number): number {
        const questions = this.state?.questions ?? this.deps.questions;
        for (let i = Math.max(0, from); i < questions.length; i += 1) {
            if (statuses[questions[i].id] === 'pending') return i;
        }
        return -1;
    }

    /** 1-based place of `index` among the questions the run asks (current ones left out). */
    private positionOf(index: number): number {
        if (index < 0) return this.state.toAsk;
        let position = 0;
        for (let i = 0; i <= index; i += 1) {
            if (!this.deps.currentIds.has(this.state.questions[i].id)) position += 1;
        }
        return position;
    }

    private update(patch: Partial<GuidedRunState>): void {
        this.state = { ...this.state, ...patch };
        if (!this.disposed) this.deps.onChange(this.state);
    }
}
