import { describe, expect, it } from 'vitest';
import { bodyEvidence } from './SceneBodyIndex';
import { resolvePassage } from './searchHighlight';
import { stripFrontmatter } from '../utils/frontmatterDocument';

const scan = (text: string) => bodyEvidence(text, stripFrontmatter(text), ['secret']);
describe('passage navigation', () => {
    const first = '---\nGoal: secret\n---\nThe first secret.\n' + 'A paragraph.\n'.repeat(16);
    const content = first + 'The second secret is here.';
    const { occurrences, matches } = scan(content);
    const selected = { content, range: occurrences[1] };
    it('keeps both editor highlights and selects the second occurrence outside YAML', () => {
        expect(occurrences).toHaveLength(2);
        expect(matches).toEqual(occurrences);
        expect(resolvePassage(content, occurrences, selected)?.[0]).toBe(content.lastIndexOf('secret'));
    });
    it('relocates after insertion and declines deleted or ambiguous targets', () => {
        const edited = content.replace('The first', 'More prose. The first');
        expect(resolvePassage(edited, scan(edited).occurrences, selected)?.[0]).toBe(edited.lastIndexOf('secret'));
        expect(resolvePassage(first, scan(first).occurrences, selected)).toBeUndefined();
        const duplicated = content + content;
        expect(resolvePassage(duplicated, scan(duplicated).occurrences, selected)).toBeUndefined();
    });
    it('preserves distinct actions for adjacent matches', () => {
        expect(scan('secretsecret')).toEqual({ occurrences: [[0, 6], [6, 12]], matches: [[0, 12]] });
    });
});
