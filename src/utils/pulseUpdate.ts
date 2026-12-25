/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * The Pulse Update property: which of a note's properties is it, and is its
 * value the plugin's own (a flag or a stamp) or the author's words? A run that
 * writes it and everything that reads it ask here, so they always agree.
 */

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

const compact = (key: string) => key.toLowerCase().replace(/[\s_-]/g, '');
const PULSE_UPDATE_NAMES = new Set(PULSE_UPDATE_KEYS.map(compact));

/** A note's properties whose name, in any case or spacing, is Pulse Update or one of its older names. */
export function pulseUpdateKeysIn(fm: Record<string, unknown>): string[] {
    return Object.keys(fm).filter(key => PULSE_UPDATE_NAMES.has(compact(key)));
}

/** How a run writes the date in a stamp, in the language of the author's computer. */
const STAMP_DATE: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
};

/** The stamp a finished run leaves in Pulse Update: "<date and time> by <model>". */
export function pulseStamp(at: Date, attribution: string | null, locale?: string): string {
    return `${at.toLocaleString(locale, STAMP_DATE)} by ${attribution || 'Unknown Model'}`;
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
/** "Claude Opus 4.5", "GPT-5.6 Sol", "Gemini 3.1 Pro Preview", "GPT-5.1 (Latest)", "Gemini 3 Pro (via latest)". */
const MODEL_NAME = `(?:Claude [A-Z][a-z]+ \\d+(?:\\.\\d+)?|(?:GPT|gpt|ChatGPT)-\\d[\\w.]*(?: (?:${MODEL_WORDS}))*|(?:Gemini|Google) (?:\\d+(?:\\.\\d+)?|Pro|Flash)(?: (?:${MODEL_WORDS}))*|[oO]\\d(?: (?:${MODEL_WORDS}))*)`
    + '(?: \\((?:snapshot|via latest|via alias|Latest|[A-Z][a-z]{2} \\d{4} build|\\d{4}-\\d{2}-\\d{2})\\))?';

const STAMP_MODELS = [
    /^Unknown Model$/,
    // Now: a server on the author's computer, or a provider's model and "API".
    /^Local model \S+$/,
    new RegExp(`^${MODEL_NAME} API$`),
    /^(?:Claude|GPT-\d|ChatGPT-\d|Gemini|O\d)[\w.]*(?: [A-Z\d][\w.]*){0,6}(?: \((?:snapshot|via latest|via alias)\))? API$/,
    // Before: the model's name, or its ID as the provider or the local server gives it.
    new RegExp(`^${MODEL_NAME}$`),
    /^(?:[\w.-]+\/)*(?:claude|chatgpt|gpt|gemini|gemma|llama|codellama|tinyllama|mistral|mixtral|ministral|magistral|codestral|devstral|qwen|qwq|phi|deepseek|command-r|granite|falcon|vicuna|hermes|nous-hermes|openhermes|dolphin|solar|zephyr|aya|olmo|smollm|glm|kimi|nemotron)(?=[\w.:@-]*(?:\d|-latest|:))[\w.:@-]*$/i,
    /^o\d(?:-[\w.-]+)?$/,
    /^local-model$/,
    // The AI jobs beta (2026-09 to 2026-12): the app's name for itself and its model.
    new RegExp(`^(?:Claude|Codex|ChatGPT|Gemini|Antigravity)(?: [A-Za-z]+){0,2} · (?:${MODEL_NAME}|[A-Z][a-z]+ \\d+(?:\\.\\d+)?)$`),
    /^local agent$/,
];

/** Whether the part after "by" is a model as some version of the plugin has written it. A person's name is not. */
function isStampModel(model: string): boolean {
    return STAMP_MODELS.some(pattern => pattern.test(model));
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

/**
 * Whether the note's Pulse Update itself, in any letter case, holds the
 * author's words. Then no run writes there: it saves its lines and leaves no stamp.
 */
export function pulseUpdateHoldsWords(fm: Record<string, unknown>): boolean {
    return Object.keys(fm).some(key => key.toLowerCase() === 'pulse update' && !isPulseFlagOrStamp(fm[key]));
}

/** Whether this property, known by its name to be one of Pulse Update's, is the plugin's and not the author's words. */
export function isPulseUpdateKey(fm: Record<string, unknown>, key: string): boolean {
    return key === 'Pulse Update' || isPulseFlagOrStamp(fm[key]);
}

/**
 * The property that is a note's Pulse Update: the real one, else an older name
 * that holds a flag or a stamp. One that holds the author's words is theirs,
 * never Pulse Update. `candidates` are the note's properties to choose from.
 */
export function pulseUpdateKeyOf(fm: Record<string, unknown>, candidates: string[] = pulseUpdateKeysIn(fm)): string | undefined {
    if (Object.prototype.hasOwnProperty.call(fm, 'Pulse Update')) return 'Pulse Update';
    const owned = candidates.filter(key => isPulseUpdateKey(fm, key));
    return PULSE_UPDATE_KEYS.find(key => owned.includes(key)) ?? owned[0];
}
