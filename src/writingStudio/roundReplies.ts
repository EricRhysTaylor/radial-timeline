import type { StudioItem, StudioReceipt } from './reviewModel';
import { isOpaqueSceneId } from '../utils/sceneIds';

interface Summary {
    id: string;
    item: string;
    round: string;
    version: number;
    title: string;
    question: string | null;
    handle: string;
    sentAt: string;
}
export type Reply = Summary & { quote: string | null; note: string; pasted: boolean };
export type List<T = Summary> = { project: string; scene: string; replies: T[] };
export type Feedback = { folder: string; reviewer: string; items: (StudioItem & { answer: string })[] };
export interface ReaderBridge {
    savedReaderFeedback(input: Feedback): Promise<Record<string, string>>;
    importReaderFeedback(input: Feedback): Promise<StudioReceipt>;
}
const id = (x: unknown) => typeof x === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const optional = (x: unknown) => x === null || typeof x === 'string';

export function validList(x: unknown, scene: string, selected: string | null): x is List {
    if (!record(x) || !id(x.project) || x.scene !== scene || !isOpaqueSceneId(scene) ||
        Object.keys(x).length !== 3 || !Array.isArray(x.replies) ||
        (selected !== null && x.replies.length !== 1)) return false;
    const seen = new Set<string>();
    return x.replies.every(row => {
        if (!record(row) || typeof row.id !== 'string' || !id(row.id) || seen.has(row.id) ||
            !optional(row.question) || !id(row.round) || !id(row.item) || typeof row.version !== 'number' || !Number.isSafeInteger(row.version) ||
            row.version < 1 || typeof row.title !== 'string' || typeof row.handle !== 'string' || !row.handle.trim() ||
            typeof row.sentAt !== 'string' || !Number.isFinite(Date.parse(row.sentAt))) return false;
        seen.add(row.id);
        if (selected === null) return Object.keys(row).length === 8;
        return Object.keys(row).length === 11 && row.id === selected && optional(row.quote)
            && typeof row.note === 'string' && !!row.note.trim() && typeof row.pasted === 'boolean';
    });
}

export function selectedReply(index: List, selected: string, value: unknown): Reply | null {
    if (!validList(value, index.scene, selected) || value.project !== index.project) return null;
    const expected = index.replies.find(row => row.id === selected);
    const found = value.replies[0];
    // validList verified the extra fields on the single selected reply.
    return expected && Object.entries(expected).every(([k, v]) => found[k as keyof Summary] === v)
        ? found as Reply : null;
}

// The index contains no notes. Match every selected receipt, including its
// parent round and revision, before showing a preview or writing to the vault.
export function selectedBatch(index: List, ids: string[], value: unknown): Reply[] | null {
    if (!ids.length || ids.length > 50 || new Set(ids).size !== ids.length ||
        !record(value) || !Array.isArray(value.replies) || value.replies.length !== ids.length) return null;
    const result: Reply[] = [];
    for (const [i, id] of ids.entries()) {
        const row = selectedReply(index, id, { ...value, replies: [value.replies[i]] });
        if (!row || (i && (row.item !== result[0].item || row.round !== result[0].round ||
            row.version !== result[0].version))) return null;
        result.push(row);
    }
    return result;
}

const writing = new Set<string>();

export async function keepBatch(args: {
    preview: Reply[]; folder: string; scene: string; path: string; context: (reply: Reply) => string;
    fresh: () => Promise<Reply[] | null>; current: () => boolean; bridge: ReaderBridge;
}): Promise<{ saved: number; skipped: number; files: string[] } | null> {
    const { preview, folder, scene, path, context, bridge, current } = args;
    if (!current() || writing.has(scene) || !preview.length || preview.length > 50 ||
        new Set(preview.map(row => row.id)).size !== preview.length ||
        preview.some(row => row.item !== preview[0].item || row.version !== preview[0].version ||
            row.round !== preview[0].round)) return null;
    writing.add(scene);
    try {
        const now = await args.fresh();
        if (!now || !current() || preview.length !== now.length || preview.some((row,i) =>
            Object.entries(row).some(([key,value]) => now[i]?.[key as keyof Reply] !== value))) return null;
        const input: Feedback = { folder, reviewer: 'Community readers', items: preview.map(reply => ({
            id: reply.id, sceneId: scene, path, kind: 'comment', tags: [], replacement: '',
            quote: '', note: context(reply), answer: '@' + reply.handle + ' · ' + reply.note,
        })) };
        const existing = await bridge.savedReaderFeedback(input);
        if (!current()) return null;
        const fresh = input.items.filter(item => !existing[item.id]);
        const files = new Set(input.items.map(item => existing[item.id]).filter(Boolean));
        if (fresh.length) {
            const receipt = await bridge.importReaderFeedback({ ...input, items: fresh });
            if (receipt.type !== 'file') return null;
            files.add(receipt.key);
        }
        return { saved: fresh.length, skipped: preview.length - fresh.length, files: [...files] };
    } finally {
        writing.delete(scene);
    }
}
