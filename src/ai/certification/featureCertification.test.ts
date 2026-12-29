/**
 * Live feature certification — runs the AI features (Pulse triplet analysis,
 * Summary and Synopsis, Gossamer, Inquiry, Date audit, Runtime and optional
 * manuscript import) end-to-end against ONE real
 * provider model, on a manuscript read from an Obsidian vault on disk.
 *
 * The request builders, response parsers and validators are the production
 * ones; only the Obsidian app (vault / metadataCache / modals / Notices) is
 * replaced by the in-memory test app. A model is certified for Radial Timeline
 * when every feature returns output that passes the production validators.
 *
 * The default corpus is the model onboarding test vault checked into this
 * repo (tests/fixtures/model-onboarding): a short original novella, about
 * 8,300 words in 12 scenes, with 15 Save The Cat beat notes. It is small to
 * keep a run cheap, and unpublished so a model cannot answer Inquiry from
 * memory when the plugin sent it a broken corpus. Its answer key lists faults
 * planted in the prose; the report says which ones the Inquiry run found.
 * Detection is reported, never gated. The small corpus never reaches a
 * long-context price tier, so before a release also run the full Pride &
 * Prejudice book (RT_CERT_VAULT + RT_CERT_BOOK below).
 *
 * Run (skipped unless live transport and the provider's key are present):
 *   RT_CERT_PROVIDER=anthropic RT_CERT_MODEL=claude-opus-5-6 npm run certify:features
 *
 * Env:
 *   RT_CERT_PROVIDER   anthropic | openai | google          (required)
 *   RT_CERT_MODEL      catalog model id, e.g. gpt-6.2-sol     (required)
 *   RT_CERT_VAULT      vault folder (default: tests/fixtures/model-onboarding/vault)
 *   RT_CERT_BOOK       book folder inside the vault (default: The Tidewater Ledger)
 *                      Long run: RT_CERT_VAULT='../Test Vaults/Obsidian Vault AI Certification'
 *                      RT_CERT_BOOK='Pride & Prejudice'
 *   RT_CERT_FEATURES   comma list of pulse,summary,gossamer,inquiry,date-audit,runtime (default: all six)
 *                      onboarding is opt-in and requires Pride & Prejudice
 *   RT_CERT_PULSE_TRIPLETS  how many Pulse triplets to run (default: 3)
 *   RT_CERT_SUMMARY_SCENES  how many scenes get a Summary + Synopsis (default: 2)
 *   RT_CERT_INQUIRY_QUESTION  canonical question id (default: payoff-abandoned-threads)
 *   RT_INQUIRY_CHECK  threads or continuity, Inquiry only on the fixture, no certification update
 *   RT_CERT_ANSWER_KEY planted-fault answer key (default: the fixture's, used
 *                      only when its book matches RT_CERT_BOOK)
 *   Keys: RT_<PROVIDER>_API_KEY or ANTHROPIC_API_KEY / OPENAI_API_KEY /
 *         GEMINI_API_KEY (GOOGLE_API_KEY)
 *
 * When adding a feature to a model, use the same book as its existing
 * report. A different book starts a new report.
 *
 * Reports: docs/audits/feature-certification/<model>.json and .md
 */
import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type CertProvider = 'anthropic' | 'openai' | 'google';

const PROVIDER = (process.env.RT_CERT_PROVIDER ?? '').trim() as CertProvider | '';
const MODEL_ID = (process.env.RT_CERT_MODEL ?? '').trim();
const FIXTURE_DIR = resolve(process.cwd(), 'tests', 'fixtures', 'model-onboarding');
const VAULT_PATH = (process.env.RT_CERT_VAULT ?? '').trim() || join(FIXTURE_DIR, 'vault');
const BOOK_FOLDER = (process.env.RT_CERT_BOOK ?? '').trim() || 'The Tidewater Ledger';
const FEATURE_ORDER = ['pulse', 'summary', 'gossamer', 'inquiry', 'date-audit', 'runtime', 'onboarding'] as const;
const FEATURES = new Set(((process.env.RT_CERT_FEATURES ?? '').trim() || FEATURE_ORDER.filter(name => name !== 'onboarding').join(','))
    .split(',').map(entry => entry.trim().toLowerCase()).filter(Boolean));
const PULSE_TRIPLETS = Math.max(1, Number.parseInt(process.env.RT_CERT_PULSE_TRIPLETS ?? '3', 10) || 3);
const SUMMARY_SCENES = Math.max(1, Number.parseInt(process.env.RT_CERT_SUMMARY_SCENES ?? '2', 10) || 2);
const INQUIRY_CHECK = process.env.RT_INQUIRY_CHECK?.trim();
const INQUIRY_QUESTION_ID = INQUIRY_CHECK === 'continuity' ? continuityQuestion.id
    : INQUIRY_CHECK ? THREADS_ID : (process.env.RT_CERT_INQUIRY_QUESTION ?? '').trim() || THREADS_ID;
const ANSWER_KEY_PATH = (process.env.RT_CERT_ANSWER_KEY ?? '').trim() || join(FIXTURE_DIR, 'answer-key.json');
const LIVE_TRANSPORT = process.env.RT_USE_LIVE_OBSIDIAN_REQUEST === '1';

function readKey(provider: CertProvider | ''): string {
    const env = process.env;
    if (provider === 'anthropic') return (env.RT_ANTHROPIC_API_KEY ?? env.ANTHROPIC_API_KEY ?? '').trim();
    if (provider === 'openai') return (env.RT_OPENAI_API_KEY ?? env.OPENAI_API_KEY ?? '').trim();
    if (provider === 'google') return (env.RT_GEMINI_API_KEY ?? env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY ?? '').trim();
    return '';
}
const API_KEY = readKey(PROVIDER);

vi.mock('../credentials/credentials', () => ({
    getCredential: vi.fn(async (_plugin: unknown, provider: string) => provider === PROVIDER ? API_KEY : '')
}));

