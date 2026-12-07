import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Some modal cards carry a coloured stripe on their left edge: each Scene time cue (its state colour)
 * and the error list during a scene pulse or Gossamer run (red). They are also cards, and card rules in
 * later files can outrank the stripe. This test works out the winning left edge the way the browser
 * does: every rule in the bundle, in bundle order, that matches the element, ranked by importance,
 * specificity and order. A selector it cannot decide (an attribute, :has(), a sibling) that targets
 * one of these cards fails the test, so a new card rule can't slip past it.
 */

interface Node { tag: string; classes: string[] }
interface Win { value: string; rank: number[] }
/** true, false, or null when this simple model cannot decide. */
type Match = boolean | null;

const STYLES = __dirname;

function bundleFiles(): string[] {
    const script = readFileSync(resolve(STYLES, '../../scripts/bundle-css.mjs'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const start = script.indexOf('const files = [');
    const list = script.slice(start, script.indexOf('];', start));
    return [...list.matchAll(/'([\w/.-]+\.css)'/g)].map(match => match[1]);
}

/** Split at a character outside any parentheses: selector lists at commas, :is() arguments too. */
function splitTop(text: string, at: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const ch of text) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (depth === 0 && ch === at) { parts.push(current); current = ''; continue; }
        current += ch;
    }
    parts.push(current);
    return parts.map(part => part.trim()).filter(Boolean);
}

/** Rules of one file. Rules inside @media or @container count as always on: a narrow window could switch them on. */
function rulesOf(css: string): { selectors: string[]; body: string }[] {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '');
    return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
        selectors: splitTop(match[1], ','),
        body: match[2],
    }));
}

interface Compound { text: string; combinator: string }

/** `.a > .b .c` → compounds with the combinator that links each to the one before it. */
function parseComplex(selector: string): Compound[] {
    const out: Compound[] = [];
    let depth = 0;
    let current = '';
    let pending = ' ';
    const flush = (): void => {
        if (!current) return;
        out.push({ text: current, combinator: out.length ? pending : ' ' });
        current = '';
        pending = ' ';
    };
    for (const ch of selector.trim()) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (depth === 0 && /\s/.test(ch)) { flush(); continue; }
        if (depth === 0 && /[>+~]/.test(ch)) { flush(); pending = ch; continue; }
        current += ch;
    }
    flush();
    return out;
}

interface Part { kind: 'tag' | 'class' | 'id' | 'attr' | 'pseudo' | 'element'; name: string; arg?: string }

function parseCompound(text: string): Part[] | null {
    const parts: Part[] = [];
    let i = 0;
    const name = (): string => {
        const match = /^[\w-]+/.exec(text.slice(i));
        if (!match) return '';
        i += match[0].length;
        return match[0];
    };
    if (text[0] === '*') i = 1;
    else if (/[a-zA-Z]/.test(text[0] ?? '')) parts.push({ kind: 'tag', name: name() });
    while (i < text.length) {
        const ch = text[i];
        if (ch === '.' || ch === '#') { i++; parts.push({ kind: ch === '.' ? 'class' : 'id', name: name() }); continue; }
        if (ch === '[') { const end = text.indexOf(']', i); if (end < 0) return null; parts.push({ kind: 'attr', name: text.slice(i, end + 1) }); i = end + 1; continue; }
        if (ch !== ':') return null;
        const element = text[i + 1] === ':';
        i += element ? 2 : 1;
        const pseudo = name();
        let arg: string | undefined;
        if (text[i] === '(') {
            let depth = 0;
            const start = i;
            for (; i < text.length; i++) {
                if (text[i] === '(') depth++;
                if (text[i] === ')' && --depth === 0) break;
            }
            arg = text.slice(start + 1, i);
            i++;
        }
        parts.push({ kind: element ? 'element' : 'pseudo', name: pseudo, arg });
    }
    return parts;
}

const STATE_PSEUDO = new Set(['hover', 'focus', 'focus-visible', 'focus-within', 'active', 'disabled', 'checked', 'visited', 'target', 'invalid', 'placeholder-shown']);
const STRUCTURAL_PSEUDO = new Set(['first-child', 'last-child', 'only-child', 'nth-child', 'nth-last-child', 'first-of-type', 'last-of-type', 'nth-of-type']);
const LIST_PSEUDO = new Set(['is', 'where', 'matches', 'not']);

const and = (results: Match[]): Match => results.includes(false) ? false : results.includes(null) ? null : true;
const or = (results: Match[]): Match => results.includes(true) ? true : results.includes(null) ? null : false;

