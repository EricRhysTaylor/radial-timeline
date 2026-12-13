import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import { readPassages } from './searchHighlight';

describe('readPassages', () => {
    it('marks only the scene text when the cache still ends the properties where an older block ended', async () => {
        // The author just added "Coast" to Place. The cache ends the properties at
        // offset 21, where the old "Place: Secret" block ended.
        const content = '---\nPlace: Secret Coast\n---\nShe reached the Coast.';
        const file = new TFile('a.md');
        const app = {
            vault: { cachedRead: async () => content },
            metadataCache: { getFileCache: () => ({ frontmatterPosition: { start: { offset: 0 }, end: { offset: 21 } } }) },
        };
        const passages = await readPassages(app as never, file, ['Coast']);
        // The body starts after the closing fence: at its line break or at the prose.
        expect(passages.bodyStart).toBeGreaterThanOrEqual(content.indexOf('\nShe reached'));
        expect(passages.bodyStart).toBeLessThanOrEqual(content.indexOf('She reached'));
        expect(passages.matches).toHaveLength(1);
        expect(content.slice(passages.matches[0][0], passages.matches[0][1])).toBe('Coast');
        expect(passages.matches[0][0]).toBeGreaterThan(content.indexOf('She reached'));
    });
});
