import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AIRunRequest } from '../types';
import { AIClient, AiRunStoppedAfterPaidCallError } from './aiClient';
import { aiSetupProblem } from '../../ui/aiSetup';
import type { Capability } from '../types';

// Literal on purpose: the test must not lean on the module it checks.
const CAPS: Record<string, Capability[]> = {
    Gossamer: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
    PulseAnalysis: ['jsonStrict', 'reasoningStrong'],
    SummaryRefresh: ['jsonStrict', 'reasoningStrong'],
    RuntimeAI: ['jsonStrict', 'reasoningStrong'],
    TimelineAuditAI: ['jsonStrict', 'reasoningStrong']
};
const featureRequiredCapabilities = (feature: string): Capability[] => [...CAPS[feature]];

vi.mock('../../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

const send = vi.mocked(requestProvider);
const reply = (json: unknown) => ({ status: 200, json, text: '', headers: {}, retryCount: 0 });

/** The author chose Claude Haiku 5.5 for every feature. */
function makePlugin(pinnedAlias = 'claude-haiku-5-5') {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'anthropic';
    aiSettings.modelPolicy = { type: 'pinned', pinnedAlias };
    return {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: true },
        app: { secretStorage: { getSecret: () => 'fixture-secret', setSecret: () => {} } },
        getActiveBookTitle: () => 'Fixture'
    } as unknown as RadialTimelinePlugin; // SAFE: transport is mocked, no vault or network
}

const gossamer: AIRunRequest = {
    feature: 'Gossamer', task: 'BeatMomentumAnalysis',
    requiredCapabilities: featureRequiredCapabilities('Gossamer'),
    userInput: 'Fixture manuscript.', userQuestion: 'Score the beats.', returnType: 'json',
    responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    overrides: { maxOutputMode: 'high', reasoningDepth: 'deep', jsonStrict: true },
    bypassInMemoryCache: true, bypassRoleTemplate: true
};

describe('a chosen model that cannot do the job', () => {
    beforeEach(() => { send.mockReset(); });

    it('Gossamer with Haiku 5.5 sends nothing and names both models', async () => {
        const result = await new AIClient(makePlugin()).run(gossamer);
        expect(send).not.toHaveBeenCalled();
        expect(result.aiStatus).toBe('unavailable');
        expect(result.modelResolved).toBe('claude-haiku-5-5');
        expect(result.error).toBe('Claude Haiku 5.5 can’t run Gossamer. Choose a model that can, such as Claude Opus 5.5, in AI settings.');
    });

    it.each(['PulseAnalysis', 'SummaryRefresh', 'RuntimeAI', 'TimelineAuditAI'] as const)(
        '%s with Haiku 5.5 sends nothing', async feature => {
            const result = await new AIClient(makePlugin()).run({
                ...gossamer, feature, requiredCapabilities: featureRequiredCapabilities(feature)
            });
            expect(send).not.toHaveBeenCalled();
            expect(result.aiStatus).toBe('unavailable');
            expect(result.error).toContain('Claude Haiku 5.5 can’t run');
        });

    it('the setup check blocks Begin before the run, by name', async () => {
        expect(await aiSetupProblem(makePlugin(), 'Gossamer'))
            .toBe('Claude Haiku 5.5 can’t run Gossamer. Choose a model that can, such as Claude Opus 5.5, in AI settings.');
        expect(await aiSetupProblem(makePlugin('claude-opus-5-5'), 'Gossamer')).toBeNull();
    });

    it('a stop during the first call keeps the paid answer out and its usage in the log', async () => {
        let stopRequested = false;
        send.mockImplementationOnce(async () => {
            stopRequested = true;
            return reply({
                stop_reason: 'end_turn',
                content: [{ type: 'text', text: '{"ok":true}' }],
                usage: { input_tokens: 120, output_tokens: 40 }
            });
        });
        const failure = await new AIClient(makePlugin('claude-opus-5-5'))
            .run({ ...gossamer, shouldAbort: () => stopRequested })
            .catch((error: unknown) => error);
        expect(send).toHaveBeenCalledTimes(1);
        expect(failure).toBeInstanceOf(AiRunStoppedAfterPaidCallError);
        const stopped = failure as AiRunStoppedAfterPaidCallError;
        expect(stopped.paidCall.modelResolved).toBe('claude-opus-5-5');
        expect(stopped.paidCall.responseData).toMatchObject({ usage: { input_tokens: 120, output_tokens: 40 } });
    });

    it('a stop before the send spends nothing', async () => {
        const failure = await new AIClient(makePlugin('claude-opus-5-5'))
            .run({ ...gossamer, shouldAbort: () => true })
            .catch((error: unknown) => error);
        expect(send).not.toHaveBeenCalled();
        expect(failure).toBeInstanceOf(Error);
        expect(failure).not.toBeInstanceOf(AiRunStoppedAfterPaidCallError);
    });
});
