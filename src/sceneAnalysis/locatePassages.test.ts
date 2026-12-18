import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import type { SceneAnalysisProcessingModal } from '../modals/SceneAnalysisProcessingModal';
import type { PassageChoice } from './passageModels';
import { PassageBatch } from './pulseRunGuard';
import { linkSavedPulse, locatePassages, locatingPassages, watchPassageLookup } from './locatePassages';
import { passageInput, passageFindings, pulseLinesFrom } from './passageLookup';
import type { SavedPassages } from './PulsePassageStore';

const { setup, run, estimate, summary, contentLog } = vi.hoisted(() => ({
    setup: vi.fn(), run: vi.fn(), estimate: vi.fn(), summary: vi.fn(), contentLog: vi.fn()
}));
vi.mock('../ui/aiSetup', () => ({ aiSetupProblem: setup, AiSetupModal: class { open() {} } }));
vi.mock('../ai/runtime/aiClient', async original => ({ ...await original<typeof import('../ai/runtime/aiClient')>(), getAIClient: () => ({ run, prepareRunEstimate: estimate }) }));
vi.mock('../ai/log', async original => ({
    ...await original<typeof import('../ai/log')>(),
    ensurePulseLogsRoot: summary, ensurePulseContentLogsRoot: contentLog,
    resolveAvailableLogPath: () => 'summary.md'
}));

const file = makeFile('Book/2.md');
const quote = 'The pin caught the light.';
const lines = pulseLinesFrom({ currentSceneAnalysis: ['A / Keep it.', 'Pin + / A vivid light.'] });
const input = passageInput(passageFindings(lines), { current: quote });
const valid = JSON.stringify({ F1: 'C1' });
const saved = { files: { current: file }, record: { links: {} } } as SavedPassages;
const model = { provider: 'openai', model: { id: 'test' }, tokenEstimateInput: 155, effectiveInputCeiling: 900 };
function fixture() {
    const commit = vi.fn(async () => true);
    const guard = vi.fn(async () => true);
    const create = vi.fn();
    const settings = { enableAiSceneAnalysis: true, aiSettings: { provider: 'openai' }, logApiInteractions: false };
    const plugin = { app: { vault: { create } }, settings,
        pulsePassages: { prepare: async () => ({ input, guard, commit }) }
    } as unknown as RadialTimelinePlugin;
    let active = true;
    const stop = () => { active = false; };
    const start = () => locatePassages(plugin, saved, 'pulse', () => active);
    return { commit, create, guard, settings, start, stop, plugin };
}

beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
    setup.mockResolvedValue(null);
    summary.mockResolvedValue({ path: 'logs' });
    estimate.mockResolvedValue({ ok: true, estimate: model });
    run.mockResolvedValue({ aiStatus: 'success', content: valid });

});

