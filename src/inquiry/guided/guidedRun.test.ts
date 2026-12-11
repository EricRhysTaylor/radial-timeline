import { describe, expect, it, vi } from 'vitest';
import {
    GuidedRun,
    type GuidedQuestionOutcome,
    type GuidedRunDeps,
    type GuidedRunQuestion,
    type GuidedRunState,
    type GuidedRunTimers
} from './guidedRun';

const Q = (id: string, zone: GuidedRunQuestion['zone']): GuidedRunQuestion => ({ id, label: id, zone, text: `${id}?` });
const QUESTIONS = [Q('s1', 'setup'), Q('s2', 'setup'), Q('p1', 'pressure'), Q('y1', 'payoff')];

/** Manual clock: `advance` runs the countdown's ticks. */
function fakeTimers() {
    let now = 0;
    let handler: (() => void) | null = null;
    const timers: GuidedRunTimers = {
        setInterval: (h) => { handler = h; return 1; },
        clearInterval: () => { handler = null; },
        now: () => now
    };
    return {
        timers,
        advance(ms: number) {
            for (let t = 0; t < ms; t += 250) { now += 250; handler?.(); }
        },
        get ticking() { return handler !== null; }
    };
}

const answered = (extra: Partial<Extract<GuidedQuestionOutcome, { kind: 'answered' }>> = {}): GuidedQuestionOutcome => ({
    kind: 'answered', scenesCited: 3, costUSD: 0.02, cacheProbe: null, briefPath: 'b.md', ...extra
});

function setup(overrides: Partial<GuidedRunDeps> = {}) {
    const clock = fakeTimers();
    const asked: string[] = [];
    const pending: Array<(o: GuidedQuestionOutcome) => void> = [];
    const states: GuidedRunState[] = [];
    const deps: GuidedRunDeps = {
        questions: QUESTIONS,
        currentIds: new Set(),
        askQuestion: (q) => { asked.push(q.id); return new Promise(resolve => pending.push(resolve)); },
        cancelQuestion: vi.fn(),
        canAsk: () => true,
        checkCache: false,
        countdownMs: 8000,
        onChange: s => states.push(s),
        onFinished: vi.fn(),
        timers: clock.timers,
        ...overrides
    };
    const run = new GuidedRun(deps);
    /** Resolves the open question and lets the run handle it. */
    const answer = async (o: GuidedQuestionOutcome = answered()) => { pending.shift()?.(o); await Promise.resolve(); await Promise.resolve(); };
    return { run, deps, clock, asked, answer, states };
}