import { TFile } from 'obsidian';
import { createInMemoryApp } from '../../../tests/helpers/inMemoryObsidian';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { resetPricingToBuiltin } from '../cost/providerPricing';
import { estimateUsageCost } from '../cost/estimateCorpusCost';
import { extractTokenUsage, type TokenUsage } from '../usage/providerUsage';
import { getAIClient } from '../runtime/aiClient';
import { bindAiNetworkGate } from '../runtime/aiNetworkGate';
import { BUILTIN_MODELS } from '../registry/builtinModels';
import type { AIRunRequest, AIRunResult } from '../types';
import { OnboardingService, type SceneProposal } from '../../onboarding/OnboardingService';
import type { ManuscriptModel, ManuscriptScene } from '../../onboarding/adapters/manuscriptModel';
import { stripFrontmatter } from '../../onboarding/adapters/mdAdapter';
import { parseSplitProposal, type SurveyResult } from '../../onboarding/extraction';
import { planSceneSplit } from '../../onboarding/sceneSplitting';
import { estimateSceneWithAi } from '../../RuntimeCommands';
import { estimateRuntime, extractRuntimeBody, getRuntimeSettings } from '../../utils/runtimeEstimator';
import { buildTimelineAuditSceneInputs, parseAuditAiResponse, runTimelineAuditFromInputs } from '../../timelineAudit/AuditPipeline';
import type { TimelineAuditSceneInput } from '../../timelineAudit/types';
import { parseWhenField } from '../../utils/date';
import { getAllSceneData } from '../../sceneAnalysis/data';
import { buildTripletsByIndex } from '../../sceneAnalysis/TripletBuilder';
import { getActiveContextPrompt } from '../../sceneAnalysis/Processor';
import { parsePulseAnalysisResponse } from '../../sceneAnalysis/responseParsing';
import { formatPulseLines } from '../../sceneAnalysis/pulseLines';
import { buildPulseRunRequest } from '../../sceneAnalysis/aiProvider';
import { buildSceneAnalysisPrompt } from '../prompts/sceneAnalysis';
import { readSceneId } from '../../utils/sceneIds';
import { asBeatFrontmatter, readBeatPurpose } from '../../utils/frontmatter';
import { buildGossamerEvidenceDocument } from '../../gossamer/evidence/buildGossamerEvidence';
import { buildUnifiedBeatAnalysisCacheParts, getUnifiedBeatAnalysisJsonSchema, type UnifiedBeatInfo } from '../prompts/unifiedBeatAnalysis';
import { unwrapStructuredEnvelope } from '../structuredResponseUnwrap';
import { countWords } from '../../utils/text';
import { validateGossamerResponse } from '../gossamer/responseValidation';
import { inquiryFailure } from './inquiryFailure';
import { InquiryRunnerService } from '../../inquiry/runner/InquiryRunnerService';
import { continuityQuestion, inquiryQuestion, matchInquiryFaults, THREADS_ID } from './inquiryChecks';
import type { CorpusManifestEntry, InquiryRunnerInput } from '../../inquiry/runner/types';
import { INQUIRY_SCHEMA_VERSION } from '../../inquiry/constants';
import { hashString } from '../../inquiry/services/InquiryCorpusService';
import { OutputProfileStore } from '../cost/outputProfile';
import {
    buildSummaryRunRequest,
    parseSummaryReply,
    requestSynopsis,
    resolveSummaryTargetWords
} from '../../sceneAnalysis/summaryRefresh';
import { getSynopsisGenerationWordLimit } from '../../utils/synopsisLimits';
import type { InquiryFinding } from '../../inquiry/state';

type FeatureCase = {
    id: string;
    feature: typeof FEATURE_ORDER[number];
    passed: boolean;
    durationMs: number;
    summary: string;
    refusal?: string;
    error?: string;
    usage?: TokenUsage | null;
    costUSD?: number;
    sample?: unknown;
    /** Inquiry only: which answer-key faults its findings mention. */
    plantedFaults?: { id: string; found: boolean }[];
};

type AnswerKey = {
    book: string;
    faults: { id: string; kind: string; description: string; keywords: string[]; requireAll?: boolean }[];
};

/** The answer key for the corpus under test, or null when the book has none. */
function loadAnswerKey(): AnswerKey | null {
    if (!existsSync(ANSWER_KEY_PATH)) return null;
    const key = JSON.parse(readFileSync(ANSWER_KEY_PATH, 'utf8')) as AnswerKey;
    return key.book === BOOK_FOLDER ? key : null;
}

/** Never credit a different question for an incidental mention. */
function scorePlantedFaults(findings: InquiryFinding[]): FeatureCase['plantedFaults'] {
    const key = loadAnswerKey();
    if (!key) return undefined;
    const texts = findings.map(finding => [finding.headline, ...(finding.bullets ?? []), finding.recommendedAction ?? '']
        .join(' '));
    return matchInquiryFaults(INQUIRY_QUESTION_ID, key.faults, texts);
}

const REPORT_DIR = resolve(process.cwd(), 'docs', 'audits', 'feature-certification');

function placementOf(name: string): number {
    const match = name.match(/^(\d+(?:\.\d+)?)/);
    return match ? Number.parseFloat(match[1]) : Number.POSITIVE_INFINITY;
}

function loadBookFiles(): Record<string, string> {
    const bookDir = join(VAULT_PATH, BOOK_FOLDER);
    if (!existsSync(bookDir)) {
        throw new Error(`Certification book folder not found: ${bookDir}`);
    }
    const files: Record<string, string> = {};
    for (const name of readdirSync(bookDir)) {
        if (!name.endsWith('.md')) continue;
        files[`${BOOK_FOLDER}/${name}`] = readFileSync(join(bookDir, name), 'utf8');
    }
    return files;
}

function createPlugin(app: ReturnType<typeof createInMemoryApp>) {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = PROVIDER as CertProvider;
    aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: modelAlias() };
    aiSettings.privacy.allowProviderSnapshot = false;
    aiSettings.privacy.allowTelemetry = false;
    // Inquiry sizes its output request from the learned output profile. Start
    // it empty and keep it in memory so certification never reads or writes
    // an author's profile file.
    const outputProfileStore = new OutputProfileStore({
        manifest: { id: 'radial-timeline' },
        app: {
            vault: {
                configDir: '.obsidian',
                adapter: {
                    exists: async () => false,
                    read: async () => '',
                    write: async () => undefined
                }
            }
        }
    } as never);
    return {
        app,
        getOutputProfileStore: () => outputProfileStore,
        settings: {
            ...structuredClone(DEFAULT_SETTINGS),
            // AIClient.run refuses every request while the AI master switch is
            // off (170313b5); a certification run is the explicit opt-in.
            enableAiSceneAnalysis: true,
            sourcePath: BOOK_FOLDER,
            aiSettings,
            aiPricingCacheJson: null,
            aiProviderSnapshotCacheJson: null
        },
        saveSettings: vi.fn(async () => undefined),
        getActiveBookTitle: () => BOOK_FOLDER
    } as never;
}

