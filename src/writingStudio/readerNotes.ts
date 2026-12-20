import { sceneBlockText, type SceneBlock } from '../communityShare/sceneReleaseText';
import type { ReviewMark } from './reviewModel';

type Person = { id: string; handle: string };
type Audience = { release_id: string; people: Person[]; revision: string };
export type Reply = {
    stamp: string; unread: boolean;
    id: string; handle: string; pasted: boolean; text: string; prompt: string;
    parent_id: string | null; revision: string | null; waiting: string | null;
};
export type Question = { id: string; scene_id: string; release_id: string; version: number; prompt: string; recipients: string[]; replies: Reply[] };
export type ReaderList = { project_id: string; audiences: Audience[]; questions: Question[] };

export function isReaderList(input: unknown): input is ReaderList {
    const data = input as ReaderList;
    const id = (v: string) => typeof v === 'string' && /^[a-f0-9-]{36}$/i.test(v);
    const revision = (v: string) => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);
    const text = (v: string) => typeof v === 'string' && !!v.trim();
    return !!data && id(data.project_id) && Array.isArray(data.audiences) && Array.isArray(data.questions)
        && data.audiences.every(a => a && id(a.release_id) && revision(a.revision) && Array.isArray(a.people)
            && a.people.length && a.people.every(p => p && id(p.id) && text(p.handle))
            && new Set(a.people.map(p => p.id)).size === a.people.length
            && new Set(a.people.map(p => p.handle)).size === a.people.length)
        && data.questions.every(q => q && id(q.id) && id(q.release_id) && text(q.scene_id) && Number.isSafeInteger(q.version)
            && q.version > 0 && text(q.prompt) && Array.isArray(q.recipients) && q.recipients.every(text)
            && Array.isArray(q.replies) && q.replies.every(r => r && id(r.id) && id(r.stamp) && typeof r.unread === 'boolean' && text(r.handle) && q.recipients.includes(r.handle)
                && text(r.text) && text(r.prompt) && typeof r.pasted === 'boolean' && (r.parent_id === null || id(r.parent_id))
                && (r.revision === null || revision(r.revision)) && (r.waiting === null || text(r.waiting))));
}

// Only the checked project reader keys go on the wire. Each row owns its selection.
export function chosenReaders(people: Person[], selected: string[]) {
    if (!selected.length || new Set(selected).size !== selected.length ||
        selected.some(key => !people.some(person => person.id === key))) return null;
    return [...selected];
}

export function readReceipt(question: Question, reply: Reply) {
    return { question_id: question.id, id: reply.id, stamp: reply.stamp };
}

export function followRequest(project: string, question: Question, reply: Reply, prompt: string) {
    if (!question.replies.includes(reply) || !reply.revision || reply.waiting || !prompt.trim() || [...prompt.trim()].length > 500) return null;
    return { action: 'studio_follow', project_id: project, question_id: question.id, parent_id: reply.id,
        revision: reply.revision, prompt: prompt.trim() };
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
