/*
 * OnboardingService — orchestrates the existing-vault onboarding spine:
 *   preflight (local model answers; a failed JSON check only warns)
 *   -> ingest (md adapter -> Manuscript Model)
 *   -> survey (one aiClient.run)
 *   -> per-scene extract (sequential aiClient.run, abortable)
 *   -> materialize into a NEW book folder (source untouched) + register the book.
 *
 * The two review checkpoints (Split, Review) are owned by the modal, which
 * sequences these methods with the user's approval between them. Pure transforms
 * live in ./extraction and ./paths so this file is the integration layer.
 *
 * See docs/engineering/plans/one-button-onboarding-local-llm-plan.md.
 */

import { completeImportedScene } from '../timetable/sceneIntakeTemplate';
import { normalizePath, TFile, TFolder } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getAIClient } from '../ai/runtime/aiClient';
import { AiBatchGuard, announceBatchStop, batchFailureFromError, type BatchFailure, type BatchStop } from '../ai/runtime/batchGuard';
import { validateAiSettings } from '../ai/settings/validateAiSettings';
import { getCredential } from '../ai/credentials/credentials';
import type { AIProviderId } from '../ai/types';
import { getLocalLlmClient } from '../ai/localLlm/client';
import { inferLocalLlmCapability } from '../ai/localLlm/capabilityInference';
import { getConfiguredActCount } from '../utils/acts';
import { getOverlappingBook } from '../utils/books';
import type { BookProfile } from '../types/settings';
import { addBookToManager } from './addBook';
import { t } from '../i18n';
import {
  createObsidianMarkdownSource,
  ingestMarkdownFolder,
  titleFromFileName,
  type MarkdownIngestResult,
} from './adapters/mdAdapter';
import { ingestSingleFile } from './adapters/singleFileAdapter';
import { ingestDocxFile, DocxParseError } from './adapters/docxAdapter';
import {
  createObsidianScrivenerSource,
  findScrivenerOutline,
  ingestScrivenerFolder,
  isScrivenerAuxiliaryFile,
  isSnapshotFolderName,
  type ScrivenerIngestResult,
} from './adapters/scrivenerAdapter';
import {
  flattenScenes,
  type ManuscriptModel,
  type ManuscriptScene,
} from './adapters/manuscriptModel';
import {
  getOnboardingSurveyJsonSchema,
  getOnboardingSceneJsonSchema,
  getOnboardingEntityJsonSchema,
  getOnboardingSplitJsonSchema,
  getOnboardingSurveyInstructions,
  getOnboardingSceneInstructions,
  getOnboardingEntityInstructions,
  getOnboardingSplitInstructions,
  buildOnboardingSurveyPrompt,
  buildOnboardingScenePrompt,
  buildOnboardingEntityPrompt,
  buildOnboardingSplitPrompt,
} from '../ai/prompts/onboarding';
import {
  parseSurveyResult,
  parseSceneExtraction,
  parseEntityEnrichment,
  parseSplitProposal,
  buildSceneFrontmatter,
  deterministicExtraction,
  linkedCharacters,
  linkedPlaces,
  effectiveFlags,
  resolveActs,
  resolveImportActs,
  type ActSource,
  type SurveyResult,
} from './extraction';
import {
  breaksFromStarts,
  clampBreaksToCount,
  forcedEvenBreaks,
  mergeShortSegments,
  type ScenePlan,
} from './sceneSplitting';
import { basename, openingWords, sanitizeFileName, suggestOnboardingFolderName } from './paths';
import { resolveConfiguredProvider, resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import { buildEntityNoteContent, entityFolderFor, type EntityKind } from '../utils/entityNotes';
import type { Stage } from '../utils/constants';

export interface PreflightResult {
  ok: boolean;
  tier: number;
  reason: string;
  /** The active local model id (for the modal's header pill), when reachable. */
  modelId?: string;
  /** Set when the model may run but failed its JSON check: AI steps may fail. */
  warning?: string;
  /** Set when the server answered but the model gave no answer: what to try. */
  advice?: string;
}

/** The four import lanes (see the plan's "Import flows" section). */
export type ImportFlow = 'single' | 'docx' | 'scrivener' | 'folder';

/**
 * Which AI runs the onboarding calls. `local` (default) forces the local-model
 * path — the zero-cost author route. `cloud` drops the override so the router
 * uses the provider configured in Settings → AI (BYO key) — frontier grade for
 * demo-vault conversions and authors who opt in. Same pipeline either way.
 */
export type OnboardingEngine = 'local' | 'cloud';

export interface CloudEngineStatus {
  ok: boolean;
  provider: AIProviderId;
  /** Author-facing provider name ('' when no cloud provider is selected). */
  label: string;
  reason?: string;
  /**
   * Model the cloud engine will actually run, resolved through the same
   * feature-profile → global-policy chain the AI client uses. Present only
   * when `ok`. The spend forecast prices THIS model; pricing anything else
   * would quote a number for a run that will not happen.
   */
  modelId?: string;
  /** Author-facing label for that model. */
  modelLabel?: string;
  /** A retired pin may move to a same-tier successor. */
  substitutedFromAlias?: string;
}

const CLOUD_PROVIDER_LABELS: Partial<Record<AIProviderId, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
};

export interface FlowDetection {
  /** The lane the folder's contents suggest. */
  flow: ImportFlow;
  /** Human-readable evidence, e.g. "24 scene files + outline sidecar (Outline.csv)". */
  evidence: string;
  /** Other lanes these contents could plausibly support (author may override). */
  alternatives: ImportFlow[];
}

