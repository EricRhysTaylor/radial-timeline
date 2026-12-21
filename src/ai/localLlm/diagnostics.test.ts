import { localDay } from '../activity/aiSpend';
import { AiActivity } from '../activity/aiActivity';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listModels = vi.fn();
const complete = vi.fn();
const getCredential = vi.fn();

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

describe('runLocalLlmDiagnostics', () => {
    beforeEach(() => {
        listModels.mockReset();
        complete.mockReset();
        getCredential.mockReset();
        getCredential.mockResolvedValue('');
    });

    it('reports backend unavailable explicitly', async () => {
        listModels.mockRejectedValue(new Error('connection refused'));
        const { runLocalLlmDiagnostics } = await import('./diagnostics');

        const report = await runLocalLlmDiagnostics({
            app: {}, aiActivity: new AiActivity(),
            settings: {
                aiSettings: {
                    ...(await import('../settings/aiSettings')).buildDefaultAiSettings()
                }
            }
        } as any);

        expect(report.reachable.ok).toBe(false);
        expect(report.reachable.message).toContain('connection refused');
        expect(report.modelAvailable.ok).toBe(false);
    });

    it('uses one structured probe with a cold-start allowance above the configured timeout', async () => {
        listModels.mockResolvedValue([{ id: 'local-model' }]);
        complete.mockResolvedValue({
            success: true,
            content: '{"status":"ok"}',
            responseData: {},
            requestPayload: {}
        });
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const base = (await import('../settings/aiSettings')).buildDefaultAiSettings();
        base.localLlm = { ...base.localLlm, defaultModelId: 'local-model', timeoutMs: 45_000 };

        const aiActivity = new AiActivity();
        const report = await runLocalLlmDiagnostics(
            { app: {}, aiActivity, settings: { aiSettings: base } } as any, // SAFE: fixture plugin carries only settings
            { timeoutMs: 10_000 }
        );
        expect(aiActivity.history.range(localDay(Date.now()), 1, 0)[0]).toMatchObject({
            requests: 1, runs: [{ model: 'local-model', costUSD: 0 }]
        });

        expect(report.basicCompletion.ok).toBe(true);
        expect(report.structuredJson.ok).toBe(true);
        expect(complete).toHaveBeenCalledTimes(1);
        // With no Answer limit set, the check sends what a real run sends.
        const { resolveLocalOutputTokens } = await import('../caps/computeCaps');
        const { resolveLocalLlmModelInfoFor } = await import('./settings');
        const runLimit = resolveLocalOutputTokens(resolveLocalLlmModelInfoFor(base.localLlm));
        expect(runLimit).toBeGreaterThan(64);
        expect(complete.mock.calls[0][0]).toMatchObject({
            timeoutMs: 90_000,
            maxOutputTokens: runLimit
        });
    });

    // Issue #78: a reasoning model on llama.cpp spends its first tokens
    // thinking, so a 64-token check always failed for it.
    it('gives the check the Answer limit declared for the model', async () => {
        listModels.mockResolvedValue([{ id: 'local-model' }]);
        complete.mockResolvedValue({ success: true, content: '{"status":"ok"}', responseData: {}, requestPayload: {} });
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const { buildLocalLlmModelIdentity } = await import('./identity');
        const base = (await import('../settings/aiSettings')).buildDefaultAiSettings();
        const identity = buildLocalLlmModelIdentity(base.localLlm.backend, base.localLlm.baseUrl, 'local-model');
        base.localLlm = {
            ...base.localLlm,
            defaultModelId: 'local-model',
            contextWindowByModel: { [identity]: 131072 },
            maxOutputByModel: { [identity]: 24000 }
        };

        await runLocalLlmDiagnostics({ app: {}, aiActivity: new AiActivity(), settings: { aiSettings: base } } as any, { timeoutMs: 10_000 }); // SAFE: fixture plugin carries only settings

        expect(complete.mock.calls[0][0]).toMatchObject({ maxOutputTokens: 24000 });
    });

    it('caps the check at half the context window, as a real run is capped', async () => {
        listModels.mockResolvedValue([{ id: 'local-model' }]);
        complete.mockResolvedValue({ success: true, content: '{"status":"ok"}', responseData: {}, requestPayload: {} });
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const { buildLocalLlmModelIdentity } = await import('./identity');
        const base = (await import('../settings/aiSettings')).buildDefaultAiSettings();
        const identity = buildLocalLlmModelIdentity(base.localLlm.backend, base.localLlm.baseUrl, 'local-model');
        // The registry gives local-model a 32,000-token context window.
        base.localLlm = { ...base.localLlm, defaultModelId: 'local-model', maxOutputByModel: { [identity]: 64000 } };

        await runLocalLlmDiagnostics({ app: {}, aiActivity: new AiActivity(), settings: { aiSettings: base } } as any, { timeoutMs: 10_000 }); // SAFE: fixture plugin carries only settings

        expect(complete.mock.calls[0][0]).toMatchObject({ maxOutputTokens: 16000 });
    });

    it.each([
        ['cut off at the token limit', { success: false, content: '', responseData: { choices: [{ finish_reason: 'length' }] }, requestPayload: {}, error: 'Model returned an empty response.' }, true],
        ['empty', { success: true, content: '', responseData: { choices: [{ finish_reason: 'stop' }] }, requestPayload: {} }, true],
        ['timed out', { success: false, content: null, responseData: null, requestPayload: {}, error: 'Provider request timed out; it was not automatically resubmitted.' }, false]
    ] as const)('marks an answer that came back %s', async (_label, attempt, noAnswer) => {
        listModels.mockResolvedValue([{ id: 'local-model' }]);
        complete.mockResolvedValue(attempt);
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const base = (await import('../settings/aiSettings')).buildDefaultAiSettings();
        base.localLlm = { ...base.localLlm, defaultModelId: 'local-model' };

        const report = await runLocalLlmDiagnostics({ app: {}, aiActivity: new AiActivity(), settings: { aiSettings: base } } as any, { timeoutMs: 10_000 }); // SAFE: fixture plugin carries only settings

        expect(report.basicCompletion.ok).toBe(false);
        expect(report.basicCompletion.noAnswer === true).toBe(noAnswer);
    });

    it('preserves a configured timeout that is already above the cold-start floor', async () => {
        listModels.mockResolvedValue([{ id: 'local-model' }]);
        complete.mockResolvedValue({
            success: true,
            content: '{"status":"ok"}',
            responseData: {},
            requestPayload: {}
        });
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const base = (await import('../settings/aiSettings')).buildDefaultAiSettings();
        base.localLlm = { ...base.localLlm, defaultModelId: 'local-model', timeoutMs: 120_000 };

        await runLocalLlmDiagnostics(
            { app: {}, aiActivity: new AiActivity(), settings: { aiSettings: base } } as any,
            { timeoutMs: 10_000 }
        );

        expect(complete.mock.calls[0][0]).toMatchObject({ timeoutMs: 120_000 });
    });

    it('reports missing model when backend is reachable', async () => {
        listModels.mockResolvedValue([{ id: 'other-model' }]);
        const { runLocalLlmDiagnostics } = await import('./diagnostics');

        const report = await runLocalLlmDiagnostics({
            app: {}, aiActivity: new AiActivity(),
            settings: {
                aiSettings: {
                    ...(await import('../settings/aiSettings')).buildDefaultAiSettings(),
                    localLlm: {
                        ...(await import('../settings/aiSettings')).buildDefaultAiSettings().localLlm,
                        defaultModelId: 'missing-model'
                    }
                }
            }
        } as any);

        expect(report.reachable.ok).toBe(true);
        expect(report.modelAvailable.ok).toBe(false);
        expect(report.modelAvailable.message).toContain('missing-model');
        expect(complete).not.toHaveBeenCalled();
    });
});