function matchPart(part: Part, chain: Node[], at: number): Match {
    const node = chain[at];
    switch (part.kind) {
        case 'tag': return part.name === node.tag;
        case 'class': return node.classes.includes(part.name);
        case 'id': return false;
        case 'element': return false;
        case 'attr': return null;
        case 'pseudo': {
            if (LIST_PSEUDO.has(part.name) && part.arg !== undefined) {
                const someArg = or(splitTop(part.arg, ',').map(arg => matchComplexAt(arg, chain, at)));
                return part.name === 'not' ? (someArg === null ? null : !someArg) : someArg;
            }
            if (part.name === 'root') return node.tag === 'html';
            if (STATE_PSEUDO.has(part.name)) return false;
            if (STRUCTURAL_PSEUDO.has(part.name)) return true; // could hold: count the rule
            return null; // :has(), :empty and the rest are not modelled
        }
    }
}

function matchCompound(text: string, chain: Node[], at: number): Match {
    const parts = parseCompound(text);
    return parts ? and(parts.map(part => matchPart(part, chain, at))) : null;
}

/** Does the complex selector match with chain[at] as its subject? */
function matchComplexAt(selector: string, chain: Node[], at: number): Match {
    const compounds = parseComplex(selector);
    if (compounds.length === 0) return null;
    const from = (ci: number, ni: number): Match => {
        const here = matchCompound(compounds[ci].text, chain, ni);
        if (here === false || ci === 0) return here;
        const link = compounds[ci].combinator;
        let rest: Match;
        if (link === '>') rest = ni > 0 ? from(ci - 1, ni - 1) : false;
        else if (link === ' ') rest = or(Array.from({ length: ni }, (_, up) => from(ci - 1, up)));
        else rest = null; // siblings are not modelled
        return and([here, rest]);
    };
    return from(compounds.length - 1, at);
}

/** Specificity [ids, classes, types] of a complex selector. */
function specificity(selector: string): number[] {
    const total = [0, 0, 0];
    const add = (spec: number[]): void => spec.forEach((n, i) => { total[i] += n; });
    for (const { text } of parseComplex(selector)) {
        for (const part of parseCompound(text) ?? []) {
            if (part.kind === 'id') add([1, 0, 0]);
            else if (part.kind === 'class' || part.kind === 'attr') add([0, 1, 0]);
            else if (part.kind === 'tag' || part.kind === 'element') add([0, 0, 1]);
            else if (part.name === 'where') continue;
            else if ((LIST_PSEUDO.has(part.name) || part.name === 'has') && part.arg !== undefined) {
                add(splitTop(part.arg, ',').map(specificity).reduce((best, spec) => compareRank(spec, best) > 0 ? spec : best, [0, 0, 0]));
            } else add([0, 1, 0]);
        }
    }
    return total;
}

/** Important first, then specificity, then whichever comes later in the bundle. */
function compareRank(a: number[], b: number[]): number {
    const i = a.findIndex((n, index) => n !== b[index]);
    return i === -1 ? 0 : a[i] - b[i];
}

const WIDTH = /^(\d|thin|medium|thick|var\(--[\w-]*(width|size)[\w-]*\))/;
const STYLE = /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/;

function splitValue(value: string): string[] {
    return value.match(/(?:[^\s()]+|\((?:[^()]|\([^()]*\))*\))+/g) ?? [];
}

/** What one declaration sets on the left edge (border-left-color, -width, -style), plus custom properties. */
function declared(property: string, value: string): Record<string, string> {
    if (property.startsWith('--')) return { [property]: value };
    const parts = splitValue(value);
    if (/^border(-left|-inline-start|-inline)?$/.test(property)) {
        return {
            width: parts.find(part => WIDTH.test(part)) ?? 'medium',
            style: parts.find(part => STYLE.test(part)) ?? 'none',
            color: parts.find(part => !WIDTH.test(part) && !STYLE.test(part)) ?? 'currentcolor',
        };
    }
    const side = (list: string[]): string => list[3] ?? list[1] ?? list[0];
    const longhand = /^border(?:-(left|inline-start|inline))?-(color|width|style)$/.exec(property);
    if (!longhand) return {};
    return { [longhand[2]]: longhand[1] ? value.trim() : side(parts) };
}

/** The winning left edge and custom properties set on the last element of the chain. */
function cascade(chain: Node[]): { won: Record<string, string>; undecided: string[] } {
    const target = chain[chain.length - 1];
    const wins: Record<string, Win> = {};
    const undecided: string[] = [];
    bundleFiles().forEach((file, fileIndex) => {
        rulesOf(readFileSync(resolve(STYLES, file), 'utf8')).forEach((rule, ruleIndex) => {
            const sets = [...rule.body.matchAll(/(?:^|;)\s*(--[\w-]+|[\w-]+)\s*:\s*([^;]*)/g)];
            if (!sets.some(([, property, value]) => Object.keys(declared(property, value)).length)) return;
            for (const selector of rule.selectors) {
                const matches = matchComplexAt(selector, chain, chain.length - 1);
                if (matches === null) {
                    const subject = parseComplex(selector).at(-1)?.text ?? '';
                    if (target.classes.some(cls => new RegExp(`\\.${cls}(?![\\w-])`).test(subject))) undecided.push(`${file}: ${selector}`);
                    continue;
                }
                if (!matches) continue;
                const spec = specificity(selector);
                for (const [, property, raw] of sets) {
                    const important = /!important\s*$/.test(raw);
                    const value = raw.replace(/!important\s*$/, '').trim();
                    const rank = [important ? 1 : 0, ...spec, fileIndex, ruleIndex];
                    for (const [key, set] of Object.entries(declared(property, value))) {
                        if (!wins[key] || compareRank(rank, wins[key].rank) >= 0) wins[key] = { value: set, rank };
                    }
                }
            }
        });
    });
    return { won: Object.fromEntries(Object.entries(wins).map(([key, win]) => [key, win.value])), undecided };
}

