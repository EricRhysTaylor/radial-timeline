import type { BookDesignerTemplate, BookDesignerSceneAssignment } from '../types/settings';
import { safeTitle, shortTitle, splitNumberPrefix } from '../utils/noteTitle';
import { splitTemplateFields } from '../utils/templateMerge';
import { compareManuscriptTitles } from '../utils/sceneHelpers';
import { readSharedChapterTitle } from '../utils/timelineChapters';
import { yamlScalar } from '../utils/frontmatterText';
import { generateSceneContent } from '../utils/sceneGenerator';
import { ensureReferenceIdTemplateFrontmatter } from '../utils/sceneIds';

export type BuilderDraft = Omit<BookDesignerTemplate, 'targetPath' | 'targetBookId' | 'createdAt'> & {
    entryKind: 'Sketch' | 'Scene';
};
export type BuilderEntry = BookDesignerSceneAssignment & {
    number: number; name: string; subplot: string; titled: boolean;
    chapter?: BuilderChapter;
    opensChapter?: boolean;
};

export type BuilderChapter = {
    start: number; number: number; title: string; folder?: string; titled?: boolean;
};

export function layoutDraft(layout: BookDesignerTemplate): BuilderDraft {
    const { id, name, templateType, scenesToGenerate, targetRangeMax, timeIncrement, generateBeats } = layout;
    return {
        id, name, templateType, scenesToGenerate, targetRangeMax, timeIncrement, generateBeats,
        numberByAct: layout.numberByAct,
        chapterStarts: activeStarts(layout)?.slice(),
        entryKind: layout.entryKind ?? 'Scene', // SAFE: all pre-9.1 layouts generated scenes
        selectedActs: [...layout.selectedActs].sort((a,b) => a-b),
        subplots: [...layout.subplots], characters: [...layout.characters],
        assignments: layout.assignments.map(row => ({ ...row }))
    };
}

/** sceneNumber is the stable slot in a saved layout. number is its final manuscript prefix. */
export function planEntries(draft: BuilderDraft, names: Map<number,string>, existing: string[]): BuilderEntry[] {
    const { scenesToGenerate: count, selectedActs: acts, subplots, assignments } = draft;
    if (!acts.length || !subplots.length || !Number.isSafeInteger(count) || count < 1) return [];
    const overrides = new Map(assignments.map(row => [row.sceneNumber, row]));
    const rows = Array.from({ length: count }, (_, i) => {
        const sceneNumber = i + 1;
        const saved = overrides.get(sceneNumber);
        const act = saved && acts.includes(saved.act) ? saved.act : acts[Math.floor(i * acts.length / count)];
        const subplotIndex = saved && subplots[saved.subplotIndex] !== undefined ? saved.subplotIndex : i % subplots.length;
        // A file name past the disk's limit would fail partway through the batch: the same cap as a marker's note.
        const title = shortTitle(safeTitle(names.get(sceneNumber) || '')).trim();
        return { sceneNumber, act, subplotIndex, name: title || draft.entryKind, titled: Boolean(title), subplot: subplots[subplotIndex].trim() };
    });
    // Existing layouts bind absolute slot numbers to acts, including nonlinear orders.
    const grouped = activeStarts(draft);
    if (draft.numberByAct || grouped) rows.sort((a,b) => a.act - b.act || a.sceneNumber - b.sceneNumber);
    const taken = new Set(existing.map(base => Number(splitNumberPrefix(base).lead)));
    const span = Math.max(count, draft.targetRangeMax) - 1;
    // A chapter opening in a numbering gap would silently regroup existing scenes.
    let offset = 0;
    if (grouped) for (const value of taken) offset = Math.max(offset, Math.floor(value));
    let next = 1;
    const planned: BuilderEntry[] = [];
    for (const [i, row] of rows.entries()) {
        next = Math.max(next, offset + 1 + Math.round(i * span / Math.max(1,count - 1)));
        // A long numeric title can exceed the point where next++ advances.
        while (Number.isSafeInteger(next) && taken.has(next)) next++;
        if (!Number.isSafeInteger(next)) return [];
        planned.push({ ...row, number: next++ });
    }
    return planned;
}

