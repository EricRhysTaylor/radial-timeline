import type { BookDesignerTemplate, BookDesignerSceneAssignment } from '../types/settings';
import { safeTitle, splitNumberPrefix } from '../utils/noteTitle';
import { generateSceneContent } from '../utils/sceneGenerator';
import { ensureReferenceIdTemplateFrontmatter } from '../utils/sceneIds';

export type BuilderDraft = Omit<BookDesignerTemplate, 'targetPath' | 'targetBookId' | 'createdAt'> & {
    entryKind: 'Sketch' | 'Scene';
};
export type BuilderEntry = BookDesignerSceneAssignment & {
    number: number; name: string; subplot: string;
};

export function layoutDraft(layout: BookDesignerTemplate): BuilderDraft {
    const { id, name, templateType, scenesToGenerate, targetRangeMax, timeIncrement, generateBeats } = layout;
    return {
        id, name, templateType, scenesToGenerate, targetRangeMax, timeIncrement, generateBeats,
        numberByAct: layout.numberByAct,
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
        const name = safeTitle(names.get(sceneNumber) || '') || draft.entryKind;
        return { sceneNumber, act, subplotIndex, name, subplot: subplots[subplotIndex].trim() };
    });
    // Existing layouts bind absolute slot numbers to acts, including nonlinear orders.
    if (draft.numberByAct) rows.sort((a,b) => a.act - b.act || a.sceneNumber - b.sceneNumber);
    const taken = new Set(existing.map(base => Number(splitNumberPrefix(base).lead)));
    const span = Math.max(count, draft.targetRangeMax) - 1;
    let next = 1;
    return rows.map((row,i) => {
        next = Math.max(next, 1 + Math.round(i * span / Math.max(1,count - 1)));
        while (taken.has(next)) next++;
        return { ...row, number: next++ };
    });
}

export function renderEntry(template: string, draft: BuilderDraft, row: BuilderEntry, when: string) {
    const filled = generateSceneContent(template, {
        act: row.act, sceneNumber: row.number, when, subplots: [row.subplot],
        characterList: draft.characters, character: draft.characters[0] || '', place: ''
    });
    // A property template is reusable. Its sample ID or class must never be cloned.
    const body = filled.replace(/^(?:class|id)[ \t]*:.*$/gim, '');
    const { frontmatter, id } = ensureReferenceIdTemplateFrontmatter(body, draft.entryKind);
    return { id, content: '---\n' + frontmatter + '\n---\n\n' };
}
