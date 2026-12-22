import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Works out which CSS rule wins a property on an element, the way the browser does: every rule in
 * the style bundle, in bundle order (scripts/bundle-css.mjs), that matches the element, ranked by
 * !important, specificity and order. The element is described as its chain of ancestors, each with
 * a tag and classes. Rules inside @media or @container count as always on: a narrow window could
 * switch them on. Structural pseudo-classes (:first-child, :nth-child) count as matching. State
 * pseudo-classes (:hover, :focus, :active) never match, so a test sees the element at rest. Custom
 * properties are not resolved and nothing is inherited: a test asks for a property that a rule sets
 * on the element itself. background-color counts as the background.
 *
 * A selector this model cannot decide (an attribute, :has(), an unspecified sibling) is reported as undecided when
 * it names one of the element's own classes and sets a property asked for, so a test can fail on it
 * rather than miss a rule.
 */

export interface CascadeNode {
    tag: string;
    classes: string[];
    attributes?: Record<string, string>;
    previousSiblings?: CascadeNode[];
}
/** true, false, or null when this simple model cannot decide. */
export type Match = boolean | null;

const STYLES = resolve(__dirname, '../../src/styles');
const BUNDLE_SCRIPT = resolve(__dirname, '../../scripts/bundle-css.mjs');

export function bundleFiles(): string[] {
    const script = readFileSync(BUNDLE_SCRIPT, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const start = script.indexOf('const files = [');
    const list = script.slice(start, script.indexOf('];', start));
    return [...list.matchAll(/'([\w/.-]+\.css)'/g)].map(match => match[1]);
}

/** Split at a character outside any parentheses: selector lists at commas, :is() arguments too. */
export function splitTop(text: string, at: string): string[] {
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

function rulesOf(css: string): { selectors: string[]; body: string }[] {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '');
    return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
        selectors: splitTop(match[1], ','),
        body: match[2],
    }));
}

