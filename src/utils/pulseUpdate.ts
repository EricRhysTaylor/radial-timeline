/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * The Pulse Update property: which of a note's properties is it, and is its
 * value the plugin's own (a flag or a stamp) or the author's words? A run that
 * writes it and everything that reads it ask here, so they always agree.
 */

import { BUILTIN_MODELS } from '../ai/registry/builtinModels';

/** Every spelling of the Pulse Update property a scene note may carry, current name first. */
export const PULSE_UPDATE_KEYS = [
    'Pulse Update',
    'PulseUpdate',
    'pulseupdate',
    'Beats Update',
    'BeatsUpdate',
    'beatsupdate',
    'Review Update',
    'ReviewUpdate',
    'reviewupdate'
];

/** A property name as the mappings compare it: lower case, with no spaces, underscores or hyphens. */
export const compact = (key: string) => key.toLowerCase().replace(/[\s_-]/g, '');
const PULSE_UPDATE_NAMES = new Set(PULSE_UPDATE_KEYS.map(compact));

/** Every field the author mapped this property name to, in any case or spacing. Two mappings can differ only in letter case. */
function mappedTargetsOf(name: string, mappings: Record<string, string> | undefined): string[] {
    return Object.entries(mappings ?? {}).filter(([mapped]) => compact(mapped) === compact(name)).map(([, field]) => field); // SAFE: no field mappings means no mapped name
}

/** What the author mapped this property name to, if they mapped it: the last such mapping, as the reader has it (frontmatter.ts). */
export function mappedTargetOf(name: string, mappings: Record<string, string> | undefined): string | undefined {
    return mappedTargetsOf(name, mappings).at(-1);
}

/** Whether the author mapped this name to another field. When their mappings disagree it counts, so nothing is written there. */
export function isMappedElsewhere(name: string, field: string, mappings: Record<string, string> | undefined): boolean {
    return mappedTargetsOf(name, mappings).some(target => target !== field);
}

/**
 * A note's properties whose name, in any case or spacing, is Pulse Update, one
 * of its older names, or a name the author mapped to it: the ones a change may
 * write to. A name the author mapped to something else is not, nor one they
 * mapped twice to different fields.
 */
export function pulseUpdateKeysIn(fm: Record<string, unknown>, mappings?: Record<string, string>): string[] {
    return Object.keys(fm).filter(key => !isMappedElsewhere(key, 'Pulse Update', mappings)
        && (mappedTargetOf(key, mappings) !== undefined || PULSE_UPDATE_NAMES.has(compact(key))));
}

const LOCAL_MODEL = 'Local model ';

/** How a run writes the date in a stamp, in the language of the author's computer. */
const STAMP_DATE: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
};

/**
 * The stamp a finished run leaves in Pulse Update: "<date and time> by <model>".
 * A local model's ID can hold spaces. They are written as no-break spaces, so
 * words the author adds after the ID can be told from it.
 */
export function pulseStamp(at: Date, attribution: string | null, locale?: string): string {
    const said = attribution || 'Unknown Model';
    const model = said.startsWith(LOCAL_MODEL) ? LOCAL_MODEL + said.slice(LOCAL_MODEL.length).trim().replace(/\s/g, '\u00a0') : said;
    return `${at.toLocaleString(locale, STAMP_DATE)} by ${model}`;
}

/**
 * Languages a stamp may be in besides this computer's: the note can come from
 * another one through Sync. A stamp in a language not listed is taken for the
 * author's words and stays, which does no harm.
 */
const STAMP_LOCALES = [
    undefined, 'en-US', 'en-GB', 'en-CA', 'en-AU', 'en-NZ', 'en-IE', 'en-IN', 'en-ZA', 'en-SG',
    'de', 'de-AT', 'de-CH', 'es', 'es-MX', 'es-US', 'es-AR', 'fr', 'fr-CA', 'fr-CH', 'fr-BE', 'ja', 'ko', 'zh-CN', 'zh-TW', 'zh-HK', 'th', 'vi',
    'it', 'pt-BR', 'pt-PT', 'nl', 'nl-BE', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'sk', 'hu', 'ro', 'bg', 'el', 'ru', 'uk', 'tr', 'he', 'ar', 'ar-EG', 'fa', 'hi', 'id'
];

const stampDatePatterns = new Map<string | undefined, RegExp>();

