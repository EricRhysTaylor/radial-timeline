import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AIRunRequest } from '../types';
import { AIClient, AiRunStoppedAfterPaidCallError } from './aiClient';
import { makeFile } from '../../../tests/helpers/obsidianFixtures';
import { runTimelineAuditFromInputs } from '../../timelineAudit/AuditPipeline';
import { estimateSceneWithAi } from '../../RuntimeCommands';
import { estimateRuntime, getRuntimeSettings } from '../../utils/runtimeEstimator';
import { buildSummaryRunRequest, parseSummaryReply, requestSynopsis, sendSummaryRefreshRequest } from '../../sceneAnalysis/summaryRefresh';
import * as certification from '../certification/certifiedFeatures';
import { FEATURE_REQUIRED_CAPABILITIES } from './featureCapabilities';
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

/** The model named in the one request that was sent. */
function sentModel(): string | undefined {
    expect(send).toHaveBeenCalledTimes(1);
    const body = (send.mock.calls[0][0] as { body?: unknown }).body;
    return (JSON.parse(String(body)) as { model?: string }).model;
}

describe('the model the author chose, and its feature certification', () => {
    afterEach(() => { vi.restoreAllMocks(); });
    beforeEach(() => {
        send.mockReset();
        send.mockResolvedValue(reply({
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: '{"ok":true}' }],
            usage: { input_tokens: 120, output_tokens: 40 }
        }));
    });

    // Haiku 5.5 passed Pulse, Gossamer and Inquiry on Pride & Prejudice
    // (docs/audits/feature-certification/claude-haiku-5-5.json), so those
    // run on Haiku, never on Opus in its place.
    it.each(['Gossamer', 'PulseAnalysis'] as const)('%s runs on Haiku 5.5, as chosen', async feature => {
        await new AIClient(makePlugin()).run({
            ...gossamer, feature, requiredCapabilities: featureRequiredCapabilities(feature)
        }).catch(() => undefined);
        expect(sentModel()).toBe('claude-haiku-5-5');
    });

    it('allows Date audit at setup and sends the scan to the chosen Haiku model', async () => {
        const plugin = makePlugin();
        expect(await aiSetupProblem(plugin, 'TimelineAuditAI')).toBeNull();
        send.mockResolvedValueOnce(reply({
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: JSON.stringify({
                rationale: 'The scene gives no calendar date.', evidenceQuotes: [],
                issueType: '', evidenceTier: 'ambiguous', writtenTimelinePosition: '',
                timelineRole: 'unclear', suggestedWhen: '', confidence: 'low'
            }) }],
            usage: { input_tokens: 120, output_tokens: 40 }
        }));
        const file = makeFile('Book/1 The letter.md');
        const result = await runTimelineAuditFromInputs([{
            file, path: file.path, title: file.basename, sceneId: 'scene-1', manuscriptOrderIndex: 0,
            rawWhen: null, parsedWhen: null, homeWhen: null, clock: null, whenParseIssue: 'missing_when',
            summary: '', synopsis: '', body: 'I folded the letter and left.'
        }], { runAiInference: true }, plugin);
        expect(sentModel()).toBe('claude-haiku-5-5');
        expect(result.aiRunSummary).toMatchObject({ checked: 1, suggestions: 0, failed: 0 });
    });

    it('lets the chosen Haiku pass the setup check for every cloud feature', async () => {
        const plugin = makePlugin();
        for (const feature of Object.keys(FEATURE_REQUIRED_CAPABILITIES) as (keyof typeof FEATURE_REQUIRED_CAPABILITIES)[]) {
            expect(await aiSetupProblem(plugin, feature), feature).toBeNull();
        }
    });

    it('sends both the Summary and optional Synopsis to Haiku', async () => {
        const plugin = makePlugin();
        const scene = { file: makeFile('Book/1 The letter.md'), sceneNumber: 1, frontmatter: {}, body: 'Ada left the letter for Will.' };
        for (const content of [{ summary: scene.body }, { synopsis: 'Ada leaves a letter for Will.' }]) {
            send.mockResolvedValueOnce(reply({
                stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(content) }],
                usage: { input_tokens: 120, output_tokens: 40 }
            }));
        }
        const summary = await sendSummaryRefreshRequest(plugin, buildSummaryRunRequest(scene, 200));
        expect(parseSummaryReply(summary.reply)).toEqual({ ok: true, text: scene.body });
        const synopsis = await requestSynopsis(async request => (await sendSummaryRefreshRequest(plugin, request)).reply, scene, scene.body, 40);
        expect(synopsis.ok).toBe(true);
        expect(send.mock.calls.map(([request]) => JSON.parse(String(request.body)).model))
            .toEqual(['claude-haiku-5-5', 'claude-haiku-5-5']);
    });

    it.each(['novel', 'audiobook', 'screenplay'] as const)('sends %s Runtime estimates to Haiku', async contentType => {
        const plugin = makePlugin();
        const file = makeFile('Book/1 The letter.md');
        const scene = { file, path: file.path, title: file.basename, body: 'Ada left the letter. (30 seconds)' };
        const settings = { ...getRuntimeSettings(plugin.settings), contentType };
        send.mockResolvedValueOnce(reply({
            stop_reason: 'end_turn', content: [{ type: 'text', text: '{"runtimeSeconds":33,"reasoning":"Includes the pause."}' }],
            usage: { input_tokens: 120, output_tokens: 40 }
        }));
        const result = await estimateSceneWithAi(plugin, scene, estimateRuntime(scene.body, settings), settings, () => false);
        expect(sentModel()).toBe('claude-haiku-5-5');
        expect(result).toMatchObject({ success: true, runtimeSeconds: 33 });
    });

    it.each([
        ['SummaryRefresh', 'Summary refresh', 'Claude Sonnet 5.5'],
        ['RuntimeAI', 'Runtime estimates', 'Claude Sonnet 5.5']
    ] as const)('%s refuses Haiku and sends nothing when its passing report is absent', async (feature, name, alternative) => {
        // Simulate a future model with the same capabilities and no passing report.
        vi.spyOn(certification, 'isModelCertifiedFor').mockReturnValue(false);
        const result = await new AIClient(makePlugin()).run({
            ...gossamer, feature, requiredCapabilities: featureRequiredCapabilities(feature)
        });
        expect(send).not.toHaveBeenCalled();
        expect(result.aiStatus).toBe('unavailable');
        expect(result.modelResolved).toBe('claude-haiku-5-5');
        expect(result.error).toBe(`Claude Haiku 5.5 isn’t certified for ${name} yet. Choose a model that is, such as ${alternative}, in AI settings.`);
    });

    it('the setup check still blocks a model without its certification, by name', async () => {
        vi.spyOn(certification, 'isModelCertifiedFor').mockReturnValue(false);
        expect(await aiSetupProblem(makePlugin(), 'SummaryRefresh'))
            .toBe('Claude Haiku 5.5 isn’t certified for Summary refresh yet. Choose a model that is, such as Claude Sonnet 5.5, in AI settings.');
        expect(await aiSetupProblem(makePlugin('claude-opus-5-5'), 'Gossamer')).toBeNull();
    });

    it('a stop during the first call keeps the paid answer out and its usage in the log', async () => {
        let stopRequested = false;
        send.mockReset();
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

    it('a stop during the JSON-repair retry keeps that answer out and its usage in the log', async () => {
        let stopRequested = false;
        send.mockReset();
        send.mockImplementationOnce(async () => reply({
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: 'not json' }],
            usage: { input_tokens: 120, output_tokens: 10 }
        }));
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
        expect(send).toHaveBeenCalledTimes(2);
        expect(failure).toBeInstanceOf(AiRunStoppedAfterPaidCallError);
        expect((failure as AiRunStoppedAfterPaidCallError).paidCall.responseData)
            .toMatchObject({ usage: { input_tokens: 120, output_tokens: 40 } });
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
