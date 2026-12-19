/*
 * The AI client tells the AI activity record each time a request leaves for
 * the provider, so the status bar panel can say "3 calls sent". A request
 * that never leaves is not counted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { ProviderTransportError, requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { AiActivity } from '../activity/aiActivity';
import { runUsageCost } from '../log';
import { AIClient } from './aiClient';
import { buildGossamerRunRequest } from '../../GossamerCommands';

vi.mock('../../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

const send = vi.mocked(requestProvider);
const cutOff = { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 80, output_tokens: 128_000 } };

function makePlugin(aiOn: boolean, aiActivity = new AiActivity(), secret = 'fixture-secret') {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'anthropic';
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: aiOn },
        app: { secretStorage: { getSecret: () => secret, setSecret: () => {} } },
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

    it('prices the call when it comes back, for the run that sent it and for today', async () => {
        const { plugin, aiActivity } = makePlugin(true);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        aiActivity.begin({ name: 'Runtime AI', features: ['RuntimeAI'], total: 12 });
        const result = await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id });
        // The same pricing the run's log uses, on the tokens the provider reported.
        const expected = runUsageCost('anthropic', result.modelResolved, { inputTokens: 80, outputTokens: 128_000 });
        expect(expected).toBeGreaterThan(0);
        const [gossamer, runtime] = aiActivity.running();
        expect(gossamer.spend).toEqual({ costUSD: expected, pricedCalls: 1, unknownCalls: 0 });
        expect(runtime.spend).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(aiActivity.today()).toEqual({ costUSD: expected, pricedCalls: 1, unknownCalls: 0 });
    });

    it('a missing key fails locally without adding a sent call or an unknown cost', async () => {
        const { plugin, aiActivity } = makePlugin(true, new AiActivity(), '');
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id });
        expect(send).not.toHaveBeenCalled();
        expect(aiActivity.running()[0].callsSent).toBe(0);
        expect(aiActivity.today()).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
    });

    it('a rejected key is counted as sent and costs nothing', async () => {
        send.mockResolvedValue({ status: 401, json: { error: { type: 'authentication_error', message: 'invalid x-api-key' } }, text: '', headers: {}, retryCount: 0 });
        const { plugin, aiActivity } = makePlugin(true);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        const result = await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id });
        expect(result.aiStatus).toBe('auth');
        expect(aiActivity.running()[0].callsSent).toBe(1);
        expect(aiActivity.today()).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
    });

    it('a call cut off after it left is counted as not known, never as free', async () => {
        send.mockRejectedValue(new Error('Provider response connection ended before completion.'));
        const { plugin, aiActivity } = makePlugin(true);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        const result = await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id }).catch((error: unknown) => error);
        expect(send).toHaveBeenCalled();
        // However the failure reaches the run, the call is on the record.
        expect(result).toBeTruthy();
        expect(aiActivity.today()).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 1 });
        expect(aiActivity.running()[0].spend.unknownCalls).toBe(1);
    });

    it('a call that never connected, as when offline, is not counted as possibly charged', async () => {
        // The transport reports that no connection was ever open, then fails.
        send.mockImplementation(async (_options, control) => {
            control?.onRequestEnded?.(false);
            throw new ProviderTransportError('getaddrinfo ENOTFOUND api.anthropic.com');
        });
        const { plugin, aiActivity } = makePlugin(true);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id }).catch((error: unknown) => error);
        expect(send).toHaveBeenCalled();
        expect(aiActivity.today()).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
        expect(aiActivity.running()[0].spend).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 0 });
    });

    it('a call that connected and then failed unanswered is still counted as not known', async () => {
        send.mockImplementation(async (_options, control) => {
            control?.onRequestEnded?.(true);
            throw new ProviderTransportError('Provider response connection ended before completion.');
        });
        const { plugin, aiActivity } = makePlugin(true);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id }).catch((error: unknown) => error);
        expect(aiActivity.today()).toEqual({ costUSD: 0, pricedCalls: 0, unknownCalls: 1 });
    });

    it('a cost that cannot be recorded does not lose the paid answer', async () => {
        const failingStore = { load: () => null, save: () => { throw new Error('storage unavailable'); } };
        const { plugin } = makePlugin(true, new AiActivity(undefined, failingStore));
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const quiet = makePlugin(true);
        const expected = await new AIClient(quiet.plugin).run(gossamerRequest(quiet.plugin));
        const result = await new AIClient(plugin).run(gossamerRequest(plugin));
        // The same answer as a run whose cost was recorded, and the failure is logged.
        expect(result.aiStatus).toBe(expected.aiStatus);
        expect(result.responseData).toEqual(expected.responseData);
        expect(logged).toHaveBeenCalledWith('[Radial Timeline] Could not record what an AI call cost.', expect.any(Error));
        logged.mockRestore();
    });

    it('attributes a provider call only to its own job even with two windows of the same feature', async () => {
        const { plugin, aiActivity } = makePlugin(true);
        const first = aiActivity.begin({ name: 'Book I', features: ['Gossamer'] });
        const second = aiActivity.begin({ name: 'Book II', features: ['Gossamer'] });
        const client = new AIClient(plugin);
        await client.run({ ...gossamerRequest(plugin), activityJobId: second.id });
        expect(send).toHaveBeenCalledTimes(1);
        expect(aiActivity.running().map(job => job.callsSent)).toEqual([0, 1]);
        const paid = aiActivity.today();
        expect(paid.pricedCalls).toBe(1);
        expect(aiActivity.running().map(job => job.spend.pricedCalls)).toEqual([0, 1]);
        expect(aiActivity.running()[1].spend).toEqual(paid);
        // A manual request during either run belongs only to the day.
        await client.run(gossamerRequest(plugin));
        expect(send).toHaveBeenCalledTimes(2);
        expect(aiActivity.today().pricedCalls).toBe(2);
        expect(aiActivity.running().map(job => job.spend.pricedCalls)).toEqual([0, 1]);
        expect(aiActivity.running().map(job => job.callsSent)).toEqual([0, 1]);
        first.end('stopped');
        expect(aiActivity.noteCallSent('Gossamer', first.id)).toEqual([]);
        expect(aiActivity.noteCallSent('RuntimeAI', second.id)).toEqual([]);
        expect(aiActivity.running()[0].callsSent).toBe(1);
    });

    it('does not count a request that never leaves', async () => {
        const { plugin, aiActivity } = makePlugin(false);
        const owner = aiActivity.begin({ name: 'Gossamer', features: ['Gossamer'] });
        await new AIClient(plugin).run({ ...gossamerRequest(plugin), activityJobId: owner.id });
        expect(send).not.toHaveBeenCalled();
        expect(aiActivity.running()[0].callsSent).toBe(0);
    });
});
