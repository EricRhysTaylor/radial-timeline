import { beforeEach, describe, expect, it, vi } from 'vitest';

const listModels = vi.fn();
const getCredential = vi.fn();
const resolveLocalLlmSelection = vi.fn();
const getCanonicalLocalLlmSettings = vi.fn();
const runLocalLlmDiagnostics = vi.fn();
const complete = vi.fn();

vi.mock('./backends', () => ({
    getLocalLlmBackend: () => ({
        id: 'ollama',
        label: 'Ollama',
        listModels,
        complete
    })
}));

vi.mock('../credentials/credentials', () => ({
    getCredential
}));

it('excludes stopped requests but keeps completed local replies', async () => {
    const { LOCAL_LLM_CANCELLED, shouldRecordCompletion } = await import('./transport');
    const request = { baseUrl: 'http://localhost', timeoutMs: 1000 };
    const stopped = { ...request, signal: AbortSignal.abort() };
    expect(shouldRecordCompletion(stopped, { success: false })).toBe(false);
    expect(shouldRecordCompletion(request, { success: false, error: LOCAL_LLM_CANCELLED })).toBe(false);
    expect(shouldRecordCompletion(stopped, { success: true })).toBe(true);
    const control = { assertActive: () => { throw new Error('replaced'); }, timeoutMs: 1000,
        retryPolicy: { maxAttempts: 1, baseDelayMs: 0 } };
    expect(() => shouldRecordCompletion({ ...request, requestControl: control }, { success: false })).toThrow('replaced');
});

vi.mock('./settings', () => ({
    LOCAL_LLM_BACKEND_LABELS: {
        ollama: 'Ollama',
        lmStudio: 'LM Studio',
        openaiCompatible: 'OpenAI-Compatible'
    },
    buildLocalLlmModelIdentity: (backend: string, baseUrl: string, modelId: string) => `${backend}|${baseUrl}::${modelId}`,
    getCanonicalLocalLlmSettings,
    resolveLocalLlmSelection
}));

vi.mock('./diagnostics', () => ({
    runLocalLlmDiagnostics
}));

describe('LocalLlmClient diagnostic ownership', () => {
    beforeEach(() => {
        listModels.mockReset();
        getCredential.mockReset();
        resolveLocalLlmSelection.mockReset();
        getCanonicalLocalLlmSettings.mockReset();
        runLocalLlmDiagnostics.mockReset();

        getCredential.mockResolvedValue('');
        getCanonicalLocalLlmSettings.mockReturnValue({
            enabled: true,
            backend: 'ollama',
            baseUrl: 'http://localhost:11434/v1',
            defaultModelId: 'mistral-nemo',
            timeoutMs: 30000,
            maxRetries: 0,
            jsonMode: 'response_format'
        });
        resolveLocalLlmSelection.mockReturnValue({
            provider: 'ollama',
            model: {
                provider: 'ollama',
                id: 'mistral-nemo',
                alias: 'ollama-mistral-nemo',
                label: 'mistral-nemo',
                tier: 'LOCAL',
                capabilities: ['jsonStrict'],
                personality: { reasoning: 5, writing: 5, determinism: 4 },
                contextWindow: 32000,
                maxOutput: 4000,
                status: 'stable'
            },
            warnings: [],
            reason: 'Local LLM backend Ollama resolved from canonical localLlm settings.'
        });
    });

    it('reuses one in-flight diagnostics run across settings render instances', async () => {
        let finish!: (value: { ok: true }) => void;
        runLocalLlmDiagnostics.mockReturnValue(new Promise(resolve => { finish = resolve; }));
        const plugin = { settings: { aiSettings: {} } } as any;
        const { getLocalLlmClient } = await import('./client');
        const client = getLocalLlmClient(plugin);

        const first = client.runDiagnostics({ timeoutMs: 10_000 });
        const reopenedPanel = client.runDiagnostics({ timeoutMs: 4_000 });

        expect(first).toBe(reopenedPanel);
        await vi.waitFor(() => expect(runLocalLlmDiagnostics).toHaveBeenCalledTimes(1));
        finish({ ok: true });
        await expect(first).resolves.toEqual({ ok: true });
    });

    it('serializes diagnostics for different Local LLM configurations', async () => {
        let finishFirst!: (value: { id: string }) => void;
        runLocalLlmDiagnostics
            .mockReturnValueOnce(new Promise(resolve => { finishFirst = resolve; }))
            .mockResolvedValueOnce({ id: 'second' });
        const plugin = { settings: { aiSettings: {} } } as any;
        const { getLocalLlmClient } = await import('./client');
        const client = getLocalLlmClient(plugin);

        const first = client.runDiagnostics({ baseUrl: 'http://localhost:8080/v1' });
        await Promise.resolve();
        const second = client.runDiagnostics({ baseUrl: 'http://localhost:1234/v1' });
        await Promise.resolve();

        expect(runLocalLlmDiagnostics).toHaveBeenCalledTimes(1);
        finishFirst({ id: 'first' });
        await expect(first).resolves.toEqual({ id: 'first' });
        await expect(second).resolves.toEqual({ id: 'second' });
        expect(runLocalLlmDiagnostics).toHaveBeenCalledTimes(2);
    });
});