/** Exactly the dates `STAMP_DATE` writes in one language: its own month names, day halves and punctuation, any numbers. */
function stampDatePattern(locale: string | undefined): RegExp {
    const known = stampDatePatterns.get(locale);
    if (known) return known;
    const format = new Intl.DateTimeFormat(locale, STAMP_DATE);
    const shapes = new Map<string, Array<Set<string>>>();
    for (let month = 0; month < 12; month++) {
        for (const [day, hour] of [[3, 0], [9, 5], [15, 9], [21, 12], [25, 15], [28, 20]]) {
            const parts = format.formatToParts(new Date(2026, month, day, hour, 5));
            const shape = parts.map(part => part.type).join();
            const slots = shapes.get(shape) ?? parts.map(() => new Set<string>());
            shapes.set(shape, slots);
            parts.forEach(({ type, value }, index) => slots[index].add(/^\p{Nd}+$/u.test(value)
                ? (type === 'year' ? '\\p{Nd}{4}' : '\\p{Nd}{1,2}')
                : value.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+')));
        }
    }
    const pattern = new RegExp(`^(?:${[...shapes.values()].map(slots => slots.map(values => `(?:${[...values].join('|')})`).join('')).join('|')})$`, 'u');
    stampDatePatterns.set(locale, pattern);
    return pattern;
}

/** Words that follow a brand and version in a model's name, over every version of the plugin. */
const MODEL_WORDS = 'Pro|Mini|mini|Nano|Turbo|Flash|Lite|Ultra|Chat|Codex|Preview|Experimental|Exp|Latest|Sol|Luna|Terra|Astra|Argon|Carbon|Hydrogen';
const CLAUDE_NAMES = 'Opus|Sonnet|Haiku|Fable|Instant';
const VERSION = '\\d+(?:\\.\\d+)?';
/** "Claude Opus 4.5", "Claude 3 5 Sonnet 20240620", "GPT-5.6 Sol", "Gemini 3.1 Pro Preview", "GPT-5.1 (Latest)", "Gemini 3 Pro (via latest)". */
const MODEL_NAME = `(?:Claude (?:${CLAUDE_NAMES}) ${VERSION}|Claude \\d(?:[ .]\\d)? (?:${CLAUDE_NAMES})(?: (?:\\d{8}|Latest))?|(?:GPT|gpt|ChatGPT)-${VERSION}o?(?: (?:${MODEL_WORDS}))*|(?:Gemini|Google) (?:${VERSION}|Pro|Flash)(?: (?:${MODEL_WORDS}))*|[oO]\\d(?: (?:${MODEL_WORDS}))*)`
    + '(?: \\((?:snapshot|via latest|via alias|Latest|[A-Z][a-z]{2} \\d{4} build|\\d{4}-\\d{2}-\\d{2})\\))?';

/** Parts of a model's ID after its family: versions, sizes, dates, quantisations and the words makers use. */
const ID_PART = new RegExp('[-_:.@]?(?:\\d+x\\d+b|\\d+bit|\\d+(?:\\.\\d+)*(?:[bkmno](?![a-z]))?|a\\d+b|[evr]\\d+(?:\\.\\d+)*(?:b(?![a-z]))?|i?q\\d+(?:_[a-z\\d]+)*|fp16|bf16|'
    + 'opus|sonnet|haiku|fable|instant|instruct|it|chat|text|base|coder|codex|code|math|vision|vl|omni|audio|thinking|reasoning|reasoner|distill|preview|experimental|exp|latest|'
    + 'pro|plus|max|mini|nano|micro|tiny|small|medium|large|xl|ultra|turbo|flash|lite|air|next|nemo|scout|maverick|super|oss|rl|qat|awq|gptq|gguf|mlx)', 'iy');
const ID_FAMILIES = 'claude|chatgpt|gpt|gemini|gemma|llama|codellama|tinyllama|mistral|mixtral|ministral|magistral|codestral|devstral|qwen|qwq|phi|deepseek|command-r|granite|falcon|vicuna|hermes|nous-hermes|openhermes|dolphin|solar|zephyr|aya|olmo|smollm|glm|kimi|nemotron|nvidia-nemotron|muse-glimmer|mimo|inkling';
const ID_OWNERS = 'models|anthropic|openai|google|meta|meta-llama|mistralai|qwen|microsoft|deepseek|deepseek-ai|nousresearch|lmstudio-community|mlx-community|bartowski|unsloth|ibm|ibm-granite|nvidia|allenai|moonshotai|zai-org|cohere|huggingfacetb';
const ID_START = new RegExp(`^(?:(?:${ID_OWNERS})/)?(?:${ID_FAMILIES})`, 'i');

/** Whether everything from `start` on is parts of a model's ID. Read part by part and never back, so a long value takes no longer than its length. */
function isIdPartsFrom(id: string, start: number): boolean {
    ID_PART.lastIndex = start;
    while (ID_PART.lastIndex < id.length) if (!ID_PART.test(id)) return false;
    return true;
}

/**
 * "claude-sonnet-4-5-20250929", "gpt-4o-mini", "models/gemini-2.5-pro", "qwen2.5:14b-instruct-q4_K_M".
 * Nothing else may follow, so an email address is no ID.
 */
function isModelId(id: string): boolean {
    const start = ID_START.exec(id)?.[0].length;
    return start !== undefined && start < id.length && /\d|latest/i.test(id) && isIdPartsFrom(id, start);
}

const MODEL_FILE = /^[\p{L}\p{N}_. \u00a0+()-]+\.(?:gguf|ggml|safetensors|bin|mlx)$/iu;
const FILE_THEN_MORE = /\.(?:gguf|ggml|safetensors|bin|mlx)[^a-z\d/\\]/i;
const PATH_START = /^(?:~?[\\/]|\.{1,2}[\\/]|[a-z]:[\\/]|file:\/)/i;

/**
 * Whether what follows "Local model " is a model's ID and nothing else: a model
 * file, an ID of a known family, or any name with a tag that is a size or a
 * version ("my-novel-model:8b"). Words joined on with a dash or a comma make it
 * the author's, and so does a name that can't be told from words: in doubt
 * nothing of theirs is replaced.
 */
function isLocalModelId(id: string): boolean {
    if (/[\t\r\n]| [\\/]|[\\/] /.test(id) || FILE_THEN_MORE.test(id)) return false;
    const last = id.slice(Math.max(id.lastIndexOf('/'), id.lastIndexOf('\\')) + 1);
    if (!PATH_START.test(id) && !/^[\w./-]*$/.test(id.slice(0, id.length - last.length))) return false;
    if (MODEL_FILE.test(last)) return true;
    const name = last.replace(/[ \u00a0]/g, '-');
    const tag = /^[\w.-]+:(?=.*(?:\d|latest))/i.exec(last.replace(/\u00a0/g, '-'))?.[0].length;
    return isModelId(name) || (tag !== undefined && isIdPartsFrom(name, tag));
}

const STAMP_MODELS = [
    /^Unknown Model$/,
    // Now: a provider's model and "API". A server on the author's computer: isLocalModelId.
    new RegExp(`^${MODEL_NAME} API$`),
    // Before: the model's name, or its ID as the provider or the local server gives it.
    new RegExp(`^${MODEL_NAME}$`),
    /^o\d(?:-(?:mini|pro|preview|high|medium|low))*(?:-\d{4}-\d{2}-\d{2})?$/,
    /^local-model$/,
    // The AI jobs beta (2026-09 to 2026-12): the app's name for itself and its model.
    new RegExp(`^(?:Claude|Codex|ChatGPT|Gemini|Antigravity)(?: (?:app|App|Code|Codex|CLI|Desktop|Cowork))* · (?:${MODEL_NAME}|(?:${CLAUDE_NAMES}) ${VERSION})$`),
    /^local agent$/,
];
const CURRENT_MODELS = new Set(BUILTIN_MODELS.map(model => `${model.label} API`));

/** Whether the part after "by" is a model as some version of the plugin has written it. A person's name is not. */
function isStampModel(model: string): boolean {
    if (model.startsWith(LOCAL_MODEL)) return isLocalModelId(model.slice(LOCAL_MODEL.length));
    return CURRENT_MODELS.has(model) || isModelId(model) || STAMP_MODELS.some(pattern => pattern.test(model));
}

/**
 * Whether a value is a stamp a run wrote, and nothing else. "Redo by Friday",
 * "Dec 12, 2026, 9:00 AM by Sam" and a stamp the author added words to are the
 * author's.
 */
export function isPulseStamp(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const by = value.indexOf(' by ');
    const date = value.slice(0, by);
    // Cheap first look; every language below writes a four-digit year.
    if (by < 0 || !/\p{Nd}{4}/u.test(date) || !isStampModel(value.slice(by + 4))) return false;
    return STAMP_LOCALES.some(locale => stampDatePattern(locale).test(date));
}

/** Whether a Pulse Update value is a flag or a stamp (or empty), so replacing it loses none of the author's words. */
export function isPulseFlagOrStamp(value: unknown): boolean {
    if (value === null || value === undefined || typeof value === 'boolean' || value === 0 || value === 1) return true;
    if (Array.isArray(value)) return value.length === 0;
    return typeof value === 'string' && (/^\s*(yes|no|true|false|0|1)?\s*$/i.test(value) || isPulseStamp(value));
}

/** Whether Pulse Update itself, in any case or spacing, holds the author's words. */
function pulseUpdateHoldsWords(fm: Record<string, unknown>): boolean {
    return Object.keys(fm).some(key => compact(key) === 'pulseupdate' && !isPulseFlagOrStamp(fm[key]));
}

/** Which of these old Pulse fields a run or a purge may remove: not one whose name the author mapped, nor one that holds their words. */
export function removablePulseFields(fm: Record<string, unknown>, names: string[], mappings: Record<string, string> | undefined): string[] {
    return names.filter(name => name in fm && mappedTargetOf(name, mappings) === undefined && isPulseFlagOrStamp(fm[name]));
}

/** Whether this property, known by its name to be one of Pulse Update's, is the plugin's and not the author's words. */
export function isPulseUpdateKey(fm: Record<string, unknown>, key: string): boolean {
    return key === 'Pulse Update' || isPulseFlagOrStamp(fm[key]);
}

const isFlagged = (value: unknown) => value === true || value === 1 || (typeof value === 'string' && /^\s*(?:yes|true|1)\s*$/i.test(value));

/**
 * The property that is a note's Pulse Update. One that holds the author's
 * words is theirs, so it counts only when it is Pulse Update and no other
 * holds a flag or a stamp. Of the others, a flag that is on comes first, so a
 * scene the author flagged is read as flagged whichever property they used.
 * `candidates` are the note's properties to choose from.
 */
export function pulseUpdateKeyOf(fm: Record<string, unknown>, candidates: string[] = pulseUpdateKeysIn(fm)): string | undefined {
    const owned = candidates.filter(key => isPulseFlagOrStamp(fm[key]));
    const flagged = owned.filter(key => isFlagged(fm[key]));
    const from = flagged.length ? flagged : owned;
    return PULSE_UPDATE_KEYS.find(key => from.includes(key)) ?? from[0] ?? candidates.find(key => key === 'Pulse Update');
}

/**
 * Where a run's stamp goes, or why nothing is free for it, and the properties
 * that hold a flag, a stamp or nothing.
 *
 * It goes in the property the author mapped to Pulse Update, if the
 * note has it, so they can flag the scene there again; else in Pulse Update;
 * else in an older name, where that is all there is. When Pulse Update itself
 * holds words, there is nowhere for the stamp and it is left out. When the
 * author mapped the name Pulse Update to another field, it is not written: the
 * stamp goes in the name they mapped to Pulse Update, added if the note lacks
 * it; else in an older name the note has; else it is left out.
 */
function stampTarget(fm: Record<string, unknown>, mappings?: Record<string, string>): { target?: string; held?: 'words' | 'mapping'; owned: string[] } {
    const keys = pulseUpdateKeysIn(fm, mappings);
    const owned = keys.filter(key => isPulseFlagOrStamp(fm[key]));
    const mappedNames = Object.entries(mappings ?? {}) // SAFE: no field mappings means no mapped property
        .filter(([name, field]) => field === 'Pulse Update' && !isMappedElsewhere(name, field, mappings)).map(([name]) => name);
    const isMapped = (key: string) => mappedNames.some(name => compact(name) === compact(key));
    const target = pulseUpdateKeyOf(fm, owned.filter(isMapped)) ?? owned.find(key => key === 'Pulse Update');
    if (target) return { target, owned };
    if (isMappedElsewhere('Pulse Update', 'Pulse Update', mappings)) {
        const mappedHoldsWords = keys.some(isMapped);
        const free = (mappedHoldsWords ? undefined : mappedNames[0]) ?? pulseUpdateKeyOf(fm, owned);
        return free ? { target: free, owned } : { held: mappedHoldsWords ? 'words' : 'mapping', owned };
    }
    if (pulseUpdateHoldsWords(fm)) return { held: 'words', owned };
    return {
        target: owned.find(key => key.toLowerCase() === 'pulse update')
            ?? (owned.length < keys.length ? undefined : pulseUpdateKeyOf(fm, owned))
            ?? 'Pulse Update',
        owned
    };
}

/**
 * After a finished run: the stamp takes the place of the flag, and every other
 * flag, stamp or empty copy goes, so the scene is not flagged any more. A
 * property that holds the author's words is never touched.
 */
export function stampPulseUpdate(fm: Record<string, unknown>, stamp: string, mappings?: Record<string, string>): void {
    const { target, owned } = stampTarget(fm, mappings);
    for (const key of owned) if (key !== target) delete fm[key];
    if (target) fm[target] = stamp;
}

/** Flag a scene for Pulse, in the property a run would stamp. When none is free nothing is changed, and it says why: the author's words, or their mapping. */
export function flagPulseUpdate(fm: Record<string, unknown>, mappings?: Record<string, string>): 'flagged' | 'words' | 'mapping' {
    const { target, held } = stampTarget(fm, mappings);
    if (!target) return held ?? 'words';
    fm[target] = 'Yes';
    return 'flagged';
}
