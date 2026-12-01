import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
    });
}

describe('Notices with links are built in the main window', () => {
    // A fragment made by activeWindow while a pop-out is in front shows in a
    // Notice as the words "[object DocumentFragment]" (Obsidian 1.15.1,
    // 2026-11-30). noticeFragment() makes it in the main window.
    it('no source file builds a fragment with activeWindow.createFragment()', () => {
        const root = join(process.cwd(), 'src');
        const offenders = sourceFiles(root)
            .filter(path => readFileSync(path, 'utf8').includes('activeWindow.createFragment('))
            .map(path => relative(root, path));
        expect(offenders).toEqual([]);
    });
});
