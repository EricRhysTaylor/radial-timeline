import postcss from 'postcss';
import { reviewedLiterals, legacyHooks } from './css-exceptions.mjs';

const spacing = /^(?:(?:row-|column-)?gap|(?:margin|padding)(?:-(?:inline|block)(?:-(?:start|end))?|-(?:left|right|top|bottom))?)$/;
const hex = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/i;

export function literalWarnings(css, file) {
    const warnings = [];
    postcss.parse(css, { from: file }).walkDecls(decl => {
        if (decl.prop.startsWith('--')) return;
        const prop = decl.prop.toLowerCase();
        const value = decl.value.replace(/url\((?:[^)"']|"[^"]*"|'[^']*')*\)|"[^"]*"|'[^']*'/gi, '');
        const record = rule => {
            const selector = decl.parent.selector?.replace(/\s+/g, ' ') ?? '@' + decl.parent.name;
            const sample = `${selector} { ${decl.prop}: ${decl.value} }`;
            warnings.push({ rule, sample, line: decl.source.start.line });
        };
        if (hex.test(value)) record('raw-hex');
        if (spacing.test(prop) && [...value.matchAll(/(?:^|[^\w.])((?:\d*\.)?\d+)px\b/gi)].some(m => Number(m[1]) !== 0)) {
            record('spacing-px');
        }
        if (prop === 'box-shadow' && /\brgba?\(/i.test(value)) record('shadow-rgba');
    });
    return warnings;
}

// Match the declaration and selector, independent of line numbers. Removing
// an old warning must never buy room for a different one in the same file.
export function unreviewedLiterals(file, warnings) {
    const remaining = new Set(reviewedLiterals[file]);
    return warnings.filter(({ sample }) => !remaining.delete(sample));
}

export function unreviewedHooks(file, names) {
    const allowed = new Set(legacyHooks[file]?.split(/\s+/));
    return [...names].filter(name => name.startsWith('rt-') && !allowed.has(name));
}
