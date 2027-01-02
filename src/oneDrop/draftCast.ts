import type { App } from 'obsidian';
import type { DraftBook, ImportEdits } from './importDraft';
import type { Mapping } from '../manuscriptReview/duration';
import { castField, directory, revise, verifiedCast } from '../manuscriptReview/cast';
import type { CastScene } from '../manuscriptReview/castPanel';

export function draftCast(book: DraftBook, edits: ImportEdits, mapping: Mapping, folder: string): CastScene[] {
    return book.scenes.map(({ id, title, number }, i) => {
        const scene = book.proposals[i];
        return { id: String(id), path: folder + '/scene.md', title: number + '  ' + title, body: scene.body,
            field: castField(scene.frontmatter ?? {}, mapping, true), edits: edits.scenes[id]?.cast ?? [] };
    });
}

/** Project onto a fresh copy only at import. Source indexes survive reorder, exclusion and Undo. */
export function withCast(app: App, book: DraftBook, edits: ImportEdits, mapping: Mapping, folder: string) {
    if (!book.scenes.some(s => edits.scenes[s.id]?.cast?.length)) return book.proposals;
    const index = directory(app, mapping);
    const proposals = [...book.proposals];
    for (const [i, scene] of draftCast(book, edits, mapping, folder).entries()) {
        if (!scene.edits.length) continue;
        const { field, path } = scene;
        if (!field || !verifiedCast(index, field, path, scene.edits)) return null;
        const entries = revise(field.entries, scene.edits);
        if (!entries) return null;
        const frontmatter = { ...proposals[i].frontmatter };
        if (field.key !== 'Character' && Array.isArray(frontmatter.Character) && !frontmatter.Character.length) delete frontmatter.Character;
        if (field.key !== field.source) delete frontmatter[field.source];
        frontmatter[field.key] = entries;
        proposals[i] = { ...proposals[i], frontmatter };
    }
    return proposals;
}
