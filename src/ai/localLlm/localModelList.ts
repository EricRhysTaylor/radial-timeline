import bundledLocalModelsFile from '../../../scripts/models/local-models.json';
import type { LocalLlmCapabilityTier } from './capabilityInference';

/**
 * The local models Radial Timeline recommends: `scripts/models/local-models.json`.
 * Bundled at build time and refreshed from `main` (see aiClient.refreshLocalModels),
 * like pricing.json. Plan: docs/engineering/plans/local-model-curation-plan.md.
 *
 * Origin (developerCountry, baseCountry) is a fact, never a rating: no code
 * path treats one country differently from another.
 */
export const LOCAL_MODEL_LIST_SCHEMA = 'rt-local-models/1';
export const LOCAL_MEMORY_TIERS_GB = [32, 64, 128, 256, 512] as const;
export type LocalMemoryTierGB = typeof LOCAL_MEMORY_TIERS_GB[number];
/** Stands for a model the list doesn't know, in the Developer country filter. */
export const UNKNOWN_COUNTRY = 'unknown';

export type LocalModelStrength = 'allFeatures' | 'prose' | 'longContext' | 'structured' | 'light';
export type LocalModelEditorialistFit = 'good' | 'fair' | 'not-recommended';
export type LocalModelEvidence = 'tested' | 'researched';

export interface LocalModelEntry {
    id: string;
    name: string;
    developer: string;
    developerCountry: string;
    baseCountry: string;
    license: string;
    params: { totalB: number; activeB: number | null };
    contextNative: number;
    memoryGB: number;
    tier: Exclude<LocalLlmCapabilityTier, 0>;
    strengths: LocalModelStrength[];
    editorialist: LocalModelEditorialistFit;
    evidence: LocalModelEvidence;
    testedOn?: string;
    /** When we last tested it: `YYYY-MM-DD`, or `YYYY-MM` when only the month is on record. Present exactly when tested. */
    lastTested?: string;
    match: string[];
    get: { ollama?: string; huggingFace: string };
    recommendedFor: Array<{ tierGB: LocalMemoryTierGB; rank: number }>;
    released: string;
    added: string;
    source: string;
}

export interface LocalModelList {
    updated: string;
    models: LocalModelEntry[];
}

