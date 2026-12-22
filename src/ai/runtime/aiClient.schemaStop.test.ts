import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AIRunRequest } from '../types';
import { AIClient } from './aiClient';

/**
 * Claude Opus 5.6 and Sonnet 5.6 can end a structured answer with HTTP 200 and
 * stop_reason "schema_enforcement_failed": the output never matched the schema
 * and may be cut off. It must never reach a feature as a finished answer.
 */
vi.mock('../../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

const send = vi.mocked(requestProvider);
const reply = (stop_reason: string, text: string) => ({
    status: 200, text: '', headers: {}, retryCount: 0,
    json: { stop_reason, content: [{ type: 'text', text }], usage: { input_tokens: 120, output_tokens: 40 } }
});

function makePlugin(pinnedAlias: string) {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'anthropic';
    aiSettings.modelPolicy = { type: 'pinned', pinnedAlias };
    return {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: true },
        app: { secretStorage: { getSecret: () => 'fixture-secret', setSecret: () => {} } },
        getActiveBookTitle: () => 'Fixture'
    } as unknown as RadialTimelinePlugin; // SAFE: transport is mocked, no vault or network
}

const pulse: AIRunRequest = {
    feature: 'PulseAnalysis', task: 'SceneAnalysis',
    requiredCapabilities: ['jsonStrict', 'reasoningStrong'],
    userInput: 'Fixture scene.', returnType: 'json',
    responseSchema: {
        type: 'object',
        properties: { grade: { type: 'string' }, notes: { type: 'array', items: { type: 'string' } } },
        required: ['grade', 'notes'],
        additionalProperties: false
    },
    bypassInMemoryCache: true, bypassRoleTemplate: true
};

const CUT_OFF = '{"grade":"A","notes":["Strong open';
const WRONG_SHAPE = '{"grade":"A","notes":"Strong opening"}';
// A matching object can be cut out of this text, but the provider says the answer failed.
const RECOVERABLE = 'Draft: {"grade":"A","notes":["Strong opening"]} and then';

describe.each(['claude-opus-5-6', 'claude-sonnet-5-6'])('stop_reason schema_enforcement_failed on %s', alias => {
    beforeEach(() => send.mockReset());

    it.each([['cut-off JSON', CUT_OFF], ['JSON of the wrong shape', WRONG_SHAPE], ['a failed answer with matching JSON inside', RECOVERABLE]])('asks once more after %s and uses the good answer', async (_name, bad) => {
        send.mockResolvedValueOnce(reply('schema_enforcement_failed', bad));
        send.mockResolvedValueOnce(reply('end_turn', '{"grade":"B","notes":["Clear"]}'));
        const result = await new AIClient(makePlugin(alias)).run(pulse);
        expect(send).toHaveBeenCalledTimes(2);
        expect(result.aiStatus).toBe('success');
        expect(JSON.parse(result.content ?? '')).toEqual({ grade: 'B', notes: ['Clear'] });
    });

    it.each([['cut-off JSON', CUT_OFF], ['matching JSON inside a failed answer', RECOVERABLE]])('is rejected as an invalid response when the second answer fails too: %s', async (_name, bad) => {
        send.mockResolvedValue(reply('schema_enforcement_failed', bad));
        const result = await new AIClient(makePlugin(alias)).run(pulse);
        expect(send).toHaveBeenCalledTimes(2);
        expect(result.aiStatus).toBe('rejected');
        expect(result.aiReason).toBe('invalid_response');
        expect(result.error).toContain('did not satisfy the required JSON structure');
    });

    it('is rejected when no text came back at all', async () => {
        send.mockResolvedValue({ ...reply('schema_enforcement_failed', ''), json: { stop_reason: 'schema_enforcement_failed', content: [], usage: { input_tokens: 120, output_tokens: 0 } } });
        const result = await new AIClient(makePlugin(alias)).run(pulse);
        expect(result.aiStatus).not.toBe('success');
        expect(result.error).toBeTruthy();
    });
});
