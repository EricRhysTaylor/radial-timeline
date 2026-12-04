import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callOpenAiCompatibleLocalCompletion, fetchOpenAiCompatibleLocalModels, LOCAL_LLM_CANCELLED } from './transport';
import { requestProvider } from '../../api/providerTransport';

vi.mock('../../api/providerTransport', () => ({ requestProvider: vi.fn() }));

const base = {
    transport: { baseUrl: 'http://localhost:1234/v1', timeoutMs: 5000 },
    modelId: 'fixture-model', userPrompt: 'Synthetic fixture only'
};
beforeEach(() => {
    vi.mocked(requestProvider).mockReset().mockResolvedValue({
        status: 200, headers: {}, text: '', retryCount: 0,
        json: { choices: [{ message: { content: 'fixture socket response' } }] }
    });
});

describe('local completion cancellation boundary', () => {
    it('does not connect when the caller signal is already aborted', async () => {
        const controller = new AbortController(); controller.abort();
        const result = await callOpenAiCompatibleLocalCompletion({
            ...base, transport: { ...base.transport, signal: controller.signal }
        });
        expect(result.error).toBe(LOCAL_LLM_CANCELLED);
        expect(requestProvider).not.toHaveBeenCalled();
    });

    it('preserves the caller signal on the socket request', async () => {
        const controller = new AbortController();
        const result = await callOpenAiCompatibleLocalCompletion({
            ...base, transport: { ...base.transport, signal: controller.signal }
        });
        expect(result.success).toBe(true);
        expect(vi.mocked(requestProvider).mock.calls[0]?.[2]?.signal).toBe(controller.signal);
    });

    it('does not connect after permission is withdrawn', async () => {
        const result = await callOpenAiCompatibleLocalCompletion({
            ...base, transport: { ...base.transport, requestControl: {
                assertActive: () => { throw new Error('AI request cancelled'); },
                timeoutMs: 5000, retryPolicy: { maxAttempts: 2, baseDelayMs: 0 }
            } }
        });
        expect(result.error).toBe('AI request cancelled');
        expect(requestProvider).not.toHaveBeenCalled();
    });

    it.each(['Fixture completion timed out', 'Fixture response connection lost'])('never resubmits after %s', async message => {
        vi.mocked(requestProvider).mockRejectedValueOnce(new Error(message));
        const result = await callOpenAiCompatibleLocalCompletion(base);
        expect(result.success).toBe(false);
        expect(result.error).toBe(message);
        expect(requestProvider).toHaveBeenCalledOnce();
    });
});

describe('plain http beyond this computer', () => {
    const lan = { ...base, transport: { baseUrl: 'http://192.168.1.20:11434/v1', timeoutMs: 5000 } };

    it('sends nothing without the author\'s opt-in, and says what to do', async () => {
        const result = await callOpenAiCompatibleLocalCompletion(lan);
        expect(result.success).toBe(false);
        expect(result.error).toContain('Allow unencrypted connections');
        await expect(fetchOpenAiCompatibleLocalModels(lan.transport)).rejects.toThrow('Allow unencrypted connections');
        expect(requestProvider).not.toHaveBeenCalled();
    });

    it('sends once the author has allowed unencrypted connections', async () => {
        const result = await callOpenAiCompatibleLocalCompletion({ ...lan, transport: { ...lan.transport, allowUnencryptedNetwork: true } });
        expect(result.success).toBe(true);
        expect(vi.mocked(requestProvider).mock.calls[0]?.[2]).toMatchObject({ allowHttp: true, allowNetworkHttp: true });
    });

    it('needs no opt-in for this computer or for https', async () => {
        await callOpenAiCompatibleLocalCompletion(base);
        await callOpenAiCompatibleLocalCompletion({ ...base, transport: { baseUrl: 'https://llm.example.com/v1', timeoutMs: 5000 } });
        expect(requestProvider).toHaveBeenCalledTimes(2);
        expect(vi.mocked(requestProvider).mock.calls[0]?.[2]).toMatchObject({ allowNetworkHttp: false });
    });
});
