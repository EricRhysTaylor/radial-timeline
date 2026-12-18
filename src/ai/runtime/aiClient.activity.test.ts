/*
 * The AI client tells the AI activity record each time a request leaves for
 * the provider, so the status bar panel can say "3 calls sent". A request
 * that never leaves is not counted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { AiActivity } from '../activity/aiActivity';
import { AIClient } from './aiClient';
import { buildGossamerRunRequest } from '../../GossamerCommands';

vi.mock('../../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

const send = vi.mocked(requestProvider);
const cutOff = { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 80, output_tokens: 128_000 } };

function makePlugin(aiOn: boolean) {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'anthropic';
    const aiActivity = new AiActivity();
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: aiOn },
        app: { secretStorage: { getSecret: () => 'fixture-secret', setSecret: () => {} } },
        getActiveBookTitle: () => 'Fixture',
        aiActivity
    } as unknown as RadialTimelinePlugin; // SAFE: transport is mocked, no vault or network
    return { plugin, aiActivity };
}

const gossamerRequest = (plugin: RadialTimelinePlugin) => buildGossamerRunRequest(plugin, {
    beats: [{ beatName: 'Opening', beatNumber: 1, idealRange: '0-10' }],
    beatSystem: 'Save The Cat',
    signal: 'momentum',
    manuscriptText: 'Fixture manuscript.'
});

describe('AI client and the AI activity record', () => {
    beforeEach(() => {
        send.mockReset();
        send.mockResolvedValue({ status: 200, json: cutOff, text: '', headers: {}, retryCount: 0 });
    });

    it('counts a request for the run that sent it, and for no other run', async () => {
        const { plugin, aiActivity } = makePlugin(true);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        aiActivity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id });
        expect(send).toHaveBeenCalledTimes(1);
        expect(aiActivity.running().map(job => [job.name, job.callsSent])).toEqual([['Gossamer', 1], ['Runtime AI', 0]]);
    });

    it('attributes a provider call only to its own job even with two windows of the same feature', async () => {
        const { plugin, aiActivity } = makePlugin(true);
        const first = aiActivity.begin({ name: 'Book I', features: ['Gossamer'] });
        const second = aiActivity.begin({ name: 'Book II', features: ['Gossamer'] });
        const client = new AIClient(plugin);
        await client.run({ ...gossamerRequest(plugin), activityJobId: second.id });
        expect(send).toHaveBeenCalledTimes(1);
        expect(aiActivity.running().map(job => job.callsSent)).toEqual([0, 1]);
        aiActivity.noteCallSent('Gossamer');
        expect(aiActivity.running().map(job => job.callsSent)).toEqual([0, 1]);
        first.end('stopped');
        aiActivity.noteCallSent('Gossamer');
        aiActivity.noteCallSent('Gossamer', first.id);
        expect(aiActivity.running()[0].callsSent).toBe(1);
    });

    it('does not count a request that never leaves', async () => {
        const { plugin, aiActivity } = makePlugin(false);
        aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        await new AIClient(plugin).run(gossamerRequest(plugin));
        expect(send).not.toHaveBeenCalled();
        expect(aiActivity.running()[0].callsSent).toBe(0);
    });
});
