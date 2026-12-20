import { sceneBlockText, type SceneBlock } from '../communityShare/sceneReleaseText';
import type { ReviewMark } from './reviewModel';

type Audience = { release_id: string; count: number; revision: string };
export type Reply = { id: string; reader: number; pasted: boolean; text: string };
export type Question = { id: string; scene_id: string; release_id: string; version: number; prompt: string; replies: Reply[] };
export type ReaderList = { project_id: string; audiences: Audience[]; questions: Question[] };

export function isReaderList(input: unknown): input is ReaderList {
    const data = input as ReaderList;
    const id = (v: string) => typeof v === 'string' && /^[a-f0-9-]{36}$/i.test(v);
    const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
    return !!data && id(data.project_id) && Array.isArray(data.audiences) && Array.isArray(data.questions)
        && data.audiences.every(a => a && id(a.release_id) && positive(a.count) && typeof a.revision === 'string' && /^[a-f0-9]{32}$/.test(a.revision))
        && data.questions.every(q => q && id(q.id) && id(q.release_id) && typeof q.scene_id === 'string' && positive(q.version)
            && typeof q.prompt === 'string' && Array.isArray(q.replies) && q.replies.every(r => r && id(r.id) && positive(r.reader)
                && typeof r.pasted === 'boolean' && typeof r.text === 'string' && !!r.text.trim()));
}

// Match whitespace as displayed but count original Unicode code points.
export function readerAnchor(blocks: SceneBlock[], passage: string) {
    const quote = passage.trim().replace(/\s+/g, ' ');
    if (!quote || [...quote].length > 2000) return null;
    const lines = blocks.map(sceneBlockText);
    const raw = lines.join('\n');
    const text = raw.replace(/\s+/g, ' ');
    const start = text.indexOf(quote);
    if (start < 0 || text.indexOf(quote, start + 1) >= 0) return null;
    function original(index: number) {
        let at = index;
        for (const space of raw.matchAll(/\s+/g)) {
            if (space.index >= at) break;
            at += space[0].length - 1;
        }
        let block = 0, offset = at;
        while (offset > lines[block].length) offset -= lines[block++].length + 1;
        return { at, block, offset: [...lines[block].slice(0, offset)].length };
    }
    const a = original(start);
    const b = original(start + quote.length);
    if ([...raw.slice(a.at, b.at)].length > 2000) return null;
    return { start_block: a.block, start_offset: a.offset, end_block: b.block, end_offset: b.offset };
}

export function questionOwner(project: string, question: Question, marks: ReviewMark[]) {
    const matches = marks.flatMap(mark => mark.readerShares?.filter(s => s.project === project && s.id === question.id &&
        s.release === question.release_id && s.version === question.version && mark.sceneId === question.scene_id &&
        s.prompt === question.prompt).map(share => ({ mark, share })) ?? []);
    return matches.length === 1 ? matches[0] : undefined;
}

// A changed answer gets a new task. A retry of the same import recovers
// the same task even if the Studio save was interrupted.
export async function replyKey(questionId: string, reply: Reply) {
    const bytes = new TextEncoder().encode(JSON.stringify([questionId, reply.id, reply.text, reply.pasted]));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), 'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}
