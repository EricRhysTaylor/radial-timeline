import { describe, expect, it } from 'vitest';
import { globToRegExp, pluginDoorsOpened } from '../scripts/lib/one-way-doors.mjs';

// A copy of the plugin door from the workspace list (Platform/Community Test Environment/one-way-doors.json),
// which CI can't see. The workspace's own test_run_train_review.py checks the real list.
const DOORS = JSON.stringify({
    schema: 'rt-one-way-doors/1',
    exclude: ['*.test.ts', '*.md'],
    doors: [
        { id: 'member-email', repo: 'platform', name: 'Email', ask: '?', paths: ['supabase/*'] },
        {
            id: 'author-files', repo: 'plugin', name: "The plugin changing an author's files", ask: 'Which notes?', paths: [],
            added_in: ['src/*.ts'],
            added: '\\bvault\\.(modify|process|delete|trash|rename|create|createFolder|append)\\(|\\bfileManager\\.(processFrontMatter|renameFile|trashFile)\\(',
        },
    ],
});

const diff = (file: string, ...lines: string[]) =>
    `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,0 +1,${lines.length} @@\n` + lines.join('\n') + '\n';

describe('one-way doors for a plugin release (Decision 2026-12-05)', () => {
    it('opens the author-files door when a release adds a vault write', () => {
        const opened = pluginDoorsOpened(diff('src/services/SceneFiles.ts', '+    await this.app.vault.modify(file, text);'), DOORS);
        expect(opened.map(o => o.door.id)).toEqual(['author-files']);
        expect(opened[0].files).toEqual(['src/services/SceneFiles.ts']);
    });

    it('catches frontmatter writes and renames too', () => {
        const text = diff('src/a.ts', '+ await app.fileManager.processFrontMatter(f, fm => {})')
            + diff('src/b.ts', '+ await app.fileManager.renameFile(f, next)');
        expect(pluginDoorsOpened(text, DOORS)[0].files).toEqual(['src/a.ts', 'src/b.ts']);
    });

    it('leaves reads, removed lines and tests alone', () => {
        const text = diff('src/a.ts', '+ const t = await app.vault.read(f);', '-    await app.vault.delete(f);')
            + diff('src/a.test.ts', '+ await app.vault.delete(f);');
        expect(pluginDoorsOpened(text, DOORS)).toEqual([]);
    });

    it('keeps reading the file after an added line that starts with "++ "', () => {
        const opened = pluginDoorsOpened(diff('src/a.ts', '+++ i;', '+ await app.vault.delete(f);'), DOORS);
        expect(opened[0]?.files).toEqual(['src/a.ts']);
    });

    it("ignores other repos' doors", () => {
        expect(pluginDoorsOpened(diff('supabase/functions/x.ts', '+ x'), DOORS)).toEqual([]);
    });

    it('refuses a list with the wrong schema', () => {
        expect(() => pluginDoorsOpened('', JSON.stringify({ schema: 'other', doors: [] }))).toThrow(/schema/);
    });

    it('reads globs the way the train does: * also crosses folders', () => {
        expect(globToRegExp('src/*.ts').test('src/services/deep/File.ts')).toBe(true);
        expect(globToRegExp('src/*.ts').test('src/File.tsx')).toBe(false);
    });
});
