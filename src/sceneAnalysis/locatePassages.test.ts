import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { ErtModal } from '../ui/ErtModal';
import { locatePassages, locatingPassages } from './locatePassages';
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
const lines = pulseLinesFrom({ currentSceneAnalysis: ['A / Keep it.', 'Pin + / A vivid image.'] });
const input = passageInput(passageFindings(lines), { current: quote });
const valid = JSON.stringify({ links: [{ finding: 'F1', passages: [{ scene: 'current', paragraph: 'C1', quote }] }] });
const saved = { files: { current: file } } as SavedPassages;
const model = { provider: 'openai', model: { id: 'test' }, tokenEstimateInput: 155, effectiveInputCeiling: 900 };
function fixture() {
    const commit = vi.fn(async () => true);
    const guard = vi.fn(async () => true);
    const create = vi.fn();
    const settings = { enableAiSceneAnalysis: true, aiSettings: { provider: 'openai' }, logApiInteractions: false };
    const plugin = { app: { vault: { create } }, settings,
        pulsePassages: { prepare: async () => ({ input, guard, commit }) }
    } as unknown as RadialTimelinePlugin;
    const start = () => locatePassages(plugin, file, saved, false, () => true, vi.fn());
    return { commit, create, guard, settings, start };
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
        { aiStatus: 'success', content: '{"links":[{"finding":"F1","passages":[]}]}' }])('preserves links on failures and empty results', async result => {
        const f = fixture();
        run.mockResolvedValueOnce(result);
        await f.start();
        expect(f.commit).not.toHaveBeenCalled();
        expect(f.create.mock.calls[0][1]).not.toContain(quote);
    });
});
