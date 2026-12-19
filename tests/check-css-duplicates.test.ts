import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function check(css: string) {
    const cwd = mkdtempSync(join(tmpdir(), 'rt-css-check-'));
    try {
        mkdirSync(join(cwd, 'src', 'styles'), { recursive: true });
        writeFileSync(join(cwd, 'styles.css'), css);
        return spawnSync(process.execPath, [resolve('check-css-duplicates.mjs'), '--quiet'], { cwd, encoding: 'utf8' });
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}

describe('bundled CSS checks', () => {
    it('allows narrower overrides, one-line rules and conditional variants', () => {
        const result = check('.a,\n.b { color: red; }\n.b { display: block; }\n@media print { .b { display: none; } }');
        expect(result.status, result.stdout + result.stderr).toBe(0);
    });

    it('finds repeated groups after an adjacent comment and reports their starting lines', () => {
        const result = check('.title {\n  color: red;\n}/* pending */\n.a,\n.b { color: blue; }\n.a, .b { display: flex; }');
        expect(result.status).toBe(1);
        expect(result.stdout).toContain('Defined at lines: 4, 6');
    });

    it('flags empty and comment-only rules inside and outside media queries', () => {
        const result = check('.a {}\n@media print { .b { /* no declarations */ } }');
        expect(result.status).toBe(1);
        expect(result.stdout).toContain('Found 2 empty CSS ruleset(s)');
    });
});
