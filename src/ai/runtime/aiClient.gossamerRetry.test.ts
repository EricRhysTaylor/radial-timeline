import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AIRunRequest } from '../types';
import { AIClient, AiRunStoppedAfterPaidCallError } from './aiClient';

vi.mock('../../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

const send = vi.mocked(requestProvider);
const reply = (json: unknown, status = 200) => ({ status, json, text: '', headers: {}, retryCount: 0 });
const request: AIRunRequest = {
    feature: 'Gossamer', task: 'BeatMomentumAnalysis', requiredCapabilities: ['jsonStrict'],
    userInput: 'Fixture manuscript.', userQuestion: 'Score the beats.', returnType: 'json',
    responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    overrides: { maxOutputMode: 'high', reasoningDepth: 'deep', jsonStrict: true },
    bypassInMemoryCache: true, bypassRoleTemplate: true, placeUserQuestionLast: true
};

function makeClient(provider: 'anthropic' | 'openai' | 'google') {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = provider;
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: true },
        app: { secretStorage: { getSecret: () => 'fixture-secret', setSecret: () => {} } },
        getActiveBookTitle: () => 'Fixture'
    } as unknown as RadialTimelinePlugin; // SAFE: transport is mocked, no vault or network
    return new AIClient(plugin);
}

const cases = [
    {
        provider: 'anthropic', first: 56_960, ceiling: 128_000,
        truncated: { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 80, output_tokens: 56_960 } },
        success: { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] }
    },
    {
        provider: 'google', first: 37_601, ceiling: 65_536,
        truncated: { candidates: [{ finishReason: 'MAX_TOKENS' }] },
        success: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }] }
    },
    {
        provider: 'openai', first: 48_960, ceiling: 128_000,
        truncated: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
        success: { status: 'completed', output_text: '{"ok":true}' }
    }
] as const;

describe('Gossamer output recovery through the cloud adapters', () => {
    beforeEach(() => { send.mockReset(); });

    it.each(cases)('repeats only the output budget at the $provider ceiling', async sample => {
        const client = makeClient(sample.provider);
        const prepared = await client.prepareRunEstimate(request);
        if (!prepared.ok) throw new Error(prepared.result.error);
        send.mockResolvedValueOnce(reply(sample.truncated)).mockResolvedValueOnce(reply(sample.success));
        const result = await client.run({ ...request, preparedEstimate: prepared.estimate });
        expect(send).toHaveBeenCalledTimes(2);
        const [first, second] = send.mock.calls.map(([options]) => JSON.parse(String(options.body)));
        const limit = sample.provider === 'google' ? 'maxOutputTokens'
            : sample.provider === 'openai' ? 'max_output_tokens' : 'max_tokens';
        const budget = first.generationConfig ?? first;
        expect(budget[limit]).toBe(sample.first);
        budget[limit] = sample.ceiling;
        expect(second).toEqual(first);
        expect(result.aiStatus).toBe('success');
        expect(result.retryCount).toBe(1);
        expect(result.advancedContext?.maxOutputTokens).toBe(sample.ceiling);
        if (sample.provider === 'anthropic') {
            expect(result.advancedContext?.truncatedAttempt?.usage?.outputTokens).toBe(sample.first);
        }
    });

    it('keeps the paid first call’s usage and time when the repeat stops', async () => {
        // The author stops the run while the answer is being asked for again.
        let stopRequested = false;
        send.mockResolvedValueOnce(reply(cases[0].truncated))
            .mockImplementationOnce(async () => {
                stopRequested = true;
                return reply(cases[0].success);
            });
        const failure = await makeClient('anthropic')
            .run({ ...request, shouldAbort: () => stopRequested })
            .catch((error: unknown) => error);
        expect(send).toHaveBeenCalledTimes(2);
        expect(failure).toBeInstanceOf(AiRunStoppedAfterPaidCallError);
        const stopped = failure as AiRunStoppedAfterPaidCallError;
        expect(stopped.message).toContain('the run was stopped');
        expect(stopped.paidCall.provider).toBe('anthropic');
        const truncatedAttempt = stopped.paidCall.advancedContext.truncatedAttempt;
        expect(truncatedAttempt?.usage?.outputTokens).toBe(cases[0].first);
        expect(typeof truncatedAttempt?.durationMs).toBe('number');
    });

    it('stops after a second cutoff and preserves the failure', async () => {
        send.mockResolvedValue(reply(cases[1].truncated));
        const result = await makeClient('google').run(request);
        expect(send).toHaveBeenCalledTimes(2);
        expect(result.aiReason).toBe('truncated');
        expect(result.retryCount).toBe(1);
    });

    it('does not add a third call if the ceiling response is malformed', async () => {
        send.mockResolvedValueOnce(reply(cases[0].truncated))
            .mockResolvedValue(reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{' }] }));
        const result = await makeClient('anthropic').run(request);
        expect(send).toHaveBeenCalledTimes(2);
        expect(result.aiStatus).toBe('rejected');
    });

    it('keeps refusals and non-Gossamer requests out of output recovery', async () => {
        send.mockResolvedValueOnce(reply({ stop_reason: 'refusal', content: [] }))
            .mockResolvedValue(reply(cases[0].truncated));
        const client = makeClient('anthropic');
        expect((await client.run(request)).aiReason).toBe('refusal');
        await client.run({ ...request, feature: 'PulseAnalysis' });
        expect(send).toHaveBeenCalledTimes(2);
    });

    it('does not spend another call on a context error or an already-maximal request', async () => {
        const client = makeClient('anthropic');
        send.mockResolvedValueOnce(reply({ error: { message: 'Maximum context length exceeded' } }, 400));
        await client.run(request);
        expect(send).toHaveBeenCalledTimes(1);
        send.mockResolvedValueOnce(reply(cases[0].truncated));
        await client.run({ ...request, overrides: { forceMaxOutputCeiling: true } });
        expect(send).toHaveBeenCalledTimes(2);
    });
});
