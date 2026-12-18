import { t } from '../i18n';
import { readFrontmatterText, applyFrontmatterEdits, replaceValueEdit, yamlKey, type TextEdit } from '../utils/frontmatterText';
import { isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { type ManuscriptMarker, readMarker } from '../markers/model';

export const noteClasses = ['Marker', 'Sketch', 'Scene'] as const;
export type NoteClass = typeof noteClasses[number];
export type Tracking = 'off' | 'open' | 'resolved';
export interface Thread {
    key: string;
    tracking: Tracking;
    review?: string;
    /** Scene chosen when resolving. Null means deliberately resolved without a payoff. */
    payoff?: string | null;
    links: string[];
    excluded: string[];
}
export interface Adoption {
    marker: ManuscriptMarker;
    id: string;
    path: string;
    markdown: string;
    complete: boolean;
}
export interface Continuity {
    schemaVersion: 1;
    threads: Thread[];
    adoptions: Adoption[];
}
export function emptyContinuity(): Continuity {
    return { schemaVersion: 1, threads: [], adoptions: [] };
}

function check(ok: unknown): asserts ok {
    if (!ok) throw new Error(t('designer.invalid'));
}
function distinct(ids: string[]): boolean {
    return new Set(ids).size === ids.length;
}
export function readContinuity(raw: string): Continuity {
    const parsed: unknown = JSON.parse(raw);
    check(parsed && typeof parsed === 'object' && 'schemaVersion' in parsed && 'threads' in parsed && 'adoptions' in parsed);
    const data = parsed as Continuity; // SAFE: validate the version, every entry and identity uniqueness before returning.
    check(data?.schemaVersion === 1 && Array.isArray(data.threads) && Array.isArray(data.adoptions));
    for (const row of data.threads) {
        check(typeof row?.key === 'string' && (isOpaqueSceneId(row.key) || /^plot:.+/.test(row.key)));
        check(['off', 'open', 'resolved'].includes(row.tracking));
        check(row.review === undefined || typeof row.review === 'string');
        check(row.payoff == null || (typeof row.payoff === 'string' && isOpaqueSceneId(row.payoff)));
        check(Array.isArray(row.links) && Array.isArray(row.excluded));
        const ids = [...row.links, ...row.excluded];
        check(ids.every(id => typeof id === 'string' && isOpaqueSceneId(id) && id !== row.key) && distinct(ids));
    }
    for (const item of data.adoptions) {
        check(typeof item?.id === 'string' && isOpaqueSceneId(item.id) && typeof item.complete === 'boolean');
        check(item.marker && typeof item.marker === 'object' && typeof item.marker.id === 'string');
        readMarker(JSON.stringify(item.marker), item.marker.id + '.json');
        check(typeof item.path === 'string' && item.path.endsWith('.md') && typeof item.markdown === 'string');
    }
    check(distinct(data.threads.map(x => x.key)) && distinct(data.adoptions.map(x => x.marker.id)) && distinct(data.adoptions.map(x => x.id)));
    return data;
}
export function threadFor(data: Continuity, key: string): Thread {
    return data.threads.find(x => x.key === key) ?? { key, tracking: 'off', links: [], excluded: [] };
}
export function toggleConnection(thread: Thread, id: string, inherited: boolean): Thread {
    const field = inherited ? 'excluded' : 'links';
    const list = thread[field];
    const next = { ...thread, [field]: list.includes(id) ? list.filter(x => x !== id) : [...list, id] };
    if (id === thread.payoff && (inherited ? !list.includes(id) : list.includes(id))) next.payoff = null;
    return next;
}

export interface Idea { id: string; text: string; line: string }
export function inbox(raw: string): Idea[] {
    const result: Idea[] = [];
    for (const line of raw.split(/\r?\n/)) {
        const match = /^- (.+) \^idea-([a-zA-Z0-9-]+)$/.exec(line);
        if (match) result.push({ text: match[1], id: match[2], line });
    }
    check(distinct(result.map(x => x.id)));
    return result;
}
export function addIdea(raw: string, text: string, id: string): string {
    check(text.trim() && !/[\r\n]/.test(text) && /^[a-zA-Z0-9-]+$/.test(id));
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const result = raw + (raw && !raw.endsWith('\n') ? eol : '') + '- ' + text.trim() + ' ^idea-' + id + eol;
    inbox(result);
    return result;
}
export function removeIdea(raw: string, idea: Idea): string {
    check(inbox(raw).some(i => i.line === idea.line));
    return raw.replace(/[^\r\n]+(?:\r?\n|$)/g, line => line.replace(/\r?\n$/, '') === idea.line ? '' : line);
}

export function noteFields(raw: string): Record<string, unknown> {
    const text = readFrontmatterText(raw);
    check(text);
    check(text.fields.filter(f => /^(id|scene[ _-]?id)$/i.test(f.key)).length <= 1);
    return Object.fromEntries(text.fields.map(f => [f.key, f.value]));
}

/** Change only the requested scalar, even for drafts with custom YAML, comments and CRLF. */
export function reviseNote(raw: string, classKey: string, previous: NoteClass, expectedId: string | undefined,
    newId: string, change: { kind?: NoteClass; act?: { key: string; value: number; before: unknown } }): string {
    const text = readFrontmatterText(raw);
    check(text);
    const fields = noteFields(raw);
    const find = (key: string) => text.fields.find(f => f.key.toLowerCase() === key.toLowerCase());
    const field = find(classKey);
    check(field && typeof field.value === 'string' && field.value.trim().toLowerCase() === previous.toLowerCase());
    check(readSceneId(fields) === expectedId && isOpaqueSceneId(newId) && (!expectedId || expectedId === newId));
    const edits: TextEdit[] = [];
    const lines: string[] = [];
    if (!expectedId) {
        check(!text.fields.some(f => /^(id|scene[ _-]?id)$/i.test(f.key)));
        lines.push('ID: ' + newId);
    }
    if (change.kind && change.kind !== previous) edits.push(replaceValueEdit(text, field, change.kind));
    if (change.act) {
        const act = find(change.act.key);
        check(!act || act.value === null || ['number', 'string'].includes(typeof act.value));
        check(act?.value === change.act.before);
        if (act) edits.push(replaceValueEdit(text, act, String(change.act.value)));
        else lines.push(yamlKey(change.act.key) + ': ' + change.act.value);
    }
    if (lines.length) edits.push({ start: 0, end: 0, text: lines.join(text.newline) + text.newline });
    return applyFrontmatterEdits(text, edits);
}