export interface SceneProposal {
  sourceRef: string;
  title: string;
  /** Canonical frontmatter to write, or null when extraction failed. */
  frontmatter: Record<string, unknown> | null;
  body: string;
  flags: string[];
  /** Bare character names to stub (filed under Characters/). */
  characters: string[];
  /** Bare place names to stub (filed under Places/). */
  places: string[];
  error?: string;
}

/** One Character/Place note to create, with its grounded enrichment (if any). */
export interface EntityProposal {
  kind: EntityKind;
  name: string;
  /** Scenes this entity is linked from. */
  sceneCount: number;
  aliases?: string[];
  /** Grounded appositive for the character header line ('' = leave placeholder). */
  role: string;
  /** Grounded prose written into the note's YAML `Summary` ('' = leave blank). */
  summary: string;
}

/**
 * How many acts an imported book has: as many as its source names, and never
 * fewer than a new book starts with. A number higher than the book has scenes
 * (a year in a column mapped to Act) is no act count.
 */
function importedActCount(starting: number, highest: number, scenes: number): number {
  return highest <= scenes ? Math.max(starting, highest) : starting;
}

/** Structure-only proposals plus where their acts came from (shown in the import review). */
export interface StructureOnlyImport {
  proposals: SceneProposal[];
  actSource: ActSource;
  /** The act count the proposals were assigned against. */
  actCount: number;
  /** Highest act the source names (0 when it names none). */
  highestSourceAct: number;
}

export interface MaterializeReport {
  bookFolder: string;
  notesCreated: number;
  stubsCreated: number;
  needsReview: SceneProposal[];
  errors: string[];
}

export interface ExtractOptions {
  signal?: AbortSignal;
  activityJobId?: number;
  onProgress?: (current: number, total: number, title: string) => void;
  /** Book-wide publish stage chosen at Checkpoint 1 (defaults to Zero). */
  publishStage?: Stage;
  /**
   * Proposals from an interrupted run, keyed by sourceRef. Scenes with a
   * successful prior proposal are reused instead of re-extracted, so resuming
   * after the modal was dismissed doesn't repeat finished AI work.
   */
  reuse?: Map<string, SceneProposal>;
  /**
   * The run stopped itself (a rejected key, a spending cap, or failures in a
   * row). Called once with the reason and the message the author was shown,
   * so the caller can keep the session resumable instead of moving on to review.
   */
  onBatchStop?: (stop: BatchStop) => void;
}

export interface SplitOptions {
  signal?: AbortSignal;
  activityJobId?: number;
  /** The stage stopped itself: called once with the reason and the message shown. */
  onBatchStop?: (stop: BatchStop) => void;
  onProgress?: (current: number, total: number, title: string) => void;
}

export interface EnrichOptions {
  /** Which entity kinds to create profile notes for (empty = none). */
  kinds: EntityKind[];
  /**
   * Run the (slow) grounded per-entity AI summary pass. When false, profiles are
   * created as plain scaffolds with no AI calls — fast.
   */
  generateSummaries: boolean;
  signal?: AbortSignal;
  activityJobId?: number;
  /** The stage stopped itself: called once with the reason and the message shown. */
  onBatchStop?: (stop: BatchStop) => void;
  onProgress?: (current: number, total: number, name: string) => void;
}

const OVERRIDES = { temperature: 0.1, jsonStrict: true } as const;

/** Cap on grounding text fed to one entity call, so a heavily-linked entity can't blow the context. */
const ENTITY_GROUNDING_CHAR_BUDGET = 12000;

/**
 * When the AI split leaves a unit whole, fall back to a deterministic split
 * targeting ~this many chars per scene (~1.3k words) — so a book that couldn't
 * be split automatically still becomes several scenes instead of one giant one
 * the author has to hand-break. Also keeps per-scene extraction inside context.
 */
const FALLBACK_SCENE_CHAR_TARGET = 9000;

/** Minimum size for an AI-split scene (~450 words) — smaller segments merge into a neighbor. */
const MIN_SCENE_CHARS = 3000;

/** Pick up to `max` evenly-spaced items across an array (endpoints included). */
function sampleEvenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = items.length / max;
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(items[Math.min(items.length - 1, Math.floor(i * step))]);
  return out;
}

export class OnboardingService {
  private engine: OnboardingEngine = 'local';

  constructor(private readonly plugin: RadialTimelinePlugin) {}

  setEngine(engine: OnboardingEngine): void {
    this.engine = engine;
  }

  /** Local engine pins the local-model route; cloud defers to the configured provider. */
  private get engineOverride(): 'ollama' | undefined {
    return this.engine === 'cloud' ? undefined : 'ollama';
  }

  /** Can the configured Settings → AI provider serve as the cloud engine? */
  async cloudAvailability(): Promise<CloudEngineStatus> {
    const aiSettings = validateAiSettings(this.plugin.settings.aiSettings ?? null).value;
    const provider = resolveConfiguredProvider(aiSettings, 'Onboarding');
    const label = CLOUD_PROVIDER_LABELS[provider] ?? '';
    if (this.plugin.settings.enableAiSceneAnalysis !== true) {
      return { ok: false, provider, label, reason: t('notices.aiTurnedOff') };
    }
    if (!label) {
      return { ok: false, provider, label, reason: 'No cloud provider selected in Settings → AI.' };
    }
    const key = await getCredential(this.plugin, provider);
    if (!key) {
      return { ok: false, provider, label, reason: `${label} API key is not set.` };
    }
    // Price the same model and provider that will actually see the manuscript.
    const selection = resolveConfiguredSelection(aiSettings, { feature: 'Onboarding', requiredCapabilities: ['jsonStrict'] });
    if (!selection) return { ok: false, provider, label, reason: t('modalSetup.aiModel') };
    const policy = aiSettings.featureProfiles?.Onboarding?.modelPolicy ?? aiSettings.modelPolicy;
    const alias = policy.type === 'pinned' ? policy.pinnedAlias : undefined;
    return {
      ok: true, provider, label, modelId: selection.model.id, modelLabel: selection.model.label,
      substitutedFromAlias: alias && selection.model.alias !== alias ? alias : undefined
    };
  }