describe('passage lookup consent and isolation', () => {
    it.each([
        { aiStatus: 'auth' }, { aiStatus: 'rejected', aiReason: 'spend_cap' },
        { aiStatus: 'rejected', aiReason: 'quota_exceeded' }
    ])('keeps the rest of the book offline after $aiStatus $aiReason', async failure => {
        const f = fixture();
        const batch = new PassageBatch();
        run.mockResolvedValueOnce(failure);
        for (let i = 0; i < 4; i++) {
            expect(await locatePassages(f.plugin, saved, 'pulse', () => true, batch)).toMatchObject({ fallback: true });
        }
        expect(run).toHaveBeenCalledOnce();
        expect(estimate).toHaveBeenCalledOnce();
        expect(f.commit).toHaveBeenCalledTimes(4);
        await locatePassages(f.plugin, saved, 'pulse', () => true, new PassageBatch());
        expect(run).toHaveBeenCalledTimes(2);
    });

    it('uses the independent linking model even without a configured primary provider', async () => {
        const f = fixture();
        f.settings.aiSettings.provider = 'none';
        const target = { ...model, model: { id: 'gpt-6-luna' } };
        estimate.mockResolvedValueOnce({ ok: true, estimate: target });
        expect(await locatePassages(f.plugin, saved, 'luna', () => true)).toEqual({ count: 1 });
        expect(setup).not.toHaveBeenCalled();
        expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            task: 'PulsePassageLookup', providerOverride: 'openai',
            policyOverride: { type: 'pinned', pinnedAlias: 'gpt-6-luna' }
        }));
        expect(f.commit).toHaveBeenCalledWith(expect.any(Object), expect.any(Function), 'gpt-6-luna');
        expect(f.settings.aiSettings.provider).toBe('none');
    });
    it('allows offline text search with the AI switch off and blocks cloud calls', async () => {
        const f = fixture();
        f.settings.enableAiSceneAnalysis = false;
        expect(await locatePassages(f.plugin, saved, 'haiku', () => true)).toBeUndefined();
        expect(await locatePassages(f.plugin, saved, 'script', () => true)).toEqual({ count: 1, fallback: false });
        expect(f.commit).toHaveBeenCalledOnce();
        expect(estimate).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
    });
    it('keeps paid usage after Stop without writing links or logging content', async () => {
        const { AiRunStoppedAfterPaidCallError } = await import('../ai/runtime/aiClient');
        const f = fixture();
        f.settings.logApiInteractions = true;
        run.mockImplementationOnce(async () => {
            f.stop();
            throw new AiRunStoppedAfterPaidCallError(new Error('Stopped'), {
                provider: 'openai', modelRequested: 'test', advancedContext: {} as never,
                responseData: { usage: { prompt_tokens: 1234, completion_tokens: 54 } }
            });
        });
        await f.start();
        expect(f.commit).not.toHaveBeenCalled();
        expect(contentLog).not.toHaveBeenCalled();
        expect(f.create).toHaveBeenCalledOnce();
        expect(f.create.mock.calls[0][1]).toMatch(/1,?234/);
        expect(f.create.mock.calls[0][1]).toContain('cancelled');
    });

    it('uses the reviewed estimate and only writes links and a content-free summary', async () => {
        const f = fixture();
        await f.start();
        expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ preparedEstimate: model, task: 'PulsePassageLookup' }));
        expect(f.commit).toHaveBeenCalledOnce();
        expect(contentLog).not.toHaveBeenCalled();
        expect(f.create).toHaveBeenCalledOnce();
        expect(f.create.mock.calls[0][1]).not.toMatch(/caught the light|vivid image|Keep it|Book\/2/);
        expect(locatingPassages(file)).toBe(false);
    });
    it('does not dispatch after dismissal, setup problems, over-budget input, permission withdrawal or changed prose', async () => {
        const f = fixture();
        await locatePassages(f.plugin, saved, 'pulse', () => false);
        setup.mockResolvedValueOnce('Missing credentials');
        await f.start();
        estimate.mockResolvedValueOnce({ ok: true, estimate: { ...model, effectiveInputCeiling: 5 } });
        expect(await f.start()).toEqual({ count: 1, fallback: true });
        f.commit.mockClear();
        f.guard.mockResolvedValueOnce(false);
        await f.start();
        f.settings.enableAiSceneAnalysis = false;
        await f.start();
        expect(run).not.toHaveBeenCalled();
        expect(f.commit).not.toHaveBeenCalled();
    });
    it('uses text search for missing links after a confirmed manual AI request fails', async () => {
        const f = fixture();
        run.mockRejectedValueOnce(new Error('offline'));
        await f.start();
        expect(f.commit).toHaveBeenCalledExactlyOnceWith({
            [input.findings[0].key]: [expect.objectContaining({ quote })]
        }, expect.any(Function), 'script');
    });
    it('reports busy state to existing and newly mounted pins and releases it after failure', async () => {
        const f = fixture();
        const seen: boolean[] = [];
        const off = watchPassageLookup(file, () => seen.push(locatingPassages(file)));
        const pending = f.start();
        const other: boolean[] = [];
        const unsubscribe = watchPassageLookup(file, () => other.push(locatingPassages(file)));
        off();
        f.stop();
        await pending;
        unsubscribe();
        expect(seen).toEqual([false, true]);
        expect(other).toEqual([true, false]);
        expect(run).not.toHaveBeenCalled();
    });
    it('stops an in-flight lookup without a second request or a late save', async () => {
        const f = fixture();
        run.mockImplementationOnce(async request => {
            expect(locatingPassages(file)).toBe(true);
            f.stop();
            expect(request.shouldAbort()).toBe(true);
            return { aiStatus: 'success', content: valid };
        });
        await f.start();
        expect(run).toHaveBeenCalledOnce();
        expect(f.commit).not.toHaveBeenCalled();
        expect(locatingPassages(file)).toBe(false);
    });
    it.each([{ aiStatus: 'error', error: quote }, { aiStatus: 'success', content: 'malformed' },
        { aiStatus: 'success', content: '{"F1":"NONE"}' }])('preserves links on failures and empty results', async result => {
        const f = fixture();
        const existing = { ...saved, record: { ...saved.record, links: {
            [input.findings[0].key]: [{ quote, scene: 'current' as const, context: quote }]
        } } };
        run.mockResolvedValueOnce(result);
        await locatePassages(f.plugin, existing, 'pulse', () => true);
        expect(f.commit).not.toHaveBeenCalled();
        expect(f.create.mock.calls[0][1]).not.toContain(quote);
    });
    it('lets text fallback repair a dead link while still preserving a live link', async () => {
        const f = fixture();
        const dead = {
            ...saved,
            record: { ...saved.record, links: { [input.findings[0].key]: [{ quote: 'Removed quote text.', scene: 'current' as const, context: 'dead' }] } },
            liveLinks: {}
        };
        run.mockRejectedValueOnce(new Error('offline'));
        expect(await locatePassages(f.plugin, dead, 'pulse', () => true)).toEqual({ count: 1, fallback: true });
        expect(f.commit).toHaveBeenCalledExactlyOnceWith({
            [input.findings[0].key]: [expect.objectContaining({ quote })]
        }, expect.any(Function), 'script');
    });
    it('runs independent pinned models even when plugin.settings.aiSettings is not initialized yet', async () => {
        const f = fixture();
        Object.assign(f.settings, { aiSettings: undefined });
        const target = { ...model, model: { id: 'gpt-6-luna' } };
        estimate.mockResolvedValueOnce({ ok: true, estimate: target });
        expect(await locatePassages(f.plugin, saved, 'luna', () => true)).toEqual({ count: 1 });
        expect(run).toHaveBeenCalledOnce();
    });
    it('rejects silent provider substitution when mode is pulse (local-only stays local)', async () => {
        const f = fixture();
        f.settings.aiSettings.provider = 'ollama';
        // Estimate unexpectedly returns openai instead of ollama.
        estimate.mockResolvedValueOnce({ ok: true, estimate: { ...model, provider: 'openai' } });
        expect(await locatePassages(f.plugin, saved, 'pulse', () => true)).toEqual({ count: 1, fallback: true });
        expect(run).not.toHaveBeenCalled();
    });
    it('returns undefined when guard fails on a zero-link AI NONE or zero-match fallback response', async () => {
        const f = fixture();
        run.mockResolvedValueOnce({ aiStatus: 'success', content: '{"F1":"NONE"}' });
        f.guard.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        expect(await f.start()).toBeUndefined();

        const weak = passageInput(passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['Pin + / An image.'] })), { current: quote });
        Object.assign(f.plugin.pulsePassages, { prepare: async () => ({ input: weak, guard: f.guard, commit: f.commit }) });
        run.mockRejectedValueOnce(new Error('offline'));
        f.guard.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        expect(await f.start()).toBeUndefined();
    });
    it('prevents concurrent automatic and manual lookups on the same file without getting stuck busy', async () => {
        const f = fixture();
        let release!: () => void;
        run.mockImplementationOnce(() => new Promise(resolve => {
            release = () => resolve({ aiStatus: 'success', content: valid });
        }));
        const first = f.start();
        await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
        expect(locatingPassages(file)).toBe(true);
        expect(await locatePassages(f.plugin, saved, 'script', () => true)).toBeUndefined();
        release();
        expect(await first).toEqual({ count: 1 });
        expect(locatingPassages(file)).toBe(false);
    });
    it('aborts paused estimate and commit without stale writes or dispatch after book or settings change', async () => {
        const f = fixture();
        let releaseEstimate!: () => void;
        estimate.mockImplementationOnce(() => new Promise(resolve => {
            releaseEstimate = () => resolve({ ok: true, estimate: model });
        }));
        const pendingEstimate = f.start();
        await vi.waitFor(() => expect(estimate).toHaveBeenCalledOnce());
        Object.assign(f.settings, { activeBookId: 'other-book' });
        releaseEstimate();
        expect(await pendingEstimate).toBeUndefined();
        expect(run).not.toHaveBeenCalled();
        expect(f.commit).not.toHaveBeenCalled();
        expect(locatingPassages(file)).toBe(false);

        // Pause at commit, change provider settings, release commit: current() guard passed to commit must return false.
        const f2 = fixture();
        let releaseCommit!: () => void;
        let commitCurrent!: () => boolean;
        f2.commit.mockImplementationOnce((_links, current) => new Promise(resolve => {
            commitCurrent = current;
            releaseCommit = () => resolve(current());
        }));
        const pendingCommit = f2.start();
        await vi.waitFor(() => expect(f2.commit).toHaveBeenCalledOnce());
        f2.settings.aiSettings.provider = 'anthropic';
        expect(commitCurrent()).toBe(false);
        releaseCommit();
        expect(await pendingCommit).toBeUndefined();
        expect(locatingPassages(file)).toBe(false);
    });
});

