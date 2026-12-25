/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * The Pulse Update property: which of a note's properties is it, and is its
 * value the plugin's own (a flag or a stamp) or the author's words? A run that
 * writes it and everything that reads it ask here, so they always agree.
 */

import type { RadialTimelineSettings } from '../types';
import { getLocalModelList } from '../ai/localLlm/localModelList';
import { LOCAL_LLM_REVIEW_WARNING } from '../sceneAnalysis/safeWritePolicy';
import { describeAiRunModel, isKnownCloudModel } from './modelResolver';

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

/** The lists a Pulse run saves its lines in. */
export const ANALYSIS_FIELDS = ['previousSceneAnalysis', 'currentSceneAnalysis', 'nextSceneAnalysis'] as const;

/**
 * Whether this property has the name of an analysis list, but the author
 * mapped that name to another field: it is theirs, and no Pulse. The one check
 * for it. The reader (frontmatter.ts) leaves such a property out, so nothing
 * that reads a scene takes it for analysis; a run and a purge ask it too.
 */
export function isMappedAnalysisField(name: string, mappings: Record<string, string> | undefined): boolean {
    return ANALYSIS_FIELDS.some(field => compact(field) === compact(name)) && isMappedElsewhere(name, name, mappings);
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

/** How a run writes the date in a stamp, in the language of the author's computer. */
const STAMP_DATE: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
};

/** What a stamp says after "by" when the run didn't know its model. */
const UNKNOWN_MODEL = 'Unknown Model';

/** The stamp a finished run leaves in Pulse Update: "<date and time> by <model>". */
export function pulseStamp(at: Date, attribution: string | null, locale?: string): string {
    return `${at.toLocaleString(locale, STAMP_DATE)} by ${attribution || UNKNOWN_MODEL}`;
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

type StampSettings = Pick<RadialTimelineSettings, 'aiUpdateTimestamps' | 'pulseStamps' | 'aiSettings'>;
let stampSettings: () => StampSettings = () => ({});

/** Where the saved stamps and the author's local model are read. The plugin sets it once, as it loads. */
export function readStampsFrom(settings: () => StampSettings): void {
    stampSettings = settings;
}

/** Keep the exact text of these stamps. */
export function rememberPulseStamps(settings: StampSettings, stamps: string[]): void {
    settings.pulseStamps = [...new Set([...(settings.pulseStamps ?? []), ...stamps])]; // SAFE: none saved before the first run
}

const spaced = (text: string) => text.replace(/\s+/g, ' ');
/** Each saved time as a stamp has it, by language. Kept, as every scene is checked against every run's time. */
const runDates = new Map<string | undefined, Map<string, string>>();

/** Whether a run in this vault wrote its lines at this date and minute (a run's time is saved since 2026-12-12). */
function isRunDate(date: string): boolean {
    const text = spaced(date);
    const times = Object.values(stampSettings().aiUpdateTimestamps ?? {}).flatMap(({ pulseUpdated }) => pulseUpdated ?? []); // SAFE: no runs yet means no times
    return STAMP_LOCALES.filter(locale => stampDatePattern(locale).test(date)).some(locale => {
        const known = runDates.get(locale) ?? new Map<string, string>();
        runDates.set(locale, known);
        return times.some(iso => {
            if (!known.has(iso)) known.set(iso, spaced(new Date(iso).toLocaleString(locale, STAMP_DATE)));
            return known.get(iso) === text;
        });
    });
}

/**
 * What the AI jobs beta (7.6.3 to 8.10.0, removed 2026-12-11) wrote after "by":
 * the name the author's Claude app gave itself, "Claude app · Opus 5.5", with a
 * Claude model the plugin knows, or "local agent" when it gave none.
 */
function isAiJobClient(name: string): boolean {
    const model = /^Claude app · ([A-Z][a-z]+ \d+(?:\.\d+)?)$/.exec(name)?.[1];
    return name === 'local agent' || (model !== undefined && isKnownCloudModel(`Claude ${model}`));
}

/** Whether the part after "by" is a model the plugin knows by name: a cloud model, a recommended local one, or the author's own in Settings. So is what a run writes when it doesn't know its model, and what the AI jobs beta wrote. */
function isKnownModel(model: string): boolean {
    const local = [stampSettings().aiSettings?.localLlm?.defaultModelId, ...getLocalModelList().models.flatMap(({ get }) => [get.ollama, get.huggingFace])];
    return model === UNKNOWN_MODEL || isKnownCloudModel(model) || isAiJobClient(model) || local.some(id => !!id && (model === id || model === describeAiRunModel('ollama', id)));
}

/**
 * What may follow the minute of a run whose text wasn't saved: a local model's
 * ID, or the path of a model file, which may have spaces but ends at its one file ending.
 */
const MODEL_FILE = '\\.(?:gguf|ggml|bin|safetensors|llamafile)';
const PATH_START = '(?:[/~]|[a-z]:[\\\\/])';
const LOCAL_MODEL = new RegExp(`^Local model (?!${PATH_START}.*${MODEL_FILE}[^\\\\/])(?:[\\w./:@+-]+|${PATH_START}.+${MODEL_FILE})$`, 'i');

/**
 * Whether a value is a stamp a run wrote, and nothing else. The text of every
 * stamp is saved, and the same text is the plugin's in any note: a renamed
 * scene or a copy of it carries it along. A stamp from before that is known by
 * its date and a model the plugin knows, or by the minute a run wrote when a
 * local model the plugin doesn't know follows. Once a stamp of that minute is
 * saved, only its exact text counts. Anything else, a stamp with words added
 * included, is the author's.
 */
export function isPulseStamp(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const saved = stampSettings().pulseStamps ?? []; // SAFE: no runs yet means no saved stamps
    if (saved.includes(value)) return true;
    const by = value.indexOf(' by ');
    if (by <= 0) return false;
    const [date, model] = [value.slice(0, by), value.slice(by + 4)];
    if (isKnownModel(model)) return STAMP_LOCALES.some(locale => stampDatePattern(locale).test(date));
    return LOCAL_MODEL.test(model) && !saved.some(stamp => stamp.startsWith(value.slice(0, by + 4))) && isRunDate(date);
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

/**
 * The note's old Pulse fields of these names, in any case or spacing, that a
 * run or a purge may remove: not one whose name the author mapped, nor one
 * that holds their words. The plugin's own review warning is not theirs.
 */
export function removablePulseFields(fm: Record<string, unknown>, names: string[], mappings: Record<string, string> | undefined): string[] {
    return Object.keys(fm).filter(key => names.some(name => compact(name) === compact(key)) && mappedTargetOf(key, mappings) === undefined
        && (isPulseFlagOrStamp(fm[key]) || fm[key] === LOCAL_LLM_REVIEW_WARNING));
}

/** Whether this property, known by its name to be one of Pulse Update's, is the plugin's and not the author's words. */
export function isPulseUpdateKey(fm: Record<string, unknown>, key: string): boolean {
    return key === 'Pulse Update' || isPulseFlagOrStamp(fm[key]);
}

/** Whether a Pulse value is a flag that is on. */
export const isFlagged = (value: unknown) => value === true || value === 1 || (typeof value === 'string' && /^\s*(?:yes|true|1)\s*$/i.test(value));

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