  /**
   * Can the Local model take onboarding's AI steps? The server must answer,
   * have the model loaded, and the model must answer a plain question. A model
   * that fails the JSON check still tries, with a warning (Eric, 2026-12-06:
   * every feature may run on a Local model).
   */
  async preflight(): Promise<PreflightResult> {
    // The preflight runs a real completion on the local server; AI off contacts nothing.
    if (this.plugin.settings.enableAiSceneAnalysis !== true) {
      return { ok: false, tier: 0, reason: t('notices.aiTurnedOff') };
    }
    const client = getLocalLlmClient(this.plugin);
    const diagnostics = await client.runDiagnostics();
    const notReady = [diagnostics.reachable, diagnostics.modelAvailable, diagnostics.basicCompletion].find(check => !check.ok);
    if (notReady) {
      // The server and model answered but no answer came back: usually a
      // reasoning model cut off mid-thought. Say what to try.
      const advice = notReady === diagnostics.basicCompletion && notReady.noAnswer ? t('ui.onboardingModal.localNoAnswer') : undefined;
      return { ok: false, tier: 0, reason: notReady.message, ...(advice ? { advice } : {}) };
    }
    const capability = inferLocalLlmCapability({ modelId: diagnostics.modelId, diagnostics });
    return {
      ok: true,
      tier: capability.tier,
      reason: capability.tierSummary,
      modelId: diagnostics.modelId,
      ...(diagnostics.structuredJson.ok ? {} : { warning: t('ui.onboardingModal.localJsonWarning') }),
    };
  }

  /**
   * Inspect the book folder and say which import flow its contents suggest,
   * with human-readable evidence and any credible alternatives. The author
   * sees this on the Prepare screen and can override when contents are
   * ambiguous (e.g. numbered .md notes next to an unrelated .csv).
   */
  async detectImportFlow(folderPath: string): Promise<FlowDetection | null> {
    const folder = this.plugin.app.vault.getAbstractFileByPath(normalizePath(folderPath));
    if (!(folder instanceof TFolder)) return null;
    const proseFiles = this.listProseFiles(folderPath);
    // Same search the ingest uses: inside the book folder, then ancestor
    // folders — Scrivener drops the outline CSV BESIDE the exported tree.
    const csv = await findScrivenerOutline(this.plugin.app, folderPath);
    const txtCount = proseFiles.filter((file) => file.extension.toLowerCase() === 'txt').length;
    const mdCount = proseFiles.filter((file) => file.extension.toLowerCase() === 'md').length;

    if (csv && (proseFiles.length === 0 || txtCount + mdCount > 0)) {
      return { flow: 'scrivener', evidence: `${proseFiles.length} scene files + outline sidecar (${csv.name})`, alternatives: ['folder'] };
    }

    if (proseFiles.length === 0) return null;

    if (proseFiles.length === 1) {
      const only = proseFiles[0];
      if (only.extension.toLowerCase() === 'docx') {
        return { flow: 'docx', evidence: `one Word file (${only.name})`, alternatives: [] };
      }
      return { flow: 'single', evidence: `one manuscript file (${only.name})`, alternatives: [] };
    }

    if (csv || txtCount > 0) {
      const bits = [`${proseFiles.length} scene files`];
      if (csv) bits.push(`outline sidecar (${csv.name})`);
      return {
        flow: 'scrivener',
        evidence: bits.join(' + '),
        // With .md notes present the folder also reads as a vault-native book.
        alternatives: mdCount > 0 ? ['folder'] : [],
      };
    }

    return {
      flow: 'folder',
      evidence: `${proseFiles.length} notes`,
      alternatives: ['scrivener'],
    };
  }

  /**
   * Parse the book folder into a Manuscript Model for the given lane — the
   * detected one, or the author's Prepare-screen choice. Scrivener exports have
   * their own path (ingestScrivener).
   */
  async ingest(folderPath: string, flow: Exclude<ImportFlow, 'scrivener'>): Promise<MarkdownIngestResult> {
    if (flow === 'docx' || flow === 'single') {
      const proseFiles = this.listProseFiles(folderPath);
      const file = proseFiles[0];
      if (!file) return { kind: 'needs-order', reason: 'The book folder contains no manuscript files.' };
      if (flow === 'docx') {
        // .docx is a ZIP — must be read as binary, never through vault.read.
        try {
          const data = await this.plugin.app.vault.readBinary(file);
          return { kind: 'ok', model: ingestDocxFile(file.name, data) };
        } catch (error) {
          if (error instanceof DocxParseError) {
            return { kind: 'needs-order', reason: error.message };
          }
          throw error;
        }
      }
      const content = await this.plugin.app.vault.read(file);
      return { kind: 'ok', model: ingestSingleFile(file.name, content) };
    }

    const source = createObsidianMarkdownSource(this.plugin.app);
    return ingestMarkdownFolder(source, folderPath);
  }