describe('structured JSON mode is measured, not assumed', () => {
    const plugin = async () => ({
        app: {}, aiActivity: new AiActivity(),
        settings: { aiSettings: { ...(await import('../settings/aiSettings')).buildDefaultAiSettings() } }
    // SAFE: structural stub — diagnostics only reads the members above.
    } as never);

    beforeEach(() => {
        listModels.mockReset();
        complete.mockReset();
        getCredential.mockReset();
        getCredential.mockResolvedValue('');
        listModels.mockResolvedValue([{ id: 'llama3' }]);
    });

    const ok = (content: string) => ({ success: true, content, responseData: {}, error: undefined });

    it('can stop the local validation request without accepting a late answer or charging the day', async () => {
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const aiActivity = new AiActivity();
        const target = Object.assign(await plugin(), { aiActivity });
        let finish!: () => void;
        complete.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(ok('{"status":"ok"}')); }));
        const result = runLocalLlmDiagnostics(target);
        await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
        const [job] = aiActivity.running();
        expect(job).toMatchObject({ callsSent: 1, canStop: true });
        aiActivity.requestStop(job.id);
        expect(complete.mock.calls[0][0].signal.aborted).toBe(true);
        finish();
        await expect(result).rejects.toThrow(/stopped/i);
        expect(aiActivity.last()?.outcome).toBe('stopped');
        expect(aiActivity.today().pricedCalls).toBe(0);
    });

    it('does not start a generation after permission was revoked during the model list check', async () => {
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const aiActivity = new AiActivity();
        listModels.mockImplementationOnce(async () => {
            aiActivity.revokePermission();
            return [{ id: 'llama3' }];
        });
        await expect(runLocalLlmDiagnostics(Object.assign(await plugin(), { aiActivity }))).rejects.toThrow(/stopped/i);
        expect(complete).not.toHaveBeenCalled();
        expect(aiActivity.running()).toEqual([]);
    });

    it('makes exactly one generation call per validation', async () => {
        complete.mockResolvedValue(ok('{"status":"ok"}'));

        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        await runLocalLlmDiagnostics(await plugin());

        expect(complete).toHaveBeenCalledTimes(1);
    });

    it('can validate twice consecutively without carrying work between runs', async () => {
        complete.mockResolvedValue(ok('{"status":"ok"}'));
        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const target = await plugin();

        const first = await runLocalLlmDiagnostics(target);
        const second = await runLocalLlmDiagnostics(target);

        expect(first.structuredJson.ok).toBe(true);
        expect(second.structuredJson.ok).toBe(true);
        expect(complete).toHaveBeenCalledTimes(2);
    });

    it('reports how long the configured mode took', async () => {
        complete.mockResolvedValue(ok('{"status":"ok"}'));

        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const report = await runLocalLlmDiagnostics(await plugin());

        expect(report.structuredJson.ok).toBe(true);
        expect(report.structuredJson.message).toMatch(/succeeded in [0-9.]+s using /);
    });

    it('offers no suggestion when the configured mode is quick', async () => {
        // Nagging about a fast path trains people to ignore the panel.
        complete.mockResolvedValue(ok('{"status":"ok"}'));

        const { runLocalLlmDiagnostics } = await import('./diagnostics');
        const report = await runLocalLlmDiagnostics(await plugin());

        expect(report.jsonModeTiming).toBeUndefined();
    });
});
