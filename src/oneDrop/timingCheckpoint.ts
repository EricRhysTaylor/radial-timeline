import { validCast, type CastEdit } from '../manuscriptReview/cast';
import type { App } from 'obsidian';
import type { ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import { parseWhenClock, parseDuration } from '../utils/date';
import { editScene, type ImportEdits } from './importDraft';
import type { DraftTiming } from './draftTiming';

interface Decision { id: number; name: 'When' | 'Duration'; key: string; value: string }
interface Checkpoint { schemaVersion: 1; decisions: Decision[]; cast?: { id: number; edits: CastEdit[] }[] }

/** The vault-local key changes when the source, mapping or reader output changes. No prose goes into storage. */
export async function timingKey(model: ManuscriptModel, mapping: ImportEdits['mapping']): Promise<string | undefined> {
    try {
        const bytes = new TextEncoder().encode(JSON.stringify([model, mapping]));
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        return 'radial-timeline:drop-time:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    } catch { return undefined; } // SAFE: unavailable storage is disclosed in review
}

export function saveTiming(app: App, key: string | undefined, edits?: ImportEdits): boolean {
    if (!key) return false;
    try {
        const decisions: Decision[] = [];
        const cast: NonNullable<Checkpoint['cast']> = [];
        if (edits) for (const [id, scene] of Object.entries(edits.scenes)) {
            if (scene.places?.length) cast.push({ id: Number(id), edits: scene.places });
            if (scene.cast?.length) cast.push({ id: Number(id), edits: scene.cast });
            for (const name of ['When', 'Duration'] as const) {
                const choice = scene[name];
                if (choice) decisions.push({ id: Number(id), name, ...choice });
            }
        }
        const record: Checkpoint = { schemaVersion: 1, decisions, ...(cast.length && { cast }) };
        app.saveLocalStorage(key, decisions.length || cast.length ? record : null);
        return true;
    } catch { return false; } // SAFE: decisions still live in the tab
}

export function resumeTiming(app: App, key: string, edits: ImportEdits, times: DraftTiming[]): ImportEdits | null {
    const record = app.loadLocalStorage(key) as Partial<Checkpoint> | null;
    if (record?.schemaVersion !== 1 || !Array.isArray(record.decisions)) return null;
    let next = edits;
    const included = edits.order.filter(id => !edits.leftOut.includes(id));
    for (const decision of record.decisions) {
        if (!decision || !Number.isInteger(decision.id)) continue;
        const { id, name, key: field, value } = decision;
        if (name !== 'When' && name !== 'Duration') continue;
        const timing = times[included.indexOf(id)];
        if (!timing || !field || timing.keys[name] !== field || typeof value !== 'string') continue;
        if (name === 'When' && (timing.problem || timing.readsOn?.world)) continue;
        if (value && !(name === 'When' ? parseWhenClock(value, true) : parseDuration(value))) continue;
        next = editScene(next, id, { [name]: { key: field, value } });
    }
    if (Array.isArray(record.cast)) for (const row of record.cast) {
        if (row && included.includes(row.id) && Array.isArray(row.edits) && row.edits.length && row.edits.every(validCast)) {
            if (row.edits.every(edit => edit.place)) next = editScene(next, row.id, { places: row.edits });
            else if (row.edits.every(edit => !edit.place)) next = editScene(next, row.id, { cast: row.edits });
        }
    }
    return next === edits ? null : next;
}
