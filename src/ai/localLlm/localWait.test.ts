import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callOpenAiCompatibleLocalCompletion, fetchOpenAiCompatibleLocalModels, LOCAL_LLM_MODEL_LIST_TIMEOUT_MS } from './transport';
import { requestProvider } from '../../api/providerTransport';
import { applyLocalWaitMigration, migrateAiSettings } from '../settings/migrateAiSettings';
import { buildDefaultAiSettings, LOCAL_WAIT_DEFAULT_MS, LOCAL_WAIT_MIGRATION } from '../settings/aiSettings';
import { validateAiSettings } from '../settings/validateAiSettings';
import type { AiSettingsV1 } from '../types';

vi.mock('../../api/providerTransport', () => ({ requestProvider: vi.fn() }));

/**
 * Seth, issue #78: a large local reasoning model (LocalAI with llama.cpp)
 * writes 60 to 120 tokens a minute, so one answer takes 4 to 5 minutes or
 * more. The Local wait was 45 seconds, never more than 2 minutes, with no
 * setting to change it.
 */
describe('Local time limit per answer', () => {
    beforeEach(() => {
        vi.mocked(requestProvider).mockReset().mockResolvedValue({
            status: 200, headers: {}, text: '', retryCount: 0,
            json: { choices: [{ message: { content: 'fixture answer' } }], data: [{ id: 'fixture-model' }] }
        });
    });

    it('waits at least ten minutes for an answer by default', () => {
        expect(buildDefaultAiSettings().localLlm.timeoutMs).toBeGreaterThanOrEqual(10 * 60_000);
    });

    it('keeps a 45-minute limit the author sets', () => {
        const settings = buildDefaultAiSettings();
        settings.localLlm.timeoutMs = 45 * 60_000;
        expect(validateAiSettings(settings).value.localLlm.timeoutMs).toBe(45 * 60_000);
    });

    it('gives an answer request the whole limit', async () => {
        await callOpenAiCompatibleLocalCompletion({
            transport: { baseUrl: 'http://localhost:8080/v1', timeoutMs: 45 * 60_000 },
            modelId: 'fixture-model', userPrompt: 'Synthetic fixture only'
        });
        expect(vi.mocked(requestProvider).mock.calls[0]?.[1]?.timeoutMs).toBe(45 * 60_000);
    });

    it('checks the model list with a short limit, never the answer limit', async () => {
        await fetchOpenAiCompatibleLocalModels({ baseUrl: 'http://localhost:8080/v1', timeoutMs: 45 * 60_000 });
        expect(vi.mocked(requestProvider).mock.calls[0]?.[1]?.timeoutMs).toBe(LOCAL_LLM_MODEL_LIST_TIMEOUT_MS);
    });

    it('keeps a shorter limit a caller asks for on the model list', async () => {
        await fetchOpenAiCompatibleLocalModels({ baseUrl: 'http://localhost:8080/v1', timeoutMs: 4000 });
        expect(vi.mocked(requestProvider).mock.calls[0]?.[1]?.timeoutMs).toBe(4000);
    });
});

describe('Local wait migration', () => {
    const savedBeforeTheSetting = (timeoutMs: number): AiSettingsV1 => {
        const settings = buildDefaultAiSettings();
        settings.localLlm.timeoutMs = timeoutMs;
        settings.appliedMigrations = [];
        return settings;
    };

    it('raises the old 45-second wait in a saved vault, and reports it so startup saves it', () => {
        const result = migrateAiSettings({ aiSettings: savedBeforeTheSetting(45_000) } as never);
        expect(result.changed).toBe(true);
        expect(result.aiSettings.localLlm.timeoutMs).toBe(LOCAL_WAIT_DEFAULT_MS);
        expect(result.aiSettings.appliedMigrations).toContain(LOCAL_WAIT_MIGRATION);
    });

    it('runs once: a limit the author sets afterwards is kept on the next load', () => {
        const first = applyLocalWaitMigration(savedBeforeTheSetting(45_000)).aiSettings;
        const authorChoice: AiSettingsV1 = { ...first, localLlm: { ...first.localLlm, timeoutMs: 3 * 60_000 } };
        const next = migrateAiSettings({ aiSettings: authorChoice } as never);
        expect(next.aiSettings.localLlm.timeoutMs).toBe(3 * 60_000);
    });

    it('never touches a new vault, which starts with the setting', () => {
        const fresh = buildDefaultAiSettings();
        fresh.localLlm.timeoutMs = 2 * 60_000;
        expect(applyLocalWaitMigration(fresh)).toEqual({ aiSettings: fresh, changed: false });
    });
});
