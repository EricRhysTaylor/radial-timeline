import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postcss, { type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

/*
 * Settings hide a row by adding .ert-settings-hidden. Every kind of row sets its own display (grid for
 * .ert-row and toggles, flex for full-width inputs and plain rows), so the hidden rule must outweigh each
 * of them, or the row shows anyway (8.7.0 release check: Allow unencrypted connections, the detected
 * servers' Local server row, and the AI key panel's Secret name and key rows).
 */

type Weight = [number, number, number];

function splitTop(text: string, separator: ',' | 'combinator'): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        const splits = separator === ',' ? ch === ',' : /[\s>+~]/.test(ch);
        if (depth === 0 && splits) {
            if (current.trim()) parts.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}

function add(a: Weight, b: Weight): Weight { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function heavier(a: Weight, b: Weight): boolean { return a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2]; }

/** Selector specificity, with :is/:not/:has weighing their heaviest argument and :where nothing. */
function weight(selector: string): Weight {
    let total: Weight = [0, 0, 0];
    for (const compound of splitTop(selector, 'combinator')) {
        const pattern = /:(is|not|has|where)\(|#[\w-]+|\.[\w-]+|\[[^\]]*\]|::?[\w-]+|^[a-z][\w-]*|\*/gi;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(compound))) {
            const token = match[0];
            if (match[1]) {
                let depth = 1;
                let end = pattern.lastIndex;
                while (depth > 0 && end < compound.length) {
                    if (compound[end] === '(') depth++;
                    if (compound[end] === ')') depth--;
                    end++;
                }
                const args = compound.slice(pattern.lastIndex, end - 1);
                pattern.lastIndex = end;
                if (match[1].toLowerCase() === 'where') continue;
                let max: Weight = [0, 0, 0];
                for (const arg of splitTop(args, ',')) { const w = weight(arg); if (heavier(w, max)) max = w; }
                total = add(total, max);
            } else if (token.startsWith('#')) total = add(total, [1, 0, 0]);
            else if (token.startsWith('.') || token.startsWith('[') || (token.startsWith(':') && !token.startsWith('::'))) total = add(total, [0, 1, 0]);
            else if (token !== '*') total = add(total, [0, 0, 1]);
        }
    }
    return total;
}

function cssFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? cssFiles(path) : name.endsWith('.css') ? [path] : [];
    });
}

/** Rules that set display on a settings row (the last compound is a .setting-item). */
function rowDisplayRules(): Array<{ selector: string; display: string; file: string }> {
    const found: Array<{ selector: string; display: string; file: string }> = [];
    for (const file of cssFiles(resolve(process.cwd(), 'src/styles'))) {
        postcss.parse(readFileSync(file, 'utf8')).walkRules((rule: Rule) => {
            let display: string | null = null;
            rule.walkDecls('display', decl => { display = decl.value; });
            if (!display) return;
            for (const selector of rule.selectors) {
                const parts = splitTop(selector, 'combinator');
                if (/\.setting-item(?![\w-])/.test(parts[parts.length - 1] ?? '')) found.push({ selector, display, file });
            }
        });
    }
    return found;
}

describe('a hidden settings row stays hidden', () => {
    it('weighs selectors as the browser does', () => {
        expect(weight('.ert-ui .setting-item.mod-toggle')).toEqual([0, 3, 0]);
        expect(weight(':is(.a.b, .a .c) .setting-item:not(.x):not(.y)')).toEqual([0, 5, 0]);
        expect(weight('.a .setting-item:is(.h, #id)')).toEqual([1, 2, 0]);
        expect(weight(':where(.a .b) .c')).toEqual([0, 1, 0]);
    });

    it('outweighs every rule that gives a settings row a display', () => {
        const rules = rowDisplayRules();
        const hidden = rules.filter(rule => rule.display === 'none' && /\.ert-settings-hidden/.test(rule.selector) && !/:not\([^)]*ert-settings-hidden/.test(rule.selector));
        expect(hidden.length).toBeGreaterThan(0);
        const shown = rules.filter(rule => rule.display !== 'none');
        // The rows Settings hides: toggles, standard rows, full-width inputs and plain rows.
        for (const row of [['mod-toggle'], ['ert-row'], ['ert-setting-full-width-input'], []]) {
            const applies = shown.filter(rule => {
                const target = splitTop(rule.selector, 'combinator').pop()!;
                const required = [...target.replace(/:(not|is|where|has)\([^)]*\)/g, '').matchAll(/\.([\w-]+)/g)].map(m => m[1]).filter(name => name !== 'setting-item');
                const excluded = [...target.matchAll(/:not\(\.([\w-]+)\)/g)].map(m => m[1]);
                return required.every(name => row.includes(name)) && !excluded.some(name => row.includes(name) || name === 'ert-settings-hidden');
            });
            for (const rule of applies) {
                const beaten = hidden.some(h => heavier(weight(h.selector), weight(rule.selector)));
                expect(beaten, `${rule.selector} (${rule.file}) outweighs every .ert-settings-hidden rule for a row with ${row.join(' ') || 'no row class'}`).toBe(true);
            }
        }
    });
});
