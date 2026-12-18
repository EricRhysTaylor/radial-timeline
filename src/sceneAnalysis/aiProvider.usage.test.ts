import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import type { Vault } from 'obsidian';
import type { AIRunResult } from '../ai/types';
import { buildPulseRunRequest, callAiProvider, extractEvidenceText, PulseRunStoppedError } from './aiProvider';
import { buildSceneAnalysisPrompt } from '../ai/prompts/sceneAnalysis';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../ai/runtime/aiClient', async original => ({ ...await original<typeof import('../ai/runtime/aiClient')>(), getAIClient: () => ({ run }) }));
vi.mock('../ai/runtime/runtimeSelection', () => ({
    getCanonicalAiSettings: () => ({ provider: 'anthropic' }),
    resolveConfiguredSelection: () => ({ provider: 'anthropic' })
}));
vi.mock('../ai/log', async importOriginal => ({
    ...await importOriginal<typeof import('../ai/log')>(),
    ensurePulseLogsRoot: vi.fn(async () => ({})),
    resolveAvailableLogPath: () => 'test-log.md'
}));

const result = (patch: Partial<AIRunResult> = {}): AIRunResult => ({
    provider: 'anthropic', modelRequested: 'claude-opus-5-5', modelResolved: 'claude-opus-5-5',
    content: JSON.stringify({
        previousSceneAnalysis: [], currentSceneAnalysis: [{ title: 'Stakes', sign: '+', comment: 'Clear stakes.' }],
        nextSceneAnalysis: [], sceneGrade: 'A', improvement: 'Keep the ending.'
    }),
    responseData: { usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0 } },
    aiStatus: 'success', reason: 'test', warnings: [], ...patch
});

const plugin = { settings: { logApiInteractions: false } } as unknown as RadialTimelinePlugin;
const vault = { create: vi.fn() } as unknown as Vault;

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('Pulse answer handling', () => {
    it('returns the answer as typed data', async () => {
        run.mockResolvedValue(result());
        const response = await callAiProvider(plugin, vault, 'prompt', null, 'manuscript');
        expect(response.parsedAnalysis).toMatchObject({ sceneGrade: 'A', improvement: 'Keep the ending.' });
    });
    it.each([
        ['an answer that breaks the schema', { content: JSON.stringify({ currentSceneAnalysis: [{ scene: '1', grade: 'A', comment: 'Old shape.' }] }) }],
        ['an answer that is not JSON', { content: 'invalid' }],
        ['a failed run', { aiStatus: 'error' as const, error: 'Failed validation' }]
    ])('writes one log entry for %s', async (_name, patch) => {
        run.mockResolvedValue(result(patch));
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript')).rejects.toThrow();
        expect(vi.mocked(vault.create)).toHaveBeenCalledTimes(1);
    });
    it('writes one log entry when the runtime throws', async () => {
        run.mockRejectedValue(new Error('network failed'));
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript')).rejects.toThrow('network failed');
        expect(vi.mocked(vault.create)).toHaveBeenCalledTimes(1);
    });
    it('preserves the provider stop reason without carrying the prompt or response in the error', async () => {
        run.mockResolvedValue(result({ aiStatus: 'rejected', aiReason: 'spend_cap', content: null, error: 'Denied' }));
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript'))
            .rejects.toMatchObject({ name: 'AiCallFailedError', failure: { aiStatus: 'rejected', aiReason: 'spend_cap' } });
        expect(vault.create).toHaveBeenCalledTimes(1);
    });
    it('reports a stopped run as stopped, with no error log', async () => {
        run.mockRejectedValue(new Error('AI request cancelled: permission was withdrawn or the run was stopped.'));
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript', '1', undefined, undefined, () => true))
            .rejects.toBeInstanceOf(PulseRunStoppedError);
        expect(vi.mocked(vault.create)).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalled();
    });
    it('keeps a bad answer a failure when Stop comes after it', async () => {
        run.mockResolvedValue(result({ content: 'invalid' }));
        const error = await callAiProvider(plugin, vault, 'prompt', null, 'manuscript', '1', undefined, undefined, () => true).catch(e => e);
        expect(error).not.toBeInstanceOf(PulseRunStoppedError);
        expect(vi.mocked(vault.create)).toHaveBeenCalledTimes(1);
    });
    it('still logs a failure when the run was not stopped', async () => {
        run.mockRejectedValue(new Error('network failed'));
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript', '1', undefined, undefined, () => false))
            .rejects.toThrow('network failed');
        expect(vi.mocked(vault.create)).toHaveBeenCalledTimes(1);
    });
});

