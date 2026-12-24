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

    it('rejects self-referencing tokens and repeated declarations, including in nested rules', () => {
        const result = check('.root { &.panel { --radius: var(--radius, 8px); display: flex; display:flex; } }');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Self-referencing token --radius');
        expect(result.stderr).toContain('Repeated declaration display');
    });

    it('checks repeated lists within one condition and keeps separate scopes independent', () => {
        expect(check('@media print { .a,.b { left: 0 } .b,.a { top: 0 } }').status).toBe(1);
        expect(check('.a { left: 0 } @media print { .a { left: 1em } }').status).toBe(0);
    });

    it('flags adjacent identical blocks and preserves vendor-specific progress selectors', () => {
        const decls = '{ color: red; background: black }';
        expect(check(`.a ${decls} /* note */ .b ${decls}`).status).toBe(1);
        expect(check(`@keyframes reveal { from ${decls} to ${decls} }`).status).toBe(0);
        expect(check(`.a::-webkit-progress-value ${decls} .a::-moz-progress-bar ${decls}`).status).toBe(0);
    });
});
