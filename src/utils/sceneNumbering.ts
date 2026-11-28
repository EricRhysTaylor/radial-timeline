/*
 * Scene numbering check. Exports use the number at the start of each scene's
 * filename, so an editor's "scene 12" is the author's scene 12. This lists what
 * stops those numbers from running 1, 2, 3 in book order: a decimal number, a
 * scene with no number, two scenes with one number, a skipped number, or a
 * number lower than the one before it. Book renumber fixes all of them; the
 * export never changes a number itself.
 */
import { extractPrefixToken } from './prefixOrder';

export type SceneNumberingIssue =
    | { kind: 'decimal'; number: string }
    | { kind: 'missing'; count: number }
    | { kind: 'duplicate'; number: number }
    | { kind: 'start'; number: number }
    | { kind: 'gap'; from: number; to: number }
    | { kind: 'order'; before: number; after: number };

/**
 * The numbering problems in a book's scenes. `basenames` are the scene
 * filenames in book order, the order Book renumber gives them (act, then
 * number). An empty list means the scenes run 1, 2, 3 with nothing to fix.
 */
export function findSceneNumberingIssues(basenames: readonly string[]): SceneNumberingIssue[] {
    const issues: SceneNumberingIssue[] = [];
    const seen = new Set<number>();
    const reportedDuplicates = new Set<number>();
    let missing = 0;
    let previous: number | null = null;

    for (const basename of basenames) {
        const token = extractPrefixToken(basename);
        if (!token) {
            missing += 1;
            continue;
        }
        if (token.includes('.')) {
            issues.push({ kind: 'decimal', number: token });
            continue;
        }
        const number = Number(token);
        if (seen.has(number)) {
            if (!reportedDuplicates.has(number)) {
                reportedDuplicates.add(number);
                issues.push({ kind: 'duplicate', number });
            }
        } else if (previous === null) {
            if (number > 1) issues.push({ kind: 'start', number });
        } else if (number < previous) {
            issues.push({ kind: 'order', before: previous, after: number });
        } else if (number > previous + 1) {
            issues.push({ kind: 'gap', from: previous, to: number });
        }
        seen.add(number);
        previous = number;
    }

    if (missing > 0) issues.push({ kind: 'missing', count: missing });
    return issues;
}
