/*
 * Gossamer provider-cache window — shared state + formatters.
 *
 * A Gossamer run scores ONE signal but caches the manuscript prefix (see
 * buildUnifiedBeatAnalysisCacheParts). The four signals share that cached
 * corpus, so after the first run completes there is a finite window during
 * which scoring the remaining signals reuses the manuscript instead of
 * re-billing it. This module models that window and is the single source of
 * truth every surface renders from (timeline pill, processing modal, settings
 * preview pill, settings AI table).
 *
 * Doctrine (truth-over-optimism): a window is only built when the provider
 * proved it wrote or read the cache on the run that armed it
 * (`cacheStatus` 'created' | 'hit', which aiClient derives from the
 * provider's own response) — never speculatively. `reuseState` is NOT proof:
 * aiClient marks it 'eligible' before the call whenever the cache delimiter
 * is present, including when the prefix is below the provider minimum and
 * nothing is cached. Gemini reports the real cachedContent expiry;
 * Anthropic/OpenAI don't, so the window is derived from the configured
 * provider TTL counted from the run's return.
 *
 * Refusal interaction (empirical, claude-fable-5 smoke probe 2026-07-19):
 * a refused request (stop_reason 'refusal') does NOT persist a usable cache
 * entry — the probe saw the refused arming call write the prefix but the
 * follow-up re-wrote the full prefix with cache_read=0. Consequence: if
 * signal-1 of a Gossamer run is refused, signals 2–4 pay the full prefix
 * price (no window is armed, which this module already enforces by only
 * building on a real cache engagement). Fable's classifiers refuse
 * degenerate/repetitive input; real manuscript prose cached cleanly (11.7k
 * stable-prefix tokens, full reuse on call 2).
 */