function modelAlias(): string {
    const model = BUILTIN_MODELS.find(entry => entry.provider === PROVIDER && entry.id === MODEL_ID);
    if (!model) throw new Error(`${PROVIDER}/${MODEL_ID} is not in BUILTIN_MODELS.`);
    return model.alias;
}

function primeClient(client: ReturnType<typeof getAIClient>): void {
    const internal = client as unknown as Record<string, unknown>;
    internal.registryReady = true;
    internal.pricingReady = true;
    internal.providerSnapshotReady = true;
    internal.providerSnapshot = { source: 'none', snapshot: null };
}

function pinned(): Pick<AIRunRequest, 'providerOverride' | 'policyOverride'> {
    return {
        providerOverride: PROVIDER as CertProvider,
        policyOverride: { type: 'pinned', pinnedAlias: modelAlias() }
    };
}

function refusalOf(run: AIRunResult): string | undefined {
    const data = run.responseData as { stop_reason?: string; stop_details?: { category?: string } } | undefined;
    if (data?.stop_reason === 'refusal') return data.stop_details?.category ?? 'unspecified';
    return undefined;
}

/**
 * Gemini reports cachedContentTokenCount on the call that CREATES the cache
 * too, so the run's cache status must be passed through or a first run is
 * priced at the read discount.
 */
function costOf(usage: TokenUsage | null | undefined, cacheStatus?: 'hit' | 'created'): number | undefined {
    if (!usage) return undefined;
    return estimateUsageCost(PROVIDER as CertProvider, MODEL_ID, usage, cacheStatus)?.totalCostUSD;
}

async function timed(
    id: string,
    feature: FeatureCase['feature'],
    body: () => Promise<Omit<FeatureCase, 'id' | 'feature' | 'durationMs'>>
): Promise<FeatureCase> {
    const startedAt = Date.now();
    try {
        const outcome = await body();
        return { id, feature, durationMs: Date.now() - startedAt, ...outcome };
    } catch (error) {
        return {
            id,
            feature,
            passed: false,
            durationMs: Date.now() - startedAt,
            summary: 'Harness error',
            error: error instanceof Error ? error.message : String(error)
        };
    }
}

// Only the live harness can try a candidate without the reasoning tag.
// Keep the exact model pin, strict JSON and size checks. No transport or
// JSON repair retries. Synopsis still has its production word-limit retry.
function candidateRequest(request: AIRunRequest): AIRunRequest {
    return {
        ...request, ...pinned(), singleAttempt: true, bypassInMemoryCache: true,
        requiredCapabilities: request.requiredCapabilities.filter(cap => cap !== 'reasoningStrong')
    };
}

function answeredByCandidate(run: AIRunResult): boolean {
    return run.provider === PROVIDER && run.modelResolved === MODEL_ID && run.aiStatus === 'success';
}

// Run the scan itself, including its prompt, JSON schema, parser and suggestion handling.
async function certifyDateAudit(plugin: never): Promise<FeatureCase[]> {
    const scenes = await buildTimelineAuditSceneInputs(plugin);
    if (scenes.length < 3) throw new Error('Date audit needs at least three scenes.');
    const client = getAIClient(plugin);
    primeClient(client);
    const send = client.run.bind(client);
    const scan = vi.spyOn(client, 'run').mockImplementation(request => send(candidateRequest(request)));
    const cases: FeatureCase[] = [];
    const check = async (id: string, inputs: TimelineAuditSceneInput[], target: TimelineAuditSceneInput,
        expected?: { when: string; role?: 'flashback' }) => {
        scan.mockClear();
        cases.push(await timed('date-audit:' + id, 'date-audit', async () => {
            const result = await runTimelineAuditFromInputs(inputs, {
                runAiInference: true, aiScope: { mode: 'flagged', paths: [target.path] }
            }, plugin);
            if (scan.mock.calls.length !== 1) throw new Error('Expected one Date audit request.');
            const run: AIRunResult = await scan.mock.results[0].value;
            const usage = extractTokenUsage(run.provider, run.responseData);
            const costUSD = costOf(usage, run.validation?.providerCacheStatus);
            const finding = result.findings.find(entry => entry.path === target.path);
            const answer = run.content && parseAuditAiResponse(run.content);
            if (!answeredByCandidate(run)
                || !finding?.aiChecked || !answer || !answer.rationale.trim() || !usage) {
                return { passed: false, summary: 'No validated answer from ' + MODEL_ID, error: run.error,
                    refusal: refusalOf(run), usage, costUSD };
            }
            const when = answer.suggestedWhen;
            const acceptedDate = !when || !!parseWhenField(when);
            const passed = acceptedDate && (!expected || (when === expected.when
                && (!expected.role || finding.aiTimelineRole === expected.role)
                && (!expected.when || finding.aiSuggested)));
            return { passed, usage, costUSD,
                summary: passed ? (expected ? 'Matched the expected date and precision.' : 'The scan read the scene and validated the answer.')
                    : 'Unexpected date, precision or timeline role.',
                sample: { model: run.modelResolved, role: finding.aiTimelineRole, suggestedWhen: when, expected } };
        }));
        return cases[cases.length - 1].passed;
    };

    // These controls exist in memory only. Keep the book sample separate so
    // none of these dates can influence a real scene or another control.
    const control = (index: number, rawWhen: string | null, body: string): TimelineAuditSceneInput => {
        const parsedWhen = rawWhen ? parseWhenField(rawWhen) : null;
        return { ...scenes[index], manuscriptOrderIndex: index, title: 'Scene ' + (index + 1),
            summary: '', synopsis: '', body, rawWhen, parsedWhen, homeWhen: parsedWhen, clock: null,
            whenParseIssue: rawWhen ? null : 'missing_when' };
    };
    try {
        const wrongDay = control(0, '1987-05-08', 'Today is May 7, 1987. I write the date on the first page of my new ledger.');
        const undated = control(0, null, 'I fold the paper, put it in my pocket and leave.');
        const present = control(0, '1987-05-07', 'On May 7, 1987 I opened the old ledger and remembered the day we left.');
        const past = control(1, '1987-05-08', 'Ten years earlier. It was May 7, 1977. At exactly 9:15 a.m. we stepped aboard the ferry.');
        if (!await check('day-only correction', [wrongDay], wrongDay, { when: '1987-05-07' })) return cases;
        if (!await check('no date evidence', [undated], undated, { when: '' })) return cases;
        if (!await check('flashback', [present, past], past, { when: '1977-05-07 09:15', role: 'flashback' })) return cases;
        for (const fraction of [0.25, 0.5, 0.75]) {
            const scene = scenes[Math.floor(scenes.length * fraction)];
            if (!await check(scene.title, scenes, scene)) break;
        }
        return cases;
    } finally {
        scan.mockRestore();
    }
}

