import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { ErtModal } from '../ui/ErtModal';
import type { SceneAnalysisProcessingModal } from '../modals/SceneAnalysisProcessingModal';
import type { PassageChoice } from './passageModels';
import { linkSavedPulse, locatePassages, locatingPassages } from './locatePassages';
import { passageInput, passageFindings, pulseLinesFrom } from './passageLookup';
import type { SavedPassages } from './PulsePassageStore';

const { setup, run, estimate, summary, contentLog } = vi.hoisted(() => ({
    setup: vi.fn(), run: vi.fn(), estimate: vi.fn(), summary: vi.fn(), contentLog: vi.fn()
}));
vi.mock('../ui/aiSetup', () => ({ aiSetupProblem: setup, AiSetupModal: class { open() {} } }));
vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: () => ({ run, prepareRunEstimate: estimate }) }));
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
    const start = () => locatePassages(plugin, file, saved, false, () => true, vi.fn(), 'pulse');
    return { commit, create, guard, settings, start, plugin };
}

beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    setup.mockResolvedValue(null);
    summary.mockResolvedValue({ path: 'logs' });
    estimate.mockResolvedValue({ ok: true, estimate: model });
    run.mockResolvedValue({ aiStatus: 'success', content: valid });
    vi.spyOn(ErtModal.prototype, 'open').mockImplementation(function(this: ErtModal) {
        Object.assign(this, { accepted: true });
        this.onClose();
    });
});

describe('passage lookup consent and isolation', () => {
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
        vi.mocked(ErtModal.prototype.open).mockImplementationOnce(function(this: ErtModal) { this.onClose(); });
        await f.start();
        setup.mockResolvedValueOnce('Missing credentials');
        await f.start();
        estimate.mockResolvedValueOnce({ ok: true, estimate: { ...model, effectiveInputCeiling: 5 } });
        await f.start();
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
        }, expect.any(Function));
    });
    it('stops an in-flight lookup without a second request or a late save', async () => {
        const f = fixture();
        run.mockImplementationOnce(async request => {
            expect(locatingPassages(file)).toBe(true);
            await f.start();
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
        await locatePassages(f.plugin, file, existing, true, () => true, vi.fn(), 'pulse');
        expect(f.commit).not.toHaveBeenCalled();
        expect(f.create.mock.calls[0][1]).not.toContain(quote);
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
        recordPulseUsage: vi.fn(), passageLookup: { model, config: JSON.stringify(f.settings.aiSettings) }
    };
    const scenes = { prev: null, current: { file, body: quote, sceneNumber: 2, frontmatter: {} }, next: null };
    const link = () => linkSavedPulse(f.plugin, scenes, lines, modal as unknown as SceneAnalysisProcessingModal);
    return { ...f, modal, link, load, scenes, prep };
}

describe('local lookup', () => {
    it('locates saved findings by default without requiring AI setup, a provider or a usage log', async () => {
        const f = fixture();
        Object.assign(f.settings, { aiSettings: undefined });
        await locatePassages(f.plugin, file, saved, false, () => true, vi.fn());
        expect(setup).not.toHaveBeenCalled();
        expect(estimate).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
        expect(f.create).not.toHaveBeenCalled();
        expect(f.commit).toHaveBeenCalledWith({
            [input.findings[0].key]: [expect.objectContaining({ quote, scene: 'current' })]
        }, expect.any(Function));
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
        }, expect.any(Function));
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
        }, expect.any(Function));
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
            }, expect.any(Function));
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
        expect(ErtModal.prototype.open).not.toHaveBeenCalled();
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
