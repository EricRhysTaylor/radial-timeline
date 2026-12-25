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

// One local task for one explicit selection. The original quotation is evidence
// about that version, never an instruction to anchor or edit the current draft.
export async function keepReply(args: {
    preview: Reply; folder: string; scene: string; path: string; context: string;
    fresh: () => Promise<Reply | null>; current: () => boolean; bridge: ReaderBridge;
}): Promise<StudioReceipt | null> {
    const { preview, folder, scene, path, context, bridge, current } = args;
    if (!current()) return null;
    const input: Feedback = { folder, reviewer: 'Community readers', items: [{
        id: preview.id, sceneId: scene, path, kind: 'comment', tags: [], replacement: '',
        quote: '', note: context, answer: '@' + preview.handle + ' · ' + preview.note,
    }] };
    const saved = await bridge.savedReaderFeedback(input);
    if (!current()) return null;
    const now = await args.fresh();
    if (!now || !current() || Object.entries(preview).some(([key, value]) => now[key as keyof Reply] !== value)) return null;
    if (saved[preview.id]) return { type: 'file', key: saved[preview.id] };
    return bridge.importReaderFeedback(input);
}