// Test the same prompt, baseline calculation and answer parser as Runtime
// estimator, without calling the command that writes Runtime into scene notes.
async function certifyRuntime(plugin: never, app: ReturnType<typeof createInMemoryApp>): Promise<FeatureCase[]> {
    const scenes = (await getAllSceneData(plugin, app.vault as never))
        .sort((a, b) => placementOf(a.file.name) - placementOf(b.file.name));
    if (scenes.length < 2) throw new Error('Runtime needs at least two scenes.');
    const rates = getRuntimeSettings(DEFAULT_SETTINGS);
    const client = getAIClient(plugin);
    primeClient(client);
    const send = client.run.bind(client);
    const capture = vi.spyOn(client, 'run').mockImplementation(request => send(candidateRequest(request)));
    const cases: FeatureCase[] = [];
    try {
        for (const contentType of ['novel', 'audiobook', 'screenplay'] as const) {
            const index = Math.floor(scenes.length * (contentType === 'novel' ? 1 : 2) / 3);
            const file = scenes[index].file;
            const settings = { ...rates, contentType };
            const title = contentType === 'screenplay' ? 'The crossing' : file.basename;
            const text = contentType === 'screenplay'
                ? 'EXT. FERRY LANDING - NIGHT\n"Wait here."\nA continuous shot of the empty dock. (30 seconds)\nA bell rings. "Now."'
                : await app.vault.read(file);
            const body = extractRuntimeBody(text);
            const local = estimateRuntime(body, settings);
            capture.mockClear();
            const outcome = await timed(`runtime:${contentType} ${title}`, 'runtime', async () => {
                const result = await estimateSceneWithAi(plugin, { file, path: file.path, title, body }, local, settings, () => false);
                if (capture.mock.calls.length !== 1) throw new Error('Expected one Runtime request.');
                const run: AIRunResult = await capture.mock.results[0].value;
                const usage = extractTokenUsage(run.provider, run.responseData);
                const costUSD = costOf(usage, run.validation?.providerCacheStatus);
                const seconds = result.runtimeSeconds;
                const passed = answeredByCandidate(run) && !!usage && result.success
                    && typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds > 0
                    && (contentType !== 'screenplay' || seconds >= 30);
                return { passed, usage, costUSD, refusal: refusalOf(run), error: result.error,
                    summary: passed ? `Estimated ${seconds}s against the local estimate of ${local.totalSeconds}s.`
                        : 'Expected a positive estimate from the selected model including the timed action.',
                    sample: { model: run.modelResolved, contentType, localSeconds: local.totalSeconds, seconds } };
            });
            cases.push(outcome);
            if (!outcome.passed) break;
        }
        return cases;
    } finally {
        capture.mockRestore();
    }
}

/**
 * Opt-in literary checks against the same Pride & Prejudice edition as the other
 * feature runs. Never send the vault's answers (titles, synopsis or metadata).
 * Each case calls the real service once. A fallback split, empty profile or a
 * response from another model cannot certify the import.
 */
