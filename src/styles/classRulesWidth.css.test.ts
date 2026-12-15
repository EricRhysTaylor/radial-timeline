import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Settings → Inquiry → Sources & corpus → Class rules is one compact row per
 * class (toggle, class, Book, Saga, Reference, matches) under a single header
 * row. It stacks into labelled cells only when the settings content is 420 px
 * or narrower (#147). The width it is measured against is the one
 * `ert-settings` container on `.ert-settings-root`.
 *
 * Before #147 the class table became labelled cards ("Enabled", "Class", …,
 * "Matches") below 680 px, which covered the default Settings window. These
 * checks keep that from coming back.
 */
const STYLES_DIR = resolve(__dirname);
const NARROW_LIMIT_PX = 420;
const CLASS_RULES = /\.ert-settings-inquiry-class(?:Table|Row|Cell)|\.ert-controlGroup--class-scope/;

function cssFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return cssFiles(path);
        return name.endsWith('.css') ? [path] : [];
    });
}

function stripComments(css: string): string {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

interface ContainerBlock { file: string; prelude: string; body: string }

/** Each `@container …{ … }` block with its full, brace-matched body. */
function containerBlocks(file: string, css: string): ContainerBlock[] {
    const blocks: ContainerBlock[] = [];
    const at = /@container\s+([^{]*)\{/g;
    let match: RegExpExecArray | null;
    while ((match = at.exec(css))) {
        let depth = 1;
        let i = at.lastIndex;
        for (; i < css.length && depth > 0; i++) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}') depth--;
        }
        blocks.push({ file, prelude: match[1].trim(), body: css.slice(at.lastIndex, i - 1) });
        at.lastIndex = i;
    }
    return blocks;
}

/** The px widths a container query names; em and rem count as 16 px. */
function widthsOf(prelude: string): number[] {
    return [...prelude.matchAll(/(\d+(?:\.\d+)?)(px|rem|em)\b/g)].map(([, value, unit]) =>
        Number(value) * (unit === 'px' ? 1 : 16));
}

const files = cssFiles(STYLES_DIR).map(path => ({
    file: relative(STYLES_DIR, path),
    css: stripComments(readFileSync(path, 'utf8')),
}));

describe('Class rules width (Settings → Inquiry)', () => {
    it('declares the ert-settings container once, on the settings root', () => {
        const declarations = files.flatMap(({ file, css }) =>
            [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
                .filter(([, , body]) => /(?<![-\w])container(?:-name)?\s*:[^;]*\bert-settings\b/.test(body))
                .map(([, selector]) => `${file}: ${selector.trim()}`));
        expect(declarations).toEqual(['rt-ui.css: .ert-ui.ert-scope--settings.ert-settings-root']);
    });

    it('stacks the class rows only at 420 px and below', () => {
        const blocks = files.flatMap(({ file, css }) => containerBlocks(file, css))
            .filter(block => CLASS_RULES.test(block.body));
        expect(blocks.length).toBeGreaterThan(0);
        for (const block of blocks) {
            expect(block.prelude, `${block.file}: @container ${block.prelude}`).toMatch(/^ert-settings\b/);
            for (const width of widthsOf(block.prelude)) {
                expect(width, `${block.file}: @container ${block.prelude}`).toBeLessThanOrEqual(NARROW_LIMIT_PX);
            }
        }
    });

    it('keeps the header row above the default width', () => {
        const inquiry = files.find(({ file }) => file === 'inquiry.css');
        expect(inquiry).toBeDefined();
        const narrow = containerBlocks('inquiry.css', inquiry!.css)
            .find(block => /\.ert-settings-inquiry-classRow--header\s*\{\s*display:\s*none/.test(block.body));
        expect(narrow?.prelude).toBe(`ert-settings (max-width: ${NARROW_LIMIT_PX}px)`);
    });
});
