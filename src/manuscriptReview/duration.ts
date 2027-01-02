import type { CastEdit } from './cast';
import { planCast } from './castWrite';
import { canonicalizeFrontmatterKey, authorKeyFromMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { readFrontmatterText, frontmatterValues, applyFrontmatterEdits, type FrontmatterText } from '../utils/frontmatterText';
import { getBaseKeys } from '../utils/yamlTemplateNormalize';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { parseDuration, parseWhenClock } from '../utils/date';
import { readSceneId } from '../utils/sceneIds';
import { sha256Hex } from '../utils/sha256';

export type Mapping = Record<string, string> | undefined;

export function validSpan(value: string): boolean {
    const ms = parseDuration(value);
    return /^\d+(?:\.\d+)?[ \t]*[a-z]+$/i.test(value) && ms !== null && ms > 0 && Number.isFinite(ms);
}

/** Only unambiguous, top-level scalar fields can be edited. Preserve source spelling. */
export function durationKey(text: FrontmatterText, mapping: Mapping, kind: 'Duration' | 'When' = 'Duration'): string | null {
    const matches = (name: string) => text.fields.filter(field => canonicalizeFrontmatterKey(field.key, mapping) === name);
    const fields = matches(kind);
    const field = fields[0];
    const key = field?.key ?? authorKeyFromMappings(kind, mapping);
    if (fields.length > 1 || matches('When').length > 1 || matches('Class').length !== 1 ||
        text.fields.filter(f => /^(?:id|scene[ _-]?id)$/i.test(f.key) || canonicalizeFrontmatterKey(f.key, mapping) === 'ID').length > 1 ||
        Object.values(mapping ?? {}).filter(name => name === kind).length > 1 ||
        canonicalizeFrontmatterKey(key, mapping) !== kind || /[\r\n]/.test(key)) return null;
    // A remapped key cannot take over an existing When, ID or another canonical field.
    const canonical = canonicalizeFrontmatterKey(key);
    if (canonical !== kind && (canonical !== key || getBaseKeys('Scene', DEFAULT_SETTINGS).includes(key))) return null;
    if (field) {
        const raw = text.raw.slice(field.colonEnd, field.valueEnd);
        if (field.anchored || /[\r\n]|^\s*[!&*|>]/.test(raw) ||
            (field.value !== null && typeof field.value !== 'string' && typeof field.value !== 'number')) return null;
    }
    return key;
}

export interface Selection {
    path: string;
    id: string | null;
    before: string;
    revision: number;
    context: string;
    value: string;
    cast?: CastEdit[];
    when?: true;
    /** Timing evidence reviewed before a change to Place or When. */
    impact?: string;
}

/** A reversible edit. No scene body or copy of the note is persisted. */
export interface Change extends Selection {
    key: string;
    offset: number;
    original: string;
    replacement: string;
    after: string;
    absent: boolean;
    afterContext?: string;
}

export function planProperty(content: string, choice: Selection, mapping: Mapping): Change | null {
    if (!choice.cast) return planDuration(content, choice, mapping);
    try { return planCast(content, choice, mapping); }
    catch { return null; } // SAFE: unsupported YAML must never produce an edit
}

export function validDate(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(value) && !!parseWhenClock(value, true);
}

export function planDuration(content: string, choice: Selection, mapping: Mapping): Change | null {
    if (!(choice.when ? validDate(choice.value) : validSpan(choice.value)) || sha256Hex(content) !== choice.before) return null;
    const text = readFrontmatterText(content);
    if (!text) return null;
    const key = durationKey(text, mapping, choice.when ? 'When' : 'Duration');
    if (!key) return null;
    const fm = normalizeFrontmatterKeys(frontmatterValues(text), mapping);
    if ((readSceneId(fm) ?? null) !== choice.id || String(fm.Class).toLowerCase() !== 'scene') return null;
    const field = text.fields.find(row => row.key === key);
    let start = text.raw.length;
    let end = start;
    const name = /^[\p{L}][\p{L}\d _-]*$/u.test(key) ? key : JSON.stringify(key);
    let replacement = name + ': ' + (choice.when ? JSON.stringify(choice.value) : choice.value) + text.newline;
    if (field) {
        start = field.valueStart;
        end = field.valueEnd;
        const previous = text.raw.slice(start, end);
        const quote = /^["']/.test(previous) ? previous[0] : choice.when ? '"' : '';
        if (start === end) start = end = field.colonEnd;
        replacement = (start === field.colonEnd ? ' ' : '') + quote + choice.value + quote;
    }
    const result = applyFrontmatterEdits(text, [{ start, end, text: replacement }]);
    const updated = readFrontmatterText(result);
    if (!updated || result === content) return null;
    const expected = { ...frontmatterValues(text), [key]: choice.value };
    if (JSON.stringify(frontmatterValues(updated)) !== JSON.stringify(expected)) return null;
    return { ...choice, key, offset: text.open.length + start, original: text.raw.slice(start, end),
        absent: !field, replacement, after: sha256Hex(result) };
}

/** Regenerate the forward edit even on restore. A stale or damaged record grants no other edit. */
export function checkedEdit(current: string, change: Change, mapping: Mapping, undo: boolean): string | null {
    const { offset, original, replacement, before, after } = change;
    if (sha256Hex(current) !== (undo ? after : before)) return null;
    const initial = undo ? current.slice(0, offset) + original + current.slice(offset + replacement.length) : current;
    const verified = planProperty(initial, change, mapping);
    if (!verified || verified.after !== after || verified.key !== change.key || verified.offset !== offset ||
        verified.original !== original || verified.replacement !== replacement || verified.absent !== change.absent) return null;
    return undo ? initial : initial.slice(0, offset) + replacement + initial.slice(offset + original.length);
}
