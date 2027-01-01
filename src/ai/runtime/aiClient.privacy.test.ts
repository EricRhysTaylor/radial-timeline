import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bundledLocalModels from '../../../scripts/models/local-models.json';
import { getLocalModelList, parseLocalModelFile, resetLocalModelListForTests } from '../localLlm/localModelList';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { AIProvider, AIProviderId, AIRunRequest } from '../types';
import { AIClient } from './aiClient';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { requestJson } from '../../utils/requestUrlJson';
import { bindAiNetworkGate } from './aiNetworkGate';
import { buildCostComparisonRows } from '../cost/costComparison';
import { buildCanonicalExecutionEstimate } from '../forecast/estimateTokensFromVault';
import { BUILTIN_MODELS } from '../registry/builtinModels';

vi.mock('../../api/providerTransport', () => ({
    requestProvider: vi.fn(() => { throw new Error('Unexpected provider connection during local estimation'); })
}));
vi.mock('../../utils/requestUrlJson', () => ({
    requestJson: vi.fn(async () => ({ ok: false, status: 503, json: async () => null }))
}));

function makePlugin(provider: Exclude<AIProviderId, 'none'>, enabled = true) {
    const file = new TFile('Book/1 Fixture.md');
    const raw = '---\nClass: Scene\nSecret: PRIVATE_YAML_SENTINEL\n---\nPublic prose.\n<!-- PRIVATE_HTML_SENTINEL -->\n%% PRIVATE_OBSIDIAN_SENTINEL %%';
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = provider;
    aiSettings.privacy.allowProviderSnapshot = true;
    const getSecret = vi.fn(async () => 'fixture-key');
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, enableAiSceneAnalysis: enabled, aiSettings },
        app: {
            vault: { getAbstractFileByPath: () => file, read: async () => raw, cachedRead: async () => raw },
            metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene', ID: 'scn_fixture_audit' } }) },
            secretStorage: { getSecret, setSecret: async () => undefined }
        },
        getActiveBookTitle: () => 'Fixture', saveSettings: async () => undefined
    } as unknown as RadialTimelinePlugin; // SAFE: fixture implements only the AI estimation/execution dependencies
    return { plugin, getSecret, file };
}

const request: AIRunRequest = {
    feature: 'AuditFixture', task: 'EstimateOnly', requiredCapabilities: [], returnType: 'text',
    userInput: 'Public prose. <!-- PRIVATE_HTML_SENTINEL --> %% PRIVATE_OBSIDIAN_SENTINEL %%'
};
beforeEach(() => { vi.mocked(requestProvider).mockClear(); vi.mocked(requestJson).mockClear(); });

describe('model data follows the master switch', () => {
    it.each([false, true])('fetches pricing, the provider snapshot and the local model list only while AI is on (AI on: %s)', async enabled => {
        const { plugin } = makePlugin('openai', enabled);
        const unbind = bindAiNetworkGate(() => plugin.settings.enableAiSceneAnalysis === true);
        try {
            await new AIClient(plugin).updateModelData(true);
            expect(requestJson).toHaveBeenCalledTimes(enabled ? 3 : 0);
            if (enabled) {
                expect(vi.mocked(requestJson).mock.calls.map(call => String(call[0])))
                    .toContainEqual(expect.stringContaining('radial-timeline/main/scripts/models/local-models.json'));
            }
        } finally {
            unbind();
        }
    });

    it('fetches nothing on the load-time stale check while AI is off', async () => {
        const { plugin } = makePlugin('anthropic', false);
        const unbind = bindAiNetworkGate(() => plugin.settings.enableAiSceneAnalysis === true);
        try {
            await new AIClient(plugin).refreshModelDataIfStale();
            expect(requestJson).not.toHaveBeenCalled();
            expect(requestProvider).not.toHaveBeenCalled();
        } finally {
            unbind();
        }
    });

    it('refreshes model data when AI turns on after a load with AI off', async () => {
        const { plugin } = makePlugin('openai', false);
        const unbind = bindAiNetworkGate(() => plugin.settings.enableAiSceneAnalysis === true);
        try {
            const client = new AIClient(plugin);
            await client.refreshModelDataIfStale();
            expect((await client.getProviderSnapshot(false)).source).toBe('none');
            expect(requestJson).not.toHaveBeenCalled();
            plugin.settings.enableAiSceneAnalysis = true;
            expect(await client.refreshModelDataForAiOn()).toBe(true);
            expect(requestJson).toHaveBeenCalledTimes(3);
        } finally {
            unbind();
        }
    });

    it('reloads the snapshot loaded while AI was off, even when other model data is fresh', async () => {
        const { plugin } = makePlugin('openai', false);
        // Fresh pricing makes the stale check pass, so only the reset can bring the snapshot back.
        plugin.settings.aiPricingCacheJson = JSON.stringify({ fetchedAt: new Date().toISOString(), table: {} });
        plugin.settings.aiLocalModelsCacheJson = cachedLocalList(bundledLocalModels.models.length);
        const unbind = bindAiNetworkGate(() => plugin.settings.enableAiSceneAnalysis === true);
        try {
            const client = new AIClient(plugin);
            expect((await client.getProviderSnapshot(false)).source).toBe('none');
            plugin.settings.enableAiSceneAnalysis = true;
            expect(await client.refreshModelDataForAiOn()).toBe(false);
            expect(requestJson).not.toHaveBeenCalled();
            await client.getProviderSnapshot(false);
            expect(requestJson).toHaveBeenCalledOnce();
        } finally {
            unbind();
        }
    });
});