/** The bundle's files and their rules, read once per test run. */
let bundle: { file: string; rules: { selectors: string[]; body: string }[] }[] | null = null;
function bundleRules(): { file: string; rules: { selectors: string[]; body: string }[] }[] {
    bundle ??= bundleFiles().map(file => ({ file, rules: rulesOf(readFileSync(resolve(STYLES, file), 'utf8')) }));
    return bundle;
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

function matchPart(part: Part, chain: CascadeNode[], at: number): Match {
    const node = chain[at];
    switch (part.kind) {
        case 'tag': return part.name === node.tag;
        case 'class': return node.classes.includes(part.name);
        case 'id': return false;
        case 'element': return false;
        case 'attr': {
            // [name] alone asks whether the attribute is there: a node described
            // with attributes lists every attribute it has.
            const present = /^\[([\w-]+)\]$/.exec(part.name);
            if (present) return node.attributes ? present[1] in node.attributes : null;
            const contains = /^\[([\w-]+)\*="([^"]+)"\]$/.exec(part.name);
            if (contains) return node.attributes?.[contains[1]]?.includes(contains[2]) ?? null;
            const pair = /^\[([\w-]+)="([^"]*)"\]$/.exec(part.name);
            if (!pair || !node.attributes || !(pair[1] in node.attributes)) return null;
            return node.attributes[pair[1]] === pair[2];
        }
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

function matchCompound(text: string, chain: CascadeNode[], at: number): Match {
    const parts = parseCompound(text);
    return parts ? and(parts.map(part => matchPart(part, chain, at))) : null;
}

/** Does the complex selector match with chain[at] as its subject? */
export function matchComplexAt(selector: string, chain: CascadeNode[], at: number): Match {
    const compounds = parseComplex(selector);
    if (compounds.length === 0) return null;
    const from = (ci: number, ni: number, nodes: CascadeNode[]): Match => {
        const here = matchCompound(compounds[ci].text, nodes, ni);
        if (here === false || ci === 0) return here;
        const link = compounds[ci].combinator;
        let rest: Match;
        if (link === '>') rest = ni > 0 ? from(ci - 1, ni - 1, nodes) : false;
        else if (link === ' ') rest = or(Array.from({ length: ni }, (_, up) => from(ci - 1, up, nodes)));
        else if (link === '~') {
            const siblings = nodes[ni].previousSiblings;
            rest = siblings ? or(siblings.map(sibling =>
                from(ci - 1, ni, [...nodes.slice(0, ni), sibling]))) : null;
        } else rest = null;
        return and([here, rest]);
    };
    return from(compounds.length - 1, at, chain);
}

/** Specificity [ids, classes, types] of a complex selector. */
export function specificity(selector: string): number[] {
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

/**
 * What one declaration sets. Border shorthands and the four-side border lists become the left edge's
 * longhands (border-left-color, -width, -style); every other property is kept as written.
 */
function declared(property: string, value: string): Record<string, string> {
    const parts = splitValue(value);
    if (/^border(-left|-inline-start|-inline)?$/.test(property)) {
        return {
            'border-left-width': parts.find(part => WIDTH.test(part)) ?? 'medium',
            'border-left-style': parts.find(part => STYLE.test(part)) ?? 'none',
            'border-left-color': parts.find(part => !WIDTH.test(part) && !STYLE.test(part)) ?? 'currentcolor',
        };
    }
    // A later background-color overrides the colour of a background shorthand: track both as one.
    if (property === 'background-color') return { background: value.trim() };
    const side = (list: string[]): string => list[3] ?? list[1] ?? list[0];
    const longhand = /^border(?:-(left|inline-start|inline))?-(color|width|style)$/.exec(property);
    if (longhand) return { [`border-left-${longhand[2]}`]: longhand[1] ? value.trim() : side(parts) };
    return { [property]: value.trim() };
}

interface Win { value: string; rank: number[] }

/** The winning value of each asked-for property on the last element of the chain, and any rules this model can't decide. */
export function cascade(chain: CascadeNode[], properties: string[]): { won: Record<string, string>; undecided: string[] } {
    const target = chain[chain.length - 1];
    const wanted = new Set(properties);
    const wins: Record<string, Win> = {};
    const undecided: string[] = [];
    bundleRules().forEach(({ file, rules }, fileIndex) => {
        rules.forEach((rule, ruleIndex) => {
            const sets = [...rule.body.matchAll(/(?:^|;)\s*(--[\w-]+|-?[\w-]+)\s*:\s*([^;]*)/g)]
                .map(([, property, raw]) => ({
                    important: /!important\s*$/.test(raw),
                    values: Object.entries(declared(property.startsWith('--') ? property : property.toLowerCase(), raw.replace(/!important\s*$/, '')))
                        .filter(([key]) => wanted.has(key)),
                }))
                .filter(set => set.values.length > 0);
            if (sets.length === 0) return;
            for (const selector of rule.selectors) {
                const matches = matchComplexAt(selector, chain, chain.length - 1);
                if (matches === null) {
                    const subject = parseComplex(selector).at(-1)?.text ?? '';
                    if (target.classes.some(cls => new RegExp(`\\.${cls}(?![\\w-])`).test(subject))) undecided.push(`${file}: ${selector}`);
                    continue;
                }
                if (!matches) continue;
                const spec = specificity(selector);
                for (const { important, values } of sets) {
                    const rank = [important ? 1 : 0, ...spec, fileIndex, ruleIndex];
                    for (const [key, value] of values) {
                        if (!wins[key] || compareRank(rank, wins[key].rank) >= 0) wins[key] = { value, rank };
                    }
                }
            }
        });
    });
    return { won: Object.fromEntries(Object.entries(wins).map(([key, win]) => [key, win.value])), undecided };
}

export const cascadeNode = (tag: string, ...classes: string[]): CascadeNode => ({ tag, classes });

/** An Obsidian modal's frame (ErtModal.applyShell) down to its content, then the given inner elements. */
export function modalChain(theme: 'theme-dark' | 'theme-light', modal: string[], content: string[], ...inner: string[][]): CascadeNode[] {
    return [
        cascadeNode('html'),
        cascadeNode('body', theme),
        cascadeNode('div', 'modal-container', 'mod-dim'),
        cascadeNode('div', 'modal', 'ert-ui', 'ert-scope--modal', 'ert-modal-shell', ...modal),
        cascadeNode('div', 'modal-content', 'ert-modal-container', 'ert-stack', ...content),
        ...inner.map(classes => cascadeNode('div', ...classes)),
    ];
}