const node = (tag: string, ...classes: string[]): Node => ({ tag, classes });
const frame = (theme: string, modal: string[], content: string[], wrapper: string[], target: string[]): Node[] => [
    node('html'),
    node('body', theme),
    node('div', 'modal-container', 'mod-dim'),
    node('div', 'modal', 'ert-ui', 'ert-scope--modal', 'ert-modal-shell', ...modal),
    node('div', 'modal-content', 'ert-modal-container', 'ert-stack', ...content),
    node('div', ...wrapper),
    node('div', ...target),
];

const leftEdge = (won: Record<string, string>) => ({ color: won.color, width: won.width, style: won.style });

/** The cards as the modals build them (SceneTimeModal, SceneAnalysisProcessingModal, GossamerProcessingModal). */
const CASES = [
    {
        name: 'Scene time cue',
        modal: [], content: ['ert-manuscript-surface', 'ert-scene-time-modal'], wrapper: ['ert-card-stack'],
        target: ['ert-glass-card', 'ert-sub-card', 'ert-stack', 'ert-time-cue', 'ert-time-conflict'],
        color: 'var(--ert-time-color)',
    },
    {
        name: 'Scene pulse analysis error list',
        modal: ['ert-modal--scene-analysis-processing'], content: ['ert-scene-analysis-modal'], wrapper: ['ert-pulse-progress-body'],
        target: ['ert-pulse-error-list', 'ert-glass-card'],
        color: 'var(--text-error)',
    },
    {
        name: 'Gossamer analysis error list',
        modal: ['ert-modal--gossamer-processing'], content: ['ert-gossamer-processing-modal'], wrapper: ['ert-pulse-progress-body'],
        target: ['ert-pulse-error-list', 'ert-glass-card'],
        color: 'var(--text-error)',
    },
];

/** Every state SceneTimeModal can give a cue (cueState in src/sceneTime/model.ts). */
const CUE_STATES = ['detected', 'manual', 'confirmed', 'uncertain', 'backward', 'excluded', 'conflict'];

describe('Modal cards keep their coloured left stripe', () => {
    for (const theme of ['theme-dark', 'theme-light']) {
        for (const c of CASES) {
            it(`${c.name}, ${theme}`, () => {
                const { won, undecided } = cascade(frame(theme, c.modal, c.content, c.wrapper, c.target));
                expect(undecided, 'rules this check cannot decide').toEqual([]);
                expect(leftEdge(won)).toEqual({ color: c.color, width: '3px', style: 'solid' });
            });
        }
    }

    it('every Scene time cue state sets the stripe colour', () => {
        const missing = CUE_STATES.filter(state => {
            const { won } = cascade(frame('theme-dark', [], ['ert-manuscript-surface', 'ert-scene-time-modal'], ['ert-card-stack'],
                ['ert-glass-card', 'ert-sub-card', 'ert-stack', 'ert-time-cue', `ert-time-${state}`]));
            return !won['--ert-time-color'];
        });
        expect(missing).toEqual([]);
    });

    it('the cascade check sees a card edge that does win', () => {
        // A plain section card in Book designer keeps its thin card edge: proves the check finds later card rules.
        const { won } = cascade(frame('theme-dark', [], ['ert-manuscript-surface'], ['ert-card-stack'], ['ert-glass-card', 'ert-sub-card']));
        expect(won.width).toBe('1px');
    });

    it('the selector model handles :is(), :where() and :not()', () => {
        const chain = [node('html'), node('body', 'a'), node('div', 'b', 'c')];
        expect(matchComplexAt(':is(.x, .a .b) ', chain, 2)).toBe(true);
        expect(matchComplexAt('.a :where(.c):not(.z, .y)', chain, 2)).toBe(true);
        expect(matchComplexAt('.a > .b:not(.c)', chain, 2)).toBe(false);
        expect(matchComplexAt('.b[data-x]', chain, 2)).toBe(null);
        expect(specificity(':is(.a .b, #x) .c')).toEqual([1, 1, 0]);
        expect(specificity(':where(.a .b) .c')).toEqual([0, 1, 0]);
        expect(splitTop(':is(.a, .b) .c, .d', ',')).toEqual([':is(.a, .b) .c', '.d']);
    });
});