describe('GuidedRun', () => {
    it('asks every question in order, waiting the countdown between them', async () => {
        const { run, clock, asked, answer, deps } = setup();
        expect(run.getState().phase).toBe('ready');
        run.start();
        expect(asked).toEqual(['s1']);
        await answer();
        expect(run.getState().phase).toBe('countdown');
        expect(run.getState().lastAnswer?.questionId).toBe('s1');
        clock.advance(7750);
        expect(asked).toEqual(['s1']);
        clock.advance(250);
        expect(asked).toEqual(['s1', 's2']);
        await answer();
        clock.advance(8000);
        await answer();
        clock.advance(8000);
        await answer();
        expect(asked).toEqual(['s1', 's2', 'p1', 'y1']);
        expect(run.getState().phase).toBe('finished');
        expect(run.getState().answered).toBe(4);
        expect(deps.onFinished).toHaveBeenCalledTimes(1);
    });

    it('does not ask questions whose saved answer is current', async () => {
        const { run, clock, asked, answer } = setup({ currentIds: new Set(['s2', 'p1']) });
        expect(run.getState().toAsk).toBe(2);
        run.start();
        await answer();
        expect(run.getState().position).toBe(2);
        clock.advance(8000);
        expect(asked).toEqual(['s1', 'y1']);
    });

    it('waits while the author reads, and Start now asks at once', async () => {
        const { run, clock, asked, answer } = setup();
        run.start();
        await answer();
        run.setPaused(true);
        clock.advance(60000);
        expect(asked).toEqual(['s1']);
        run.setPaused(false);
        clock.advance(4000);
        expect(asked).toEqual(['s1']);
        run.startNow();
        expect(asked).toEqual(['s1', 's2']);
    });

    it('Skip this question moves to the next one', async () => {
        const { run, clock, asked, answer } = setup();
        run.start();
        await answer();
        run.skip();
        expect(run.getState().statuses.s2).toBe('skipped');
        clock.advance(8000);
        expect(asked).toEqual(['s1', 'p1']);
    });

    it('Stop closes the open request; Resume asks that question again', async () => {
        const { run, clock, asked, answer, deps } = setup();
        run.start();
        await answer();
        clock.advance(8000);
        run.stop();
        expect(deps.cancelQuestion).toHaveBeenCalledTimes(1);
        expect(run.getState().phase).toBe('stopping');
        await answer({ kind: 'stopped' });
        expect(run.getState().phase).toBe('stopped');
        expect(run.getState().statuses.s2).toBe('pending');
        run.resume();
        clock.advance(8000);
        expect(asked).toEqual(['s1', 's2', 's2']);
    });

    it('keeps an answer that arrived whole just before Stop', async () => {
        const { run, answer } = setup();
        run.start();
        run.stop();
        await answer();
        expect(run.getState().phase).toBe('stopped');
        expect(run.getState().statuses.s1).toBe('answered');
        expect(run.getState().questions[run.getState().index].id).toBe('s2');
    });

    it('Stop during the countdown asks nothing more', async () => {
        const { run, clock, asked, answer, deps } = setup();
        run.start();
        await answer();
        run.stop();
        expect(deps.cancelQuestion).not.toHaveBeenCalled();
        clock.advance(60000);
        expect(asked).toEqual(['s1']);
        expect(run.getState().phase).toBe('stopped');
    });

    it('a failed question stops the run instead of counting as done', async () => {
        const { run, clock, asked, answer } = setup();
        run.start();
        await answer({ kind: 'failed', reason: 'The provider refused the key.' });
        expect(run.getState().phase).toBe('halted');
        expect(run.getState().halt).toEqual({ kind: 'failed', questionLabel: 's1', reason: 'The provider refused the key.' });
        expect(run.getState().statuses.s1).toBe('pending');
        clock.advance(60000);
        expect(asked).toEqual(['s1']);
    });

    it('stops when a question after the first does not read the cached book', async () => {
        const { run, clock, asked, answer } = setup({ checkCache: true });
        run.start();
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 40000, hasCacheSignals: true } }));
        clock.advance(8000);
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        expect(run.getState().phase).toBe('halted');
        expect(run.getState().halt).toEqual({ kind: 'cache', questionLabel: 's2' });
        expect(run.getState().statuses.s2).toBe('answered');
        clock.advance(60000);
        expect(asked).toEqual(['s1', 's2']);
    });

    it('a Stop the author asked for wins over a cache miss on the same answer', async () => {
        const { run, clock, answer } = setup({ checkCache: true });
        run.start();
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 40000, hasCacheSignals: true } }));
        clock.advance(8000);
        run.stop();
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        expect(run.getState().phase).toBe('stopped');
        expect(run.getState().halt ?? null).toBeNull();
        expect(run.getState().statuses.s2).toBe('answered');
    });

    it('a wait longer than the cache window is not a cache miss', async () => {
        const { run, clock, asked, answer } = setup({ checkCache: true, cacheWindowMs: 30 * 60_000 });
        run.start();
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 40000, hasCacheSignals: true } }));
        run.setPaused(true);
        clock.advance(31 * 60_000);
        run.setPaused(false);
        run.startNow();
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        expect(run.getState().phase).toBe('countdown');
        clock.advance(8000);
        expect(asked).toEqual(['s1', 's2', 'p1']);
    });

    it('waits for a question the author clicked during the countdown', async () => {
        let otherRunning = false;
        const { run, clock, asked, answer } = setup({ canAsk: () => !otherRunning });
        run.start();
        await answer();
        otherRunning = true;
        clock.advance(20000);
        expect(asked).toEqual(['s1']);
        expect(run.getState().phase).toBe('countdown');
        expect(run.getState().waitingForOther).toBe(true);
        run.startNow();
        expect(asked).toEqual(['s1']);
        otherRunning = false;
        clock.advance(250);
        expect(asked).toEqual(['s1', 's2']);
    });

    it('keeps waiting while the pointer stays on the card after Start now', async () => {
        const { run, clock, asked, answer } = setup();
        run.start();
        await answer();
        run.setPaused(true);
        run.startNow();
        await answer();
        clock.advance(60000);
        expect(asked).toEqual(['s1', 's2']);
        expect(run.getState().paused).toBe(true);
    });

    it('a cache miss on the last question finishes the run', async () => {
        const { run, clock, answer, deps } = setup({ checkCache: true, currentIds: new Set(['s2', 'p1']) });
        run.start();
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 40000, hasCacheSignals: true } }));
        clock.advance(8000);
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        expect(run.getState().phase).toBe('finished');
        expect(deps.onFinished).toHaveBeenCalledTimes(1);
    });

    it('a Local model never stops over the cache', async () => {
        const { run, clock, asked, answer } = setup({ checkCache: false });
        run.start();
        await answer(answered({ cacheProbe: { cacheReadTokens: 5, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        clock.advance(8000);
        await answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        expect(run.getState().phase).toBe('countdown');
        clock.advance(8000);
        expect(asked).toEqual(['s1', 's2', 'p1']);
    });

    it('adds up the cost and the briefs for the index note', async () => {
        const { run, clock, answer, deps } = setup({ currentIds: new Set(['s2', 'p1']) });
        run.start();
        await answer(answered({ costUSD: 0.19, briefPath: 'one.md' }));
        clock.advance(8000);
        await answer(answered({ costUSD: 0.025, briefPath: 'two.md' }));
        const state = run.getState();
        expect(state.costUSD).toBeCloseTo(0.215);
        expect(state.briefPaths).toEqual(['one.md', 'two.md']);
        expect(deps.onFinished).toHaveBeenCalledWith(expect.objectContaining({ briefPaths: ['one.md', 'two.md'] }));
    });

    it('asks nothing after the view closes', async () => {
        const { run, clock, asked, answer } = setup();
        run.start();
        await answer();
        run.dispose();
        clock.advance(60000);
        expect(asked).toEqual(['s1']);
    });

    it('Start waits for a question the author clicked, then asks even with the pointer on the card', async () => {
        let otherRunning = true;
        const { run, clock, asked } = setup({ canAsk: () => !otherRunning });
        run.setPaused(true);
        run.start();
        expect(asked).toEqual([]);
        expect(run.getState().phase).toBe('countdown');
        expect(run.getState().waitingForOther).toBe(true);
        clock.advance(1000);
        expect(asked).toEqual([]);
        otherRunning = false;
        clock.advance(250);
        expect(asked).toEqual(['s1']);
    });

    it('the counter names the next question after a late answer to Stop, or a cache stop', async () => {
        const stopped = setup();
        stopped.run.start();
        stopped.run.stop();
        await stopped.answer();
        expect(stopped.run.getState().position).toBe(2);

        const cache = setup({ checkCache: true });
        cache.run.start();
        await cache.answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 40000, hasCacheSignals: true } }));
        cache.clock.advance(8000);
        await cache.answer(answered({ cacheProbe: { cacheReadTokens: 0, cacheCreatedTokens: 0, hasCacheSignals: true } }));
        expect(cache.run.getState().phase).toBe('halted');
        expect(cache.run.getState().questions[cache.run.getState().index].id).toBe('p1');
        expect(cache.run.getState().position).toBe(3);
    });

    it('a failed question keeps its own log for the card', async () => {
        const { run, answer } = setup();
        run.start();
        await answer({ kind: 'failed', reason: 'No answer.', logPath: 'Logs/s1.md' });
        expect(run.getState().halt).toEqual({ kind: 'failed', questionLabel: 's1', reason: 'No answer.', logPath: 'Logs/s1.md' });
    });

    it('says the brief was saved only when it was', async () => {
        const { run, clock, answer } = setup();
        run.start();
        await answer(answered({ briefPath: undefined }));
        expect(run.getState().lastAnswer?.briefSaved).toBe(false);
        clock.advance(8000);
        await answer();
        expect(run.getState().lastAnswer?.briefSaved).toBe(true);
    });

    it('finishes at once when every answer is current', () => {
        const { run, asked, deps } = setup({ currentIds: new Set(QUESTIONS.map(q => q.id)) });
        run.start();
        expect(asked).toEqual([]);
        expect(run.getState().phase).toBe('finished');
        expect(deps.onFinished).toHaveBeenCalledTimes(1);
    });
});