  /**
   * Read and check a Scrivener export (scene files plus its outline CSV). With
   * `importAnyway`, problems become warnings instead of stopping the import.
   */
  ingestScrivener(folderPath: string, options: { importAnyway?: boolean } = {}): Promise<ScrivenerIngestResult> {
    return ingestScrivenerFolder(createObsidianScrivenerSource(this.plugin.app), folderPath, options);
  }

  /**
   * Prose files (md/txt/html/docx) in the book folder — RECURSIVE, because
   * Scrivener exports preserve the binder hierarchy (Book/ACT 1/…). Snapshot
   * folders, per-doc MetaData/Notes sidecars, and TOC.md are excluded.
   */
  private listProseFiles(folderPath: string): TFile[] {
    const root = this.plugin.app.vault.getAbstractFileByPath(normalizePath(folderPath));
    if (!(root instanceof TFolder)) return [];
    const files: TFile[] = [];
    const walk = (folder: TFolder): void => {
      for (const child of folder.children) {
        if (child instanceof TFolder) {
          if (!isSnapshotFolderName(child.name)) walk(child);
        } else if (child instanceof TFile && !isScrivenerAuxiliaryFile(child.name)) {
          files.push(child);
        }
      }
    };
    walk(root);
    // NOTE: .docx participates in the count but only the SINGLE-file path reads
    // it (a mixed folder falls to the md adapter, which reads .md only — the
    // folder-of-docx variant is a later slice).
    const proseExts = new Set(['md', 'txt', 'html', 'htm', 'docx']);
    return files.filter(
      (file) => proseExts.has(file.extension.toLowerCase()) && file.name.toLowerCase() !== 'toc.md'
    );
  }

  /** One structured survey call establishing acts, subplot vocabulary, and scene classification. */
  async survey(model: ManuscriptModel, options: Pick<ExtractOptions, 'signal' | 'onBatchStop' | 'activityJobId'> = {}): Promise<SurveyResult | null> {
    const scenes = flattenScenes(model);
    if (scenes.length === 0) return null;
    // Naming subplots is a whole-book gestalt task — a representative SAMPLE of
    // openings is plenty, and keeping the prompt small (input AND, via the
    // one-field schema, output) is what makes the call reliable on a local model.
    const sampled = sampleEvenly(scenes, 30);
    const checkFailure = (failure: BatchFailure): void => {
      if (options.signal?.aborted) return;
      const reason = new AiBatchGuard().recordFailure(failure);
      if (reason) options.onBatchStop?.({ reason, message: announceBatchStop(reason) });
    };
    const surveyInput = sampled.map((scene) => ({
      opening: openingWords(scene.rawText, 40),
    }));
    try {
      const result = await getAIClient(this.plugin).run({
        feature: 'Onboarding',
        activityJobId: options.activityJobId,
        shouldAbort: () => options.signal?.aborted === true,
        task: 'OnboardingSurvey',
        requiredCapabilities: ['jsonStrict'],
        featureModeInstructions: getOnboardingSurveyInstructions(),
        userInput: buildOnboardingSurveyPrompt(surveyInput),
        returnType: 'json',
        responseSchema: getOnboardingSurveyJsonSchema(),
        providerOverride: this.engineOverride,
        overrides: { ...OVERRIDES },
      });
      if (result.aiStatus !== 'success' || !result.content) {
        checkFailure(result);
        return null;
      }
      const parsed = parseSurveyResult(result.content);
      return parsed.ok ? parsed.value : null;
    } catch (error) {
      // Missing context is optional, but a blocked account stops the book.
      checkFailure(batchFailureFromError(error));
      return null;
    }
  }

  /**
   * Structure-only extraction — no AI. Builds every scene proposal from what
   * the source carried: titles, synopses, mapped metadata (every authored
   * subplot is kept), and acts from a mapped Act column, ACT export folders,
   * or an even split by position. Fields the source did not carry stay empty.
   */
  buildStructureOnlyProposals(model: ManuscriptModel, options: { publishStage?: Stage } = {}): StructureOnlyImport {
    const scenes = flattenScenes(model);
    const starting = getConfiguredActCount(this.plugin.settings, undefined);
    const named = resolveImportActs(scenes, starting);
    const actCount = importedActCount(starting, named.highest, scenes.length);
    const acts = actCount === starting ? named : resolveImportActs(scenes, actCount);
    const proposals: SceneProposal[] = scenes.map((scene, index) => {
      const extraction = deterministicExtraction(scene);
      const frontmatter = buildSceneFrontmatter(extraction, {
        actCount,
        publishStage: options.publishStage,
        carriedMetadata: scene.knownMetadata,
      });
      frontmatter.Act = acts.acts[index];
      return {
        sourceRef: scene.sourceRef,
        title: scene.title ?? titleFromFileName(basename(scene.sourceRef)),
        frontmatter,
        body: scene.rawText,
        flags: [],
        // Carried Character/Place columns feed profile creation like AI names do.
        characters: linkedCharacters(extraction),
        places: linkedPlaces(extraction),
      };
    });
    return { proposals, actSource: acts.source, actCount, highestSourceAct: acts.highest };
  }

