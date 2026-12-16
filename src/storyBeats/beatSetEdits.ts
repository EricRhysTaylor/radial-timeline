import type { BeatSetEdits } from '../types/settings';
import { toBeatMatchKey } from '../utils/beatsInputNormalize';

export const BEAT_SET_EDITS_SCHEMA = 1;

function emptyEdits(): BeatSetEdits {
    return { schema: BEAT_SET_EDITS_SCHEMA, deletedNoteKeys: [], renamedFrom: {} };
}

function isEmpty(edits: BeatSetEdits): boolean {
    return edits.deletedNoteKeys.length === 0 && Object.keys(edits.renamedFrom).length === 0;
}

/** Read stored edits. Anything that is not schema 1 is dropped. Empty edits are undefined. */
export function normalizeBeatSetEdits(raw: unknown): BeatSetEdits | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const value = raw as Partial<BeatSetEdits>;
    if (value.schema !== BEAT_SET_EDITS_SCHEMA) return undefined;
    const deletedNoteKeys = Array.isArray(value.deletedNoteKeys)
        ? [...new Set(value.deletedNoteKeys.filter((key): key is string => typeof key === 'string' && key.length > 0))]
        : [];
    const renamedFrom: Record<string, string> = {};
    if (value.renamedFrom && typeof value.renamedFrom === 'object') {
        for (const [key, path] of Object.entries(value.renamedFrom)) {
            if (key && typeof path === 'string' && path.length > 0) renamedFrom[key] = path;
        }
    }
    const edits: BeatSetEdits = { schema: BEAT_SET_EDITS_SCHEMA, deletedNoteKeys, renamedFrom };
    return isEmpty(edits) ? undefined : edits;
}

function noteKey(path: string): string {
    return toBeatMatchKey((path.split('/').pop() ?? '').replace(/\.md$/i, ''));
}

/**
 * A beat was renamed from `oldKey` to `newKey`. Remember the note it matched:
 * the note it matched by name, or, when it matched none because of an earlier
 * rename, the note from before that rename. So the first note is kept through
 * every later rename.
 */
export function recordBeatRename(
    edits: BeatSetEdits | undefined,
    change: { oldKey: string; newKey: string; matchedNotePath?: string }
): BeatSetEdits | undefined {
    const next = normalizeBeatSetEdits(edits) ?? emptyEdits();
    const { oldKey, newKey } = change;
    if (!newKey || newKey === oldKey) return isEmpty(next) ? undefined : next;
    const notePath = change.matchedNotePath ?? next.renamedFrom[oldKey];
    delete next.renamedFrom[oldKey];
    if (notePath && noteKey(notePath) !== newKey) next.renamedFrom[newKey] = notePath;
    else delete next.renamedFrom[newKey];
    return isEmpty(next) ? undefined : next;
}

/** The beat with this key matches a note again (renamed back, or the note was renamed). */
export function clearBeatRename(edits: BeatSetEdits | undefined, beatKey: string): BeatSetEdits | undefined {
    const next = normalizeBeatSetEdits(edits);
    if (!next || !(beatKey in next.renamedFrom)) return next;
    delete next.renamedFrom[beatKey];
    return isEmpty(next) ? undefined : next;
}

/**
 * A beat was deleted from the set. Gossamer skips the notes it matched: by its
 * name, by name now, and the note it matched before a rename.
 */
export function recordBeatDelete(
    edits: BeatSetEdits | undefined,
    deleted: { beatKey: string; matchedNotePaths: string[] }
): BeatSetEdits | undefined {
    const next = normalizeBeatSetEdits(edits) ?? emptyEdits();
    const keys = new Set(next.deletedNoteKeys);
    if (deleted.beatKey) keys.add(deleted.beatKey);
    for (const path of deleted.matchedNotePaths) keys.add(noteKey(path));
    const renamedPath = next.renamedFrom[deleted.beatKey];
    if (renamedPath) keys.add(noteKey(renamedPath));
    delete next.renamedFrom[deleted.beatKey];
    keys.delete('');
    next.deletedNoteKeys = [...keys];
    return isEmpty(next) ? undefined : next;
}