describe('Pulse log evidence', () => {
    it('finds the scene text in the prompt the plugin builds', () => {
        const scene = (sceneNumber: number | null, body: string) => ({ sceneNumber, body });
        const middle = buildSceneAnalysisPrompt({ prev: scene(1, 'PREV BODY'), current: scene(2, 'CURRENT BODY'), next: scene(3, 'NEXT BODY') });
        expect(extractEvidenceText(middle)).toBe('Previous scene (1):\nPREV BODY\n\nCurrent scene (2):\nCURRENT BODY\n\nNext scene (3):\nNEXT BODY\n');
        const single = buildSceneAnalysisPrompt({ prev: null, current: scene(null, 'ONLY BODY'), next: null });
        expect(extractEvidenceText(single)).toBe('Current scene:\nONLY BODY\n');
    });
});

describe('Pulse provider usage observation', () => {
    it('does not persist manuscript content on failures when content logging is off', async () => {
        run.mockResolvedValue(result({ aiStatus: 'rejected', content: null, error: 'Synthetic failure' }));
        await expect(callAiProvider(plugin, vault, 'PRIVATE_FIXTURE_MANUSCRIPT', null, 'fixture')).rejects.toThrow();
        const creates = vi.mocked(vault.create).mock.calls;
        expect(creates.length).toBeGreaterThan(0);
        expect(creates.every(([, content]) => !content.includes('PRIVATE_FIXTURE_MANUSCRIPT'))).toBe(true);
    });
    it('emits exactly once on a valid response, with logging disabled', async () => {
        run.mockResolvedValue(result());
        const observer = vi.fn();
        await callAiProvider(plugin, vault, 'prompt', null, 'manuscript', '1', undefined, observer);
        expect(observer).toHaveBeenCalledTimes(1);
        expect(observer.mock.calls[0][0]).toMatchObject({ costUSD: 0.006, partial: false, cache: 'none' });
    });
    it.each(['invalid-json', 'provider-error'])('retains billed usage when %s fails', async failure => {
        run.mockResolvedValue(result(failure === 'invalid-json'
            ? { content: 'invalid' } : { aiStatus: 'error', error: 'Failed validation' }));
        const observer = vi.fn();
        await expect(callAiProvider(plugin, vault, 'prompt', 'subplot', 'subplot', '1', undefined, observer)).rejects.toThrow();
        expect(observer).toHaveBeenCalledTimes(1);
        expect(observer.mock.calls[0][0].costUSD).toBe(0.006);
    });
    it('prices an interrupted paid answer without saving the response', async () => {
        const { AiRunStoppedAfterPaidCallError } = await import('../ai/runtime/aiClient');
        const observe = vi.fn();
        run.mockRejectedValueOnce(new AiRunStoppedAfterPaidCallError(new Error('Stopped'), { ...result(), advancedContext: {} as never }));
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript', undefined, undefined, observe, () => true))
            .rejects.toBeInstanceOf(PulseRunStoppedError);
        expect(observe).toHaveBeenCalledTimes(1);
        expect(observe.mock.calls[0][0].costUSD).toBeGreaterThan(0);
        expect(vault.create).not.toHaveBeenCalled();
    });

    it('emits unavailable instead of zero when the runtime throws before returning usage', async () => {
        run.mockRejectedValue(new Error('network failed'));
        const observer = vi.fn();
        await expect(callAiProvider(plugin, vault, 'prompt', null, 'manuscript', '1', undefined, observer)).rejects.toThrow('network failed');
        expect(observer).toHaveBeenCalledTimes(1);
        expect(observer.mock.calls[0][0]).toMatchObject({ costUSD: null, partial: true });
    });
});

describe('Pulse run request', () => {
    it('regenerates on every run: skips the in-memory answer cache, not the provider cache', () => {
        const request = buildPulseRunRequest('Triplet prompt');
        expect(request.bypassInMemoryCache).toBe(true);
        expect(request.bypassProviderReuse).toBeUndefined();
    });
});