  /** A scene's structural act, looked up by sourceRef (split refs fall back to their base file). */
  private sourceActFor(scenes: ManuscriptScene[], sourceRef: string): number | undefined {
    const exact = scenes.find((scene) => scene.sourceRef === sourceRef);
    if (exact) return exact.sourceAct;
    const base = sourceRef.replace(/#\d+$/, '');
    return scenes.find((scene) => scene.sourceRef === base)?.sourceAct;
  }

  async extractScenes(
    model: ManuscriptModel,
    survey: SurveyResult | null,
    options: ExtractOptions = {}
  ): Promise<SceneProposal[]> {
    const scenes = flattenScenes(model);
    const actCount = importedActCount(getConfiguredActCount(this.plugin.settings, undefined), Math.max(0, ...scenes.map((scene) => scene.sourceAct ?? 0)), scenes.length); // SAFE: a scene outside every act folder names no act
    const subplotVocabulary = survey?.subplots ?? []; // SAFE: no survey answers yet means an empty vocabulary, which enforceSubplotVocabulary handles explicitly
    const aiClient = getAIClient(this.plugin);
    const proposals: SceneProposal[] = [];
    const batchGuard = new AiBatchGuard();
    let batchStop: string | null = null;
    const recordFailure = (failure: BatchFailure): void => {
      const reason = batchGuard.recordFailure(failure);
      if (reason) {
        batchStop = announceBatchStop(reason);
        options.onBatchStop?.({ reason, message: batchStop });
      }
    };

    for (let i = 0; i < scenes.length; i++) {
      if (options.signal?.aborted) break;
      const scene = scenes[i];
      // Split scenes carry real titles ("Book I — The gods in council"); only
      // fall back to the filename when the source didn't provide one.
      const title = scene.title ?? titleFromFileName(basename(scene.sourceRef));
      options.onProgress?.(i + 1, scenes.length, title);

      // Resume: a successful proposal from an interrupted run stands as-is.
      const prior = options.reuse?.get(scene.sourceRef);
      if (prior?.frontmatter) {
        proposals.push(prior);
        continue;
      }
      // The run stopped itself: the remaining scenes are listed as failed with
      // the reason, so none goes missing from the review.
      if (batchStop) {
        proposals.push(this.failed(scene, title, batchStop));
        continue;
      }

      try {
        const result = await aiClient.run({
          feature: 'Onboarding',
          activityJobId: options.activityJobId,
          shouldAbort: () => options.signal?.aborted === true,
          task: 'OnboardingScene',
          requiredCapabilities: ['jsonStrict'],
          featureModeInstructions: getOnboardingSceneInstructions(),
          userInput: buildOnboardingScenePrompt({
            body: scene.rawText,
            subplotVocabulary,
            knownMetadata: scene.knownMetadata,
            knownSynopsis: scene.knownSynopsis,
          }),
          returnType: 'json',
          responseSchema: getOnboardingSceneJsonSchema(),
          providerOverride: this.engineOverride,
          overrides: { ...OVERRIDES },
        });
        if (result.aiStatus !== 'success' || !result.content) {
          proposals.push(this.failed(scene, title, result.error || 'No response from the local model.')); // SAFE: the proposal is marked failed either way; this text covers a transport failure that carried no message
          recordFailure({ aiStatus: result.aiStatus, aiReason: result.aiReason });
          continue;
        }
        const parsed = parseSceneExtraction(result.content);
        if (!parsed.ok) {
          proposals.push(this.failed(scene, title, parsed.error));
          recordFailure({ aiStatus: 'rejected', aiReason: 'invalid_response' });
          continue;
        }
        batchGuard.recordSuccess();
        proposals.push({
          sourceRef: scene.sourceRef,
          // Best name wins: the model's short action title ("Leaving home"),
          // else the split/source title, else the filename fallback.
          title: parsed.value.title.length > 0 ? parsed.value.title : title,
          frontmatter: buildSceneFrontmatter(parsed.value, {
            actCount,
            publishStage: options.publishStage,
            subplotVocabulary,
            carriedMetadata: scene.knownMetadata,
          }),
          body: scene.rawText,
          flags: effectiveFlags(parsed.value),
          characters: linkedCharacters(parsed.value),
          places: linkedPlaces(parsed.value),
        });
      } catch (error) {
        proposals.push(this.failed(scene, title, error instanceof Error ? error.message : String(error)));
        // A Stop is not a failure; the loop ends at the top.
        if (!options.signal?.aborted) recordFailure(batchFailureFromError(error));
      }
    }

    // A second Stop can happen before the loop reaches a previously paid scene.
    // Keep those results in manuscript order, without normalizing a partial book.
    if (options.signal?.aborted) {
      for (const scene of scenes.slice(proposals.length)) {
        const prior = options.reuse?.get(scene.sourceRef);
        if (prior?.frontmatter) proposals.push(prior);
      }
      return proposals;
    }

    // The next pass may supply the second scene of an apparent singleton subplot.
    if (batchStop) return proposals;

    // Acts are ORDINAL — scene N can never precede scene N-1's act — so they are
    // computed from position, not asked of the model (which sees one scene at a
    // time and cannot know where it falls): the written sequence divides into
    // actCount contiguous blocks. "Act" also leaves the flag list — it is no
    // longer a guess.
    const written = proposals.filter((proposal) => proposal.frontmatter);
    const acts = resolveActs(written.map((proposal) => this.sourceActFor(scenes, proposal.sourceRef)), actCount);
    written.forEach((proposal, index) => {
      (proposal.frontmatter as Record<string, unknown>).Act = acts[index];
      proposal.flags = proposal.flags.filter((flag) => flag.toLowerCase() !== 'act');
    });

    // Substantial-subplot rule (Eric: a thread needs 2+ scenes): a subplot used
    // by exactly one scene is trivia, not a thread — collapse it into Main Plot.
    const subplotCounts = new Map<string, number>();
    const subplotOf = (proposal: SceneProposal): string => {
      const value = (proposal.frontmatter as Record<string, unknown>).Subplot;
      return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : 'Main Plot';
    };
    for (const proposal of written) {
      const name = subplotOf(proposal);
      subplotCounts.set(name, (subplotCounts.get(name) ?? 0) + 1); // SAFE: first sighting of a subplot starts its tally at 0
    }
    for (const proposal of written) {
      const name = subplotOf(proposal);
      if (name !== 'Main Plot' && subplotCounts.get(name) === 1) {
        (proposal.frontmatter as Record<string, unknown>).Subplot = ['Main Plot'];
      }
    }

    return proposals;
  }

  /**
   * AI scene splitting: for each plan without breaks yet, ask the model where
   * each scene begins (aligned to the argument beats when present) and set the
   * plan's breaks in place. Best-effort and abortable — a failed file is left as
   * the author had it. Skips already-onboarded, single-paragraph, and
   * already-broken files (markers or manual edits win).
   *
   * Returns per-file outcomes keyed by sourceRef so the checkpoint can show
   * exactly which files the AI split and which it could not.
   */
  async proposeSplits(plans: ScenePlan[], options: SplitOptions = {}): Promise<Map<string, 'split' | 'failed' | 'fallback'>> {
    const targets = plans.filter(
      (plan) => plan.paragraphs.length > 1 && plan.breaks.length === 0
    );
    const outcomes = new Map<string, 'split' | 'failed' | 'fallback'>();
    const aiClient = getAIClient(this.plugin);
    const batchGuard = new AiBatchGuard();
    let stopped = false;
    const recordFailure = (failure: BatchFailure): void => {
      const reason = batchGuard.recordFailure(failure);
      if (reason) {
        stopped = true;
        options.onBatchStop?.({ reason, message: announceBatchStop(reason) });
      }
    };
    for (let i = 0; i < targets.length; i++) {
      if (options.signal?.aborted) break;
      const plan = targets[i];
      options.onProgress?.(i + 1, targets.length, plan.baseTitle ?? plan.sourceRef);
      outcomes.set(plan.sourceRef, 'failed');
      // Once the run has stopped itself, the remaining files get the even
      // split below without another AI call.
      if (!stopped) {
        try {
          const result = await aiClient.run({
            feature: 'Onboarding',
            activityJobId: options.activityJobId,
            shouldAbort: () => options.signal?.aborted === true,
            task: 'OnboardingSplit',
            requiredCapabilities: ['jsonStrict'],
            featureModeInstructions: getOnboardingSplitInstructions(),
            userInput: buildOnboardingSplitPrompt({ paragraphs: plan.paragraphs, labels: plan.labels }),
            returnType: 'json',
            responseSchema: getOnboardingSplitJsonSchema(),
            providerOverride: this.engineOverride,
            overrides: { ...OVERRIDES },
          });
          const parsed = result.aiStatus === 'success' && result.content ? parseSplitProposal(result.content) : null;
          if (!parsed) {
            recordFailure({ aiStatus: result.aiStatus, aiReason: result.aiReason });
          } else if (!parsed.ok) {
            recordFailure({ aiStatus: 'rejected', aiReason: 'invalid_response' });
          } else {
            batchGuard.recordSuccess();
            let breaks = breaksFromStarts(parsed.value.starts, plan.paragraphs.length);
            // Hold the split to the file's own argument structure: N section
            // titles = N scenes. An eager model otherwise shatters a chapter
            // into fragments (212 scenes where the arguments say ~90).
            if (plan.labels.length >= 2) {
              breaks = clampBreaksToCount(breaks, plan.labels.length);
            }
            // Scene-size floor: scenes are substantial units, not fragments.
            const timeJumps = plan.labels.length ? [] : breaksFromStarts(parsed.value.timeJumps, plan.paragraphs.length);
            plan.breaks = mergeShortSegments(plan.paragraphs, breaks, MIN_SCENE_CHARS, timeJumps);
            // Adopt AI labels only when the file had no argument beats of its own.
            if (plan.labels.length === 0) {
              // Merging a short scene drops its start. Keep each surviving
              // label attached to its original paragraph, including blanks.
              const { starts, labels } = parsed.value;
              const byStart = new Map(starts.map((start, index) => [start, labels[index]]));
              plan.labels = [0, ...plan.breaks].map(index => byStart.get(index + 1) ?? '');
            }
            outcomes.set(plan.sourceRef, 'split');
          }
        } catch (error) {
          // Best-effort: this file's breaks stay unchanged. A Stop is not a failure.
          if (!options.signal?.aborted) recordFailure(batchFailureFromError(error));
        }
      }
      // The AI couldn't place breaks — never leave a whole book as one scene for
      // the author to hand-break. Fall back to a deterministic even split so it
      // still becomes several scenes; the author refines boundaries if they want.
      if (plan.breaks.length === 0) {
        const fallback = forcedEvenBreaks(plan.paragraphs, FALLBACK_SCENE_CHAR_TARGET);
        if (fallback.length > 0) {
          plan.breaks = fallback;
          outcomes.set(plan.sourceRef, 'fallback');
        }
      }
    }
    return outcomes;
  }

  /**
   * Aggregate linked entities of one kind from scene proposals: distinct name →
   * scene count + the scene bodies it appears in (reading order). Names are
   * already sanitized/capped upstream by linkedCharacters/linkedPlaces.
   */
  private aggregateEntities(
    proposals: SceneProposal[],
    kind: EntityKind
  ): Array<{ name: string; sceneCount: number; bodies: string[] }> {
    const map = new Map<string, { name: string; sceneCount: number; bodies: string[] }>();
    for (const proposal of proposals) {
      if (!proposal.frontmatter) continue;
      const names = kind === 'character' ? proposal.characters : proposal.places;
      for (const name of names) {
        const key = name.toLowerCase();
        const entry = map.get(key) ?? { name, sceneCount: 0, bodies: [] };
        entry.sceneCount += 1;
        if (proposal.body) entry.bodies.push(proposal.body);
        map.set(key, entry);
      }
    }
    return [...map.values()];
  }

  /** Keep whole linked-scene bodies until the grounding char budget is spent. */
  private budgetedExcerpts(bodies: string[]): string[] {
    const out: string[] = [];
    let used = 0;
    for (const body of bodies) {
      if (used >= ENTITY_GROUNDING_CHAR_BUDGET) break;
      const text = body.slice(0, ENTITY_GROUNDING_CHAR_BUDGET - used);
      out.push(text);
      used += text.length;
    }
    return out;
  }

  /**
   * Second AI phase: for each linked Character/Place, generate a grounded role +
   * Summary from ONLY that entity's own scenes (never outside knowledge of the
   * name). Best-effort — a failed, empty, or aborted entity still yields a
   * proposal with blank role/summary so the note is created as a plain scaffold.
   */
  async enrichEntities(
    proposals: SceneProposal[],
    options: EnrichOptions
  ): Promise<EntityProposal[]> {
    const items = options.kinds.flatMap((kind) =>
      this.aggregateEntities(proposals, kind).map((entry) => ({ kind, ...entry }))
    );
    if (items.length === 0) return [];
    // Fast path: create the profile scaffolds with no AI calls.
    if (!options.generateSummaries) {
      return items.map((item) => ({
        kind: item.kind,
        name: item.name,
        sceneCount: item.sceneCount,
        role: '',
        summary: '',
      }));
    }
    const targetWords = Math.max(50, this.plugin.settings.synopsisTargetWords ?? 200); // SAFE: 200 words is the shipped synopsis target; the Math.max floor is the hard minimum
    const aiClient = getAIClient(this.plugin);
    const results: EntityProposal[] = [];
    const batchGuard = new AiBatchGuard();
    let stopped = false;
    const recordFailure = (failure: BatchFailure): void => {
      const reason = batchGuard.recordFailure(failure);
      if (reason) {
        stopped = true;
        options.onBatchStop?.({ reason, message: announceBatchStop(reason) });
      }
    };

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const blank: EntityProposal = { kind: item.kind, name: item.name, sceneCount: item.sceneCount, role: '', summary: '' };
      if (options.signal?.aborted || stopped) {
        // Remaining entities still get created — just as blank scaffolds.
        for (let j = i; j < items.length; j++) {
          const rest = items[j];
          results.push({ kind: rest.kind, name: rest.name, sceneCount: rest.sceneCount, role: '', summary: '' });
        }
        break;
      }
      options.onProgress?.(i + 1, items.length, item.name);
      try {
        const result = await aiClient.run({
          feature: 'Onboarding',
          activityJobId: options.activityJobId,
          shouldAbort: () => options.signal?.aborted === true,
          task: 'OnboardingEntity',
          requiredCapabilities: ['jsonStrict'],
          featureModeInstructions: getOnboardingEntityInstructions(),
          userInput: buildOnboardingEntityPrompt({
            kind: item.kind,
            name: item.name,
            targetWords,
            sceneExcerpts: this.budgetedExcerpts(item.bodies),
          }),
          returnType: 'json',
          responseSchema: getOnboardingEntityJsonSchema(),
          providerOverride: this.engineOverride,
          overrides: { ...OVERRIDES },
        });
        if (result.aiStatus === 'success' && result.content) {
          const parsed = parseEntityEnrichment(result.content);
          if (parsed.ok) {
            batchGuard.recordSuccess();
            results.push({
              ...blank,
              role: item.kind === 'character' ? parsed.value.role : '',
              summary: parsed.value.summary,
            });
            continue;
          }
          recordFailure({ aiStatus: 'rejected', aiReason: 'invalid_response' });
        } else {
          recordFailure({ aiStatus: result.aiStatus, aiReason: result.aiReason });
        }
      } catch (error) {
        // Best-effort: fall through to the blank scaffold. A Stop is not a failure.
        if (!options.signal?.aborted) recordFailure(batchFailureFromError(error));
      }
      results.push(blank);
    }
    return results;
  }