describe('LocalLlmClient answer cut off at the Answer limit', () => {
    beforeEach(() => {
        complete.mockReset();
        getCredential.mockReset();
        getCanonicalLocalLlmSettings.mockReset();
        getCredential.mockResolvedValue('');
        getCanonicalLocalLlmSettings.mockReturnValue({
            enabled: true,
            backend: 'openaiCompatible',
            baseUrl: 'http://127.0.0.1:8091/v1',
            defaultModelId: 'qwen3-4b',
            timeoutMs: 1_200_000,
            maxRetries: 1,
            jsonMode: 'response_format'
        });
    });

    it('records the actual response once per local completion without probing the server', async () => {
        const { beginTokenReport, previewTokenReport } = await import('./tokenReport');
        const { LocalLlmClient } = await import('./client');
        const plugin = { settings: {} } as any; // SAFE: stand-in for a plugin with mocked settings
        const client = new LocalLlmClient(plugin);
        const recordLocalTokens = beginTokenReport(plugin, 32000, 57, 12000, 400);
        complete.mockClear().mockResolvedValue({ success: true, content: 'private output', responseData: { usage: { prompt_tokens: 71 } } });
        await client.generateText({ modelId: 'private', userPrompt: 'private input', maxOutputTokens: 400,
            requestControl: { recordLocalTokens, assertActive: () => {}, timeoutMs: 1000, retryPolicy: { maxAttempts: 1, baseDelayMs: 0 } } });
        expect(complete).toHaveBeenCalledTimes(1);
        expect(previewTokenReport(plugin)).not.toContain('private');
        expect(JSON.parse(previewTokenReport(plugin)!)).toMatchObject({ estimatedInput: 57, attempts: [{ reportedInput: 71, reportedOutput: null }] });
    });

    it('says the model used its whole Answer limit, not that the JSON was wrong', async () => {
        // What Qwen3-4B on llama.cpp sent back for an Inquiry summary: 16,000 tokens
        // of thinking, then the limit, and no answer.
        complete.mockResolvedValue({
            success: false,
            content: null,
            responseData: {
                choices: [{ index: 0, finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: 'Okay, let me think…' } }],
                usage: { completion_tokens: 16000, prompt_tokens: 5736 }
            },
            error: 'Local LLM backend returned no completion content.'
        });
        const plugin = { settings: { aiSettings: {} } } as any; // SAFE: the client reads only plugin.settings.aiSettings
        const { LocalLlmClient } = await import('./client');
        const client = new LocalLlmClient(plugin);

        const result = await client.generateJson({
            modelId: 'qwen3-4b',
            systemPrompt: 'system',
            userPrompt: 'Summarize the passes.',
            maxOutputTokens: 16000,
            jsonSchema: { type: 'object' }
        } as any); // SAFE: a backend response double with only the fields the client reads

        expect(result.success).toBe(false);
        expect(result.aiReason).toBe('answer_limit');
        expect(result.error).toBe('The model ran out of room before it finished its answer (limit: 16000 tokens). In Settings → AI → Local LLM Configuration, raise Answer limit. An answer can use at most half of Context window, so you may need to raise that too, but never past the server\'s own context size.');
    });

    it('keeps the JSON message when the model finished on its own', async () => {
        complete.mockResolvedValue({
            success: true,
            content: 'Not JSON at all.',
            responseData: { choices: [{ index: 0, finish_reason: 'stop', message: { content: 'Not JSON at all.' } }] }
        });
        const plugin = { settings: { aiSettings: {} } } as any; // SAFE: the client reads only plugin.settings.aiSettings
        const { LocalLlmClient } = await import('./client');
        const result = await new LocalLlmClient(plugin).generateJson({
            modelId: 'qwen3-4b',
            userPrompt: 'Summarize the passes.',
            maxOutputTokens: 16000,
            jsonSchema: { type: 'object' }
        } as any); // SAFE: a backend response double with only the fields the client reads

        expect(result.success).toBe(false);
        expect(result.aiReason).toBe('invalid_response');
    });
});
