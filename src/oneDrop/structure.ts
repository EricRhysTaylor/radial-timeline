import { flattenScenes, type ManuscriptModel, type ManuscriptScene } from '../onboarding/adapters/manuscriptModel';
import type { DraftBook, ImportEdits } from './importDraft';
import { t } from '../i18n';

export const structureText = (key: string, vars?: Record<string, string | number>) => t('ui.reviewStructure.' + key, vars);

/** Half-open offsets into the immutable reader output. Never look up a passage by its text. */
interface Part { source: number; from: number; to: number }
export interface Structure { parts: Record<number, Part[]>; nextId: number }

export function partsFor(edits: ImportEdits, id: number, input: ManuscriptScene[]): Part[] {
    return edits.structure?.parts[id] ?? [{ source: id, from: 0, to: input[id].rawText.length }];
}

export function original(edits: ImportEdits, id: number): number {
    return edits.structure?.parts[id]?.[0].source ?? id;
}

function separator(previous: Part | undefined, part: Part): string {
    return !previous || (previous.source === part.source && previous.to === part.from) ? '' : '\n\n';
}

export function materialize(parts: Part[], input: ManuscriptScene[]): string {
    return parts.map((p, i) => separator(parts[i - 1], p) + input[p.source].rawText.slice(p.from, p.to)).join('');
}

