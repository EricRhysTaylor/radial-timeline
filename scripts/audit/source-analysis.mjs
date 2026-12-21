import postcss from 'postcss';
import ts from 'typescript';

/** Physical source spans, including nested closures; overload signatures have no body. */
export function measureFunctions(text, filename = 'source.ts') {
    const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
    const rows = [];
    function visit(node) {
        if (ts.isFunctionLike(node) && node.body) {
            const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
            const end = source.getLineAndCharacterOfPosition(node.end).line + 1;
            const name = ts.isConstructorDeclaration(node) ? 'constructor'
                : node.name?.getText(source) ?? node.parent.name?.getText(source) ?? '(callback)';
            rows.push({ name, start, end, lines: end - start + 1 });
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return rows;
}

/** Conservative candidates, not proof of use. Covers interpolation on either side
 * of a class token, including `${prefix}-summary` and `ert-state-${state}`.
 * Pure interpolation, generic joins and prose templates are excluded to avoid matching everything.
 */
export function dynamicClassPatterns(text, filename = 'source.ts') {
    return classEvidence(text, filename).patterns;
}

/** Gather literal tokens and possible class builders per file, ignoring comments and identifiers. */
export function classEvidence(text, filename) {
    const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, false);
    const literals = new Set();
    const patterns = new Set();
    function visit(node) {
        if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
            for (const word of node.text.match(/[\w-]+/g) ?? []) literals.add(word);
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
            ts.isStringLiteralLike(node.left)) {
            const prefix = node.left.text.match(/(?:^|\s)([\w-]+-)$/)?.[1];
            if (prefix) patterns.add(`^${prefix}[\\w-]+$`);
        }
        if (ts.isTemplateExpression(node)) {
            const fragments = [node.head.text, ...node.templateSpans.map(span => span.literal.text)];
            // Tokenize also inside multi-class strings and SVG attribute markup.
            // Interpolations remain opaque: this only establishes a possible producer.
            for (const token of fragments.join('@').match(/[\w@-]+/g) ?? []) {
                const fixed = token.replace(/@/g, '');
                if (token.includes('@') && /[a-zA-Z]/.test(fixed) && fixed.includes('-')) {
                    patterns.add(`^${token.replace(/@/g, '[\\w-]+')}$`);
                }
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return { literals, patterns: [...patterns].map(pattern => new RegExp(pattern)) };
}

/** Inspect each rule once, including grouped selectors and conditional blocks. */
function visitClassRules(text, filename, visit) {
    postcss.parse(text, { from: filename }).walkRules(rule => {
        const selector = rule.selector.replace(/\/\*[\s\S]*?\*\/|\[[^\]]*\]/g, '');
        const names = Array.from(selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g), match => match[1]);
        visit(rule, names);
    });
}

export function cssClassNames(text, filename) {
    const classes = new Set();
    visitClassRules(text, filename, (_, names) => {
        for (const name of names) classes.add(name);
    });
    return classes;
}

/** One warning per legacy rule, even when several alternatives target the same class. */
export function legacyClassRules(text, filename) {
    const hits = [];
    visitClassRules(text, filename, (rule, names) => {
        if (names.some(name => name.startsWith('rt-'))) {
            hits.push({ line: rule.source.start.line, selector: rule.selector.replace(/\s+/g, ' ') });
        }
    });
    return hits;
}
