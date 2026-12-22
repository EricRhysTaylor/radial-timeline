import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legacyHooks, reviewedLiterals } from '../scripts/audit/css-exceptions.mjs';
import { classEvidence, cssClassNames } from '../scripts/audit/source-analysis.mjs';
import { hostClasses, producers } from '../scripts/audit/css-producers.mjs';
import { literalWarnings, unreviewedHooks, unreviewedLiterals } from '../scripts/audit/css-rules.mjs';
import { bundleFiles } from './helpers/cssCascade';

describe('Instrument Panel CSS review', () => {
    it('bundles every source stylesheet once, including nested feature folders', () => {
        const sources = readdirSync('src/styles', { recursive: true })
            .filter(file => file.endsWith('.css')).map(file => file.replaceAll('\\', '/'));
        expect(bundleFiles().sort()).toEqual(sources.sort());
    });

    it('retires exceptions when a literal, renderer hook or dynamic class disappears', () => {
        const classes = new Set<string>();
        const stale: string[] = [];
        const files = new Set([...bundleFiles(), ...Object.keys(reviewedLiterals), ...Object.keys(legacyHooks)]);
        for (const file of files) {
            const css = readFileSync('src/styles/' + file, 'utf8');
            const names = cssClassNames(css, file);
            for (const name of names) classes.add(name);
            for (const hook of legacyHooks[file]?.split(/\s+/) ?? []) {
                if (!names.has(hook)) stale.push(file + ' ' + hook);
            }
            if (!reviewedLiterals[file]) continue;
            const samples = new Set(literalWarnings(css, file).map(warning => warning.sample));
            for (const sample of reviewedLiterals[file]) {
                if (!samples.delete(sample)) stale.push(file + ' ' + sample);
            }
        }
        expect(stale).toEqual([]);
        expect([...producers.keys()].filter(name => !classes.has(name))).toEqual([]);
    });

    it('checks longhands and nested rules without treating comments, tokens or zero as debt', () => {
        const css = `/* .old { padding: 9px; color: #abcdef } */
            @media print { .x {
                --brand: #fff; color: #123; margin-inline-start: -2px;
                row-gap: .5px; padding: 0px 4px; margin: 0px;
                padding-block: calc(var(--gap) + 3px); background: url("#abc");
                box-shadow: 0 0 1em rgba(0,0,0,.1);
            } }`;
        expect(literalWarnings(css, 'fixture.css').map(w => w.rule)).toEqual([
            'raw-hex', 'spacing-px', 'spacing-px', 'spacing-px', 'spacing-px', 'shadow-rgba'
        ]);
    });

    it('rejects a changed value or a new selector even at an unchanged warning count', () => {
        const check = (css: string) => unreviewedLiterals('drag.css', literalWarnings(css, 'drag.css'));
        const css = '.rt-scene-path.rt-drop-target { stroke: var(--interactive-accent, #5e81ff); }';
        expect(check(css)).toHaveLength(0);
        expect(check(css + css)).toHaveLength(1);
        expect(check(css.replace('#5e81ff', '#ffffff'))).toHaveLength(1);
        expect(check(css.replace('.rt-scene-path', '.ert-something'))).toHaveLength(1);
    });

    it('does not grant a renderer namespace to every class in the file', () => {
        expect(unreviewedHooks('drag.css', ['rt-scene-path', 'rt-new-panel', 'ert-panel'])).toEqual(['rt-new-panel']);
        expect(unreviewedHooks('new.css', ['rt-scene-path'])).toEqual(['rt-scene-path']);
    });

    it('ignores identifiers and comments but recognizes concatenated class names', () => {
        const { literals, patterns } = classEvidence("// rt-comment\nconst unused = 'row is-' + part;", 'test.ts');
        expect(literals.has('rt-comment')).toBe(false);
        expect(literals.has('unused')).toBe(false);
        expect(patterns.some(pattern => pattern.test('is-rest'))).toBe(true);
        expect(producers.get('is-rest')).toBe('src/ai/activity/HistoryPanel.ts');
        expect(producers.has('is-fictional')).toBe(false);
        expect(hostClasses.has('is-fictional')).toBe(false);
    });
});