function automatic(model: PassageChoice = 'pulse') {
    const f = fixture();
    const prep = (texts: string[], current = quote) => {
        const data = passageInput(passageFindings(pulseLinesFrom({ currentSceneAnalysis: texts })), { current });
        Object.assign(f.plugin.pulsePassages, { prepare: async () => ({ input: data, commit: f.commit, guard: f.guard }) });
        return data;
    };
    if (model !== 'script') prep(['Pin + / A vivid image.']);
    const load = vi.fn(async () => ({ ...saved, version: 'snapshot' }));
    Object.assign(f.plugin.pulsePassages, { load });
    const modal = {
        isAborted: vi.fn(() => false), recordPassageResult: vi.fn(), showPassageProgress: vi.fn(),
        recordPulseUsage: vi.fn(), passageBatch: new PassageBatch(), passageLookup: { model, config: JSON.stringify(f.settings.aiSettings) }
    };
    const scenes = { prev: null, current: { file, body: quote, sceneNumber: 2, frontmatter: {} }, next: null };
    const link = () => linkSavedPulse(f.plugin, scenes, lines, modal as unknown as SceneAnalysisProcessingModal);
    return { ...f, modal, link, load, scenes, prep };
}

describe('local lookup', () => {
    it('locates saved findings by default without requiring AI setup, a provider or a usage log', async () => {
        const f = fixture();
        Object.assign(f.settings, { aiSettings: undefined });
        await locatePassages(f.plugin, saved, 'script', () => true);
        expect(setup).not.toHaveBeenCalled();
        expect(estimate).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
        expect(f.create).not.toHaveBeenCalled();
        expect(f.commit).toHaveBeenCalledWith({
            [input.findings[0].key]: [expect.objectContaining({ quote, scene: 'current' })]
        }, expect.any(Function), 'script');
    });
    it('links after save with no extra AI request and skips changed sources', async () => {
        const f = automatic('script');
        await f.link();
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 1);
        expect(f.modal.recordPulseUsage).not.toHaveBeenCalled();
        f.scenes.current.body = 'A change after analysis.';
        await f.link();
        expect(f.commit).toHaveBeenCalledOnce();
        expect(estimate).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
    });
    it('leaves existing links alone when no local result is strong enough', async () => {
        const f = automatic('script');
        const weak = passageInput(passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['Pin + / An image.'] })), { current: quote });
        Object.assign(f.plugin.pulsePassages, { prepare: async () => ({ input: weak, commit: f.commit }) });
        await f.link();
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 0);
        expect(f.commit).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
    });
});