async function certifyImport(plugin: never, app: ReturnType<typeof createInMemoryApp>): Promise<FeatureCase[]> {
    if (BOOK_FOLDER !== 'Pride & Prejudice') throw new Error('Import certification requires the Pride & Prejudice certification vault.');
    const files = (await getAllSceneData(plugin, app.vault as never))
        .map(scene => scene.file).sort((a, b) => placementOf(a.name) - placementOf(b.name));
    if (files.length !== 61 || files.some((file, i) => placementOf(file.name) !== i + 1)) {
        throw new Error('Expected all 61 chapters in reading order.');
    }
    const chapters: ManuscriptScene[] = await Promise.all(files.map(async file => ({
        sourceRef: file.path, title: null, knownMetadata: {}, knownSynopsis: null,
        rawText: stripFrontmatter(await app.vault.read(file)).trim().replace(/^chapter\s+[ivxlcdm]+\.?\s+/i, '')
    })));
    const model = (scenes: ManuscriptScene[]): ManuscriptModel => ({
        sourceKind: 'md', customFields: [], chapters: scenes.map(scene => ({ title: null, scenes: [scene] }))
    });
    const service = new OnboardingService(plugin);
    service.setEngine('cloud');
    const client = getAIClient(plugin);
    primeClient(client);
    const send = client.run.bind(client);
    const capture = vi.spyOn(client, 'run').mockImplementation(request => send(candidateRequest(request)));
    const cases: FeatureCase[] = [];
    type Check = { passed: boolean; summary: string; sample: Record<string, unknown> };
    async function check(task: string, label: string, inspect: () => Promise<Check>) {
        capture.mockClear();
        let validCall = false;
        const outcome = await timed(task + ':' + label, 'onboarding', async () => {
            const result = await inspect();
            if (capture.mock.calls.length !== 1 || capture.mock.calls[0][0].task !== task) {
                throw new Error('Expected one ' + task + ' request.');
            }
            const run: AIRunResult = await capture.mock.results[0].value;
            const usage = extractTokenUsage(run.provider, run.responseData);
            // SAFE: read only the optional thinking mode from the captured Anthropic request.
            const payload = run.requestPayload as { requestBody?: { thinking?: { type?: string } } } | undefined;
            const thinking = payload?.requestBody?.thinking?.type;
            const correctEffort = MODEL_ID !== 'claude-haiku-5-5' || thinking === 'disabled';
            validCall = answeredByCandidate(run) && !!usage && correctEffort;
            const passed = result.passed && validCall;
            if (task === 'OnboardingSplit') {
                const raw = parseSplitProposal(run.content);
                if (raw.ok) {
                    result.sample.proposedStarts = raw.value.starts;
                    result.sample.timeJumps = raw.value.timeJumps;
                }
            }
            return { passed, usage, costUSD: costOf(usage, run.validation?.providerCacheStatus),
                refusal: refusalOf(run), error: run.error, summary: result.summary,
                sample: { model: run.modelResolved, thinking, ...result.sample } };
        });
        cases.push(outcome);
        // Keep testing independent cases after a quality miss, but stop on
        // dispatch failure or a different model/effort from the candidate.
        return validCall;
    }

    try {
        // Remove the chapter markers at two known transitions. Other natural
        // scene changes within these chapters are allowed.
        for (const n of [1, 34]) {
            const left = chapters[n - 1];
            const right = chapters[n];
            const plan = planSceneSplit({ ...left, rawText: left.rawText + '\n\n' + right.rawText });
            const boundary = planSceneSplit(left).paragraphs.length;
            if (!await check('OnboardingSplit', 'chapters ' + n + ' and ' + (n + 1), async () => {
                const outcome = (await service.proposeSplits([plan])).get(plan.sourceRef);
                const passed = outcome === 'split' && plan.breaks.includes(boundary)
                    && plan.labels.length === plan.breaks.length + 1 && plan.labels.every(label => label.length > 0);
                return { passed, summary: (passed ? 'Recovered' : 'Missed') + ' the unmarked transition at paragraph ' + (boundary + 1) + '.',
                    sample: { outcome, expectedStart: boundary + 1, starts: plan.breaks.map(index => index + 1), labels: plan.labels } };
            })) return cases;
        }

        let survey: SurveyResult | null = null;
        if (!await check('OnboardingSurvey', 'whole book', async () => {
            survey = await service.survey(model(chapters));
            const subplots = survey?.subplots ?? [];
            const passed = subplots.length >= 4 && subplots.length <= 14 && subplots[0] === 'Main Plot'
                && subplots.some(name => /Jane|Bingley|Wickham|Lydia|Collins|Charlotte/i.test(name));
            return { passed, summary: 'Surveyed 61 chapters using the importer’s 30 openings. Returned ' + subplots.length + ' subplots.',
                sample: { subplots } };
        })) return cases;

        const proposals = new Map<number, SceneProposal>();
        const scenes = [
            { n: 19, person: /Collins/i, event: /propos|marriage|marry|refus|reject/i },
            { n: 34, person: /Darcy/i, event: /propos|marriage|refus|reject|declar/i },
            { n: 43, person: /Darcy/i, event: /Pemberley/i },
            { n: 46, person: /Elizabeth|Lizzy/i, event: /Lydia|Wickham|elop/i }
        ];
        for (const { n, person, event } of scenes) {
            if (!await check('OnboardingScene', 'chapter ' + n, async () => {
                const scene = chapters[n - 1];
                const [proposal] = await service.extractScenes(model([scene]), survey);
                const synopsis = String(proposal?.frontmatter?.Synopsis ?? '');
                const passed = !!proposal?.frontmatter && proposal.body === scene.rawText
                    && proposal.title !== files[n - 1].basename && event.test(synopsis)
                    && proposal.characters.some(name => person.test(name))
                    && (n !== 43 || proposal.places.some(name => /Pemberley/i.test(name)))
                    && (n !== 46 || !proposal.characters.some(name => /Lydia|Wickham/i.test(name)));
                if (proposal?.frontmatter) proposals.set(n, proposal);
                return { passed, summary: passed ? 'Matched the key event and principal character. Source prose unchanged.'
                    : proposal?.error ?? 'Missing scene details or incorrect extraction.',
                    sample: { title: proposal?.title, synopsis, characters: proposal?.characters, places: proposal?.places } };
            })) return cases;
        }

        // Limit enrichment to two actual links, one of each kind.
        for (const kind of ['character', 'place'] as const) {
            const isCharacter = kind === 'character';
            const proposal = proposals.get(isCharacter ? 34 : 43);
            if (!proposal) continue;
            const names = isCharacter ? proposal.characters : proposal.places;
            const name = names.find(value => (isCharacter ? /Darcy/i : /Pemberley/i).test(value));
            if (!name) continue;
            if (!await check('OnboardingEntity', kind + ' ' + name, async () => {
                const linkedScene = { ...proposal, characters: isCharacter ? [name] : [], places: isCharacter ? [] : [name] };
                const [profile] = await service.enrichEntities([linkedScene], { kinds: [kind], generateSummaries: true });
                const text = profile?.summary ?? '';
                const passed = profile?.kind === kind && profile.name === name && countWords(text) >= 20
                    && (isCharacter ? !!profile.role && /Elizabeth|Bennet/i.test(text) && /propos|marriage|refus|reject|declar/i.test(text)
                        : /Darcy/i.test(text) && /estate|grounds|park|house|woods|landscape/i.test(text));
                return { passed, summary: 'Checked ' + kind + ' details in a ' + countWords(text) + '-word profile.',
                    sample: { role: profile?.role, summary: text } };
            })) return cases;
        }
        return cases;
    } finally {
        capture.mockRestore();
    }
}

async function certifyPulse(plugin: never, app: ReturnType<typeof createInMemoryApp>): Promise<FeatureCase[]> {
    const client = getAIClient(plugin);
    primeClient(client);
    const scenes = (await getAllSceneData(plugin, app.vault as never))
        .sort((a, b) => placementOf(a.file.name) - placementOf(b.file.name));
    if (scenes.length < 3) throw new Error(`Pulse needs at least 3 scenes; found ${scenes.length}.`);
    // Evenly spaced interior scenes so the triplets sample the whole book.
    const step = Math.max(1, Math.floor((scenes.length - 2) / (PULSE_TRIPLETS + 1)));
    const targets = Array.from({ length: PULSE_TRIPLETS }, (_, index) => scenes[Math.min(scenes.length - 2, 1 + step * (index + 1))]);
    const triplets = buildTripletsByIndex(scenes, targets, scene => scene.file.path);
    const contextPrompt = getActiveContextPrompt(plugin);
    const cases: FeatureCase[] = [];
    for (const triplet of triplets) {
        cases.push(await timed(`pulse:${triplet.current.file.basename}`, 'pulse', async () => {
            // The plugin's own prompt, request and parser, so this certifies what a Pulse run sends.
            const userPrompt = buildSceneAnalysisPrompt(triplet, contextPrompt);
            const run = await client.run({ ...buildPulseRunRequest(userPrompt), ...pinned() });
            const usage = extractTokenUsage(run.provider, run.responseData);
            const refusal = refusalOf(run);
            const costUSD = costOf(usage, run.validation?.providerCacheStatus);
            if (run.aiStatus !== 'success' || !run.content) {
                return { passed: false, summary: `Run ${run.aiStatus}`, refusal, error: run.error, usage, costUSD };
            }
            try {
                const pulse = parsePulseAnalysisResponse(run.content);
                return {
                    passed: true,
                    summary: 'Parsed and validated by the production Pulse parser.',
                    usage,
                    costUSD,
                    sample: formatPulseLines(pulse, triplet)
                };
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error);
                return { passed: false, summary: `Pulse parser rejected the response: ${reason}`, usage, costUSD };
            }
        }));
    }
    return cases;
}

