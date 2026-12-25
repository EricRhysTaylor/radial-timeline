#!/usr/bin/env node
/**
 * Draws the timeline header and Writing Studio in a real browser engine and
 * measures them at every pane width an author can reach. Fails when two
 * controls overlap, one leaves its bar, or one that must be there is not.
 *
 * The unit tests read the CSS declarations; only a layout engine can say
 * whether the result fits. How it works and what it does not cover:
 * docs/engineering/standards/layout-check.md
 *
 * Usage: node scripts/check-layout.mjs [--obsidian-css <app.css>] [--widths 300,440] [--language de]
 *        [--picture <file.png> [--of "Timeline header, Chronologue"]]
 */
import esbuild from 'esbuild';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundleCSS } from './bundle-css.mjs';
import { generateEmbeddedAssets } from './embed-plugin-assets.mjs';
import { openPage } from './lib/headless-browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argument = name => {
    const at = process.argv.indexOf(name);
    return at < 0 ? undefined : process.argv[at + 1];
};
const quiet = process.argv.includes('--quiet');
const picture = argument('--picture');
const LANGUAGE = argument('--language') ?? 'en';
const WINDOW_HEIGHT = 900;
/** Enough of a failure to act on; one broken rule can touch every pair of controls. */
const LINES = 12;
/** A split pane: the timeline is narrow but the window, which some widths follow, is not. */
const WIDE_WINDOW = 1600;

const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);
const only = argument('--widths')?.split(',').map(Number);
if (only?.some(width => !Number.isFinite(width) || width <= 0)) throw new Error('--widths takes numbers separated by commas.');
const HEADER_WIDTHS = only ?? range(300, 1300, 10);
/** Writing Studio, with both sides of each width where its layout changes. */
const STUDIO_WIDTHS = only ?? [...range(300, 1300, 50), 719, 720, 959, 960, 999, 1000, 1008].sort((a, b) => a - b);
const widest = widths => [...widths].sort((a, b) => b - a);

/** The view code asks for Node, Electron and CodeMirror only when a feature runs; drawing needs none of them. */
const notInAPage = {
    name: 'not-in-a-page',
    setup(build) {
        const names = new Set([...builtinModules, ...builtinModules.map(name => `node:${name}`), 'electron', 'codemirror']);
        build.onResolve({ filter: /^[^.]/ }, ({ path: name }) => names.has(name) || name.startsWith('@codemirror/') ? { path: name, namespace: 'absent' } : undefined);
        build.onLoad({ filter: /.*/, namespace: 'absent' }, () => ({
            contents: `const absent = () => new Proxy(function () {}, {
                get: (target, key) => key === 'prototype' ? target.prototype : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator || key === 'then' || key === '__esModule' ? undefined : absent(),
                apply: absent, construct: absent });
                module.exports = absent();`,
        }));
        // Asked for at run time, so a dialog that uses a part of Obsidian the stand-in lacks still loads.
        build.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'stand-in' }));
        build.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({ contents: `module.exports = require('./tests/layout/obsidian.ts');`, resolveDir: ROOT }));
    },
};

