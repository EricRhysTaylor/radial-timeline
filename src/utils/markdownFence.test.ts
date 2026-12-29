import { describe, expect, it } from 'vitest';
import { MARKDOWN_FENCE_OPEN_PATTERN, isClosingMarkdownFence } from './markdownFence';

// Runtime estimates, manuscript cleanup and author-query comments all skip fenced blocks
// with these two checks, so a closer that is missed swallows the rest of the scene.
describe('markdown fences', () => {
    const opener = (line: string) => line.match(MARKDOWN_FENCE_OPEN_PATTERN)?.[1] ?? null;

    it('opens on three or more backticks or tildes, with or without an info string', () => {
        expect(opener('```')).toBe('```');
        expect(opener('~~~~ yaml')).toBe('~~~~');
        expect(opener('  ```js')).toBe('```');
        expect(opener('``')).toBeNull();
        expect(opener('Text ```')).toBeNull();
    });

    it('closes on the same character at least as long as the opener', () => {
        expect(isClosingMarkdownFence('```', '```')).toBe(true);
        expect(isClosingMarkdownFence('`````', '````')).toBe(true);
        expect(isClosingMarkdownFence('~~~  ', '~~~')).toBe(true);
    });

    it('does not close on a shorter fence, the other character, or an info string', () => {
        expect(isClosingMarkdownFence('```', '````')).toBe(false);
        expect(isClosingMarkdownFence('~~~', '```')).toBe(false);
        expect(isClosingMarkdownFence('```js', '```')).toBe(false);
        expect(isClosingMarkdownFence('Body text', '```')).toBe(false);
    });
});