  /**
   * Write accepted proposals into a NEW book folder (source untouched), create
   * profile notes for linked entities, and register the folder as a book.
   */
  async materialize(
    sourceBook: BookProfile,
    proposals: SceneProposal[],
    entityProposals: EntityProposal[]
  ): Promise<MaterializeReport> {
    const vault = this.plugin.app.vault;
    const destFolder = this.destinationFor(sourceBook);
    const overlap = getOverlappingBook(this.plugin.settings.books, destFolder);
    if (overlap) throw new Error(t('ui.onboardingModal.containsRegisteredBook', { title: overlap.title }));
    // Never merge into an existing folder: a second import would collide note
    // by note and register a duplicate book. Block before writing anything.
    if (vault.getAbstractFileByPath(destFolder)) {
      throw new Error(`"${destFolder}" already exists. Rename the book or move that folder, then import again.`);
    }
    await vault.createFolder(destFolder);

    const errors: string[] = [];
    let notesCreated = 0;
    let index = 0;

    for (const proposal of proposals) {
      if (!proposal.frontmatter) continue;
      const sceneFrontmatter = proposal.frontmatter;
      index += 1;
      const noteName = sanitizeFileName(`${String(index).padStart(2, '0')} ${proposal.title || 'Scene'}`); // SAFE: filenames must be non-empty; the index prefix still disambiguates an untitled scene
      const path = normalizePath(`${destFolder}/${noteName}.md`);
      try {
        const file = await vault.create(path, proposal.body ? `\n${proposal.body}\n` : '\n');
        await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter) => {
          const target = frontmatter as Record<string, unknown>;
          for (const [key, value] of Object.entries(sceneFrontmatter)) {
            target[key] = value;
          }
        });
        notesCreated += 1;
        await vault.process(file, (content) => completeImportedScene(content, this.plugin.settings));
      } catch (error) {
        errors.push(`${noteName}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // Entity notes are full Character/Place profiles (Class, Book, Scene Count,
    // optional grounded Summary + header), filed in Character/ and Place/ folders
    // PARALLEL to the book folder — the author-vault convention. Only the kinds
    // the author enabled at Checkpoint 1 are present in entityProposals; an empty
    // list means "scenes only". Craft sections always stay blank.
    const bookTitle = sourceBook.title;
    const stubsCreated = await this.createEntityNotes(destFolder, entityProposals, bookTitle);
    // The acts the scenes were just written in: at least the ones a new book starts with.
    const acts = proposals.map((proposal) => Number(proposal.frontmatter?.Act)).filter(Number.isFinite);
    await addBookToManager(this.plugin, { title: sourceBook.title, sourceFolder: destFolder },
      Math.max(getConfiguredActCount(this.plugin.settings, undefined), ...acts));

    return {
      bookFolder: destFolder,
      notesCreated,
      stubsCreated,
      needsReview: proposals.filter((proposal) => proposal.error || proposal.flags.length > 0),
      errors,
    };
  }

  /** The new book folder an import writes: beside the source, named after the book. */
  destinationFor(book: BookProfile): string {
    return normalizePath(suggestOnboardingFolderName(book.sourceFolder, book.title));
  }

  /** True when the import's destination folder is already taken. */
  destinationExists(book: BookProfile): boolean {
    return this.plugin.app.vault.getAbstractFileByPath(this.destinationFor(book)) !== null;
  }

  private failed(scene: ManuscriptScene, title: string, error: string): SceneProposal {
    return {
      sourceRef: scene.sourceRef,
      title,
      frontmatter: null,
      body: scene.rawText,
      flags: [],
      characters: [],
      places: [],
      error,
    };
  }

  /**
   * Create Character/Place profile notes for linked entities in the entity folder
   * parallel to the book folder. Existing notes are never overwritten. A grounded
   * Summary is written into YAML via processFrontMatter (safe escaping); the role
   * fills the character header line through the scaffold builder.
   */
  private async createEntityNotes(
    bookFolder: string,
    entities: EntityProposal[],
    bookTitle: string
  ): Promise<number> {
    if (entities.length === 0) return 0;
    const vault = this.plugin.app.vault;
    const ensuredFolders = new Set<string>();
    const occupied = new Set(vault.getMarkdownFiles().map(note => note.path.toLowerCase()));
    let created = 0;
    for (const entity of entities) {
      const noteName = sanitizeFileName(entity.name);
      if (!noteName) continue;
      const entityFolder = normalizePath(entityFolderFor(bookFolder, entity.kind));
      if (!ensuredFolders.has(entityFolder)) {
        if (!(vault.getAbstractFileByPath(entityFolder) instanceof TFolder)) {
          try {
            await vault.createFolder(entityFolder);
          } catch {
            // Already exists (race) — fall through and write into it.
          }
        }
        ensuredFolders.add(entityFolder);
      }
      const path = normalizePath(`${entityFolder}/${noteName}.md`);
      if (occupied.has(path.toLowerCase()) || vault.getAbstractFileByPath(path)) continue;
      try {
        const file = await vault.create(
          path,
          buildEntityNoteContent(entity.kind, {
            book: bookTitle,
            sceneCount: entity.sceneCount,
            name: entity.name,
            role: entity.role,
          })
        );
        occupied.add(path.toLowerCase());
        // A pre-existing sibling bio can belong to another book. Never
        // register its filename as an alias for the newly imported character.
        const aliases = entity.kind === 'character' ? entity.aliases?.filter(name =>
          !occupied.has(normalizePath(entityFolder + '/' + name + '.md').toLowerCase())
          && !vault.getAbstractFileByPath(normalizePath(entityFolder + '/' + name + '.md'))
        ) : undefined;
        if ((entity.summary || aliases?.length) && file instanceof TFile) {
          await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter) => {
            const fields = frontmatter as Record<string, unknown>;
            if (entity.summary) fields.Summary = entity.summary;
            if (aliases?.length) fields.aliases = aliases;
          });
        }
        created += 1;
      } catch {
        // A collision or invalid name shouldn't abort the run.
      }
    }
    return created;
  }

  /**
   * Add a book for a folder and make it the timeline's book: how an import's
   * new folder, or a folder that is already a Radial Timeline book, joins
   * Book Manager.
   */
  addBook(fields: Pick<BookProfile, 'title' | 'sourceFolder'>): Promise<BookProfile> {
    return addBookToManager(this.plugin, fields);
  }
}
