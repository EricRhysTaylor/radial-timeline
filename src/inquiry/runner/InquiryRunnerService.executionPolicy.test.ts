import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDefaultAiSettings } from '../../ai/settings/aiSettings';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AIRunResult } from '../../ai/types';

vi.mock('../../ai/runtime/aiClient', () => ({
    getAIClient: vi.fn(() => ({}))
}));

import { getAIClient } from '../../ai/runtime/aiClient';
import { InquiryRunnerService } from './InquiryRunnerService';
import { buildSceneRefIndex } from '../../ai/references/sceneRefNormalizer';
import { INQUIRY_EVIDENCE_HEADING } from '../promptScaffold';
import { estimateHeuristicInputTokens } from '../../ai/tokens/inputTokenEstimate';

/** A prompt shaped as the prompt builders shape it: evidence under the shared heading. */
const EVIDENCE_PROMPT = `Question\n${INQUIRY_EVIDENCE_HEADING}\n## Scene A\nFull`;

const TEST_AI = {
    provider: 'openai',
    modelId: 'gpt-5.5',
    modelLabel: 'GPT-5.2'
} as const;

const ANTHROPIC_AI = {
    provider: 'anthropic',
    modelId: 'claude-opus-4-7',
    modelLabel: 'Claude Sonnet 4.6'
} as const;

function createService() {
    return new InquiryRunnerService(
        { settings: {} } as never,
        {} as never,
        {} as never
    ) as unknown as Record<string, unknown>;
}

describe('Inquiry cost forecast', () => {
    it('uses the prepared model ceiling for the trace and the total', async () => {
        const service = createService();
        service.buildEvidenceBlocks = async () => [];
        service.buildPrompt = () => ({ systemPrompt: 'System', userPrompt: 'Question', evidenceText: '' });
        const prepare = vi.fn(async () => ({
            ok: true, estimate: { maxOutputTokens: 54_000, tokenEstimateInput: 120_000 }
        }));
        vi.mocked(getAIClient).mockReturnValueOnce({ prepareRunEstimate: prepare } as never);
        const runner = service as unknown as InquiryRunnerService;
        const trace = await runner.buildTrace({
            ai: ANTHROPIC_AI, corpus: { entries: [] }, questionText: 'Question', targetSceneIds: []
        } as never);
        expect(prepare).toHaveBeenCalledWith(expect.objectContaining({
            overrides: expect.objectContaining({ forceMaxOutputCeiling: true })
        }));
        expect(trace.outputTokenCap).toBe(54_000);
        expect(trace.tokenEstimate.totalTokens).toBe(174_000);
    });
});

function buildPrecheck(overrides?: Partial<{
    onePassFit: 'fits' | 'overflows' | 'unknown';
    inputTokens: number;
    safeInputTokens: number;
}>): Record<string, unknown> {
    const onePassFit = overrides?.onePassFit ?? 'overflows';
    const inputTokens = overrides?.inputTokens ?? 220000;
    const safeInputTokens = overrides?.safeInputTokens ?? 140000;
    return {
        ok: true,
        inputTokens,
        safeInputTokens,
        onePassFit,
        exceedsSafeBudget: onePassFit === 'overflows',
        estimationMethod: 'heuristic_chars',
        uncertaintyTokens: 0,
        preparedEstimate: null
    };
}

function buildChunkedSuccessRun(): AIRunResult {
    return {
        content: '{"ok":true}',
        responseData: {},
        provider: 'openai',
        modelRequested: TEST_AI.modelId,
        modelResolved: TEST_AI.modelId,
        aiStatus: 'success',
        warnings: [],
        reason: 'chunked success',
        advancedContext: {
            roleTemplateName: 'Default Role Template',
            provider: 'openai',
            modelAlias: 'gpt-5.2',
            modelLabel: TEST_AI.modelLabel,
            modelSelectionReason: 'test',
            availabilityStatus: 'unknown',
            maxInputTokens: 200000,
            maxOutputTokens: 12000,
            executionPassCount: 3,
            featureModeInstructions: '',
            finalPrompt: ''
        }
    };
}

function buildRunResult(overrides?: Partial<AIRunResult>): AIRunResult {
    return {
        content: '{"ok":true}',
        responseData: {},
        provider: 'openai',
        modelRequested: TEST_AI.modelId,
        modelResolved: TEST_AI.modelId,
        aiStatus: 'success',
        warnings: [],
        reason: 'test run',
        ...overrides
    };
}