/** Preserve whitespace, even when a repeated paragraph is the chosen boundary. */
export function paragraphs(body: string) {
    const offsets = [0];
    for (const match of body.matchAll(/\r?\n(?:[ \t]*\r?\n)+/g)) {
        const at = match.index + match[0].length;
        if (at < body.length && /\S/.test(body.slice(offsets[offsets.length - 1], at))) offsets.push(at);
    }
    return offsets.map((at, i) => {
        const text = body.slice(at, offsets[i + 1]).trim();
        const suggest = i > 0 && (/^(?:(?:the )?(?:next|following) (?:morning|day|night|evening|week|year)|(?:\d+|one|two|three|four|five|six|several|a) (?:hours?|days?|weeks?|months?|years?) later|meanwhile|elsewhere|chapter\s+[\divxlcdm]+\b|#{1,4}\s)/i.test(text) || /^(?:\*\s*){3,}$/.test(body.slice(offsets[i - 1], at).trim()));
        return { at, text, suggest };
    }).filter(p => p.text);
}

/** Split the interval list, leaving any authored paragraph separator with its first half. */
function partition(parts: Part[], offset: number): [Part[], Part[]] | null {
    let cursor = 0;
    for (const [i, part] of parts.entries()) {
        const start = cursor + separator(parts[i - 1], part).length;
        if (i && offset === start) return [parts.slice(0, i), parts.slice(i)];
        cursor = start + part.to - part.from;
        if (offset > start && offset < cursor) {
            const at = part.from + offset - start;
            return [[...parts.slice(0, i), { ...part, to: at }], [{ ...part, from: at }, ...parts.slice(i + 1)]];
        }
    }
    return null;
}

function pinned(edits: ImportEdits, book: DraftBook) {
    const scenes = { ...edits.scenes };
    for (const scene of book.scenes) scenes[scene.id] = { ...scenes[scene.id], act: scene.act };
    let index = 0;
    const order = edits.order.map(id => edits.leftOut.includes(id) ? id : book.scenes[index++].id);
    return { scenes, order };
}

export function splitDraft(model: ManuscriptModel, edits: ImportEdits, book: DraftBook, id: number, offset: number): ImportEdits | null {
    const input = flattenScenes(model);
    const index = book.scenes.findIndex(s => s.id === id);
    const scene = book.scenes[index];
    if (!scene) return null;
    const body = book.proposals[index].body;
    const parts = partsFor(edits, id, input);
    if (materialize(parts, input) !== body || !paragraphs(body).slice(1).some(p => p.at === offset)) return null;
    const halves = partition(parts, offset);
    if (!halves || halves.some(half => !materialize(half, input).trim())) return null;
    const child = edits.structure?.nextId ?? input.length;
    const { scenes, order } = pinned(edits, book);
    order.splice(order.indexOf(id) + 1, 0, child);
    scenes[child] = {
        act: scene.act, chapter: '', title: structureText('continuation', { title: scene.title }),
        ...(scenes[id].subplots && { subplots: scenes[id].subplots })
    };
    return { ...edits, scenes, order, structure: { nextId: child + 1,
        parts: { ...edits.structure?.parts, [id]: halves[0], [child]: halves[1] } } };
}

/** No join can silently choose between incompatible scene properties or cross an exclusion group. */
export function joinDraft(model: ManuscriptModel, edits: ImportEdits, book: DraftBook, id: number,
    groups: readonly { scenes: number[] }[]): ImportEdits | null {
    const index = book.scenes.findIndex(s => s.id === id);
    const first = book.scenes[index];
    const second = book.scenes[index + 1];
    if (!first || !second || first.act !== second.act || second.chapter && second.chapter !== first.chapter) return null;
    const input = flattenScenes(model);
    const left = partsFor(edits, id, input);
    const right = partsFor(edits, second.id, input);
    const sources = [...left, ...right].map(p => p.source);
    if (groups.some(group => sources.some(s => group.scenes.includes(s)) && !sources.every(s => group.scenes.includes(s)))) return null;
    const data = (source: number) => JSON.stringify([input[source].knownMetadata, input[source].sourceAct]);
    if (sources.some(s => data(s) !== data(sources[0]))) return null;
    const other = edits.scenes[second.id];
    if (other?.cast?.length || other?.places?.length || other?.When || other?.Duration || other?.synopsis ||
        (other?.title !== undefined && other.title !== structureText('continuation', { title: first.title }))) return null;
    const a = book.proposals[index].frontmatter ?? {};
    const b = book.proposals[index + 1].frontmatter ?? {};
    if (Object.entries(b).some(([key, value]) => value != null && value !== '' && JSON.stringify(a[key]) !== JSON.stringify(value))) return null;
    const { scenes, order } = pinned(edits, book);
    delete scenes[second.id];
    const parts = { ...edits.structure?.parts, [id]: [...left, ...right] };
    delete parts[second.id];
    return { ...edits, scenes, order: order.filter(s => s !== second.id),
        structure: { nextId: edits.structure?.nextId ?? input.length, parts } };
}

/** Account for every extracted character exactly once, including explicitly excluded scenes. */
export function verifiedStructure(input: ManuscriptScene[], edits: ImportEdits, book: DraftBook): boolean {
    const excluded = new Set(edits.leftOut);
    const sourceStatus = new Map<number, boolean>();
    const accounted = input.map((): Part[] => []);
    const included = new Set(edits.order);
    if (included.size !== edits.order.length) return false;
    for (const id of edits.order) {
        if (!input[id] && !edits.structure?.parts[id]) return false;
        const parts = partsFor(edits, id, input);
        if (!parts.length) return false;
        for (const p of parts) {
            if (!input[p.source] || !Number.isInteger(p.from) || !Number.isInteger(p.to) ||
                p.from < 0 || p.from > p.to || p.to > input[p.source].rawText.length) return false;
            const omit = excluded.has(id);
            if (sourceStatus.has(p.source) && sourceStatus.get(p.source) !== omit) return false;
            sourceStatus.set(p.source, omit);
            accounted[p.source].push(p);
        }
    }
    if (!accounted.every((ranges, i) => {
        const sorted = ranges.sort((a, b) => a.from - b.from);
        return sorted.length && sorted.every((r, j) => r.from === (j ? sorted[j - 1].to : 0)) &&
            sorted[sorted.length - 1].to === input[i].rawText.length;
    })) return false;
    for (const id of edits.leftOut) if (!included.delete(id)) return false;
    return included.size > 0 && book.proposals.length === included.size && book.scenes.length === included.size &&
        book.scenes.every(({ id }, i) => included.delete(id) &&
            input[original(edits, id)].sourceRef === book.proposals[i].sourceRef &&
            materialize(partsFor(edits, id, input), input) === book.proposals[i].body);
}
