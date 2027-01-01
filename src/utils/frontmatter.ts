/*
 * Frontmatter utilities - case-insensitive key handling
 */

import { getFrontMatterInfo, parseYaml } from 'obsidian';
import type { RadialTimelineSettings } from '../types/settings';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getBaseKeys } from './yamlTemplateNormalize';
import { isNarrationValue } from './pov';
import { compact, isFlagged, isMappedAnalysisField, isMappedElsewhere, isPulseFlagOrStamp, isPulseStamp, isPulseUpdateKey, mappedTargetOf, pulseUpdateKeyOf, pulseUpdateKeysIn } from './pulseUpdate';

export interface CanonicalAliasConflict {
  canonicalKey: string;
  keys: string[];
}

/**
 * A scene's narration override. `Narration` is canonical; `POV` is the field's
 * old name, read until the author accepts the POV → Narration refactor alert
 * (src/utils/narrationMigration.ts). Narration wins when a scene has both.
 * The POV *character* is never either field: it is the first name in Character.
 */
export const SCENE_NARRATION_KEY = 'Narration';
export const LEGACY_SCENE_POV_KEY = 'POV';
export const SCENE_NARRATION_KEYS = [SCENE_NARRATION_KEY, LEGACY_SCENE_POV_KEY] as const;

let supportedFrontmatterRemapTargetsCache: Set<string> | null = null;

/**
 * Scene fields an author may map a property name onto: the Scene base
 * template's keys, plus `Narration`, which ships in no template because only
 * a scene narrated differently from its book carries it.
 */
function getSupportedFrontmatterRemapTargetSet(): Set<string> {
  if (!supportedFrontmatterRemapTargetsCache) {
    supportedFrontmatterRemapTargetsCache = new Set([
      ...getBaseKeys('Scene', DEFAULT_SETTINGS),
      SCENE_NARRATION_KEY,
    ]);
  }
  return supportedFrontmatterRemapTargetsCache;
}

/**
 * Retired scene fields an existing mapping may still name. They stay valid so
 * the author's mapped property keeps being read until it is migrated, but they
 * are not offered for new mappings.
 */
const LEGACY_REMAP_TARGETS = new Set<string>([LEGACY_SCENE_POV_KEY]);

export function getSupportedFrontmatterRemapTargets(): string[] {
  return [...getSupportedFrontmatterRemapTargetSet()].sort();
}