/**
 * Summary then Synopsis, the two passes of a Summary refresh, through the
 * production request builders and reply parsers. The Synopsis is written
 * from the new Summary, as in the plugin, through the same one-retry pass
 * (requestSynopsis): a reply a few words over the cap is kept as written, and
 * the case fails only when the retry is still longer than what is kept. The
 * report says when a retry was needed.
 */
async function certifySummary(plugin: never, app: ReturnType<typeof createInMemoryApp>): Promise<FeatureCase[]> {
    const client = getAIClient(plugin);
    primeClient(client);
    const settings = (plugin as { settings: Parameters<typeof resolveSummaryTargetWords>[0] }).settings;
    const targetWords = resolveSummaryTargetWords(settings);
    const maxWords = getSynopsisGenerationWordLimit(settings);
    const scenes = (await getAllSceneData(plugin, app.vault as never))
        .sort((a, b) => placementOf(a.file.name) - placementOf(b.file.name));
    if (!scenes.length) throw new Error('Summary needs scene text.');
    const step = Math.max(1, Math.floor(scenes.length / (SUMMARY_SCENES + 1)));
    const targets = Array.from({ length: Math.min(SUMMARY_SCENES, scenes.length) }, (_, index) => scenes[Math.min(scenes.length - 1, step * (index + 1))]);
    const cases: FeatureCase[] = [];
    for (const scene of targets) {
        cases.push(await timed(`summary:${scene.file.basename}`, 'summary', async () => {
            const summaryRun = await client.run(candidateRequest(buildSummaryRunRequest(scene, targetWords)));
            const summaryUsage = extractTokenUsage(summaryRun.provider, summaryRun.responseData);
            const summaryCost = costOf(summaryUsage, summaryRun.validation?.providerCacheStatus);
            if (!answeredByCandidate(summaryRun) || !summaryRun.content || !summaryUsage) {
                return { passed: false, summary: `Summary run ${summaryRun.aiStatus}`, refusal: refusalOf(summaryRun), error: summaryRun.error, usage: summaryUsage, costUSD: summaryCost };
            }
            const summary = parseSummaryReply(summaryRun.content);
            if (!summary.ok) {
                return { passed: false, summary: `Summary parser rejected the reply: ${summary.problem}`, usage: summaryUsage, costUSD: summaryCost };
            }
            // The production Synopsis pass, with its one retry when a reply runs
            // past what is kept. Every call it makes is billed into this case.
            const synopsisRuns: Awaited<ReturnType<typeof client.run>>[] = [];
            let failedRun: Awaited<ReturnType<typeof client.run>> | null = null;
            let synopsis: Awaited<ReturnType<typeof requestSynopsis>> | null = null;
            try {
                synopsis = await requestSynopsis(async request => {
                    const run = await client.run(candidateRequest(request));
                    synopsisRuns.push(run);
                    if (!answeredByCandidate(run) || !run.content || !extractTokenUsage(run.provider, run.responseData)) {
                        failedRun = run;
                        throw new Error(`Synopsis run ${run.aiStatus}`);
                    }
                    return run.content;
                }, scene, summary.text, maxWords);
            } catch {
                // failedRun carries the reason; reported below.
            }
            const usage = synopsisRuns.reduce((total, run) => sumUsage(total, extractTokenUsage(run.provider, run.responseData)), summaryUsage);
            const costUSD = synopsisRuns.reduce((total, run) => total + (costOf(extractTokenUsage(run.provider, run.responseData), run.validation?.providerCacheStatus) ?? 0), summaryCost ?? 0);
            const failed = failedRun as Awaited<ReturnType<typeof client.run>> | null;
            if (failed || !synopsis) {
                return { passed: false, summary: `Synopsis run ${failed?.aiStatus ?? 'failed'}`, refusal: failed ? refusalOf(failed) : undefined, error: failed?.error, usage, costUSD };
            }
            if (!synopsis.ok) {
                return { passed: false, summary: `Synopsis parser rejected the reply after ${synopsis.attempts} attempt(s): ${synopsis.problem}`, usage, costUSD };
            }
            const synopsisWords = countWords(synopsis.text);
            const summaryWords = countWords(summary.text);
            const retried = synopsis.attempts > 1 ? ' after one retry' : '';
            return {
                passed: true,
                summary: `Summary ${summaryWords} words (target ${targetWords}); Synopsis ${synopsisWords} words (cap ${maxWords})${retried}; both passed the production parsers.`,
                usage,
                costUSD,
                sample: { model: summaryRun.modelResolved, synopsisModels: synopsisRuns.map(run => run.modelResolved), summary: summary.text, synopsis: synopsis.text }
            };
        }));
        if (!cases[cases.length - 1].passed) break;
    }
    return cases;
}

function sumUsage(a: TokenUsage | null | undefined, b: TokenUsage | null | undefined): TokenUsage | null {
    if (!a || !b) return a ?? b ?? null;
    const total = { ...a } as Record<string, unknown>;
    for (const [field, value] of Object.entries(b)) {
        if (typeof value === 'number') total[field] = (typeof total[field] === 'number' ? total[field] as number : 0) + value;
    }
    return total as TokenUsage;
}