async function buildPage(folder) {
    generateEmbeddedAssets({ quiet: true });
    await bundleCSS({ quiet: true });
    await esbuild.build({
        entryPoints: [path.join(ROOT, 'tests/layout/panes.ts')],
        outfile: path.join(folder, 'panes.js'),
        bundle: true, format: 'iife', platform: 'browser', target: 'es2022', charset: 'utf8', logLevel: 'error',
        define: { 'process.env.NODE_ENV': '"development"', 'process.env.RT_FONT_CATALOG': 'undefined', __RT_PULSE_PASSAGES__: 'undefined', __RT_DEV__: 'false' },
        plugins: [notInAPage],
    });
    fs.copyFileSync(argument('--obsidian-css') ?? path.join(ROOT, 'tests/layout/obsidian.css'), path.join(folder, 'obsidian.css'));
    fs.copyFileSync(path.join(ROOT, 'styles.css'), path.join(folder, 'styles.css'));
    const page = path.join(folder, 'page.html');
    fs.writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="obsidian.css"><link rel="stylesheet" href="styles.css">
<style>
/* Each pane keeps the size the check gives it, one under the other. */
body { display: block; overflow: auto; contain: none; }
.workspace-leaf { height: ${WINDOW_HEIGHT - 100}px; contain: none; }
.workspace-leaf-content { display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden; }
.view-content { flex: 1 1 auto; min-height: 0; }
/* Moving parts would be measured on their way. */
*, *::before, *::after { transition: none !important; animation: none !important; }
</style></head><body class="theme-dark show-view-header"><script src="panes.js"></script></body></html>`);
    return page;
}

/** One browser page with the panes in it, sized as a window of the given width. */
async function openPanes(url) {
    // A whole sweep is one call, and GitHub's runners are several times slower than a Mac.
    const page = await openPage(url, { timeoutMs: 180000 });
    const setWindow = width => page.send('Emulation.setDeviceMetricsOverride', { width, height: WINDOW_HEIGHT, deviceScaleFactor: 1, mobile: false });
    const call = async (name, ...values) => {
        const result = await page.evaluate(`layoutCheck.${name}(${values.map(value => JSON.stringify(value)).join(', ')})`);
        if (page.problems.length) throw new Error(`The page reported an error:\n${page.problems.join('\n')}`);
        return result;
    };
    try {
        if (page.problems.length) throw new Error(`The page did not start:\n${page.problems.join('\n')}`);
        await setWindow(WIDE_WINDOW);
    } catch (error) {
        await page.close();
        throw error;
    }
    return { ...page, setWindow, call };
}

/**
 * The header in a split pane of a wide window (narrowing, as when a divider is
 * dragged), and in a window of its own (widening, which must give controls back).
 */
async function checkHeaders(page, community, ownWindow) {
    page.ownWindow = ownWindow;
    await page.call('buildHeaders', LANGUAGE, community);
    if (!ownWindow) return page.call('measureHeaders', widest(HEADER_WIDTHS));
    const problems = [];
    for (const width of HEADER_WIDTHS) {
        await page.setWindow(width);
        problems.push(...await page.call('measureHeaders', [width]));
    }
    return problems;
}

async function checkStudios(page) {
    await page.call('buildStudios', LANGUAGE);
    return page.call('measureStudios', widest(STUDIO_WIDTHS));
}

async function savePicture(page, where, width, panel) {
    const header = where.startsWith('Timeline');
    // In the window the problem was seen in: some widths follow the window, not the pane.
    await page.setWindow(page.ownWindow ? width : WIDE_WINDOW);
    await page.call(header ? 'measureHeaders' : 'measureStudios', [width]);
    if (panel) await page.call('openStudioPanel', where, panel);
    const clip = { x: 0, y: 0, width: header ? width : width + 24, height: header ? 120 : WINDOW_HEIGHT - 100, scale: 2 };
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip });
    fs.writeFileSync(path.resolve(picture), Buffer.from(data, 'base64'));
}

async function main() {
    const started = Date.now();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-layout-page-'));
    const pages = [];
    try {
        const url = pathToFileURL(await buildPage(folder)).href;
        // Five pages side by side: refitting the header at every width is slow work for one.
        const checks = [
            ...[false, true].flatMap(community => [false, true].map(ownWindow => page => checkHeaders(page, community, ownWindow))),
            checkStudios,
        ];
        const results = await Promise.allSettled(checks.map(async check => {
            const page = await openPanes(url);
            pages.push(page);
            page.found = await check(page);
            return page.found;
        }));
        const failed = results.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
        const problems = results.flatMap(result => result.value);
        const measured = HEADER_WIDTHS.length * 2 + STUDIO_WIDTHS.length;

        if (picture) {
            const asked = argument('--of');
            const shown = problems.find(problem => !asked || problem.where === asked);
            const where = shown?.where ?? asked ?? 'Timeline header, Chronologue';
            let page = pages.find(candidate => candidate.found.includes(shown));
            for (const candidate of pages) if (!page && await candidate.call('showOnly', where)) page = candidate;
            if (!page) throw new Error(`There is no pane called "${where}".`);
            await page.call('showOnly', where);
            await savePicture(page, where, shown?.width ?? only?.[0] ?? 1300, shown?.panel);
        }

        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        if (problems.length === 0) {
            if (!quiet) console.log(`Layout check: nothing overlaps or leaves its place at ${measured} sizes, ${Math.min(...HEADER_WIDTHS)} to ${Math.max(...HEADER_WIDTHS)} points wide (${seconds} s).`);
            return;
        }
        report(problems, measured, seconds);
        process.exitCode = 1;
    } finally {
        await Promise.all(pages.map(page => page.close()));
        fs.rmSync(folder, { recursive: true, force: true });
    }
}

/** One line per problem, with the widths it was seen at, rather than one per width. */
function report(problems, measured, seconds) {
    const grouped = new Map();
    for (const { where, what, width } of problems) {
        // The same overlap differs by a fraction at each width; group it without its numbers.
        const key = `${where}: ${what.replace(/( by [\d.]+ × [\d.]+| is only \d+ wide|[\d.]+ past)/g, match => match.includes('past') ? 'past' : '')}`;
        const seen = grouped.get(key) ?? { widths: new Set(), example: what };
        seen.widths.add(width);
        grouped.set(key, seen);
    }
    console.error(`Layout check failed: ${grouped.size} problems at ${measured} sizes (${seconds} s).\n`);
    for (const [key, { widths, example }] of [...grouped].slice(0, LINES)) {
        const at = [...widths].sort((a, b) => a - b);
        const span = at.length === 1 ? `at ${at[0]}` : `from ${at[0]} to ${at[at.length - 1]} (${at.length} widths)`;
        console.error(`- ${key.split(':')[0]}, ${span}: ${example}`);
    }
    if (grouped.size > LINES) console.error(`- …and ${grouped.size - LINES} more.`);
    const width = Math.min(...problems.map(problem => problem.width));
    console.error(`\nTo see one: node scripts/check-layout.mjs --widths ${width} --picture layout.png`);
}

await main();
