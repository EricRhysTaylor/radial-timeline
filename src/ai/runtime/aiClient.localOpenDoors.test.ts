/*
 * A Local model may try every feature (Eric, 2026-12-06: "The doors are open").
 *
 * The run used to refuse a Local model unless the author had turned on the
 * feature's Model capabilities in Settings ("lacks required capability").
 * Now it always sends the request; if the model can't do the job, the run
 * fails with a message that says what went wrong.
 */
import { describe, expect, it, vi } from 'vitest';
import { requestProvider } from '../../api/providerTransport';
import { previewTokenReport } from '../localLlm/tokenReport';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { AIProvider, AIProviderId, AIRunRequest, Capability } from '../types';
import { AIClient } from './aiClient';
import { LOCAL_MALFORMED_JSON_MESSAGE, LOCAL_TIMEOUT_MESSAGE } from '../errors';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { withContextWindowForActiveModel } from '../localLlm/settings';
import { DEFAULT_SETTINGS } from '../../settings/defaults';

vi.mock('../../api/providerTransport', () => ({
    requestProvider: vi.fn(() => { throw new Error('Unexpected network request'); })
}));

function makeLocalPlugin() {
    const file = new TFile('Book/1 Fixture.md');
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'ollama';
    aiSettings.localLlm = { ...aiSettings.localLlm, enabled: true, baseUrl: 'http://127.0.0.1:8091/v1', defaultModelId: 'qwen3-4b' };
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, enableAiSceneAnalysis: true, aiSettings },
        app: {
            vault: { getAbstractFileByPath: () => file, read: async () => 'Prose.', cachedRead: async () => 'Prose.' },
            metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }) },
            secretStorage: { getSecret: async () => '', setSecret: async () => undefined }
        },
        getActiveBookTitle: () => 'Fixture', saveSettings: async () => undefined
    } as unknown as RadialTimelinePlugin; // SAFE: fixture implements only what an AI run reads
    return plugin;
}

function injectLocalProvider(client: AIClient) {
    const answer = vi.fn(async () => ({
        success: true, content: '{"ok":true}', responseData: {}, aiStatus: 'success' as const,
        aiProvider: 'ollama' as const, aiModelRequested: 'qwen3-4b', aiModelResolved: 'qwen3-4b'
    }));
    const internal = client as unknown as { providers: Record<AIProviderId, AIProvider> }; // SAFE: a provider double observes dispatch without a network
    internal.providers.ollama = { id: 'ollama', supports: () => true, generateText: answer, generateJson: answer };
    return answer;
}

const requestFor = (feature: string, requiredCapabilities: Capability[]): AIRunRequest => ({
    feature, task: 'Fixture', requiredCapabilities, returnType: 'json',
    responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    userInput: 'Analyse this scene.'
});

