import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const scripts = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

/**
 * The release runs publish:pdf-smoke outside Obsidian. Here every one of these
 * commands runs with no Pandoc on the PATH, so it stops at its own first
 * check: reaching that check means all the publishing code loaded.
 */
describe('the PDF layout checks', () => {
    it.each(Object.keys(scripts).filter(name => scripts[name].includes('publishing-pdf-qa.ts')))('%s starts outside Obsidian', name => {
        const [tool, ...args] = scripts[name].split(' ');
        expect(tool).toBe('tsx');
        const run = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), ...args], {
            cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' },
        });
        expect(run.stderr).toContain('Install Pandoc first.');
        expect(run.stderr).not.toContain('Cannot find');
        expect(run.status).toBe(1);
    }, 30_000);
});
