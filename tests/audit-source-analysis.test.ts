import { describe, expect, it } from 'vitest';
import { cssClassNames, legacyClassRules, measureFunctions, dynamicClassPatterns } from '../scripts/audit/source-analysis.mjs';

describe('audit source analysis', () => {
    it('finds classes inside responsive rules without treating values as selectors', () => {
        const css = [
            '/* .comment {} */ .root { background: url(icon.svg); }',
            '@media (min-width: 400px) { @container pane (width < 30em) {',
            '  .root :is(.first, .second)[title=".literal"] { gap: .2em; }',
            '} }'
        ].join('\n');
        expect([...cssClassNames(css, 'nested.css')]).toEqual(['root', 'first', 'second']);
    });

    it('counts legacy rules once across lists and pseudo-classes, ignoring comments and attributes', () => {
        const css = [
            '/* See rt-ui.css and .rt-sample */ .ert-panel { color: var(--rt-text); }',
            '.apr-rt-attribution[data-name=".rt-literal"] { fill: white; }',
            '.rt-label, .ert-title { display: flex; }',
            '@media screen { .ert-pane :is(.rt-active, .rt-hover) { opacity: 1; } }',
            '.rt-card:is(:hover, :focus-visible) { color: red; }',
        ].join('\n');
        expect(legacyClassRules(css, 'sample.css')).toEqual([
            { line: 3, selector: '.rt-label, .ert-title' },
            { line: 4, selector: '.ert-pane :is(.rt-active, .rt-hover)' },
            { line: 5, selector: '.rt-card:is(:hover, :focus-visible)' },
        ]);
    });

    it('measures multiline destructured signatures and nested closures exactly', () => {
        const source = ['export function render({', '  option', '}: { option: boolean }) {',
            '  const nested = () => {', '    return "}";', '  };', '  return nested();', '}'].join('\n');
        expect(measureFunctions(source)).toEqual([
            { name: 'render', start: 1, end: 8, lines: 8 },
            { name: 'nested', start: 4, end: 6, lines: 3 }
        ]);
    });
    it('excludes overload declarations and includes class methods and constructors', () => {
        const rows = measureFunctions('class A {\nconstructor() {}\nf(x: string): void;\nf(x: string) { }\n}');
        expect(rows.map(row => row.name)).toEqual(['constructor', 'f']);
    });
    it('recognizes dynamic prefixes, suffixes and multiple interpolations', () => {
        const patterns = dynamicClassPatterns('const a = `${prefix}-summary`; const b = `ert-state-${state}`; const c = `${prefix}-${kind}-label`;');
        for (const name of ['ert-desc-summary', 'ert-state-active', 'ert-desc-field-label']) {
            expect(patterns.some(pattern => pattern.test(name))).toBe(true);
        }
        expect(patterns.some(pattern => pattern.test('unrelated-class'))).toBe(false);
    });
    it('recognizes class tokens inside SVG markup and multi-class strings', () => {
        const patterns = dynamicClassPatterns('const a = `<g class="ert-row ert-state-${state}">`; const b = `${prefix}-body ert-muted`;');
        expect(patterns.some(pattern => pattern.test('ert-state-active'))).toBe(true);
        expect(patterns.some(pattern => pattern.test('ert-desc-body'))).toBe(true);
    });
    it('does not infer producers from comments, prose, or pure interpolation', () => {
        expect(dynamicClassPatterns('// `${prefix}-summary`\nconst a = `hello ${name}!`; const b = `${name}`; const c = `${a}-${b}`; const d = `${count}s`;')).toEqual([]);
    });
});