async function certifyGossamer(plugin: never, app: ReturnType<typeof createInMemoryApp>): Promise<FeatureCase> {
    return timed('gossamer:momentum', 'gossamer', async () => {
        const client = getAIClient(plugin);
        primeClient(client);
        const markdown = app.vault.getMarkdownFiles();
        const beatSystem = 'Save The Cat';
        const beats: UnifiedBeatInfo[] = markdown
            .map(file => ({ file, fm: asBeatFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter) }))
            .filter(entry => entry.fm && String((entry.fm as Record<string, unknown>).Class ?? '').toLowerCase() === 'beat'
                && String((entry.fm as Record<string, unknown>)['Beat Model'] ?? '') === beatSystem)
            .sort((a, b) => placementOf(a.file.basename) - placementOf(b.file.basename))
            .map((entry, index) => {
                const title = entry.file.basename;
                const placement = title.match(/^(\d+(?:\.\d+)?)/)?.[1];
                const range = (entry.fm as Record<string, unknown>).Range;
                return {
                    beatName: title.replace(/^\d+(?:\.\d+)?\s+/, ''),
                    beatNumber: index + 1,
                    idealRange: typeof range === 'string' ? range : '0-100',
                    placement,
                    description: readBeatPurpose(entry.fm)
                };
            });
        if (!beats.length) throw new Error(`No "${beatSystem}" beat notes in ${BOOK_FOLDER}.`);
        const scenes = (await getAllSceneData(plugin, app.vault as never))
            .sort((a, b) => placementOf(a.file.name) - placementOf(b.file.name));
        const evidence = await buildGossamerEvidenceDocument({
            sceneFiles: scenes.map(scene => scene.file as TFile),
            vault: app.vault as never,
            metadataCache: app.metadataCache as never
        });
        const signal = 'momentum' as const;
        const { stableInput, volatileQuestion } = buildUnifiedBeatAnalysisCacheParts(evidence.text, beats, beatSystem, signal);
        const run = await client.run({
            feature: 'Gossamer',
            task: 'BeatMomentumAnalysis',
            requiredCapabilities: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
            featureModeInstructions: 'Evaluate the requested narrative signal at each beat using only the submitted manuscript and beat list. The signal and its scoring rubric follow the manuscript.',
            projectContext: `Project: Radial Timeline\nBook: ${BOOK_FOLDER}\nFeature: Gossamer\nTask: Beat signal analysis`,
            userInput: stableInput,
            userQuestion: volatileQuestion,
            placeUserQuestionLast: true,
            returnType: 'json',
            responseSchema: getUnifiedBeatAnalysisJsonSchema(),
            bypassRoleTemplate: true,
            ...pinned(),
            overrides: { temperature: 0.3, maxOutputMode: 'high', reasoningDepth: 'deep', jsonStrict: true }
        });
        const usage = extractTokenUsage(run.provider, run.responseData);
        const refusal = refusalOf(run);
        if (run.aiStatus !== 'success' || !run.content) {
            return { passed: false, summary: `Run ${run.aiStatus}`, refusal, error: run.error, usage, costUSD: costOf(usage, run.validation?.providerCacheStatus) };
        }
        const parsed: unknown = JSON.parse(run.content);
        const validation = validateGossamerResponse(unwrapStructuredEnvelope(parsed, ['beats', 'overallAssessment']).value, beats, signal);
        return {
            passed: validation.ok,
            summary: validation.ok
                ? `All ${beats.length} beats scored and validated (${evidence.includedScenes} scenes, ${evidence.totalWords} words).`
                : `Validator rejected ${validation.failures.length} beat row(s): ${validation.failures.slice(0, 3).map(f => `[${f.code}] ${f.detail}`).join('; ')}`,
            usage,
            costUSD: costOf(usage, run.validation?.providerCacheStatus),
            sample: validation.ok ? validation.beats.slice(0, 3) : validation.failures.slice(0, 5)
        };
    });
}

async function certifyInquiry(plugin: never, app: ReturnType<typeof createInMemoryApp>): Promise<FeatureCase> {
    return timed(`inquiry:${INQUIRY_QUESTION_ID}`, 'inquiry', async () => {
        const client = getAIClient(plugin);
        primeClient(client);
        const scenes = (await getAllSceneData(plugin, app.vault as never))
            .sort((a, b) => placementOf(a.file.name) - placementOf(b.file.name));
        const entries: CorpusManifestEntry[] = scenes.map(scene => ({
            path: scene.file.path,
            sceneId: readSceneId(scene.frontmatter) ?? undefined,
            mtime: 0,
            class: 'scene',
            mode: 'full',
            isTarget: false
        }));
        const question = inquiryQuestion(INQUIRY_QUESTION_ID);
        if (INQUIRY_CHECK) expect(entries).toHaveLength(12);
        const fingerprintSource = entries.map(entry => `${entry.path}:${entry.sceneId ?? ''}:${entry.mtime}:${entry.mode}`).sort().join('|');
        const input: InquiryRunnerInput = {
            scope: 'book',
            scopeLabel: BOOK_FOLDER,
            targetSceneIds: [],
            selectionMode: 'discover',
            mode: 'flow',
            questionId: question.id,
            questionText: question.standardPrompt,
            questionPromptForm: 'standard',
            questionZone: question.zone,
            corpus: {
                entries,
                fingerprint: hashString(`${INQUIRY_SCHEMA_VERSION}|${question.id}|${MODEL_ID}|${fingerprintSource}`),
                corpusOnlyFingerprint: hashString(`${INQUIRY_SCHEMA_VERSION}|${question.id}|${fingerprintSource}`),
                cacheReuseFingerprint: hashString(`${INQUIRY_SCHEMA_VERSION}|${MODEL_ID}|${fingerprintSource}`),
                snapshot: entries.map(({ path, sceneId, mtime, class: entryClass, mode, isTarget }) => ({ path, sceneId, mtime, class: entryClass, mode, isTarget })),
                generatedAt: Date.now(),
                resolvedRoots: [BOOK_FOLDER],
                allowedClasses: ['scene'],
                synopsisOnly: false,
                classCounts: { scene: entries.length }
            },
            rules: { sagaOutlineScope: 'saga-only', bookOutlineScope: 'book-only', crossScopeUsage: 'conflict-only' },
            ai: { provider: PROVIDER as CertProvider, modelId: MODEL_ID, modelLabel: MODEL_ID },
            citationsEnabled: false
        };
        const runner = new InquiryRunnerService(plugin, app.vault as never, app.metadataCache as never);
        if (INQUIRY_CHECK) {
            const send = client.run.bind(client);
            vi.spyOn(client, 'run').mockImplementation(request =>
                send({ ...request, singleAttempt: true, bypassInMemoryCache: true }));
        }
        const { result, trace } = await runner.runWithTrace(input);
        const usage = (trace as { usage?: TokenUsage }).usage ?? null;
        const findings = result.findings ?? [];
        const passed = result.aiStatus === 'success' && findings.length > 0;
        const failure = passed ? undefined : inquiryFailure(trace, result.aiReason);
        const plantedFaults = passed ? scorePlantedFaults(findings) : undefined;
        const plantedNote = plantedFaults
            ? ` Planted faults found: ${plantedFaults.filter(fault => fault.found).length}/${plantedFaults.length}.`
            : '';
        return {
            passed,
            summary: passed
                ? `Inquiry returned ${findings.length} finding(s) over ${entries.length} scenes; verdict and refs passed the production result builder.${plantedNote}`
                : `Inquiry ${result.aiStatus ?? 'unknown'}: ${failure}`,
            plantedFaults,
            error: failure,
            usage,
            costUSD: costOf(usage, trace.cacheStatus),
            sample: INQUIRY_CHECK ? { question: question.standardPrompt, findings }
                : passed ? { verdict: result.verdict, summary: result.summary, firstFinding: findings[0] } : undefined
        };
    });
}