/** A cached local model list holding the first `count` bundled models, dated with the bundled list. */
function cachedLocalList(count: number): string {
    const list = parseLocalModelFile({ ...bundledLocalModels, models: bundledLocalModels.models.slice(0, count) }).list!;
    return JSON.stringify({ fetchedAt: new Date().toISOString(), table: list });
}

describe('the local model list on a load with fresh model data', () => {
    afterEach(() => resetLocalModelListForTests());

    it('uses the cached list without downloading', async () => {
        const { plugin } = makePlugin('ollama');
        plugin.settings.aiPricingCacheJson = JSON.stringify({ fetchedAt: new Date().toISOString(), table: {} });
        plugin.settings.aiLocalModelsCacheJson = cachedLocalList(1);
        expect(await new AIClient(plugin).refreshModelDataIfStale()).toBe(false);
        expect(getLocalModelList().models).toHaveLength(1);
        expect(requestJson).not.toHaveBeenCalled();
    });

    it('downloads the list once when none is cached yet', async () => {
        const { plugin } = makePlugin('ollama');
        plugin.settings.aiPricingCacheJson = JSON.stringify({ fetchedAt: new Date().toISOString(), table: {} });
        const unbind = bindAiNetworkGate(() => plugin.settings.enableAiSceneAnalysis === true);
        try {
            await new AIClient(plugin).refreshModelDataIfStale();
            await vi.waitFor(() => expect(requestJson).toHaveBeenCalledOnce());
            expect(String(vi.mocked(requestJson).mock.calls[0][0])).toContain('local-models.json');
        } finally {
            unbind();
        }
    });

    it('leaves the cache unused while model data may not be fetched', async () => {
        const { plugin } = makePlugin('ollama', false);
        plugin.settings.aiPricingCacheJson = JSON.stringify({ fetchedAt: new Date().toISOString(), table: {} });
        plugin.settings.aiLocalModelsCacheJson = cachedLocalList(1);
        const unbind = bindAiNetworkGate(() => plugin.settings.enableAiSceneAnalysis === true);
        try {
            await new AIClient(plugin).refreshModelDataIfStale();
            expect(getLocalModelList().models.length).toBeGreaterThan(1);
            expect(requestJson).not.toHaveBeenCalled();
        } finally {
            unbind();
        }
    });
});

describe('estimates send nothing', () => {
    it.each(['openai', 'anthropic', 'google', 'ollama'] as const)('prepares %s estimates offline with no credentials or metadata fetch', async provider => {
        const { plugin, getSecret } = makePlugin(provider, false);
        const client = new AIClient(plugin);
        const pricing = vi.spyOn(client, 'refreshPricing');
        const snapshot = vi.spyOn(client, 'getProviderSnapshot');
        const result = await client.prepareRunEstimate(request);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.estimate.tokenEstimateMethod).toBe('heuristic_chars');
        expect(result.estimate.userPrompt).toContain('Public prose.');
        expect(result.estimate.userPrompt).not.toContain('PRIVATE_');
        expect(getSecret).not.toHaveBeenCalled();
        expect(requestProvider).not.toHaveBeenCalled();
        expect(pricing).not.toHaveBeenCalled();
        expect(snapshot).not.toHaveBeenCalled();
    });

    it('compares cloud costs with Local LLM selected without uploading a corpus or validating cloud keys', async () => {
        const { plugin, getSecret, file } = makePlugin('ollama');
        const models = (['anthropic', 'google', 'openai'] as const).map(provider => {
            const model = BUILTIN_MODELS.find(m => m.provider === provider && m.capabilities.includes('highOutputCap') && !m.id.endsWith('-latest'))!;
            return { provider, modelId: model.id, providerLabel: provider, modelLabel: model.label };
        });
        const rows = await buildCostComparisonRows(models, {
            session: null,
            estimateExecution: (provider, modelId) => buildCanonicalExecutionEstimate({
                plugin, provider, modelId, questionText: 'Estimate only', scope: 'book', scopeLabel: 'Fixture', activeBookId: 'Book',
                manifestEntries: [{ class: 'scene', path: file.path, mode: 'full', sceneId: 'scn_fixture_audit' }],
                vault: plugin.app.vault, metadataCache: plugin.app.metadataCache
            }),
            predictExpectedOutput: () => 100, cacheWindowLabel: () => null
        });
        expect(rows).toHaveLength(3);
        expect(rows.every(row => row.freshText.includes('local input'))).toBe(true);
        expect(getSecret).not.toHaveBeenCalled();
        expect(requestProvider).not.toHaveBeenCalled();
        expect(plugin.settings.aiSettings?.provider).toBe('ollama');
    });
});