describe('InquiryRunnerService execution policy', () => {
    beforeEach(() => {
        vi.mocked(getAIClient).mockReturnValue({} as never);
    });

    it('automatic overflow + chunk failure returns multi_pass_failed', async () => {
        const service = createService();
        const getExecutionPrecheck = vi.fn().mockResolvedValue(buildPrecheck({ onePassFit: 'overflows' }));
        const runChunkedInquiry = vi.fn().mockResolvedValue({
            ok: false,
            failureStage: 'chunk_execution',
            failureReason: 'chunk failed',
            tokenUsageKnown: false
        });
        const runInquiryRequest = vi.fn();
        Object.assign(service, {
            getExecutionPrecheck,
            runChunkedInquiry,
            runInquiryRequest
        });

        const result = await (service.callProvider as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            'system',
            'user',
            TEST_AI,
            { type: 'object' },
            0.2,
            4000,
            'question'
        );

        expect(result.aiStatus).toBe('rejected');
        expect(result.aiReason).toBe('multi_pass_failed');
        expect(result.executionState).toBe('multi_pass_failed');
        expect(result.executionPath).toBe('multi_pass');
        expect(result.failureStage).toBe('chunk_execution');
        expect(result.tokenUsageKnown).toBe(false);
        expect(runChunkedInquiry).toHaveBeenCalledTimes(1);
        expect(runChunkedInquiry).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                executionPrecheck: expect.objectContaining({
                    inputTokens: 220000,
                    safeInputTokens: 140000,
                    onePassFit: 'overflows'
                })
            })
        );
        expect(runInquiryRequest).not.toHaveBeenCalled();
    });

    it('returns explicit preflight execution failure when authoritative precheck is unavailable', async () => {
        const service = createService();
        const getExecutionPrecheck = vi.fn().mockResolvedValue({
            ok: false,
            reason: 'prepareRunEstimate unavailable'
        });
        const runChunkedInquiry = vi.fn();
        const runInquiryRequest = vi.fn();
        Object.assign(service, {
            getExecutionPrecheck,
            runChunkedInquiry,
            runInquiryRequest
        });

        const result = await (service.callProvider as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            'system',
            'user',
            TEST_AI,
            { type: 'object' },
            0.2,
            4000,
            'question'
        );

        expect(result.aiStatus).toBe('rejected');
        expect(result.aiReason).toBe('multi_pass_failed');
        expect(result.failureStage).toBe('preflight');
        expect(String(result.error)).toContain('multi-pass/parsing failure');
        expect(runChunkedInquiry).not.toHaveBeenCalled();
        expect(runInquiryRequest).not.toHaveBeenCalled();
    });

    it('says which model is too small when the book is too long for it, and sends nothing', async () => {
        const refusal = 'Claude Haiku 5.5 can’t hold this much text for Inquiry. Choose a model with a larger context window, such as Claude Opus 5.6, in AI settings.';
        const run = vi.fn();
        const client = { run, prepareRunEstimate: vi.fn().mockResolvedValue({ ok: false, result: { ...buildRunResult(), aiStatus: 'unavailable', error: refusal } }) };
        const service = createService();
        vi.mocked(getAIClient).mockReturnValueOnce(client as never);
        const result = await (service.callProvider as (...args: unknown[]) => Promise<Record<string, unknown>>)(
            'system', 'user', TEST_AI, { type: 'object' }, 0.2, 4000, 'question'
        );
        expect(result).toMatchObject({ success: false, error: refusal, multiPassTriggerReason: refusal, failureStage: 'preflight' });
        expect(run).not.toHaveBeenCalled();

        // The estimate made before a run says the same.
        service.buildEvidenceBlocks = async () => [];
        service.buildPrompt = () => ({ systemPrompt: 'System', userPrompt: 'Question', evidenceText: '' });
        vi.mocked(getAIClient).mockReturnValueOnce(client as never);
        await expect((service as unknown as InquiryRunnerService).buildTrace({
            ai: TEST_AI, corpus: { entries: [] }, questionText: 'Question', targetSceneIds: []
        } as never)).rejects.toThrow(refusal);
    });

    it('propagates forceFreshRun into one-pass provider dispatches', async () => {
        const service = createService();
        const getExecutionPrecheck = vi.fn().mockResolvedValue(buildPrecheck({ onePassFit: 'fits' }));
        const runInquiryRequest = vi.fn().mockResolvedValue(buildRunResult());
        const runChunkedInquiry = vi.fn();
        Object.assign(service, {
            getExecutionPrecheck,
            runInquiryRequest,
            runChunkedInquiry
        });

        await (service.callProvider as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            'system',
            'user',
            TEST_AI,
            { type: 'object' },
            0.2,
            4000,
            'question',
            undefined,
            { forceFreshRun: true }
        );

        expect(runChunkedInquiry).not.toHaveBeenCalled();
        expect(runInquiryRequest).toHaveBeenCalledTimes(1);
        expect(runInquiryRequest).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                forceFreshRun: true
            })
        );
    });

    it('propagates skipProviderCache into one-pass dispatches (combined Omnibus call)', async () => {
        const service = createService();
        const getExecutionPrecheck = vi.fn().mockResolvedValue(buildPrecheck({ onePassFit: 'fits' }));
        const runInquiryRequest = vi.fn().mockResolvedValue(buildRunResult());
        Object.assign(service, { getExecutionPrecheck, runInquiryRequest, runChunkedInquiry: vi.fn() });

        await (service.callProvider as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            'system', 'user', TEST_AI, { type: 'object' }, 0.2, 4000, 'question', undefined,
            { skipProviderCache: true }
        );

        expect(runInquiryRequest).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ skipProviderCache: true })
        );
    });

    it('the combined Omnibus call skips the provider cache; nothing reuses its prefix', () => {
        const source = readFileSync(resolve(__dirname, 'InquiryRunnerService.ts'), 'utf8');
        const omnibus = source.slice(source.indexOf('async runOmnibusWithTrace('), source.indexOf('this.applyResponseExecutionReporting(trace, response);', source.indexOf('async runOmnibusWithTrace(')));
        expect(omnibus).toContain('skipProviderCache: true');
        expect(source).toContain('bypassProviderReuse: options.skipProviderCache === true,');
    });

    it('the combined Omnibus call can be stopped while the request is open', async () => {
        const service = createService();
        const callProvider = vi.fn().mockResolvedValue({ success: false, aiStatus: 'rejected', content: null, error: 'AI request cancelled' });
        Object.assign(service, {
            buildOmnibusTrace: vi.fn().mockResolvedValue({
                trace: { systemPrompt: 'system', userPrompt: 'user', tokenEstimate: { inputTokens: 1000 }, notes: [], sanitizationNotes: [] },
                evidenceBlocks: [],
                instructionPrompt: 'instructions',
                cacheableUserInput: 'book'
            }),
            getOmnibusJsonSchema: () => ({ type: 'object' }),
            getOutputTokenRequestLimit: () => 4000,
            callProvider,
            applyResponseExecutionReporting: vi.fn(),
            applyOpenAiTransportLaneTraceNote: vi.fn(),
            getAiMetaFromResponse: () => ({}),
            buildOmnibusStubResults: () => []
        });
        const shouldAbort = () => true;
        await (service.runOmnibusWithTrace as (...args: unknown[]) => Promise<unknown>)(
            { ai: TEST_AI, questions: [{ questionText: 'Q1' }], targetSceneIds: [], corpus: { cacheReuseFingerprint: 'fp' } },
            { shouldAbort }
        );
        expect(callProvider.mock.calls[0][8]).toEqual({ skipProviderCache: true, shouldAbort });
    });

    it('the combined Omnibus call sends every question id after the cached book', async () => {
        // Gemini receives the book as one cached block and the questions after
        // it. With bare question texts there, a live Gemini 4 run answered only
        // the question whose id appeared in the example answer.
        const service = createService();
        const callProvider = vi.fn().mockResolvedValue({ success: false, aiStatus: 'rejected', content: null });
        Object.assign(service, {
            buildOmnibusTrace: vi.fn().mockResolvedValue({
                trace: { systemPrompt: 'system', userPrompt: 'user', tokenEstimate: { inputTokens: 1000 }, notes: [], sanitizationNotes: [] },
                evidenceBlocks: [],
                instructionPrompt: 'instructions',
                cacheableUserInput: 'book'
            }),
            getOmnibusJsonSchema: () => ({ type: 'object' }),
            getOutputTokenRequestLimit: () => 4000,
            callProvider,
            applyResponseExecutionReporting: vi.fn(),
            applyOpenAiTransportLaneTraceNote: vi.fn(),
            getAiMetaFromResponse: () => ({}),
            buildOmnibusStubResults: () => []
        });
        await (service.runOmnibusWithTrace as (...args: unknown[]) => Promise<unknown>)({
            ai: { ...TEST_AI, provider: 'google' },
            questions: [
                { id: 'setup-core', zone: 'setup', questionText: 'Q1' },
                { id: 'pressure-core', zone: 'pressure', questionText: 'Q2' },
                { id: 'payoff-core', zone: 'payoff', questionText: 'Q3' }
            ],
            targetSceneIds: [],
            corpus: { cacheReuseFingerprint: 'fp' }
        });
        const tail = callProvider.mock.calls[0][6] as string;
        expect(tail).toContain('Return exactly 3 entries');
        expect(tail).toContain('1) [setup-core] Setup: Q1');
        expect(tail).toContain('2) [pressure-core] Pressure: Q2');
        expect(tail).toContain('3) [payoff-core] Payoff: Q3');
    });

    it('records OpenAI transport lane in trace notes for logging', () => {
        const service = createService();
        const trace = { notes: [] as string[] } as Record<string, unknown>;

        (service.applyOpenAiTransportLaneTraceNote as (traceArg: Record<string, unknown>, response: Record<string, unknown>) => void)(
            trace,
            {
                aiProvider: 'openai',
                aiTransportLane: 'responses'
            }
        );

        expect(trace.openAiTransportLane).toBe('responses');
        expect(trace.notes).toContain('OpenAI transport lane: responses.');
    });

    it('preserves scopeLabel, selectionMode, roleValidation, and finding roles in built results', () => {
        const service = createService();
        const sceneRefIndex = buildSceneRefIndex([{
            sceneId: 'scn_b5e1b85f',
            path: 'Books/Book 1/Scene 1.md',
            label: 'Scene 1.md',
            sceneNumber: 1,
            title: 'Scene 1',
            aliases: ['S1', 'Scene 1']
        }]);

        Object.assign(service, {
            buildCanonicalSceneRefIndex: vi.fn(() => sceneRefIndex)
        });

        const result = (service.buildResult as (...args: unknown[]) => Record<string, unknown>)(
            {
                scope: 'book',
                scopeLabel: 'B1',
                targetSceneIds: ['scn_b5e1b85f'],
                selectionMode: 'focused',
                activeBookId: 'Books/Book 1',
                mode: 'flow',
                questionId: 'q-1',
                questionText: 'Question',
                questionPromptForm: 'focused',
                questionZone: 'setup',
                corpus: {
                    entries: [],
                    fingerprint: 'fp-1',
                    generatedAt: 1,
                    resolvedRoots: [],
                    allowedClasses: [],
                    synopsisOnly: false,
                    classCounts: {}
                },
                rules: {
                    sagaOutlineScope: 'saga-only',
                    bookOutlineScope: 'book-only',
                    crossScopeUsage: 'conflict-only'
                },
                ai: TEST_AI
            },
            {
                summary: 'Summary',
                verdict: { flow: 0.7, depth: 0.6 },
                findings: [{
                    ref_id: 'scn_b5e1b85f',
                    kind: 'continuity',
                    headline: 'Targeted issue',
                    role: 'target'
                }]
            },
            {
                aiProvider: 'openai',
                aiModelRequested: TEST_AI.modelId,
                aiModelResolved: TEST_AI.modelId,
                aiStatus: 'success',
                aiReason: 'ok'
            }
        );

        expect(result.scopeLabel).toBe('B1');
        expect(result.selectionMode).toBe('focused');
        expect(result.roleValidation).toBe('ok');
        expect(result.questionText).toBe('Question');
        expect(result.questionPromptForm).toBe('focused');
        expect(result.findings[0].role).toBe('target');
    });

    it('marks focused runs without target-labelled findings as missing-target-roles', () => {
        const service = createService();
        const sceneRefIndex = buildSceneRefIndex([{
            sceneId: 'scn_b5e1b85f',
            path: 'Books/Book 1/Scene 1.md',
            label: 'Scene 1.md',
            sceneNumber: 1,
            title: 'Scene 1',
            aliases: ['S1', 'Scene 1']
        }]);

        Object.assign(service, {
            buildCanonicalSceneRefIndex: vi.fn(() => sceneRefIndex)
        });

        const result = (service.buildResult as (...args: unknown[]) => Record<string, unknown>)(
            {
                scope: 'book',
                scopeLabel: 'B1',
                targetSceneIds: ['scn_b5e1b85f'],
                selectionMode: 'focused',
                activeBookId: 'Books/Book 1',
                mode: 'flow',
                questionId: 'q-1',
                questionText: 'Question',
                questionPromptForm: 'standard',
                questionZone: 'setup',
                corpus: {
                    entries: [],
                    fingerprint: 'fp-1',
                    generatedAt: 1,
                    resolvedRoots: [],
                    allowedClasses: [],
                    synopsisOnly: false,
                    classCounts: {}
                },
                rules: {
                    sagaOutlineScope: 'saga-only',
                    bookOutlineScope: 'book-only',
                    crossScopeUsage: 'conflict-only'
                },
                ai: TEST_AI
            },
            {
                summary: 'Summary',
                verdict: { flow: 0.7, depth: 0.6 },
                findings: [{
                    ref_id: 'scn_b5e1b85f',
                    kind: 'continuity',
                    headline: 'Context-only issue',
                    role: 'context'
                }]
            },
            {
                aiProvider: 'openai',
                aiModelRequested: TEST_AI.modelId,
                aiModelResolved: TEST_AI.modelId,
                aiStatus: 'success',
                aiReason: 'ok'
            }
        );

        expect(result.selectionMode).toBe('focused');
        expect(result.roleValidation).toBe('missing-target-roles');
    });

    it('fails multi-pass execution when any chunk returns invalid structured output', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({
                aiStatus: 'success',
                content: JSON.stringify({
                    summaryFlow: 'Chunk 1 flow summary',
                    summaryDepth: 'Chunk 1 depth summary',
                    verdict: { flow: 0.61, depth: 0.55 },
                    findings: []
                })
            }))
            .mockResolvedValueOnce(buildRunResult({
                aiStatus: 'rejected',
                aiReason: 'invalid_response',
                content: [
                    '```json',
                    '{',
                    '  "summaryFlow": "Recovered flow summary",',
                    '  "summaryDepth": "Recovered depth summary",',
                    '  "verdict": { "flow": 0.62, "depth": 0.58 },',
                    '  "findings": []',
                    '}',
                    '```'
                ].join('\n')
            }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000
            }
        );

        expect(result.ok).toBe(false);
        expect(result.failureStage).toBe('chunk_execution');
        expect(String(result.failureReason)).toContain('Chunk 2/2 failed');
        expect(String(result.failureReason)).toContain('reason=invalid_response');
        expect(runInquiryRequest).toHaveBeenCalledTimes(2);
    });

    it('fails immediately when chunk 1 returns invalid structured output', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn().mockResolvedValueOnce(buildRunResult({
            aiStatus: 'rejected',
            aiReason: 'invalid_response',
            content: [
                '```json',
                '{',
                '  "summaryFlow": "Recovered flow summary",',
                '  "summaryDepth": "Recovered depth summary",',
                '  "verdict": { "flow": 0.62, "depth": 0.58 },',
                '  "findings": []',
                '}',
                '```'
            ].join('\n')
        }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000
            }
        );

        expect(result.ok).toBe(false);
        expect(result.failureStage).toBe('chunk_execution');
        expect(String(result.failureReason)).toContain('Chunk 1/2 failed');
        expect(String(result.failureReason)).toContain('reason=invalid_response');
        expect(runInquiryRequest).toHaveBeenCalledTimes(1);
    });

    it('aborts when chunk 1 returns scene refs outside the active corpus', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn().mockResolvedValueOnce(buildRunResult({
            aiStatus: 'success',
            content: JSON.stringify({
                summaryFlow: 'Chunk 1 flow summary',
                summaryDepth: 'Chunk 1 depth summary',
                verdict: { flow: 0.62, depth: 0.58 },
                findings: [{
                    ref_id: 'scn_00000011',
                    kind: 'continuity',
                    headline: 'Bad ref',
                }]
            })
        }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                evidenceBlocks: [{
                    label: 'Scene Diga Detects Pregnancy (S25) (scn_b5e1b85f) (Full)',
                    content: 'Full',
                    meta: {
                        title: 'Diga Detects Pregnancy',
                        path: 'Book 1/29 Diga Detects Pregnancy.md',
                        sceneId: 'scn_b5e1b85f',
                        evidenceClass: 'scene'
                    }
                }]
            }
        );

        expect(result.ok).toBe(false);
        expect(result.failureStage).toBe('chunk_execution');
        expect(String(result.failureReason)).toContain('outside the active corpus');
        expect(runInquiryRequest).toHaveBeenCalledTimes(1);
    });

    it('includes a canonical scene ref ledger in the synthesis prompt', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({
                aiStatus: 'success',
                content: JSON.stringify({
                    summaryFlow: 'Chunk 1 flow summary',
                    summaryDepth: 'Chunk 1 depth summary',
                    verdict: { flow: 0.61, depth: 0.55 },
                    findings: []
                })
            }))
            .mockResolvedValueOnce(buildRunResult({
                aiStatus: 'success',
                content: JSON.stringify({
                    summaryFlow: 'Chunk 2 flow summary',
                    summaryDepth: 'Chunk 2 depth summary',
                    verdict: { flow: 0.64, depth: 0.57 },
                    findings: []
                })
            }))
            .mockResolvedValueOnce(buildRunResult({
                aiStatus: 'success',
                content: JSON.stringify({
                    summaryFlow: 'Synthesis flow summary',
                    summaryDepth: 'Synthesis depth summary',
                    verdict: { flow: 0.66, depth: 0.61 },
                    findings: []
                })
            }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                evidenceBlocks: [{
                    label: 'Scene Diga Detects Pregnancy (S25) (scn_b5e1b85f) (Full)',
                    content: 'Full',
                    meta: {
                        title: 'Diga Detects Pregnancy',
                        path: 'Book 1/29 Diga Detects Pregnancy.md',
                        sceneId: 'scn_b5e1b85f',
                        evidenceClass: 'scene'
                    }
                }]
            }
        );

        expect(result.ok).toBe(true);
        const synthesisPrompt = runInquiryRequest.mock.calls[2]?.[1]?.userPrompt;
        expect(String(synthesisPrompt)).toContain('Allowed scene refs for findings:');
        expect(String(synthesisPrompt)).toContain('scn_b5e1b85f');
        expect(String(synthesisPrompt)).toContain('Diga Detects Pregnancy');
    });

    it('aggregates full multi-pass usage across chunks and synthesis', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 100, output_tokens: 20 } }
            }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 80, output_tokens: 10 } }
            }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 30, output_tokens: 15 } }
            }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000
            }
        );

        expect(result.ok).toBe(true);
        expect(result.tokenUsageKnown).toBe(true);
        expect(result.tokenUsageScope).toBe('full');
        expect(result.usage).toEqual({
            calls: expect.any(Array),
            inputTokens: 210,
            outputTokens: 45,
            totalTokens: 255
        });
    });

    describe('a cut-off one-pass answer', () => {
        const chunkPlan = {
            prompts: ['chunk-1', 'chunk-2'], maxChunkTokens: 12000, maxChunkChars: 48000,
            evidenceChars: 96000, prefixChars: 2000, targetPasses: 2
        };
        const cutOff = buildRunResult({
            aiStatus: 'rejected', aiReason: 'truncated', content: undefined,
            responseData: { usage: { input_tokens: 900, output_tokens: 128 } }
        });
        const call = (service: Record<string, unknown>, options: Record<string, unknown>) =>
            (service.callProvider as (...args: unknown[]) => Promise<Record<string, unknown>>)(
                'system', EVIDENCE_PROMPT, TEST_AI, { type: 'object' }, 0.2, 4000, 'question', undefined, options
            );
        const setUp = () => {
            const service = createService();
            const runInquiryRequest = vi.fn().mockResolvedValueOnce(cutOff).mockResolvedValue(buildRunResult());
            Object.assign(service, {
                getExecutionPrecheck: vi.fn().mockResolvedValue(buildPrecheck({ onePassFit: 'fits' })),
                prepareInquiryRunEstimate: vi.fn().mockResolvedValue({ tokenEstimateInput: 500 }),
                buildEvidenceChunkPrompts: vi.fn().mockReturnValue(chunkPlan),
                runInquiryRequest
            });
            return { service, runInquiryRequest };
        };

        it('asks before sending the smaller calls, naming how many', async () => {
            const { service, runInquiryRequest } = setUp();
            const confirmChunkedRun = vi.fn().mockResolvedValue(true);
            const result = await call(service, { confirmChunkedRun });
            expect(confirmChunkedRun).toHaveBeenCalledWith({ passCount: 3, isLocal: false });
            expect(runInquiryRequest).toHaveBeenCalledTimes(4);
            for (const [, request] of runInquiryRequest.mock.calls.slice(1)) expect(request.singleAttempt).toBe(true);
            expect(result.success).toBe(true);
        });

        it('includes the original call, both chunks and the summary in usage', async () => {
            const { service, runInquiryRequest } = setUp();
            runInquiryRequest.mockResolvedValue({
                ...buildChunkedSuccessRun(),
                responseData: { usage: { input_tokens: 100, output_tokens: 20 } }
            });
            const result = await call(service, { confirmChunkedRun: async () => true });
            expect(result.executionPassCount).toBe(4);
            expect(result.usage).toHaveProperty('calls.length', 4);
            expect(result.tokenUsageScope).toBe('full');
            expect(result.usage).toMatchObject({ inputTokens: 1200, outputTokens: 188, totalTokens: 1388 });
        });

        it('counts uncached Gemini tokens when a zero cache counter is present', async () => {
            const { service, runInquiryRequest } = setUp();
            runInquiryRequest.mockReset().mockResolvedValue(buildRunResult({
                provider: 'google',
                responseData: { usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 0, candidatesTokenCount: 15 } }
            }));
            const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>)({}, {
                systemPrompt: 'system', userPrompt: EVIDENCE_PROMPT, ai: { provider: 'google', modelId: 'gemini-4-hydrogen' },
                jsonSchema: { type: 'object' }, temperature: 0.2, maxTokens: 4000
            });
            expect(result.usage).toMatchObject({ inputTokens: 300, rawInputTokens: 300, cacheReadInputTokens: 0 });
        });

        it('stops before a summary that needs extra paid calls', async () => {
            const { service, runInquiryRequest } = setUp();
            service.getExecutionPrecheck = vi.fn().mockResolvedValue(buildPrecheck({ onePassFit: 'fits', safeInputTokens: 5000 }));
            service.buildEvidenceChunkPrompts = () => ({ ...chunkPlan, prompts: ['a', 'b', 'c', 'd'] });
            runInquiryRequest.mockResolvedValue(buildRunResult({
                content: JSON.stringify({ findings: [{ headline: 'h'.repeat(7000) }] }),
                responseData: { usage: { input_tokens: 100, output_tokens: 20 } }
            }));
            const result = await call(service, { confirmChunkedRun: async () => true });
            expect(runInquiryRequest).toHaveBeenCalledTimes(5);
            expect(result.error).toContain('more calls than you approved');
            expect(result.usage).toMatchObject({ inputTokens: 1300, outputTokens: 208 });
            expect(result.usage?.calls).toHaveLength(5);
        });

        it('charges a failed first chunk with usage but no unsent chunks', async () => {
            const { service, runInquiryRequest } = setUp();
            runInquiryRequest.mockReset();
            runInquiryRequest.mockResolvedValueOnce(cutOff).mockResolvedValue(buildRunResult({
                aiStatus: 'rejected', content: undefined, responseData: { usage: { input_tokens: 40, output_tokens: 7 } }
            }));
            const result = await call(service, { confirmChunkedRun: async () => true });
            expect(runInquiryRequest).toHaveBeenCalledTimes(2);
            expect(result.usage).toMatchObject({ inputTokens: 940, outputTokens: 135 });
            expect(result.usage?.calls).toHaveLength(2);
        });

        it('sends nothing more on a no, and keeps the cut-off call’s cost', async () => {
            const { service, runInquiryRequest } = setUp();
            const result = await call(service, { confirmChunkedRun: vi.fn().mockResolvedValue(false) });
            expect(runInquiryRequest).toHaveBeenCalledTimes(1);
            expect(result.aiReason).toBe('multi_pass_failed');
            expect(String(result.error)).toContain('did not send the 3 smaller calls');
            expect(result.tokenUsageKnown).toBe(true);
            expect(result.usage).toEqual(expect.objectContaining({ inputTokens: 900, outputTokens: 128 }));
        });

        it('sends nothing more when a caller gives no way to ask', async () => {
            const { service, runInquiryRequest } = setUp();
            await call(service, {});
            expect(runInquiryRequest).toHaveBeenCalledTimes(1);
        });

        it('does not call the cut-off call the whole cost when a smaller call was sent and failed', async () => {
            const { service, runInquiryRequest } = setUp();
            runInquiryRequest.mockReset();
            runInquiryRequest.mockResolvedValueOnce(cutOff).mockResolvedValue(buildRunResult({
                aiStatus: 'timeout', content: undefined, responseData: null
            }));
            const result = await call(service, { confirmChunkedRun: vi.fn().mockResolvedValue(true) });
            expect(runInquiryRequest).toHaveBeenCalledTimes(2);
            expect(result.aiReason).toBe('multi_pass_failed');
            expect(result.tokenUsageScope).toBe('partial');
            expect(result.usage).toMatchObject({
                inputTokens: undefined, outputTokens: undefined, totalTokens: undefined
            });
        });

        it('every Inquiry run in the view passes the question, Omnibus included', () => {
            const view = readFileSync(resolve(__dirname, '../InquiryView.ts'), 'utf8');
            const runs = view.match(/this\.runner\.run(Omnibus)?WithTrace\(/g) ?? [];
            const asks = view.match(/confirmChunkedRun: (?:this\.confirmChunkedRun|async details =>)/g) ?? [];
            expect(runs.length).toBe(3);
            expect(asks.length).toBe(runs.length);
        });
    });

    it('labels multi-pass usage as synthesis-only when chunk usage is unavailable', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({ responseData: {} }))
            .mockResolvedValueOnce(buildRunResult({ responseData: {} }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 30, output_tokens: 15 } }
            }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000
            }
        );

        expect(result.ok).toBe(true);
        expect(result.tokenUsageKnown).toBe(true);
        expect(result.tokenUsageScope).toBe('synthesis_only');
        expect(result.usage).toEqual({
            inputTokens: 30,
            outputTokens: 15,
            totalTokens: 45
        });
    });

    it('aggregates full Anthropic multi-pass usage using cache-aware input fields', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 50, cache_creation_input_tokens: 10000, output_tokens: 20 } }
            }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 40, cache_read_input_tokens: 9000, output_tokens: 10 } }
            }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 30, cache_read_input_tokens: 8000, output_tokens: 15 } }
            }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: ANTHROPIC_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000
            }
        );

        expect(result.ok).toBe(true);
        expect(result.tokenUsageKnown).toBe(true);
        expect(result.tokenUsageScope).toBe('full');
        expect(result.usage).toEqual({
            calls: expect.any(Array),
            inputTokens: 27120,
            outputTokens: 45,
            totalTokens: 27165,
            rawInputTokens: 120,
            cacheReadInputTokens: 17000,
            cacheCreationInputTokens: 10000
        });
        expect(result.usage).not.toEqual({
            inputTokens: 120,
            outputTokens: 45,
            totalTokens: 165
        });
    });

    it('labels Anthropic multi-pass usage as partial and hides incomplete input totals', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 50, cache_creation_input_tokens: 10000, output_tokens: 20 } }
            }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { output_tokens: 10 } }
            }))
            .mockResolvedValueOnce(buildRunResult({
                responseData: { usage: { input_tokens: 30, cache_read_input_tokens: 8000, output_tokens: 15 } }
            }));
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: ANTHROPIC_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000
            }
        );

        expect(result.ok).toBe(true);
        expect(result.tokenUsageKnown).toBe(true);
        expect(result.tokenUsageScope).toBe('partial');
        expect(result.usage).toEqual({
            inputTokens: undefined,
            outputTokens: 45,
            totalTokens: undefined,
            rawInputTokens: undefined,
            cacheReadInputTokens: undefined,
            cacheCreationInputTokens: undefined
        });
    });

    it('estimates exact pass count from the chunk plan instead of the ratio heuristic', () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2', 'chunk-3'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 160000,
            prefixChars: 2400,
            targetPasses: 2
        });
        Object.assign(service, { buildEvidenceChunkPrompts });

        const passCount = (service.estimateExecutionPassCountFromPrompt as (...args: unknown[]) => number)(
            EVIDENCE_PROMPT,
            {
                estimatedInputTokens: 194600,
                safeInputTokens: 162000
            }
        );

        expect(passCount).toBe(4);
    });

    it('sends no further pass once the Local server changes', async () => {
        const settings = { aiSettings: buildDefaultAiSettings() };
        settings.aiSettings.localLlm.baseUrl = 'http://localhost:1234/v1';
        const service = new InquiryRunnerService({ settings } as never, {} as never, {} as never) as unknown as Record<string, unknown>;
        const runInquiryRequest = vi.fn().mockImplementation(async () => {
            settings.aiSettings.localLlm.baseUrl = 'http://192.168.1.20:1234/v1';
            return buildRunResult();
        });
        Object.assign(service, {
            buildEvidenceChunkPrompts: () => ({ prompts: ['chunk-1', 'chunk-2', 'chunk-3'] }),
            getExecutionPrecheck: async () => ({ ok: true, inputTokens: 50_000, safeInputTokens: 20_000, onePassFit: 'exceeds' }),
            runInquiryRequest
        });
        vi.mocked(getAIClient).mockReturnValueOnce({ prepareRunEstimate: async () => ({
            ok: true, estimate: { tokenEstimateInput: 100, maxOutputTokens: 4000, model: { contextWindow: 32_768 } }
        }) } as never);
        await expect((service.callProvider as (...args: unknown[]) => Promise<unknown>)(
            'system', EVIDENCE_PROMPT, { ...TEST_AI, provider: 'ollama' }, { type: 'object' }, 0.2, 4000
        )).rejects.toThrow('The Local server changed');
        expect(runInquiryRequest).toHaveBeenCalledTimes(1);
    });

    it('sends nothing when the Local server changes while the book is read, or between two questions', async () => {
        for (const startedOn of [undefined, 'another server']) {
            const settings = { aiSettings: buildDefaultAiSettings() };
            settings.aiSettings.localLlm.baseUrl = 'http://localhost:1234/v1';
            const service = new InquiryRunnerService({ settings } as never, {} as never, {} as never) as unknown as Record<string, unknown>;
            const runInquiryRequest = vi.fn();
            Object.assign(service, {
                buildInitialTrace: async () => {
                    if (!startedOn) settings.aiSettings.localLlm.baseUrl = 'http://192.168.1.20:1234/v1';
                    return { trace: { systemPrompt: 'system', userPrompt: 'user', tokenEstimate: { inputTokens: 1000 }, notes: [], sanitizationNotes: [] }, evidenceBlocks: [], instructionPrompt: 'instructions', cacheableUserInput: 'book' };
                },
                getJsonSchema: () => ({ type: 'object' }),
                getOutputTokenRequestLimit: () => 4000,
                getExecutionPrecheck: async () => ({ ok: true, inputTokens: 1000, safeInputTokens: 20_000, onePassFit: 'fits' }),
                runInquiryRequest
            });
            const output = await (service.runWithTrace as (...args: unknown[]) => Promise<unknown>)(
                { ai: { ...TEST_AI, provider: 'ollama' }, questionText: 'Q1', targetSceneIds: [], corpus: { cacheReuseFingerprint: 'fp', entries: [] } },
                { localServer: startedOn }
            );
            expect(JSON.stringify(output)).toContain('The Local server changed');
            expect(runInquiryRequest).not.toHaveBeenCalled();
        }
    });

    it('stops multi-pass orchestration after the current chunk when abort is requested', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2', 'chunk-3'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 160000,
            prefixChars: 2400,
            targetPasses: 2
        });
        let abortRequested = false;
        const runInquiryRequest = vi.fn().mockImplementation(async () => {
            abortRequested = true;
            return buildRunResult();
        });
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        await expect((service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                executionOptions: {
                    shouldAbort: () => abortRequested
                }
            }
        )).rejects.toThrow('Inquiry run aborted.');

        expect(runInquiryRequest).toHaveBeenCalledTimes(1);
    });

    it('quarantines findings whose scene ids are outside the active corpus instead of throwing', () => {
        const service = new InquiryRunnerService(
            { settings: {} } as never,
            { getAbstractFileByPath: () => null } as never,
            {} as never
        ) as unknown as Record<string, unknown>;

        const result = (service.buildResult as (...args: unknown[]) => Record<string, unknown>)(
            {
                scope: 'book',
                scopeLabel: 'Book B1',
                mode: 'depth',
                questionId: 'payoff',
                questionZone: 'payoff',
                corpus: {
                    fingerprint: 'fp-1',
                    entries: [{
                        path: 'Book 1/29 Diga Detects Pregnancy.md',
                        class: 'scene',
                        sceneId: 'scn_b5e1b85f',
                        mtime: 1
                    }]
                }
            },
            {
                summaryFlow: 'Flow',
                summaryDepth: 'Depth',
                verdict: { flow: 0.5, depth: 0.5 },
                findings: [{
                    ref_id: 'scn_00000011',
                    kind: 'continuity',
                    headline: 'Bad ref',
                }]
            },
            {
                aiProvider: 'anthropic',
                aiModelRequested: TEST_AI.modelId,
                aiModelResolved: TEST_AI.modelId,
                aiStatus: 'success',
                aiReason: undefined
            }
        );

        expect(Array.isArray(result.findings)).toBe(true);
        expect((result.findings as unknown[]).length).toBe(0);
        const unverified = result.unverifiedFindings as Array<{ rawRefId?: string; headline: string }> | undefined;
        expect(unverified && unverified.length).toBe(1);
        expect(unverified?.[0].rawRefId).toBe('scn_00000011');
        expect(unverified?.[0].headline).toBe('Bad ref');
        const warnings = result.citationIntegrityWarnings as Array<{ stage: string; message: string }> | undefined;
        expect(warnings && warnings.length).toBeGreaterThan(0);
        expect(warnings?.[0].stage).toBe('unresolved_ref');
        expect(warnings?.[0].message).toContain('scn_00000011');
    });

    it('combines pass results in groups when together they exceed the input budget', async () => {
        // A 32k-context Local model with a large Answer limit: four pass
        // results of ~1,500 tokens each cannot go into one summary request.
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2', 'chunk-3', 'chunk-4'],
            maxChunkTokens: 3000,
            maxChunkChars: 12000,
            evidenceChars: 48000,
            prefixChars: 200,
            targetPasses: 4
        });
        const passResult = (n: number): string => JSON.stringify({ summaryFlow: `Pass ${n} flow`, findings: [{ headline: 'h'.repeat(7000) }] });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({ content: passResult(1) }))
            .mockResolvedValueOnce(buildRunResult({ content: passResult(2) }))
            .mockResolvedValueOnce(buildRunResult({ content: passResult(3) }))
            .mockResolvedValueOnce(buildRunResult({ content: passResult(4) }))
            .mockResolvedValueOnce(buildRunResult({ content: '{"summaryFlow":"Passes 1 and 2"}' }))
            .mockResolvedValueOnce(buildRunResult({ content: '{"summaryFlow":"Passes 3 and 4"}' }))
            .mockResolvedValueOnce({ ...buildChunkedSuccessRun(), content: '{"summaryFlow":"Whole book"}' });
        const onProgress = vi.fn();
        // The run measures one pass without its book text, as the request guard counts it.
        const prefix = EVIDENCE_PROMPT.slice(0, EVIDENCE_PROMPT.indexOf(INQUIRY_EVIDENCE_HEADING) + INQUIRY_EVIDENCE_HEADING.length + 1);
        const prepareInquiryRunEstimate = vi.fn().mockResolvedValue({
            tokenEstimateInput: estimateHeuristicInputTokens({ systemPrompt: 'system', userPrompt: prefix, jsonSchema: { type: 'object' } })
        });
        Object.assign(service, { buildEvidenceChunkPrompts, runInquiryRequest, prepareInquiryRunEstimate });
        const SAFE_INPUT_TOKENS = 5000;

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                executionPrecheck: { inputTokens: 20000, safeInputTokens: SAFE_INPUT_TOKENS, onePassFit: 'overflows' },
                executionOptions: { onProgress }
            }
        );

        expect(result.ok).toBe(true);
        expect(runInquiryRequest).toHaveBeenCalledTimes(7);
        for (const call of runInquiryRequest.mock.calls.slice(4)) {
            const request = call[1] as { systemPrompt: string; userPrompt: string; jsonSchema: Record<string, unknown> };
            expect(estimateHeuristicInputTokens(request)).toBeLessThanOrEqual(SAFE_INPUT_TOKENS);
        }
        const finalPrompt = String(runInquiryRequest.mock.calls[6]?.[1]?.userPrompt);
        expect(finalPrompt).toContain('Passes 1 and 2');
        expect(finalPrompt).toContain('Passes 3 and 4');
        expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'synthesis', currentPass: 7, totalPasses: 7 }));
        expect((result.run as { advancedContext?: { executionPassCount?: number } }).advancedContext?.executionPassCount).toBe(7);
    });

    it.each([
        ['openai', 30000, 'One pass result is too long'],
        ['ollama', 30000, 'One pass result is too long'],
        ['ollama', 12000, 'Pass results cannot be combined']
    ] as const)('records blocked summaries only for local runs (%s, %i)', async (provider, size, reason) => {
        const { previewTokenReport, beginTokenReport } = await import('../../ai/localLlm/tokenReport');
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2', 'chunk-3', 'chunk-4'],
            maxChunkTokens: 3000,
            maxChunkChars: 12000,
            evidenceChars: 48000,
            prefixChars: 200,
            targetPasses: 4
        });
        const passResult = (n: number, size: number): string => JSON.stringify({ summaryFlow: `Pass ${n} flow`, findings: [{ headline: 'h'.repeat(size) }] });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult({ content: passResult(1, size) }))
            .mockResolvedValueOnce(buildRunResult({ content: passResult(2, 12000) }))
            .mockResolvedValueOnce(buildRunResult({ content: passResult(3, 12000) }))
            .mockResolvedValueOnce(buildRunResult({ content: passResult(4, 12000) }));
        const prefix = EVIDENCE_PROMPT.slice(0, EVIDENCE_PROMPT.indexOf(INQUIRY_EVIDENCE_HEADING) + INQUIRY_EVIDENCE_HEADING.length + 1);
        const prepareInquiryRunEstimate = vi.fn().mockResolvedValue({
            model: { contextWindow: 9000 }, maxOutputTokens: 4000,
            tokenEstimateInput: estimateHeuristicInputTokens({ systemPrompt: 'system', userPrompt: prefix, jsonSchema: { type: 'object' } })
        });
        Object.assign(service, { buildEvidenceChunkPrompts, runInquiryRequest, prepareInquiryRunEstimate });

        if (provider === 'ollama') beginTokenReport(service.plugin as object, 9000, 5100, 5000, 4000);
        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: { ...TEST_AI, provider },
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                executionPrecheck: { inputTokens: 20000, safeInputTokens: 5000, onePassFit: 'overflows' }
            }
        );

        expect(result.ok).toBe(false);
        expect(result.failureStage).toBe('synthesis');
        expect(String(result.failureReason)).toContain(reason);
        const report = previewTokenReport(service.plugin as object);
        if (provider === 'ollama') {
            const data = JSON.parse(report ?? '{}');
            expect(data).toMatchObject({ contextWindow: 9000, inputCeiling: 5000, plannedOutput: 4000, blockedBeforeSend: true, attempts: [] });
            expect(data.estimatedInput).toBeGreaterThan(5100);
            expect(data.estimatedInput).toBeLessThan(10000);
        } else {
            expect(report).toBeUndefined();
            expect(String(result.failureReason)).toContain('Pick a model with a larger context window');
            expect(String(result.failureReason)).not.toContain('Local LLM');
        }
        expect(runInquiryRequest).toHaveBeenCalledTimes(4);
        // The author's screen gets the reason, not a generic parsing message.
        expect(String(result.authorMessage)).toContain(reason);
    });

    it('shows the author why a multi-pass run stopped', () => {
        const service = createService();
        const build = (service as unknown as { buildMultiPassFailedResult: (...args: unknown[]) => { error?: string } }).buildMultiPassFailedResult.bind(service); // SAFE: reaches a private builder to check the text an author sees
        const local = 'The Local model\'s answer was not the JSON this feature needs.';

        const withReason = build(TEST_AI, '[Inquiry] Chunk 2/4 failed: status=rejected', 'chunk_execution', false, undefined, undefined, local);
        const without = build(TEST_AI, '[Inquiry] Chunk 2/4 failed: status=rejected', 'chunk_execution', false);

        expect(withReason.error).toContain(local);
        expect(withReason.error).not.toContain('did not receive valid structured output');
        expect(without.error).toContain('did not receive valid structured output');
    });

    it.each(['ollama', 'openai'])('records only local preflight stops with no space for book text (%s)', async provider => {
        const { previewTokenReport } = await import('../../ai/localLlm/tokenReport');
        // A small context: the question and instructions alone nearly fill the input budget.
        const service = createService();
        const runInquiryRequest = vi.fn();
        const prepareInquiryRunEstimate = vi.fn().mockResolvedValue({ tokenEstimateInput: 3000, model: { contextWindow: 9000 }, maxOutputTokens: 4000 });
        Object.assign(service, { runInquiryRequest, prepareInquiryRunEstimate });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: `${EVIDENCE_PROMPT}\n\n${'## Scene B\nMore text. '.repeat(2000)}`,
                ai: { ...TEST_AI, provider },
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                executionPrecheck: { inputTokens: 20000, safeInputTokens: 5000, onePassFit: 'overflows' }
            }
        );

        expect(result.ok).toBe(false);
        expect(result.failureStage).toBe('preflight');
        expect(String(result.failureReason)).toContain('leaves no room for book text');
        const report = previewTokenReport(service.plugin as object);
        if (provider === 'ollama') {
            expect(JSON.parse(report ?? '{}')).toMatchObject({ estimatedInput: 20000, inputCeiling: 5000, blockedBeforeSend: true, attempts: [] });
        } else expect(report).toBeUndefined();
        expect(runInquiryRequest).not.toHaveBeenCalled();
    });

    it('emits exact chunk and synthesis progress for multi-pass execution', async () => {
        const service = createService();
        const buildEvidenceChunkPrompts = vi.fn().mockReturnValue({
            prompts: ['chunk-1', 'chunk-2'],
            maxChunkTokens: 12000,
            maxChunkChars: 48000,
            evidenceChars: 96000,
            prefixChars: 2000,
            targetPasses: 2
        });
        const runInquiryRequest = vi.fn()
            .mockResolvedValueOnce(buildRunResult())
            .mockResolvedValueOnce(buildRunResult())
            .mockResolvedValueOnce(buildRunResult());
        const onProgress = vi.fn();
        Object.assign(service, {
            buildEvidenceChunkPrompts,
            runInquiryRequest
        });

        const result = await (service.runChunkedInquiry as (...args: unknown[]) => Promise<Record<string, unknown>>) (
            {} as never,
            {
                systemPrompt: 'system',
                userPrompt: EVIDENCE_PROMPT,
                ai: TEST_AI,
                jsonSchema: { type: 'object' },
                temperature: 0.2,
                maxTokens: 4000,
                executionOptions: { onProgress }
            }
        );

        expect(result.ok).toBe(true);
        expect(onProgress).toHaveBeenNthCalledWith(1, {
            phase: 'chunk',
            currentPass: 1,
            totalPasses: 3,
            chunkIndex: 1,
            chunkTotal: 2,
            detail: 'Waiting for pass 1 of 3.'
        });
        expect(onProgress).toHaveBeenNthCalledWith(2, {
            phase: 'chunk',
            currentPass: 2,
            totalPasses: 3,
            chunkIndex: 2,
            chunkTotal: 2,
            detail: 'Waiting for pass 2 of 3.'
        });
        expect(onProgress).toHaveBeenNthCalledWith(3, {
            phase: 'synthesis',
            currentPass: 3,
            totalPasses: 3,
            chunkTotal: 2,
            detail: 'Waiting for pass 3 of 3.'
        });
    });
});
