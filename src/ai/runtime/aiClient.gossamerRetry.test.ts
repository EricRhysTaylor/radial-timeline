import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AIRunRequest } from '../types';
import { AIClient, MAX_INPUT_TOKENS_FOR_AUTOMATIC_JSON_RETRY } from './aiClient';
import { buildGossamerRunRequest } from '../../GossamerCommands';

vi.mock('../../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

const send = vi.mocked(requestProvider);
const reply = (json: unknown, status = 200) => ({ status, json, text: '', headers: {}, retryCount: 0 });

function makePlugin(provider: 'anthropic' | 'openai' | 'google') {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = provider;
    return {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: true },
        app: { secretStorage: { getSecret: () => 'fixture-secret', setSecret: () => {} } },
        getActiveBookTitle: () => 'Fixture'
    } as unknown as RadialTimelinePlugin; // SAFE: transport is mocked, no vault or network
}

function gossamerRequest(plugin: RadialTimelinePlugin, manuscriptText = 'Fixture manuscript.'): AIRunRequest {
    return buildGossamerRunRequest(plugin, {
        beats: [{ beatName: 'Opening', beatNumber: 1, idealRange: '0-10' }],
        beatSystem: 'Save The Cat',
        signal: 'momentum',
        manuscriptText
    });
}

const cases = [
    {
        provider: 'anthropic', ceiling: 128_000, limit: 'max_tokens',
        cutOff: { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 80, output_tokens: 128_000 } }
    },
    {
        provider: 'google', ceiling: 65_536, limit: 'maxOutputTokens',
        cutOff: { candidates: [{ finishReason: 'MAX_TOKENS' }] }
    },
    {
        provider: 'openai', ceiling: 128_000, limit: 'max_output_tokens',
        cutOff: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }
    }
] as const;

describe('Gossamer asks for the full answer length on its one call', () => {
    beforeEach(() => { send.mockReset(); });

    it.each(cases)('sends the $provider ceiling first and never a second call when cut off', async sample => {
        const plugin = makePlugin(sample.provider);
        send.mockResolvedValue(reply(sample.cutOff));
        const result = await new AIClient(plugin).run(gossamerRequest(plugin));
        expect(send).toHaveBeenCalledTimes(1);
        const body = JSON.parse(String(send.mock.calls[0][0].body));
        expect((body.generationConfig ?? body)[sample.limit]).toBe(sample.ceiling);
        expect(result.aiStatus).not.toBe('success');
        // The author is told it was cut off, on every provider.
        expect(result.aiReason).toBe('truncated');
        expect(result.advancedContext?.maxOutputTokens).toBe(sample.ceiling);
    });
});

describe('A reply that is not the JSON asked for', () => {
    beforeEach(() => { send.mockReset(); });
    const malformed = { stop_reason: 'end_turn', content: [{ type: 'text', text: '{' }] };

    it('limits a counted pass to one transport attempt, even on malformed JSON', async () => {
        const plugin = makePlugin('anthropic');
        send.mockResolvedValue(reply(malformed));
        await new AIClient(plugin).run({ ...gossamerRequest(plugin), singleAttempt: true });
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][1]?.retryPolicy.maxAttempts).toBe(1);
    });

    it('preserves an authentication failure on JSON repair for the batch guard', async () => {
        const plugin = makePlugin('anthropic');
        send.mockResolvedValueOnce(reply(malformed))
            .mockResolvedValueOnce(reply({ error: { type: 'authentication_error', message: 'invalid key' } }, 401));
        const result = await new AIClient(plugin).run(gossamerRequest(plugin));
        expect(send).toHaveBeenCalledTimes(2);
        expect(result.aiStatus).toBe('auth');
    });

    it('is asked again once when the request is small', async () => {
        const plugin = makePlugin('anthropic');
        send.mockResolvedValue(reply(malformed));
        const result = await new AIClient(plugin).run(gossamerRequest(plugin));
        expect(send).toHaveBeenCalledTimes(2);
        expect(result.aiStatus).toBe('rejected');
    });

    it('is not resent automatically when the request carries a manuscript', async () => {
        const plugin = makePlugin('anthropic');
        // About 4 characters a token: comfortably past the limit.
        const manuscript = 'The rain came down on the harbour. '.repeat(Math.ceil(MAX_INPUT_TOKENS_FOR_AUTOMATIC_JSON_RETRY * 5 / 35));
        send.mockResolvedValue(reply(malformed));
        const result = await new AIClient(plugin).run(gossamerRequest(plugin, manuscript));
        expect(send).toHaveBeenCalledTimes(1);
        expect(result.aiStatus).toBe('rejected');
        expect(result.retryCount).toBe(0);
        expect(result.warnings).toContain('Not asked again automatically: the request was too large to resend without asking.');
    });
});