/**
 * A run limited by RT_CERT_FEATURES keeps the model's recorded cases for the
 * features it did not run, so one report per model always shows every feature.
 */
function mergeWithPriorReport(cases: FeatureCase[]): FeatureCase[] {
    const priorPath = join(REPORT_DIR, `${MODEL_ID}.json`);
    if (!existsSync(priorPath)) return cases;
    const prior = JSON.parse(readFileSync(priorPath, 'utf8')) as { book?: string; cases?: FeatureCase[] };
    if (prior.book !== BOOK_FOLDER || !Array.isArray(prior.cases)) return cases;
    const rerun = new Set(cases.map(entry => entry.feature));
    return [...prior.cases.filter(entry => !rerun.has(entry.feature)), ...cases]
        .sort((a, b) => FEATURE_ORDER.indexOf(a.feature) - FEATURE_ORDER.indexOf(b.feature));
}

function plantedFaultLines(cases: FeatureCase[]): string[] {
    const scored = cases.find(entry => entry.plantedFaults);
    const key = loadAnswerKey();
    if (!scored?.plantedFaults || !key) return [];
    return [
        `Planted faults (${scored.id}; reported, not gated):`,
        '',
        ...scored.plantedFaults.map(fault => `- ${fault.found ? 'found' : 'missed'}: ${fault.id} — ${key.faults.find(entry => entry.id === fault.id)?.description ?? ''}`),
        ''
    ];
}

function writeReport(runCases: FeatureCase[]): void {
    mkdirSync(REPORT_DIR, { recursive: true });
    const cases = mergeWithPriorReport(runCases);
    const generatedAt = new Date().toISOString();
    const report = { provider: PROVIDER, modelId: MODEL_ID, vault: VAULT_PATH, book: BOOK_FOLDER, generatedAt, cases };
    writeFileSync(join(REPORT_DIR, `${MODEL_ID}.json`), JSON.stringify(report, null, 2));
    const totalCost = cases.reduce((sum, entry) => sum + (entry.costUSD ?? 0), 0);
    const lines = [
        `# Feature certification — ${PROVIDER}/${MODEL_ID}`,
        '',
        `- Generated at: ${generatedAt}`,
        `- Corpus: ${BOOK_FOLDER} (${VAULT_PATH})`,
        `- Result: ${cases.every(entry => entry.passed) ? 'PASS' : 'FAIL'}`,
        `- Estimated spend: $${totalCost.toFixed(4)}`,
        '',
        ...plantedFaultLines(cases),
        '| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        ...cases.map(entry => `| ${entry.id} | ${entry.passed ? 'PASS' : 'FAIL'} | ${(entry.durationMs / 1000).toFixed(1)} | ${entry.usage?.inputTokens ?? '—'} | ${entry.usage?.outputTokens ?? '—'} | ${entry.costUSD !== undefined ? `$${entry.costUSD.toFixed(4)}` : '—'} | ${(entry.refusal ? `refusal: ${entry.refusal}. ` : '') + (entry.passed ? entry.summary : (entry.error ?? entry.summary))}`.replace(/\n/g, ' ') + ' |'),
        ''
    ];
    writeFileSync(join(REPORT_DIR, `${MODEL_ID}.md`), lines.join('\n'));
    // The plugin reads which features passed from a module built from these
    // reports; refresh it so the new result takes effect.
    execFileSync(process.execPath, [resolve(process.cwd(), 'scripts', 'sync-feature-certification.mjs')], { stdio: 'inherit' });
}

describe.skipIf(!LIVE_TRANSPORT || !PROVIDER || !MODEL_ID || !API_KEY)('Live feature certification', () => {
    it(`certifies the selected features on ${PROVIDER}/${MODEL_ID}`, async () => {
        for (const feature of FEATURES) {
            if (!FEATURE_ORDER.some(name => name === feature)) throw new Error('Unknown certification feature: ' + feature);
        }
        resetPricingToBuiltin();
        if (!FEATURES.size) throw new Error('Select at least one certification feature.');
        if (INQUIRY_QUESTION_ID === continuityQuestion.id) expect(INQUIRY_CHECK).toBe('continuity');
        if (INQUIRY_CHECK) {
            expect(['threads', 'continuity']).toContain(INQUIRY_CHECK);
            expect([...FEATURES]).toEqual(['inquiry']);
            expect(VAULT_PATH).toBe(join(FIXTURE_DIR, 'vault'));
            expect(BOOK_FOLDER).toBe('The Tidewater Ledger');
            expect(ANSWER_KEY_PATH).toBe(join(FIXTURE_DIR, 'answer-key.json'));
        }
        const app = createInMemoryApp(loadBookFiles());
        const plugin = createPlugin(app);
        // The plugin binds the AI network gate to its master switch on load
        // (main.ts); unbound, every request is refused. Bind it the same way.
        const unbindGate = bindAiNetworkGate(() => (plugin as { settings: { enableAiSceneAnalysis?: boolean } }).settings.enableAiSceneAnalysis === true);
        const cases: FeatureCase[] = [];
        try {
            if (FEATURES.has('pulse')) cases.push(...await certifyPulse(plugin, app));
            if (FEATURES.has('summary')) cases.push(...await certifySummary(plugin, app));
            if (FEATURES.has('gossamer')) cases.push(await certifyGossamer(plugin, app));
            if (FEATURES.has('inquiry')) cases.push(await certifyInquiry(plugin, app));
            if (FEATURES.has('date-audit')) cases.push(...await certifyDateAudit(plugin));
            if (FEATURES.has('runtime')) cases.push(...await certifyRuntime(plugin, app));
            if (FEATURES.has('onboarding')) cases.push(...await certifyImport(plugin, app));
        } finally {
            unbindGate();
        }
        if (INQUIRY_CHECK) {
            // Keep comparisons separate from certification, which can affect routing.
            const dir = resolve(process.cwd(), '.gate-logs', 'inquiry-checks');
            mkdirSync(dir, { recursive: true });
            const report = { provider: PROVIDER, modelId: MODEL_ID, book: BOOK_FOLDER, generatedAt: new Date().toISOString(), cases };
            writeFileSync(join(dir, `${MODEL_ID}-${INQUIRY_CHECK}.json`), JSON.stringify(report, null, 2));
        } else {
            writeReport(cases);
        }
        const failures = cases.filter(entry => !entry.passed);
        expect(failures, JSON.stringify(failures.map(({ id, summary, refusal, error }) => ({ id, summary, refusal, error })), null, 2)).toEqual([]);
    }, 30 * 60 * 1000);
});