import type { AIProviderId, AIRunAdvancedContext, AIRunRequest, AiSettingsV1 } from '../ai/types';
import { resolveProviderCacheWindowMs } from '../ai/settings/cacheWindows';
import { formatExactUsdCost } from '../ai/cost/estimateCorpusCost';
import type { RadialTimelineSettings } from '../types';
import { getActiveBook } from '../utils/books';
import { resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import { fnv1a32Hex } from '../utils/hash';

export interface GossamerCacheContext {
  bookKey: string;
  provider: AIProviderId;
  modelId: string;
}

export interface GossamerCacheEntry {
  requestFingerprint: string;
  window: GossamerCacheWindow;
}

/** The author-selected book and model, never a vault-wide last-run identity. */
export function getGossamerCacheContext(settings: RadialTimelineSettings): GossamerCacheContext | null {
  const book = getActiveBook(settings);
  const selection = settings.aiSettings
    ? resolveConfiguredSelection(settings.aiSettings, { feature: 'Gossamer' })
    : null;
  if (!book || !selection) return null;
  return {
    bookKey: JSON.stringify([book.id, book.sourceFolder, book.title]),
    provider: selection.model.provider,
    modelId: selection.model.id
  };
}

function cacheContextKey(context: GossamerCacheContext): string {
  return JSON.stringify([context.bookKey, context.provider, context.modelId]);
}

/** Signal rubric/task deliberately excluded: the four signals share this prefix. */
export function fingerprintGossamerCacheRequest(request: AIRunRequest): string {
  return fnv1a32Hex(JSON.stringify([
    request.projectContext, request.featureModeInstructions, request.userInput,
    request.responseSchema, request.returnType
  ]));
}

export function recordGossamerCacheWindow(
  windows: Map<string, GossamerCacheEntry>,
  context: GossamerCacheContext,
  request: AIRunRequest,
  window: GossamerCacheWindow | null,
  nowMs = Date.now()
): void {
  for (const [key, entry] of windows) {
    if (!isGossamerCacheWindowOpen(entry.window, nowMs)) windows.delete(key);
  }
  const key = cacheContextKey(context);
  if (!window) windows.delete(key);
  else windows.set(key, { requestFingerprint: fingerprintGossamerCacheRequest(request), window });
}

/** With a request, verify the current corpus; without one, return historical proof only. */
export function resolveGossamerCacheWindow(
  windows: ReadonlyMap<string, GossamerCacheEntry>,
  context: GossamerCacheContext | null,
  nowMs: number,
  request?: AIRunRequest
): GossamerCacheWindow | null {
  if (!context) return null;
  const entry = windows.get(cacheContextKey(context));
  if (!entry || !isGossamerCacheWindowOpen(entry.window, nowMs)) return null;
  if (request && entry.requestFingerprint !== fingerprintGossamerCacheRequest(request)) return null;
  return entry.window;
}


export type GossamerCacheProvider = 'anthropic' | 'openai' | 'google';

export interface GossamerCacheWindow {
  provider: GossamerCacheProvider;
  modelLabel: string;
  /** Epoch ms when the window was armed (run returned). */
  armedAt: number;
  /** Epoch ms when the provider cache resource lapses. */
  expiresAt: number;
  /** Estimated tokens held in the cached stable prefix, when known. */
  cachedStableTokens?: number;
  /** Whether the arming run created the cache or reused an existing one. */
  cacheStatus?: 'hit' | 'created';
  /**
   * Actual billed cost (USD) of the most recent Gossamer run against this
   * window, derived from the provider's usage payload — a fact, not a
   * projection.
   */
  lastRunCostUSD?: number;
  /**
   * The run's first answer was cut off and asked for again: two paid calls,
   * and `lastRunCostUSD` is their total.
   */
  cutOffAskedAgain?: boolean;
}

const CACHE_PROVIDERS: readonly AIProviderId[] = ['anthropic', 'openai', 'google'];

/**
 * Build a cache window from a completed provider run's advanced context, or
 * null when the provider did not prove a cache write or read this run.
 * `returnedAtMs` is the run's return timestamp (the start of the derived-TTL
 * window). Never call this for an RT in-memory repeat.
 */
export function buildGossamerCacheWindow(
  context: AIRunAdvancedContext | null | undefined,
  returnedAtMs: number,
  aiSettings: AiSettingsV1
): GossamerCacheWindow | null {
  if (!context) return null;
  // Armed only on provider proof that the cache was written or read this run.
  if (context.cacheStatus !== 'created' && context.cacheStatus !== 'hit') return null;
  if (!CACHE_PROVIDERS.includes(context.provider)) return null;
  const provider = context.provider as GossamerCacheProvider;

  let expiresAt: number | null = null;
  if (typeof context.cacheExpiresAt === 'number' && context.cacheExpiresAt > returnedAtMs) {
    // Gemini: authoritative cachedContent resource expiry.
    expiresAt = context.cacheExpiresAt;
  } else {
    // Anthropic/OpenAI: no provider-reported expiry — derive from the
    // configured TTL bound to creation time.
    const ttlMs = resolveProviderCacheWindowMs(provider, aiSettings);
    expiresAt = ttlMs && ttlMs > 0 ? returnedAtMs + ttlMs : null;
  }
  if (!expiresAt || expiresAt <= returnedAtMs) return null;

  const cachedStableTokens = typeof context.cachedStableTokens === 'number'
    && Number.isFinite(context.cachedStableTokens) && context.cachedStableTokens > 0
    ? Math.floor(context.cachedStableTokens)
    : undefined;

  return {
    provider,
    modelLabel: context.modelLabel || '',
    armedAt: returnedAtMs,
    expiresAt,
    cachedStableTokens,
    cacheStatus: context.cacheStatus
  };
}

export function isGossamerCacheWindowOpen(
  window: GossamerCacheWindow | null | undefined,
  nowMs: number
): boolean {
  return !!window && window.expiresAt > nowMs;
}

/**
 * Countdown clock for a still-open window: `MM:SS` under an hour, `H:MM:SS`
 * at or above. Returns null once the window has closed. (Distinct from the
 * Inquiry HH:MM formatter — Gossamer windows are minute-scale, so seconds
 * matter for the "run the next signal now" nudge.)
 */
export function formatGossamerCacheClock(
  window: GossamerCacheWindow | null | undefined,
  nowMs: number
): string | null {
  if (!isGossamerCacheWindowOpen(window, nowMs)) return null;
  const totalSeconds = Math.max(0, Math.ceil((window!.expiresAt - nowMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Short pill label, e.g. `"Cache 10:00"`. Null when the window is closed. */
export function formatGossamerCachePillLabel(
  window: GossamerCacheWindow | null | undefined,
  nowMs: number
): string | null {
  const clock = formatGossamerCacheClock(window, nowMs);
  return clock ? `Cache ${clock}` : null;
}

/**
 * Factual cost report for the most recent run against this window, e.g.
 * `"last run $0.157 · cache hit"`. Reports only the observed billed cost
 * from the usage payload — no projection of future runs. Null when no cost
 * was captured.
 */
export function formatGossamerCacheCostHint(
  window: GossamerCacheWindow | null | undefined
): string | null {
  if (typeof window?.lastRunCostUSD !== 'number' || !Number.isFinite(window.lastRunCostUSD)) {
    return null;
  }
  const cost = formatExactUsdCost(window.lastRunCostUSD);
  // The cache status belongs to the second call only, so it is not shown
  // beside the two calls' total.
  if (window.cutOffAskedAgain) {
    return `last run ${cost} for 2 calls: the first answer was cut off, so it was asked again`;
  }
  const status = window.cacheStatus ? ` · cache ${window.cacheStatus}` : '';
  return `last run ${cost}${status}`;
}