describe('a Local model may try every feature', () => {
    it.each([
        ['PulseAnalysis', ['jsonStrict', 'reasoningStrong']],
        ['Gossamer', ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap']],
        ['InquiryMode', ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap']]
    ] as const)('sends %s to a Local model with no Model capabilities turned on', async (feature, caps) => {
        const plugin = makeLocalPlugin();
        expect(plugin.settings.aiSettings?.localLlm.declaredCapabilities).toEqual([]);
        const client = new AIClient(plugin);
        const answer = injectLocalProvider(client);

        const result = await client.run(requestFor(feature, [...caps]));

        expect(answer).toHaveBeenCalledTimes(1);
        expect(result.aiStatus).toBe('success');
    });

    it('says what to try when the Local answer is not the JSON the feature needs', async () => {
        const plugin = makeLocalPlugin();
        const client = new AIClient(plugin);
        const answer = injectLocalProvider(client);
        answer.mockResolvedValueOnce({
            success: false, content: 'Here is my analysis of the scene...', responseData: {},
            aiStatus: 'rejected', aiReason: 'invalid_response',
            aiProvider: 'ollama', aiModelRequested: 'qwen3-4b', aiModelResolved: 'qwen3-4b'
        } as never); // SAFE: a failed provider result has the same shape with failure fields

        const result = await client.run(requestFor('PulseAnalysis', ['jsonStrict', 'reasoningStrong']));

        expect(result.aiStatus).toBe('rejected');
        expect(result.error).toBe(LOCAL_MALFORMED_JSON_MESSAGE);
        expect(result.error).toContain('Structured JSON mode');
    });

    it('names Time limit per answer when the Local model is too slow, not the network', async () => {
        const plugin = makeLocalPlugin();
        const client = new AIClient(plugin);
        const answer = injectLocalProvider(client);
        answer.mockResolvedValueOnce({
            success: false, content: null, responseData: {},
            aiStatus: 'timeout', error: 'Provider request timed out; it was not automatically resubmitted.',
            aiProvider: 'ollama', aiModelRequested: 'qwen3-4b', aiModelResolved: 'qwen3-4b'
        } as never); // SAFE: a failed provider result has the same shape with failure fields

        const result = await client.run(requestFor('PulseAnalysis', ['jsonStrict', 'reasoningStrong']));

        expect(result.aiStatus).toBe('timeout');
        expect(result.error).toBe(LOCAL_TIMEOUT_MESSAGE);
    });

    it('says which Local settings to change when the text is too long for the model', async () => {
        const plugin = makeLocalPlugin();
        const aiSettings = plugin.settings.aiSettings!; // SAFE: makeLocalPlugin always sets aiSettings
        aiSettings.localLlm = withContextWindowForActiveModel(aiSettings.localLlm, 8000);
        const client = new AIClient(plugin);
        const answer = injectLocalProvider(client);

        const result = await client.run({ ...requestFor('PulseAnalysis', ['jsonStrict']), userInput: 'word '.repeat(20000) });

        expect(answer).not.toHaveBeenCalled();
        expect(result.aiStatus).toBe('rejected');
        expect(result.error).toContain('Raise Context window or lower Answer limit in Settings → AI → Local LLM Configuration.');
    });

    // The schema is written into the prompt, and a Local server gets no second copy.
    it('counts the answer schema once, so a request that fits is sent', async () => {
        const plugin = makeLocalPlugin();
        const aiSettings = plugin.settings.aiSettings!; // SAFE: makeLocalPlugin always sets aiSettings
        aiSettings.localLlm = withContextWindowForActiveModel(aiSettings.localLlm, 32768);
        const client = new AIClient(plugin);
        const answer = injectLocalProvider(client);
        const beats = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`beat${i}`, { type: 'number', description: 'Momentum at this beat' }]));
        const request = { ...requestFor('Gossamer', ['jsonStrict']), responseSchema: { type: 'object', properties: beats } };
        const prepare = async (words: number) => {
            const prepared = await client.prepareRunEstimate({ ...request, userInput: 'word '.repeat(words) });
            if (!prepared.ok) throw new Error('No estimate');
            return prepared.estimate;
        };
        const small = await prepare(100);
        expect(small.tokenEstimateInput).toBe(Math.ceil(`${small.systemPrompt}${small.userPrompt}`.length / 4));
        const words = 100 + Math.floor((small.effectiveInputCeiling - small.tokenEstimateInput) * 4 / 5) - 5;

        const result = await client.run({ ...request, userInput: 'word '.repeat(words) });

        expect(answer).toHaveBeenCalledTimes(1);
        expect(result.aiStatus).toBe('success');
    });
});

it('connects a local run to reported usage without an extra request or manuscript text', async () => {
    const plugin = makeLocalPlugin();
    const transport = vi.mocked(requestProvider);
    transport.mockClear();
    transport.mockResolvedValueOnce({
        status: 200, headers: {}, text: '', retryCount: 0,
        json: { choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 456, completion_tokens: 7 } }
    });
    const result = await new AIClient(plugin).run(requestFor('PulseAnalysis', ['jsonStrict']));
    expect(result.aiStatus).toBe('success');
    expect(transport).toHaveBeenCalledTimes(1);
    const report = previewTokenReport(plugin)!;
    expect(report).not.toMatch(/Fixture|Analyse|8091|qwen3|ok/);
    expect(JSON.parse(report)).toMatchObject({ blockedBeforeSend: false, estimatedInput: expect.any(Number),
        attempts: [{ family: 'qwen', reportedInput: 456, reportedOutput: 7, inputDifference: expect.any(Number) }] });
});
