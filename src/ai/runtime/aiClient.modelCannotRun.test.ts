import { OnboardingService } from '../../onboarding/OnboardingService';
import { planSceneSplit } from '../../onboarding/sceneSplitting';
import { previewRun } from '../cost/runPreview';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { requestProvider } from '../../api/providerTransport';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AIRunRequest } from '../types';
import { AIClient, AiRunStoppedAfterPaidCallError } from './aiClient';
import { buildPulseRunRequest } from '../../sceneAnalysis/aiProvider';
import { passageRequest } from '../../sceneAnalysis/passageLookup';
import { makeFile } from '../../../tests/helpers/obsidianFixtures';
import { runTimelineAuditFromInputs } from '../../timelineAudit/AuditPipeline';
import { estimateSceneWithAi } from '../../RuntimeCommands';
import { estimateRuntime, getRuntimeSettings } from '../../utils/runtimeEstimator';
import { buildSummaryRunRequest, parseSummaryReply, requestSynopsis, sendSummaryRefreshRequest } from '../../sceneAnalysis/summaryRefresh';
import * as certification from '../certification/certifiedFeatures';
import { FEATURE_REQUIRED_CAPABILITIES } from './featureCapabilities';
import { resolveConfiguredSelection } from './runtimeSelection';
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

    it.each([
        ['anthropic', 'claude-opus-5-6', 'claude-haiku-5-5', 'claude-haiku-5-5'],
        ['openai', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.2-sol'],
        ['google', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-hydrogen']
    ] as const)('keeps %s Auto previews, estimates and paid requests in agreement', async (provider, editorial, utility, onboarding) => {
        const plugin = makePlugin();
        const settings = plugin.settings.aiSettings!;
        settings.provider = provider;
        settings.modelPolicy = { type: 'latestStable' };
        settings.privacy.allowProviderSnapshot = false;
        const client = new AIClient(plugin);
        for (const feature of [...Object.keys(FEATURE_REQUIRED_CAPABILITIES), 'Onboarding']) {
            const isEditorial = ['PulseAnalysis', 'InquiryMode', 'Gossamer'].includes(feature);
            const expected = feature === 'InquiryMode' && provider === 'google' ? 'gemini-4-hydrogen'
                : isEditorial ? editorial : feature === 'Onboarding' ? onboarding : utility;
            const requiredCapabilities = feature === 'Onboarding' ? ['jsonStrict' as const]
                : [...FEATURE_REQUIRED_CAPABILITIES[feature as keyof typeof FEATURE_REQUIRED_CAPABILITIES]];
            expect(resolveConfiguredSelection(settings, { feature })?.model.id, feature).toBe(expected);
            const request: AIRunRequest = {
                ...gossamer, feature, requiredCapabilities, singleAttempt: true, bypassProviderReuse: true,
                overrides: { reasoningDepth: isEditorial ? 'deep' : 'standard' }
            };
            const authorPreview = previewRun(plugin, feature as Parameters<typeof previewRun>[1],
                [{ inputTokens: 2000, outputTokens: 500 }]);
            expect(authorPreview?.modelId, feature).toBe(expected);
            expect(authorPreview?.costUSD, feature).toBeGreaterThan(0);
            expect(authorPreview?.identity, feature).toContain('Auto');
            expect(authorPreview?.detail, feature).toBe(isEditorial ? 'Auto · High reasoning' : 'Auto');
            const preview = await client.prepareRunEstimate(request);
            expect(preview.ok && preview.estimate.model.id, feature).toBe(expected);
            send.mockClear();
            send.mockResolvedValue(reply(provider === 'google'
                ? { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }] }
                : provider === 'openai' ? { output_text: '{"ok":true}', status: 'completed' }
                    : { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] }));
            await client.run(request);
            expect(send, feature).toHaveBeenCalledTimes(1);
            const [call] = send.mock.calls[0];
            const body = JSON.parse(String(call.body));
            if (provider === 'google') {
                expect(call.url).toContain(expected);
                expect(body.generationConfig.thinkingConfig?.thinkingLevel).toBe(isEditorial ? 'HIGH' : undefined);
            } else {
                expect(body.model).toBe(expected);
                const effort = provider === 'openai' ? body.reasoning?.effort : body.output_config?.effort;
                if (isEditorial) expect(effort, feature).toBe('high');
                else expect(effort, feature).not.toBe('high');
            }
        }
        expect(settings.modelPolicy).toEqual({ type: 'latestStable' });
    });

    it('preserves the paid receipt and rejects an unfinished manual Carbon answer without retry', async () => {
        const plugin = makePlugin('gemini-4-carbon');
        plugin.settings.aiSettings!.provider = 'google';
        plugin.settings.aiSettings!.privacy.allowProviderSnapshot = false;
        const client = new AIClient(plugin);
        const usageMetadata = { promptTokenCount: 14722, candidatesTokenCount: 32768, totalTokenCount: 47490 };
        send.mockResolvedValue(reply({ usageMetadata, candidates: [{
            finishReason: 'CONTINUATION', content: { parts: [{ text: '{"ok":' }] }
        }] }));
        const result = await client.run({
            ...gossamer, feature: 'InquiryMode', requiredCapabilities: [...FEATURE_REQUIRED_CAPABILITIES.InquiryMode],
            bypassProviderReuse: true, overrides: { reasoningDepth: 'deep' }
        });
        expect(send).toHaveBeenCalledTimes(1);
        expect(result.aiStatus).toBe('rejected');
        expect(result.aiReason).not.toBe('truncated');
        expect(result.error).toContain('No follow-up');
        expect(result.responseData).toMatchObject({ usageMetadata });
    });

    it.each([
        ['Auto', undefined, undefined, 'claude-haiku-5-5'],
        ['global pin', 'claude-sonnet-5-6', undefined, 'claude-sonnet-5-6'],
        ['import pin', 'claude-opus-5-5', 'claude-sonnet-5-6', 'claude-sonnet-5-6'],
        ['import pin over Auto', undefined, 'claude-opus-5-5', 'claude-opus-5-5']
    ] as const)('keeps import preview and all four requests aligned for %s', async (_, globalPin, importPin, expected) => {
        const plugin = makePlugin(globalPin);
        const settings = plugin.settings.aiSettings!;
        settings.privacy.allowProviderSnapshot = false;
        if (!globalPin) settings.modelPolicy = { type: 'latestStable' };
        if (importPin) settings.featureProfiles = { Onboarding: { modelPolicy: { type: 'pinned', pinnedAlias: importPin } } };
        const service = new OnboardingService(plugin);
        service.setEngine('cloud');
        const availability = await service.cloudAvailability();
        expect(availability.modelId).toBe(expected);
        const preview = previewRun(plugin, 'Onboarding', [{ inputTokens: 2000, outputTokens: 500 }]);
        expect(preview?.modelId).toBe(expected);
        expect(preview?.detail.includes('Auto')).toBe(!globalPin && !importPin);
        const scene = { sourceRef: 'one.md', title: null, rawText: 'The ferry left.\n\nNight fell.', knownMetadata: {}, knownSynopsis: null };
        const model = { sourceKind: 'md' as const, customFields: [], chapters: [{ title: null, scenes: [scene] }] };
        for (const answer of [
            { scenes: [{ startParagraph: 1, timeJump: false, label: 'Departure' }] },
            { subplots: ['Main Plot', 'The Crossing', 'Family', 'The Storm'] },
            { title: 'Night crossing', synopsis: 'Ada leaves on the last ferry.', subplot: ['Main Plot'],
                character: ['Ada'], place: [], when: null, duration: null, flags: [] },
            { role: 'Passenger', summary: 'Ada takes the ferry.' }
        ]) {
            send.mockResolvedValueOnce(reply({
                stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }],
                usage: { input_tokens: 120, output_tokens: 40 }
            }));
        }
        await service.proposeSplits([planSceneSplit(scene)]);
        const survey = await service.survey(model);
        expect(survey).toBeTruthy();
        const proposals = await service.extractScenes(model, survey);
        const profiles = await service.enrichEntities(proposals, { kinds: ['character'], generateSummaries: true });
        expect(profiles[0]?.name).toBe('Ada');
        expect(send).toHaveBeenCalledTimes(4);
        for (const [call] of send.mock.calls) {
            const body = JSON.parse(String(call.body));
            expect(body.model).toBe(expected);
            if (expected === 'claude-haiku-5-5') {
                expect(body.thinking).toEqual({ type: 'disabled' });
                expect(body.output_config?.effort).toBeUndefined();
            }
        }
    });

    it('uses High for a scene Pulse and keeps its passage lookup separate', async () => {
        const plugin = makePlugin();
        plugin.settings.aiSettings!.modelPolicy = { type: 'latestStable' };
        const client = new AIClient(plugin);
        const pulse = await client.prepareRunEstimate(buildPulseRunRequest('Evaluate this scene.'));
        expect(pulse).toMatchObject({ ok: true, estimate: { model: { id: 'claude-opus-5-6' }, thinkingBudgetTokens: 8192 } });
        const lookup = passageRequest({ scenes: [], findings: [] });
        for (const [provider, id] of [['anthropic', 'claude-haiku-5-5'], ['openai', 'gpt-6-luna']] as const) {
            const link = await client.prepareRunEstimate({
                ...lookup, providerOverride: provider, policyOverride: { type: 'pinned', pinnedAlias: id }
            });
            expect(link.ok && link.estimate.model.id).toBe(id);
            expect(link.ok && link.estimate.reasoningEffort).toBeUndefined();
            expect(link.ok && link.estimate.thinkingBudgetTokens).toBeUndefined();
        }
    });

    it.each(['removed-model', 'gpt-6-luna'])('blocks an unavailable cloud pin %s without spending or resetting it', async alias => {
        const plugin = makePlugin(alias);
        expect(resolveConfiguredSelection(plugin.settings.aiSettings!, { feature: 'SummaryRefresh' })).toBeNull();
        const result = await new AIClient(plugin).run({ ...gossamer, feature: 'SummaryRefresh', requiredCapabilities: CAPS.SummaryRefresh });
        expect(result).toMatchObject({ aiStatus: 'unavailable', modelRequested: alias });
        expect(send).not.toHaveBeenCalled();
        expect(plugin.settings.aiSettings?.modelPolicy).toEqual({ type: 'pinned', pinnedAlias: alias });
    });

    it('respects per-feature and per-request choices before a global pin and Auto', async () => {
        const plugin = makePlugin('claude-opus-5-5');
        const settings = plugin.settings.aiSettings!;
        settings.featureProfiles = { SummaryRefresh: { modelPolicy: { type: 'pinned', pinnedAlias: 'claude-sonnet-5-6' } } };
        const client = new AIClient(plugin);
        const request = { ...gossamer, feature: 'SummaryRefresh', requiredCapabilities: CAPS.SummaryRefresh };
        for (const [feature, override, expected] of [
            ['SummaryRefresh', undefined, 'claude-sonnet-5-6'],
            ['RuntimeAI', undefined, 'claude-opus-5-5'],
            ['SummaryRefresh', 'claude-haiku-5-5', 'claude-haiku-5-5']
        ] as const) {
            const preview = await client.prepareRunEstimate({
                ...request, feature, policyOverride: override ? { type: 'pinned', pinnedAlias: override } : undefined
            });
            expect(preview.ok && preview.estimate.model.id).toBe(expected);
        }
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
        ['SummaryRefresh', 'Summary refresh', 'Claude Sonnet 5.6'],
        ['RuntimeAI', 'Runtime estimates', 'Claude Sonnet 5.6'],
        ['TimelineAuditAI', 'Timeline audit', 'Claude Sonnet 5.6']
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

    const NAMES_LUNA = 'Claude Haiku 5.5 can’t hold this much text for Gossamer. Choose a model with a larger context window, such as GPT-6 Luna, in AI settings.';
    const NO_OTHER = 'Claude Haiku 5.5 can’t hold this much text for Gossamer, and no other cloud model in the list can either.';
    // Haiku 5.5 is cleared for Gossamer, so a refusal here is about the length alone.
    it.each([
        // One request may carry 630,000 tokens on Haiku and 661,500 on GPT-6 Luna:
        // the context window less the run's safety margins, not the whole window.
        ['and names one that can', 645_000, NAMES_LUNA],
        ['and says no other can when none can', 700_000, NO_OTHER],
        ['and says no other can for a size only the bare windows would allow', 1_020_000, NO_OTHER],
        ['and says no other can past every window', 50_000_000, NO_OTHER]
    ] as const)('a request too long for the model says so, %s', async (_case, tokens, message) => {
        const result = await new AIClient(makePlugin()).run({ ...gossamer, userInput: tokens > 2_000_000 ? 'Fixture manuscript.' : 'word '.repeat(tokens / 1.25), tokenEstimateInput: tokens });
        expect(send).not.toHaveBeenCalled();
        expect(result.error).toBe(message);
    });

    it('the model it names does take the same request', async () => {
        const plugin = makePlugin('gpt-6-luna');
        plugin.settings.aiSettings!.provider = 'openai';
        const prepared = await new AIClient(plugin).prepareRunEstimate({ ...gossamer, userInput: 'word '.repeat(645_000 / 1.25) });
        expect(prepared.ok && prepared.estimate.tokenEstimateInput <= prepared.estimate.effectiveInputCeiling).toBe(true);
    });

    it('a text the model can hold is sent', async () => {
        await new AIClient(makePlugin()).run({ ...gossamer, userInput: 'word '.repeat(600_000 / 1.25) }).catch(() => undefined);
        expect(sentModel()).toBe('claude-haiku-5-5');
    });

    it('a model that is not certified keeps that reason, however long the request is', async () => {
        vi.spyOn(certification, 'isModelCertifiedFor').mockReturnValue(false);
        const result = await new AIClient(makePlugin()).run({
            ...gossamer, feature: 'SummaryRefresh', requiredCapabilities: featureRequiredCapabilities('SummaryRefresh'),
            tokenEstimateInput: 50_000_000
        });
        expect(result.error).toBe('Claude Haiku 5.5 isn’t certified for Summary refresh yet. Choose another model in AI settings.');
    });

    it('the setup check still blocks a model without its certification, by name', async () => {
        vi.spyOn(certification, 'isModelCertifiedFor').mockReturnValue(false);
        expect(await aiSetupProblem(makePlugin(), 'SummaryRefresh'))
            .toBe('Claude Haiku 5.5 isn’t certified for Summary refresh yet. Choose a model that is, such as Claude Sonnet 5.6, in AI settings.');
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