const STRENGTHS: readonly LocalModelStrength[] = ['allFeatures', 'prose', 'longContext', 'structured', 'light'];
const EDITORIALIST_FITS: readonly LocalModelEditorialistFit[] = ['good', 'fair', 'not-recommended'];
const EVIDENCE: readonly LocalModelEvidence[] = ['tested', 'researched'];
const COUNTRY_CODE = /^[A-Z]{2}$/;
const TESTED_DATE = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A real calendar date or month in `YYYY-MM-DD` or `YYYY-MM` form. */
function isTestedDate(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = TESTED_DATE.exec(value);
    if (!match) return false;
    const [year, month, day] = [Number(match[1]), Number(match[2]), match[3] ? Number(match[3]) : 1];
    if (month < 1 || month > 12 || day < 1) return false;
    return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** "Dec 3, 2026", or "Jul 2026" when only the month is on record. Same in every locale, like the rest of this panel. */
export function formatLastTested(value: string): string {
    const match = TESTED_DATE.exec(value);
    if (!match) return value;
    const month = MONTHS[Number(match[2]) - 1];
    return match[3] ? `${month} ${Number(match[3])}, ${match[1]}` : `${month} ${match[1]}`;
}

const isString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

function parseEntry(raw: unknown): LocalModelEntry | null {
    if (!raw || typeof raw !== 'object') return null;
    const entry = raw as Record<string, unknown>;
    const params = entry.params as Record<string, unknown> | undefined;
    const get = entry.get as Record<string, unknown> | undefined;
    const tier = entry.tier;
    if (!isString(entry.id) || !isString(entry.name) || !isString(entry.developer) || !isString(entry.license)) return null;
    if (!isString(entry.developerCountry) || !COUNTRY_CODE.test(entry.developerCountry)) return null;
    if (!isString(entry.baseCountry) || !COUNTRY_CODE.test(entry.baseCountry)) return null;
    if (!params || !isPositive(params.totalB) || !(params.activeB === null || isPositive(params.activeB))) return null;
    if (!isPositive(entry.contextNative) || !isPositive(entry.memoryGB)) return null;
    if (tier !== 1 && tier !== 2 && tier !== 3 && tier !== 4) return null;
    if (!Array.isArray(entry.strengths) || !entry.strengths.every(s => (STRENGTHS as readonly unknown[]).includes(s))) return null;
    if (!(EDITORIALIST_FITS as readonly unknown[]).includes(entry.editorialist)) return null;
    if (!(EVIDENCE as readonly unknown[]).includes(entry.evidence)) return null;
    if (entry.evidence === 'tested' && (!isString(entry.testedOn) || !isTestedDate(entry.lastTested))) return null;
    if (entry.evidence !== 'tested' && entry.lastTested !== undefined) return null;
    if (!Array.isArray(entry.match) || !entry.match.length || !entry.match.every(isString)) return null;
    if (!get || !isString(get.huggingFace) || !(get.ollama === undefined || isString(get.ollama))) return null;
    if (!Array.isArray(entry.recommendedFor) || !entry.recommendedFor.length) return null;
    const recommendedFor = entry.recommendedFor.map(pick => pick as Record<string, unknown>);
    if (!recommendedFor.every(pick => (LOCAL_MEMORY_TIERS_GB as readonly unknown[]).includes(pick.tierGB) && isPositive(pick.rank))) return null;
    if (!isString(entry.released) || !isString(entry.added) || !isString(entry.source)) return null;
    return {
        id: entry.id,
        name: entry.name,
        developer: entry.developer,
        developerCountry: entry.developerCountry,
        baseCountry: entry.baseCountry,
        license: entry.license,
        params: { totalB: params.totalB, activeB: params.activeB },
        contextNative: entry.contextNative,
        memoryGB: entry.memoryGB,
        tier,
        strengths: entry.strengths.filter((strength): strength is LocalModelStrength => (STRENGTHS as readonly unknown[]).includes(strength)),
        editorialist: entry.editorialist as LocalModelEditorialistFit,
        evidence: entry.evidence as LocalModelEvidence,
        testedOn: isString(entry.testedOn) ? entry.testedOn : undefined,
        lastTested: isTestedDate(entry.lastTested) ? entry.lastTested : undefined,
        match: entry.match.map(normalizeLocalModelName),
        get: { ollama: get.ollama, huggingFace: get.huggingFace },
        recommendedFor: recommendedFor.map(pick => ({ tierGB: pick.tierGB as LocalMemoryTierGB, rank: pick.rank as number })),
        released: entry.released,
        added: entry.added,
        source: entry.source
    };
}

/**
 * Parse `local-models.json`. A wrong schema stamp, a malformed entry or a
 * repeated id makes the whole file unusable: a partial list would recommend
 * the wrong models for some memory sizes without saying so.
 */
export function parseLocalModelFile(payload: unknown): { list: LocalModelList | null; problem?: string } {
    if (!payload || typeof payload !== 'object') return { list: null, problem: 'not an object' };
    const file = payload as Record<string, unknown>;
    if (file.schema !== LOCAL_MODEL_LIST_SCHEMA) return { list: null, problem: `schema is not ${LOCAL_MODEL_LIST_SCHEMA}` };
    if (!isString(file.updated) || !/^\d{4}-\d{2}-\d{2}$/.test(file.updated) || !Array.isArray(file.models) || !file.models.length) {
        return { list: null, problem: 'missing updated date (YYYY-MM-DD) or models' };
    }
    const models: LocalModelEntry[] = [];
    const ids = new Set<string>();
    for (const [index, raw] of file.models.entries()) {
        const entry = parseEntry(raw);
        if (!entry) return { list: null, problem: `entry ${index} is malformed` };
        if (ids.has(entry.id)) return { list: null, problem: `id ${entry.id} appears twice` };
        ids.add(entry.id);
        models.push(entry);
    }
    return { list: { updated: file.updated, models } };
}

function loadBundled(): LocalModelList {
    const { list, problem } = parseLocalModelFile(bundledLocalModelsFile);
    if (!list) throw new Error(`scripts/models/local-models.json is invalid: ${problem}`);
    return list;
}

const BUNDLED_LIST = loadBundled();
let currentList: LocalModelList = BUNDLED_LIST;

export function getLocalModelList(): LocalModelList {
    return currentList;
}

/**
 * A list from `main` (or its cache) replaces the bundled one whole, unless the
 * bundled one is newer: a plugin update can ship a fix a day-old cache lacks.
 * Dates are `YYYY-MM-DD`, so they compare as text. Returns whether it was used.
 */
export function useRemoteLocalModelList(list: LocalModelList): boolean {
    if (list.updated < BUNDLED_LIST.updated) return false;
    currentList = list;
    return true;
}

/** Test hook: back to the list that shipped with the plugin. */
export function resetLocalModelListForTests(): void {
    currentList = BUNDLED_LIST;
}

/**
 * One spelling for comparing model names. Servers name the same model many
 * ways: `qwen3.8:27b` (Ollama), `Qwen/Qwen3.8-27B` (Hugging Face),
 * `…/Qwen3.8-27B-MLX-4bit` (LM Studio's file path). Keep the last path part,
 * lower-case it, and turn separators into hyphens.
 */
export function normalizeLocalModelName(modelId: string): string {
    const leaf = modelId.trim().split(/[\\/]/).pop() ?? ''; // SAFE: split always returns one part; the default only satisfies the type
    return leaf.toLowerCase().replace(/[\s:_]+/g, '-');
}

/**
 * The list entry an installed model belongs to, or null. The longest matching
 * pattern wins, so `qwen3.5-397b` is never taken for a shorter `qwen3.5` entry.
 */
export function matchLocalModel(modelId: string, list: LocalModelList = currentList): LocalModelEntry | null {
    const name = normalizeLocalModelName(modelId);
    if (!name) return null;
    let best: { entry: LocalModelEntry; length: number } | null = null;
    for (const entry of list.models) {
        for (const pattern of entry.match) {
            if (name.includes(pattern) && (!best || pattern.length > best.length)) {
                best = { entry, length: pattern.length };
            }
        }
    }
    return best?.entry ?? null;
}

/**
 * The memory size whose picks fit this computer: the largest size at or
 * below its memory. A computer below 32 GB gets the 32 GB picks.
 */
export function memoryTierForGB(memoryGB: number): LocalMemoryTierGB {
    // macOS reports a 64 GB Mac as slightly under 64 GiB; round to whole gigabytes first.
    const rounded = Math.round(memoryGB);
    let tier: LocalMemoryTierGB = LOCAL_MEMORY_TIERS_GB[0];
    for (const candidate of LOCAL_MEMORY_TIERS_GB) {
        if (rounded >= candidate) tier = candidate;
    }
    return tier;
}

export function isLocalMemoryTier(value: unknown): value is LocalMemoryTierGB {
    return (LOCAL_MEMORY_TIERS_GB as readonly unknown[]).includes(value);
}

/** True when the Developer country filter hides this model's developer or its base weights. */
export function isHiddenByCountry(entry: LocalModelEntry | null, hiddenCountries: readonly string[]): boolean {
    if (!hiddenCountries.length) return false;
    if (!entry) return hiddenCountries.includes(UNKNOWN_COUNTRY);
    return hiddenCountries.includes(entry.developerCountry) || hiddenCountries.includes(entry.baseCountry);
}

/** Every country in the list, for the filter's checklist; sorted by code so no country leads by design. */
export function listDeveloperCountries(list: LocalModelList = currentList): Array<{ code: string; count: number }> {
    const counts = new Map<string, number>();
    for (const entry of list.models) {
        for (const code of new Set([entry.developerCountry, entry.baseCountry])) {
            counts.set(code, (counts.get(code) ?? 0) + 1); // SAFE: counter; a first country counts from zero
        }
    }
    return [...counts.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([code, count]) => ({ code, count }));
}

export interface LocalModelRecommendations {
    tierGB: LocalMemoryTierGB;
    picks: LocalModelEntry[];
    /** The filter removed this size's first pick; the panel says so. */
    firstPickHidden: boolean;
}

const MAX_PICKS = 3;

/**
 * Up to three models for a memory size, in the list's order, after the
 * Developer country filter. When the filter leaves fewer than three, picks
 * from the next smaller sizes fill in: they fit too.
 */
export function recommendLocalModels(
    tierGB: LocalMemoryTierGB,
    hiddenCountries: readonly string[],
    list: LocalModelList = currentList
): LocalModelRecommendations {
    const rankedFor = (size: LocalMemoryTierGB): LocalModelEntry[] => list.models
        .map(entry => ({ entry, pick: entry.recommendedFor.find(pick => pick.tierGB === size) }))
        .filter((item): item is { entry: LocalModelEntry; pick: { tierGB: LocalMemoryTierGB; rank: number } } => !!item.pick)
        .sort((left, right) => left.pick.rank - right.pick.rank || left.entry.id.localeCompare(right.entry.id))
        .map(item => item.entry);

    const own = rankedFor(tierGB);
    const firstPickHidden = own.length > 0 && isHiddenByCountry(own[0], hiddenCountries);
    const picks: LocalModelEntry[] = [];
    const smallerSizes = LOCAL_MEMORY_TIERS_GB.filter(size => size < tierGB).reverse();
    for (const size of [tierGB, ...smallerSizes]) {
        for (const entry of rankedFor(size)) {
            if (picks.length >= MAX_PICKS) break;
            if (isHiddenByCountry(entry, hiddenCountries) || picks.some(pick => pick.id === entry.id)) continue;
            picks.push(entry);
        }
        if (picks.length >= MAX_PICKS) break;
    }
    return { tierGB, picks, firstPickHidden };
}