describe('automatic second pass', () => {
    it('counts consecutive failed links independently of analysis and resets on a valid response', async () => {
        const f = automatic();
        run.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ aiStatus: 'timeout' })
            .mockResolvedValueOnce({ aiStatus: 'success', content: valid }).mockResolvedValue({ aiStatus: 'timeout' });
        for (let i = 0; i < 8; i++) await f.link();
        expect(run).toHaveBeenCalledTimes(6);
        expect(f.modal.recordPassageResult).toHaveBeenCalledTimes(8);
        expect(f.modal.recordPassageResult).toHaveBeenLastCalledWith(file.basename, expect.any(Number), true);
    });

    it('stops further AI linking after a thrown authentication error', async () => {
        const f = automatic();
        run.mockRejectedValueOnce({ status: 401, error: 'invalid x-api-key' });
        await f.link();
        await f.link();
        expect(run).toHaveBeenCalledOnce();
        expect(f.modal.recordPassageResult).toHaveBeenCalledTimes(2);
    });

    it('reviews every finding before any write and respects an explicit NONE', async () => {
        const f = automatic();
        const data = f.prep(['Pin + / A vivid light.', 'Reflection + / A vivid image.']);
        run.mockResolvedValueOnce({ aiStatus: 'success', content: '{"F1":"NONE","F2":"C1"}' });
        await f.link();
        expect(run.mock.calls[0][0].userInput).toContain('Pin + / A vivid light.');
        expect(run.mock.calls[0][0].userInput).toContain('Reflection + / A vivid image.');
        expect(run).toHaveBeenCalledBefore(f.commit);
        expect(f.commit).toHaveBeenCalledExactlyOnceWith({
            [data.findings[0].key]: [],
            [data.findings[1].key]: [expect.objectContaining({ quote })]
        }, expect.any(Function), 'test');
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 1);
    });
    it('honors NONE even if another finding points at an invalid passage', async () => {
        const f = automatic();
        f.prep(['Pin + / A vivid light.', 'Reflection + / A vivid image.']);
        run.mockResolvedValueOnce({ aiStatus: 'success', content: '{"F1":"NONE","F2":"C99"}' });
        await f.link();
        expect(f.commit).not.toHaveBeenCalled();
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 0);
    });
    it('allows a different passage even when text search would match every finding', async () => {
        const f = automatic();
        const correction = 'She unfastened it from her collar.';
        f.scenes.current.body = quote + '\n\n' + correction;
        const data = f.prep(['Pin + / A vivid light.'], f.scenes.current.body);
        run.mockResolvedValueOnce({ aiStatus: 'success', content: '{"F1":"C2"}' });
        await f.link();
        expect(run).toHaveBeenCalledOnce();
        expect(f.commit).toHaveBeenCalledExactlyOnceWith({
            [data.findings[0].key]: [expect.objectContaining({ quote: correction })]
        }, expect.any(Function), 'test');
    });
    it.each(['offline', 'timeout', 'malformed', 'invalid ID', 'estimate', 'over budget'])(
        'uses text search once if the AI lookup fails (%s)', async failure => {
            const f = automatic();
            const data = f.prep(['Pin + / A vivid light.', 'Emotion + / A kind gesture.']);
            if (failure === 'offline') run.mockRejectedValueOnce(new Error('offline'));
            if (failure === 'timeout') run.mockResolvedValueOnce({ aiStatus: 'timeout' });
            if (failure === 'malformed') run.mockResolvedValueOnce({ aiStatus: 'success', content: 'broken' });
            if (failure === 'invalid ID') run.mockResolvedValueOnce({ aiStatus: 'success', content: '{"F1":"C99","F2":"C98"}' });
            if (failure === 'estimate') estimate.mockResolvedValueOnce({ ok: false });
            if (failure === 'over budget') estimate.mockResolvedValueOnce({ ok: true, estimate: { ...model, effectiveInputCeiling: 5 } });
            await f.link();
            const dispatched = !['estimate', 'over budget'].includes(failure);
            expect(run).toHaveBeenCalledTimes(dispatched ? 1 : 0);
            expect(f.modal.recordPulseUsage).toHaveBeenCalledTimes(dispatched ? 1 : 0);
            expect(f.commit).toHaveBeenCalledExactlyOnceWith({
                [data.findings[0].key]: [expect.objectContaining({ quote })]
            }, expect.any(Function), 'script');
            expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 1, true);
        });
    it('does not fill in a comparison the model explicitly declined', async () => {
        const f = automatic();
        f.prep(['Compare + / The pin and light.']);
        run.mockResolvedValueOnce({ aiStatus: 'success', content: '{"F1":"NONE","F1b":"NONE"}' });
        await f.link();
        expect(f.commit).not.toHaveBeenCalled();
        expect(run).toHaveBeenCalledOnce();
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 0);
    });
    it.each(['stop', 'settings', 'book'])('suppresses fallback after a change to %s', async change => {
        const f = automatic();
        f.prep(['Pin + / A vivid light.']);
        run.mockImplementationOnce(async () => {
            if (change === 'stop') f.modal.isAborted.mockReturnValue(true);
            if (change === 'settings') f.settings.aiSettings.provider = 'google';
            if (change === 'book') Object.assign(f.settings, { activeBookId: 'another' });
            throw new Error('offline');
        });
        await f.link();
        expect(run).toHaveBeenCalledOnce();
        expect(f.commit).not.toHaveBeenCalled();
    });
    it('does not attempt a second write if the verified result is stale', async () => {
        const f = automatic();
        f.prep(['Pin + / A vivid light.']);
        f.commit.mockResolvedValueOnce(false);
        await f.link();
        expect(run).toHaveBeenCalledOnce();
        expect(f.commit).toHaveBeenCalledOnce();
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, undefined);
    });
    it('uses the saved Pulse model without another prompt, records usage and accepts fenced JSON', async () => {
        const f = automatic();
        run.mockResolvedValueOnce({ aiStatus: 'success', content: '```json\n' + valid + '\n```' });
        await f.link();
        expect(f.load).toHaveBeenCalledWith(file, lines, true);
        expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ providerOverride: 'openai' }));
        expect(f.modal.recordPulseUsage).toHaveBeenCalledOnce();
        expect(f.commit).toHaveBeenCalledOnce();
        expect(f.modal.recordPassageResult).toHaveBeenCalledWith(file.basename, 1);
    });
    it.each([
        ['haiku', 'anthropic', 'claude-haiku-5-5'],
        ['luna', 'openai', 'gpt-6-luna'],
        ['hydrogen', 'google', 'gemini-4-hydrogen']
    ] as const)('pins %s only for lookup and rejects provider or model substitutions', async (choice, provider, id) => {
        const f = automatic(choice);
        f.settings.aiSettings.provider = 'ollama';
        f.modal.passageLookup.config = JSON.stringify(f.settings.aiSettings);
        const target = { ...model, provider, model: { id } };
        estimate.mockResolvedValueOnce({ ok: true, estimate: { ...target, provider: 'ollama' } });
        await f.link();
        estimate.mockResolvedValueOnce({ ok: true, estimate: { ...target, model: { id: 'other' } } });
        await f.link();
        expect(run).not.toHaveBeenCalled();
        estimate.mockResolvedValueOnce({ ok: true, estimate: target });
        await f.link();
        const routing = { providerOverride: provider, policyOverride: { type: 'pinned', pinnedAlias: id } };
        expect(estimate).toHaveBeenLastCalledWith(expect.objectContaining(routing));
        expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            ...routing, task: 'PulsePassageLookup', preparedEstimate: target
        }));
        expect(f.settings.aiSettings).toEqual({ provider: 'ollama' });
        expect(f.commit).toHaveBeenCalledOnce();
    });
    it('does not send a changed scene, provider or superseded triplet', async () => {
        const f = automatic();
        f.load.mockResolvedValueOnce({ ...saved, version: '' });
        await f.link();
        f.scenes.current.body = 'New text';
        await f.link();
        f.scenes.current.body = quote;
        f.settings.aiSettings.provider = 'google';
        await f.link();
        expect(estimate).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
        expect(f.modal.recordPassageResult).toHaveBeenCalledTimes(3);
    });
    it('isolates lookup failures and discards results after Stop', async () => {
        const f = automatic();
        run.mockRejectedValueOnce(new Error('offline'));
        await f.link();
        expect(f.modal.recordPassageResult).toHaveBeenCalledOnce();
        run.mockImplementationOnce(async request => {
            f.modal.isAborted.mockReturnValue(true);
            expect(request.shouldAbort()).toBe(true);
            return { aiStatus: 'success', content: valid };
        });
        await f.link();
        expect(f.commit).not.toHaveBeenCalled();
        expect(f.modal.recordPassageResult).toHaveBeenCalledOnce();
        expect(locatingPassages(file)).toBe(false);
    });
});