export function sanitizeFrontmatterMappings(customMappings?: Record<string, string>): Record<string, string> | undefined {
  if (!customMappings) return undefined;

  const sanitized: Record<string, string> = {};
  for (const [rawUserKey, rawCanonicalKey] of Object.entries(customMappings)) {
    const userKey = rawUserKey.trim();
    const canonicalKey = rawCanonicalKey.trim();
    if (!userKey || !canonicalKey) continue;
    if (!getSupportedFrontmatterRemapTargetSet().has(canonicalKey) && !LEGACY_REMAP_TARGETS.has(canonicalKey)) continue;
    sanitized[userKey] = canonicalKey;
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export function getActiveFrontmatterMappings(
  settings: Pick<RadialTimelineSettings, 'enableCustomMetadataMapping' | 'frontmatterMappings'>
): Record<string, string> | undefined {
  if (!settings.enableCustomMetadataMapping) return undefined;
  return sanitizeFrontmatterMappings(settings.frontmatterMappings);
}

function buildFrontmatterKeyMappings(
  customMappings?: Record<string, string>,
  options?: { allowUnsupportedCustomMappings?: boolean }
): Record<string, string> {
  const keyMappings: Record<string, string> = {
    'id': 'ID',
    'class': 'Class',
    'itemtype': 'itemType',
    'plotsystem': 'Plot System',
    'beatmodel': 'Beat Model',
    'beatsupdate': 'Pulse Update',
    'pulseupdate': 'Pulse Update',
    'reviewupdate': 'Pulse Update',
    'publishstage': 'Publish Stage',
    'scenenumber': 'Scene Number',
    'subplot': 'Subplot',
    'character': 'Character',
    'location': 'Location',
    'act': 'Act',
    'date': 'Date',
    'status': 'Status',
    'synopsis': 'Synopsis',
    'context': 'Context',
    'summary': 'Summary',
    'summaryupdate': 'Summary Update',
    'end': 'End',
    'purpose': 'Purpose',
    'description': 'Description',
    'range': 'Range',
    'words': 'Words',
    'totaltime': 'Total Time',
    'supportfiles': 'Support Files',
    'due': 'Due',
    'pendingedits': 'Pending Edits',
    'iteration': 'Iteration',
    'iterations': 'Iteration',
    'revision': 'Iteration',
    'narration': 'Narration',
    'pov': 'POV',
    'duration': 'Duration',
    'type': 'Type',
    'shift': 'Shift',
    'questions': 'Questions',
    'readeremotion': 'Reader Emotion',
    'internal': 'Internal',
    'gossamer1': 'Gossamer1',
    'gossamer2': 'Gossamer2',
    'gossamer3': 'Gossamer3',
    'gossamer4': 'Gossamer4',
    'gossamer5': 'Gossamer5',
    'gossamer6': 'Gossamer6',
    'gossamer7': 'Gossamer7',
    'gossamer8': 'Gossamer8',
    'gossamer9': 'Gossamer9',
    'gossamer10': 'Gossamer10',
    'gossamer11': 'Gossamer11',
    'gossamer12': 'Gossamer12',
    'gossamer13': 'Gossamer13',
    'gossamer14': 'Gossamer14',
    'gossamer15': 'Gossamer15',
    'gossamer16': 'Gossamer16',
    'gossamer17': 'Gossamer17',
    'gossamer18': 'Gossamer18',
    'gossamer19': 'Gossamer19',
    'gossamer20': 'Gossamer20',
    'gossamer21': 'Gossamer21',
    'gossamer22': 'Gossamer22',
    'gossamer23': 'Gossamer23',
    'gossamer24': 'Gossamer24',
    'gossamer25': 'Gossamer25',
    'gossamer26': 'Gossamer26',
    'gossamer27': 'Gossamer27',
    'gossamer28': 'Gossamer28',
    'gossamer29': 'Gossamer29',
    'gossamer30': 'Gossamer30',
    '1beats': '1beats',
    '2beats': '2beats',
    '3beats': '3beats',
    'beats1': 'beats1',
    'beats2': 'beats2',
    'beats3': 'beats3',
    'beatslastupdated': 'Pulse Last Updated',
    'pulselastupdated': 'Pulse Last Updated',
    'when': 'When',
    'timezone': 'Time zone',
    'place': 'Place',
    'scope': 'Scope',
    'book': 'Book',
    'rights': 'Rights',
    'identifiers': 'Identifiers',
    'publisher': 'Publisher'
  };

  const resolvedMappings = options?.allowUnsupportedCustomMappings
    ? customMappings
    : sanitizeFrontmatterMappings(customMappings);
  if (resolvedMappings) {
    for (const [userKey, canonicalKey] of Object.entries(resolvedMappings)) {
      const normalizedKey = userKey.toLowerCase().replace(/[\s_-]/g, '');
      keyMappings[normalizedKey] = canonicalKey;
    }
  }

  return keyMappings;
}

export function canonicalizeFrontmatterKey(key: string, customMappings?: Record<string, string>): string {
  const normalizedKey = key.toLowerCase().replace(/[\s_-]/g, '');
  const keyMappings = buildFrontmatterKeyMappings(customMappings);
  return keyMappings[normalizedKey] || key;
}

/** The name the author's notes use for a canonical key, under their custom mappings. */
export function authorKeyFromMappings(canonical: string, mappings: Record<string, string> | undefined): string {
  return Object.entries(mappings ?? {}).find(([, target]) => target === canonical)?.[0] ?? canonical; // SAFE: no field mappings means the canonical name is used
}

/** The raw property a note uses for a canonical key (any letter case, alias or mapped name), if it has one. */
export function authoredKeyOf(fm: Record<string, unknown>, canonicalKey: string, mappings?: Record<string, string>): string | undefined {
  return canonicalKeysOf(fm, mappings).get(canonicalKey);
}

/** The same raw property the scene reader maps to When, or the mapped When key for a new property. */
export function whenKeyOf(fm: Record<string, unknown>, mappings?: Record<string, string>): string {
  return authoredKeyOf(fm, 'When', mappings) ?? authorKeyFromMappings('When', mappings);
}

/**
 * Template keys a note may always lack. A scene's Time zone ships empty in new
 * scene templates, but an existing scene without one is read on its Place note's
 * zone or the book's home, so no check asks for it and Insert missing never
 * writes it into scenes in bulk (time zones design, 2026-12-11).
 */
const NEVER_MISSING_TEMPLATE_KEYS = new Set(['time zone']);

/**
 * Template keys (other than Class) that the note does not have. A key counts as
 * present under any letter case or spacing, built-in alias, or custom name the
 * author mapped to it, so nothing ever adds a duplicate of a property the author has.
 *
 * It also counts as present when the note already uses the name it would be
 * added under, for something else: a property mapped to Pulse Update that holds
 * the author's words. A field's built-in name the author mapped to another
 * field doesn't count when the field would be added under their own name. Nor
 * can it be added under a name they mapped to another field. That one field is
 * left out, and the rest can go in.
 */
export function findMissingTemplateKeys(
  templateKeys: string[],
  frontmatter: Record<string, unknown> | undefined,
  mappings: Record<string, string> | undefined
): string[] {
  const inUse = new Set(Object.keys(frontmatter ?? {}).map(compact)); // SAFE: a note with no properties uses no names
  const present = new Set(Object.keys(normalizeFrontmatterKeys(frontmatter ?? {}, mappings)).map(compact)); // SAFE: as above
  return templateKeys.filter(key => key.toLowerCase() !== 'class' && !NEVER_MISSING_TEMPLATE_KEYS.has(key.toLowerCase())
    && !present.has(compact(key)) && !inUse.has(compact(authorKeyFromMappings(key, mappings)))
    && !isMappedElsewhere(authorKeyFromMappings(key, mappings), key, mappings));
}

/**
 * The canonical name of each property in a note, by its raw name. Unlike
 * canonicalizeFrontmatterKey it knows the values, so an older Pulse Update
 * name that holds the author's words keeps its own name: it is their property,
 * never renamed, merged or counted as Pulse Update. Nor is a name the author
 * mapped twice, to Pulse Update and to another field.
 */
export function canonicalNamesIn(fm: Record<string, unknown>, customMappings?: Record<string, string>): Map<string, string> {
  const keyMappings = buildFrontmatterKeyMappings(customMappings);
  return new Map(Object.keys(fm).map(key => {
    const canonical = keyMappings[key.toLowerCase().replace(/[\s_-]/g, '')] || key;
    return [key, canonical === 'Pulse Update' && (!isPulseUpdateKey(fm, key) || isMappedElsewhere(key, canonical, customMappings)) ? key : canonical];
  }));
}

/**
 * The same names, for a change that rewrites the note. When Pulse Update holds
 * the author's words, another property with a flag keeps its own name: it is
 * no copy of theirs, and must not be renamed onto it.
 */
export function rewriteNamesIn(fm: Record<string, unknown>, customMappings?: Record<string, string>): Map<string, string> {
  const names = canonicalNamesIn(fm, customMappings);
  if (names.has('Pulse Update') && !isPulseFlagOrStamp(fm['Pulse Update'])) {
    for (const [key, canonical] of names) if (canonical === 'Pulse Update') names.set(key, key);
  }
  return names;
}

/**
 * Whether a property may be respelled to its built-in name. Not one whose name
 * the author mapped, nor to a name they mapped to another field.
 */
export function mayRespell(key: string, canonical: string, mappings: Record<string, string> | undefined): boolean {
  return mappedTargetOf(key, mappings) === undefined && !isMappedElsewhere(canonical, canonical, mappings);
}

/**
 * The note's property that has an older name of this field, when Insert missing
 * may give it the current one. The audit asks the same, so it never reports
 * what Insert can't do. Undefined when the note has the current name or the one
 * the author mapped, or when they mapped either name. Of several old Pulse
 * Update names only the one that is read as Pulse Update counts, and never one
 * that holds the author's words.
 */
export function oldNameToRespell(fm: Record<string, unknown>, canonical: string, mappings: Record<string, string> | undefined): string | undefined {
  const current = [compact(canonical), compact(authorKeyFromMappings(canonical, mappings))];
  const keys = Object.keys(fm);
  if (keys.some(key => current.includes(compact(key)))) return undefined;
  const names = canonicalNamesIn(fm);
  const pulseKey = pulseUpdateKeyOf(fm, pulseUpdateKeysIn(fm, mappings));
  return keys.find(key => names.get(key) === canonical && (canonical !== 'Pulse Update' || key === pulseKey) && mayRespell(key, canonical, mappings));
}

export function findCanonicalAliasConflicts(fm: Record<string, unknown>, customMappings?: Record<string, string>): CanonicalAliasConflict[] {
  const seen = new Map<string, string[]>();
  const names = rewriteNamesIn(fm, customMappings);
  const legacyConflictCanonical = (key: string): string => {
    const normalized = key.toLowerCase().replace(/[\s_-]/g, '');
    if (normalized === 'description' || normalized === 'purpose') return 'Purpose';
    if (normalized === 'synopsis' || normalized === 'context') return 'Context';
    return names.get(key) ?? key;
  };

  for (const key of Object.keys(fm)) {
    if (isOnlyNamedLikeAField(key, names, customMappings)) continue;
    const canonicalKey = legacyConflictCanonical(key);
    const keys = seen.get(canonicalKey) ?? [];
    keys.push(key);
    seen.set(canonicalKey, keys);
  }

  return Array.from(seen.entries())
    .filter(([, keys]) => new Set(keys.map(key => key.toLowerCase())).size > 1)
    .map(([canonicalKey, keys]) => ({ canonicalKey, keys }));
}

const oldStampRank = (value: unknown) => (isPulseStamp(value) ? 2 : isFlagged(value) ? 1 : 0);

/**
 * Whether a property that keeps its own name is a field in name only: the
 * author mapped it to another field and gave the field it is named like another
 * name. Say Status and Pulse Update are named after each other, and Status holds
 * the author's words: it is not Pulse Update, and must not stand in for Status.
 * A note's Class still says what the note is when no other property does.
 * `names` are the note's own (canonicalNamesIn).
 */
export function isOnlyNamedLikeAField(key: string, names: ReadonlyMap<string, string>, mappings: Record<string, string> | undefined): boolean {
  if (!mappings || names.get(key) !== key) return false;
  const field = buildFrontmatterKeyMappings()[compact(key)]
    ?? [...getSupportedFrontmatterRemapTargetSet()].find(target => compact(target) === compact(key));
  if (field === undefined || !isMappedElsewhere(key, field, mappings) || authorKeyFromMappings(field, mappings) === field) return false;
  return field !== 'Class' || [...names].some(([other, canonical]) => other !== key && canonical === 'Class');
}

/**
 * Each canonical name a note has, with the raw property that holds it. When
 * several properties share a canonical name, the first one in the note counts,
 * except for Pulse Update, which has its own order (pulseUpdateKeyOf), and
 * Pulse Last Updated, where a stamp comes before a flag, and both before words.
 */
function canonicalKeysOf(fm: Record<string, unknown>, customMappings?: Record<string, string>): Map<string, string> {
  const names = canonicalNamesIn(fm, customMappings);
  // Mapped to Pulse Update and to another field too: it is read as neither, as nothing writes it.
  const disputed = (key: string) => mappedTargetOf(key, customMappings) === 'Pulse Update' && isMappedElsewhere(key, 'Pulse Update', customMappings);
  const pulseKey = pulseUpdateKeyOf(fm, [...names.keys()].filter(key => names.get(key) === 'Pulse Update' && !disputed(key)));
  const found = new Map<string, string>();
  for (const [key, canonical] of names) {
    // An analysis list's name the author mapped, holding their words: no Pulse.
    if (canonical === key && isMappedAnalysisField(key, customMappings)) continue;
    if (isOnlyNamedLikeAField(key, names, customMappings)) continue;
    if (disputed(key) || (canonical === 'Pulse Update' && key !== pulseKey)) continue;
    const first = found.get(canonical);
    if (first === undefined || (canonical === 'Pulse Last Updated' && oldStampRank(fm[key]) > oldStampRank(fm[first]))) found.set(canonical, key);
  }
  return found;
}

/**
 * Normalize frontmatter keys to canonical case-insensitive format.
 * This allows users to write keys in any case (e.g., "class", "Class", "CLASS")
 * and the code will find them under the canonical name.
 * 
 * Canonical key mappings:
 * - class/CLASS/Class → Class
 * - beat model/Beat Model/BEAT MODEL/BeatModel → Beat Model
 * - pulse update/Pulse Update/PulseUpdate/Beats Update → Pulse Update
 * - publish stage/Publish Stage/PublishStage → Publish Stage
 * - scene number/Scene Number/SceneNumber → Scene Number
 * - etc.
 * 
 * @param fm - The raw frontmatter object
 * @param customMappings - Optional user-defined mappings (User Key -> Canonical Key)
 */
export function normalizeFrontmatterKeys(fm: Record<string, unknown>, customMappings?: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries([...canonicalKeysOf(fm, customMappings)].map(([canonical, key]) => [canonical, fm[key]]));
}

/**
 * Beat-only frontmatter normalization.
 * Keeps legacy `description` confined to the Beat ingest boundary by mapping
 * it directly to canonical `Purpose`.
 */
export function normalizeBeatFrontmatterKeys(fm: Record<string, unknown>, customMappings?: Record<string, string>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  const keyMappings = buildFrontmatterKeyMappings({
    ...(customMappings ?? {}),
    description: 'Purpose'
  }, {
    allowUnsupportedCustomMappings: true
  });

  for (const [key, value] of Object.entries(fm)) {
    const normalizedKey = key.toLowerCase().replace(/[\s_-]/g, '');
    const canonicalKey = keyMappings[normalizedKey] || key;
    if (!(canonicalKey in normalized)) {
      normalized[canonicalKey] = value;
    }
  }

  return normalized;
}

/**
 * Convert an arbitrary frontmatter value to display text.
 * Strings pass through; number/boolean/bigint stringify; objects and arrays
 * JSON-serialize (empty string when unserializable); null/undefined and
 * YAML-impossible types (symbol/function) -> ''.
 */
export function frontmatterValueToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Canonical extraction of the `Summary` frontmatter field as a normalized
 * string. Single source of truth for inquiry/forecast corpus summary text:
 * array -> newline-joined (each element text-coerced); string -> trimmed;
 * null/undefined/missing -> ''; anything else -> frontmatterValueToText(raw).trim().
 */
export function extractSummary(frontmatter: Record<string, unknown>): string {
  const raw = frontmatter['Summary'];
  if (Array.isArray(raw)) return raw.map(value => frontmatterValueToText(value)).join('\n').trim();
  if (typeof raw === 'string') return raw.trim();
  if (raw === null || raw === undefined) return '';
  return frontmatterValueToText(raw).trim();
}

/* ----------------------------------------------------------------------- *
 * Canonical key registry for note types that have undergone field renames.
 *
 * Source of truth for which YAML keys are valid for each note type. Call
 * sites must read these fields through the helpers below — never reach for
 * a string literal like `fm.Synopsis` on a beat note (Beats never had a
 * Synopsis field; Synopsis is the *legacy* Backdrop key migrated to
 * Context). The first entry of each list is the canonical key that current
 * migrations write; remaining entries are legacy keys we still read so
 * un-migrated vaults keep working.
 *
 * Migrations that produced these lists live in
 *   src/utils/yamlBackfill.ts
 *     - runBeatDescriptionToPurposeMigration:  Description -> Purpose
 *     - runBackdropSynopsisToContextMigration: Synopsis    -> Context
 * ----------------------------------------------------------------------- */

export const BEAT_PURPOSE_KEYS = ['Purpose', 'Description', 'description'] as const;
export const BACKDROP_CONTEXT_KEYS = ['Context', 'Synopsis'] as const;
// SCENE_NARRATION_KEYS (Narration, then the legacy POV) is defined at the top of this file.

/**
 * The author's own line for what a canonical beat is in *this* book
 * ("Break into Three" → "Shail enters the tourney; Trisan cracks before the
 * exam"). Purpose is the beat system's generic job; this is the novel's.
 * Never renamed, so there is no legacy ladder — one key.
 */
export const BEAT_IN_THIS_BOOK_KEY = 'In This Book';

/**
 * Typed view of the YAML frontmatter on a Beat note. Lists only the fields
 * code reads directly from raw `fm`. Notably does NOT include `Synopsis`
 * (Beats never had that field; reaching for `fm.Synopsis` on a beat is a
 * bug). For dynamically-named keys (Gossamer1..30 etc.) use index access
 * with explicit narrowing — those are accessed by computed key, not by
 * literal, so the type guard doesn't apply.
 */
export interface BeatFrontmatter {
  Purpose?: string;
  Description?: string;
  description?: string;
  'In This Book'?: string;
  Range?: string;
  Act?: number | string;
  ID?: string;
  'Beat Model'?: string;
  Chapter?: string;
  'Suggest Placement'?: string;
  Class?: string;
}

/**
 * Typed view of the YAML frontmatter on a Backdrop note. Does NOT include
 * a `Description` field — Backdrops use `Context` (canonical) with
 * `Synopsis` as the legacy key.
 */
export interface BackdropFrontmatter {
  Context?: string;
  Synopsis?: string;
  Class?: string;
}

/**
 * Narrow the untyped frontmatter blob from Obsidian's metadataCache to the
 * BeatFrontmatter shape. The cast is documentation of intent — it does not
 * validate. Its real value is making `fm.Synopsis` on a beat-typed fm a
 * compile-time error.
 */
export function asBeatFrontmatter(fm: unknown): BeatFrontmatter | null {
  if (!fm || typeof fm !== 'object') return null;
  return fm;
}

export function asBackdropFrontmatter(fm: unknown): BackdropFrontmatter | null {
  if (!fm || typeof fm !== 'object') return null;
  return fm;
}

/**
 * Canonical extraction of the Beat purpose text. Reads `Purpose` first,
 * then falls back through the legacy keys for un-migrated vaults. Returns
 * undefined when no key holds a non-empty string — never an empty string,
 * never a fabricated default.
 */
export function readBeatPurpose(fm: BeatFrontmatter | null | undefined): string | undefined {
  return readFirstNonEmptyString(fm as Record<string, unknown> | null | undefined, BEAT_PURPOSE_KEYS);
}

/** The author's in-book line for a beat. Same semantics as readBeatPurpose. */
export function readBeatInThisBook(fm: BeatFrontmatter | null | undefined): string | undefined {
  return readFirstNonEmptyString(fm as Record<string, unknown> | null | undefined, [BEAT_IN_THIS_BOOK_KEY]);
}

/** Canonical extraction of the Backdrop context text. Same semantics as readBeatPurpose. */
export function readBackdropContext(fm: BackdropFrontmatter | null | undefined): string | undefined {
  return readFirstNonEmptyString(fm as Record<string, unknown> | null | undefined, BACKDROP_CONTEXT_KEYS);
}

/**
 * A scene's narration override, from normalized scene frontmatter: the first
 * entry of `Narration`, then of the legacy `POV`, that names a mode or count
 * (isNarrationValue). Anything else in those fields, such as the writer's own
 * `Narration: Read by Jim Dale` or a character's name in `POV`, is not an
 * override and is skipped. Undefined when no entry is one.
 */
export function readSceneNarration(fm: Record<string, unknown> | null | undefined): string | undefined {
  if (!fm) return undefined;
  for (const key of SCENE_NARRATION_KEYS) {
    const raw = fm[key];
    const entries = Array.isArray(raw) ? raw : [raw];
    for (const entry of entries) {
      const text = frontmatterValueToText(entry).trim();
      if (isNarrationValue(text)) return text;
    }
  }
  return undefined;
}

/**
 * The writer's text in a scene's `Narration` field when the timeline reads no
 * narration override from the scene (readSceneNarration), so the scene follows
 * its book: a character's name carried over from `POV`, say. Empty when the
 * field is absent or empty, or when the scene has a narration value.
 */
export function readUnrecognizedNarration(fm: Record<string, unknown> | null | undefined): string[] {
  if (!fm || readSceneNarration(fm) !== undefined) return [];
  const raw = fm[SCENE_NARRATION_KEY];
  const entries = Array.isArray(raw) ? raw : [raw];
  return entries
    .map(entry => frontmatterValueToText(entry).trim())
    .filter(text => text.length > 0);
}

function readFirstNonEmptyString(
  fm: Record<string, unknown> | null | undefined,
  keys: readonly string[]
): string | undefined {
  if (!fm) return undefined;
  for (const key of keys) {
    const value = fm[key];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return undefined;
}

/**
 * Parse a note's frontmatter the way the manuscript exporter does.
 *
 * Deliberately does NOT apply user key mappings. `SceneDataService` builds a
 * TimelineItem's `rawFrontmatter` with `normalizeFrontmatterKeys(fm, mappings)`,
 * so a vault using custom metadata mapping shows the timeline a renamed field
 * (`MyAct` → `Act`) that the export never sees — the export reads each file's
 * own frontmatter text and normalizes casing only.
 *
 * Anything that must reproduce export behaviour — the Part marker migration
 * above all — has to read through here rather than through the metadata cache,
 * or it will plan structure the export would not emit.
 */
export function extractFrontmatterObject(content: string): Record<string, unknown> | null {
  try {
    const fmInfo = getFrontMatterInfo(content);
    const fmText = (fmInfo as { frontmatter?: string }).frontmatter;
    if (!fmText) return null;
    const yaml: unknown = parseYaml(fmText);
    if (!yaml || typeof yaml !== 'object' || Array.isArray(yaml)) return null;
    return normalizeFrontmatterKeys(yaml as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** The properties an edit removes or changes in this note, as the note has them: what its recovery copy holds. */
export function fieldsChangedBy(fm: Record<string, unknown>, edit: (copy: Record<string, unknown>) => void): Record<string, unknown> {
  const after = { ...fm };
  edit(after);
  return Object.fromEntries(Object.entries(fm).filter(([key, value]) => !(key in after) || after[key] !== value));
}