/** Property chapters inherit forward until the next title, even across unnumbered notes. */
export function regroupedScene(rows: BuilderEntry[], scenes: { name: string; rawFrontmatter?: Record<string, unknown> }[]) {
    const openings = rows.filter(row => row.opensChapter && !row.chapter?.folder);
    if (!openings.length) return;
    const events = [
        ...openings.map(row => ({ name: row.number + ' ' + row.name, added: true, starts: true })),
        ...scenes.map(scene => ({ name: scene.name, added: false, starts: !!readSharedChapterTitle(scene.rawFrontmatter) }))
    ].sort((a, b) => compareManuscriptTitles(a.name, b.name));
    let inNewChapter = false;
    for (const event of events) {
        if (event.starts) inNewChapter = event.added;
        else if (inNewChapter) return event.name;
    }
}

export function renderEntry(template: string, draft: BuilderDraft, row: BuilderEntry, when: string) {
    const filled = generateSceneContent(template, {
        act: row.act, sceneNumber: row.number, when, subplots: [row.subplot],
        characterList: draft.characters, character: draft.characters[0] || '', place: ''
    });
    // A property template is reusable. Its sample ID or class must never be cloned.
    let body = filled.replace(/^(?:class|id)[ \t]*:.*$/gim, '');
    if (row.chapter || draft.entryKind === 'Sketch') {
        const chapter = row.chapter;
        const title = draft.entryKind === 'Scene' && chapter && !chapter.folder && row.opensChapter
            ? chapter.title : '';
        const fields = splitTemplateFields(body);
        const key = fields.find(field => field.key.toLowerCase() === 'chapter');
        if (key || title) {
            const value = ('Chapter: ' + yamlScalar(title)).trimEnd();
            body = fields.map(field => field === key ? value : field.lines).join('\n');
            if (!key) body += '\n' + value;
        }
    }
    const { frontmatter, id } = ensureReferenceIdTemplateFrontmatter(body, draft.entryKind);
    return { id, content: '---\n' + frontmatter + '\n---\n\n' };
}

/** Only an ordered set of non-empty groups can be restored from a layout. */
export function activeStarts(layout: Pick<BookDesignerTemplate,'entryKind'|'chapterStarts'|'scenesToGenerate'>) {
    const starts = layout.chapterStarts;
    if (layout.entryKind !== 'Scene' || !Array.isArray(starts) || starts[0] !== 0) return;
    if (starts.every((n,i) => Number.isInteger(n) && n < layout.scenesToGenerate && (!i || n > starts[i-1]))) return starts;
}

export function evenStarts(total: number, count = Math.ceil(total / 3)): number[] {
    const size = Math.min(total, Math.max(1, count));
    return Array.from({ length:size }, (_,i) => Math.round(i * total / size));
}

export function resizeStarts(starts: number[], before: number, total: number) {
    if (starts.length >= total) return evenStarts(total,total);
    const resized = [0];
    for (let i = 1; i < starts.length; i++) {
        const scaled = Math.round(starts[i]*total/before);
        resized.push(Math.max(resized[i-1]+1,Math.min(scaled,total-(starts.length-i))));
    }
    return resized;
}

export function moveBreak(starts: number[], total: number, index: number, requested: number) {
    if (index < 1 || index >= starts.length) return starts;
    const end = index + 1 < starts.length ? starts[index+1] : total;
    const next = [...starts];
    next[index] = Math.max(starts[index-1]+1, Math.min(end-1,Math.round(requested)));
    return next;
}

export function groupChapters(rows: BuilderEntry[], starts: number[], titles: string[], parent?: string, offset = 0) {
    const chapters = starts.map((start,i) => {
        const title = titles[i];
        return { start, number:offset+i+1, title, folder:parent ? parent + '/' + title : undefined };
    });
    chapters.forEach((chapter,i) => {
        const end = chapters[i+1]?.start ?? rows.length; // SAFE: the last chapter includes the final scene
        for (let j = chapter.start; j < end; j++) {
            rows[j].chapter = chapter;
            rows[j].opensChapter = j === chapter.start;
        }
    });
    return chapters;
}