function mockProvider(client: AIClient) {
    const generateText = vi.fn(async () => ({
        success: true, content: 'Accepted fixture', responseData: {}, aiStatus: 'success' as const,
        aiProvider: 'openai' as const, aiModelRequested: 'gpt-6.2-sol', aiModelResolved: 'gpt-6.2-sol'
    }));
    const internal = client as unknown as { providers: Record<AIProviderId, AIProvider>; limiter: { waitForSlot: () => Promise<void> } }; // SAFE: inject a provider double to observe dispatch without network
    internal.providers.openai = { id: 'openai', supports: () => true, generateText, generateJson: generateText };
    vi.spyOn(client, 'getProviderSnapshot').mockResolvedValue({ source: 'none', snapshot: null });
    return { generateText, internal };
}

describe('live permission and cache identity', () => {
    it('does not dispatch after the author switches provider or book during the queue wait', async () => {
        const { plugin } = makePlugin('openai');
        const client = new AIClient(plugin);
        const { generateText, internal } = mockProvider(client);
        vi.spyOn(internal.limiter, 'waitForSlot').mockImplementation(async () => { plugin.settings.aiSettings!.provider = 'ollama'; });
        await expect(client.run(request)).rejects.toThrow('AI request cancelled');
        expect(generateText).not.toHaveBeenCalled();
    });
    it('does not dispatch to a Local server or model chosen after the run began', async () => {
        for (const change of [{ baseUrl: 'http://192.168.1.20:1234/v1' }, { defaultModelId: 'another-model' }, {}]) {
            const { plugin } = makePlugin('ollama');
            const client = new AIClient(plugin);
            const { generateText, internal } = mockProvider(client);
            internal.providers.ollama = { id: 'ollama', supports: () => true, generateText, generateJson: generateText };
            vi.spyOn(internal.limiter, 'waitForSlot').mockImplementation(async () => { Object.assign(plugin.settings.aiSettings!.localLlm, change); });
            const run = client.run(request);
            if (Object.keys(change).length === 0) { await run; expect(generateText).toHaveBeenCalledTimes(1); continue; }
            await expect(run).rejects.toThrow('AI request cancelled');
            expect(generateText).not.toHaveBeenCalled();
        }
    });
    it('does not dispatch after AI is disabled during a queue wait', async () => {
        const { plugin } = makePlugin('openai');
        const client = new AIClient(plugin);
        const { generateText, internal } = mockProvider(client);
        vi.spyOn(internal.limiter, 'waitForSlot').mockImplementation(async () => { plugin.settings.enableAiSceneAnalysis = false; });
        await expect(client.run(request)).rejects.toThrow('AI request cancelled');
        expect(generateText).not.toHaveBeenCalled();
    });

    it('does not dispatch an explicitly cancelled or disposed run', async () => {
        const { plugin } = makePlugin('openai');
        const client = new AIClient(plugin);
        const { generateText } = mockProvider(client);
        await expect(client.run({ ...request, shouldAbort: () => true })).rejects.toThrow('AI request cancelled');
        client.dispose();
        await expect(client.run(request)).rejects.toThrow('AI request cancelled');
        expect(generateText).not.toHaveBeenCalled();
    });

    it('invalidates output reuse when overrides or credentials change', async () => {
        const { plugin, getSecret } = makePlugin('openai');
        const client = new AIClient(plugin);
        const { generateText, internal } = mockProvider(client);
        vi.spyOn(internal.limiter, 'waitForSlot').mockResolvedValue();
        await client.run(request);
        expect((await client.run(request)).servedFromCache).toBe(true);
        await client.run({ ...request, overrides: { maxOutputMode: 'max' } });
        getSecret.mockResolvedValue('rotated-fixture-key');
        await client.run(request);
        expect(generateText).toHaveBeenCalledTimes(3);
    });
});
